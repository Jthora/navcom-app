/**
 * `accuracy_m` by grid [S3 decision memo §2.2, A26], and the one ring drawn from it [§2.3, A10].
 *
 * Exact: the platform's 68% figure rounded up, present when finite and above 0. The base grid: always
 * present, 100 or 500 by the worst accuracy over the last 300 s, so its presence says nothing and only a
 * fall past 100 m changes it. A rough grid: never.
 */
import { describe, expect, it } from 'vitest';
import {
  RawFix,
  coarseState,
  forSend,
  metresBetween,
  r95,
  readSpot,
  ACCURACY_BUCKETS,
  WORST_WINDOW_SECONDS
} from '../src/index.js';

const at = (accuracy: number | null, t = 1_000, lat = 40.7302, lon = -73.9921) => new RawFix(lat, lon, accuracy, null, t);

describe('accuracy_m on an exact fix', () => {
  it('is the platform figure rounded up to a bucket, never down', () => {
    expect(forSend(at(3), 'exact')!.accuracy_m).toBe(10);
    expect(forSend(at(10), 'exact')!.accuracy_m).toBe(10);
    expect(forSend(at(12.9), 'exact')!.accuracy_m).toBe(25);
    expect(forSend(at(240), 'exact')!.accuracy_m).toBe(250);
    expect(forSend(at(500), 'exact')!.accuracy_m).toBe(500);
    for (const a of [1, 9.99, 26, 99, 101, 499]) expect(forSend(at(a), 'exact')!.accuracy_m!).toBeGreaterThanOrEqual(a);
    expect([...ACCURACY_BUCKETS]).toEqual([10, 25, 50, 100, 250, 500]);
  });

  it('is absent where the phone gave none, never 0', () => {
    expect(forSend(at(null), 'exact')).not.toHaveProperty('accuracy_m');
  });
});

describe('accuracy_m on the base grid', () => {
  it('is always present, whatever the phone said, so its presence says nothing', () => {
    for (const a of [1, 30, 100, 101, 400, 500, null]) {
      const out = forSend(at(a), 'coarse', coarseState())!;
      expect(out.precision_m).toBe(500);
      expect([100, 500]).toContain(out.accuracy_m);
    }
  });

  it('is 100 while the worst over 300 s is no worse, and 500 from the first fix past it', () => {
    const state = coarseState();
    expect(forSend(at(30, 1_000), 'coarse', state)!.accuracy_m).toBe(100);
    expect(forSend(at(100, 1_010), 'coarse', state)!.accuracy_m).toBe(100);
    expect(forSend(at(140, 1_020), 'coarse', state)!.accuracy_m).toBe(500);
    // Good fixes again, inside the window: still the worst of it.
    expect(forSend(at(20, 1_030), 'coarse', state)!.accuracy_m).toBe(500);
    expect(forSend(at(20, 1_020 + WORST_WINDOW_SECONDS - 1), 'coarse', state)!.accuracy_m).toBe(500);
    // The bad one is 300 s old: out of the window.
    expect(forSend(at(20, 1_020 + WORST_WINDOW_SECONDS), 'coarse', state)!.accuracy_m).toBe(100);
  });

  it('takes an unknown accuracy as the worst, never as 0', () => {
    const state = coarseState();
    forSend(at(20, 1_000), 'coarse', state);
    expect(forSend(at(null, 1_005), 'coarse', state)!.accuracy_m).toBe(500);
  });
});

describe('a rough grid', () => {
  it('never carries accuracy_m: precision_m already bounds it', () => {
    const out = forSend(at(1_800), 'coarse', coarseState())!;
    expect(out.precision_m).toBe(2_000);
    expect(out).not.toHaveProperty('accuracy_m');
    expect(forSend(at(1_800), 'exact')).not.toHaveProperty('accuracy_m');
  });

  it('is chosen by the worst over 300 s, so one rough fix does not flap the grid', () => {
    const state = coarseState();
    expect(forSend(at(1_800, 1_000), 'coarse', state)!.precision_m).toBe(2_000);
    expect(forSend(at(20, 1_010), 'coarse', state)!.precision_m).toBe(2_000);
    expect(forSend(at(20, 1_000 + WORST_WINDOW_SECONDS), 'coarse', state)!.precision_m).toBe(500);
  });
});

describe('the one ring, r95', () => {
  it('is 1.62 × accuracy_m for an exact fix, and nothing where it gave none', () => {
    expect(r95({ precision_m: 0, accuracy_m: 25 })).toBeCloseTo(40.5);
    expect(r95({ precision_m: 0 })).toBeNull();
  });

  it('adds the phone’s error to the rounding on the base grid: 662 m at 100, 1,310 m at 500', () => {
    expect(r95({ precision_m: 500, accuracy_m: 100 })).toBe(662);
    expect(r95({ precision_m: 500, accuracy_m: 500 })).toBe(1_310);
    // An older writer's, which gave none: the rounding alone, and the phone's own error not given.
    expect(r95({ precision_m: 500 })).toBe(500);
  });

  it('is 2.62 × the grid on a rough one', () => {
    expect(r95({ precision_m: 2_000 })).toBeCloseTo(5_240);
  });

  it('ignores an accuracy_m no phone could give', () => {
    for (const bad of [-5, 0, Number.NaN, '25']) expect(r95({ precision_m: 0, accuracy_m: bad })).toBeNull();
  });

  /*
   * A10, the honest 95% radius: the rounding's own displacement plus 1.62 × the raw 68% accuracy. The
   * drawn ring must cover it on every row: raw accuracies 5, 30, 100, 300 and 500 on the base grid
   * (accuracy_m 100 and 500), the rough grids, and exact.
   */
  it('is never smaller than the honest 95% radius, on every grid, over 20,000 fixes', () => {
    let seed = 11;
    const r = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
    const rows = [5, 30, 100, 300, 500, 1_200, 1_999, 4_000, 9_000];
    for (let k = 0; k < 20_000; k++) {
      const a = rows[k % rows.length]!;
      const raw = at(a, 1_000, (r() * 2 - 1) * 80, (r() * 2 - 1) * 180);
      for (const choice of ['coarse', 'exact'] as const) {
        const out = forSend(raw, choice, coarseState())!;
        const honest = metresBetween(out, { lat: raw.lat(), lon: raw.lon() }) + 1.62 * a;
        expect(r95(out)!, `${choice} a=${a}`).toBeGreaterThanOrEqual(honest - 1e-6);
      }
    }
  });
});

describe('a reader', () => {
  it('keeps accuracy_m through a spot report, and drops one no phone could give', () => {
    const spot = { visibility: 'internal', tags: ['road closed'], seen_at: 1 };
    expect(readSpot({ ...spot, position: { lat: 1, lon: 2, precision_m: 500, accuracy_m: 100 } })?.position).toEqual({
      lat: 1, lon: 2, precision_m: 500, accuracy_m: 100
    });
    expect(readSpot({ ...spot, position: { lat: 1, lon: 2, precision_m: 500, accuracy_m: -1 } })?.position).toEqual({
      lat: 1, lon: 2, precision_m: 500
    });
  });
});
