/**
 * Every coarse position that leaves is a lattice point, by construction [S3 decision memo §2.1, A2].
 *
 * The guard lives inside `forSend`, the only maker of a `SentFix`, so no builder needs a second check.
 * It is scoped to operator positions: `buildSignal` and `sendSignal` carry the CLI's precision 1000 and
 * a dropped point's spot report as they always did, and a reader accepts any point on the Earth.
 */
import { describe, expect, it } from 'vitest';
import {
  ROUGH_GRIDS,
  RawFix,
  buildSignal,
  forSend,
  gridFor,
  isSendablePosition,
  isValidPosition,
  metresBetween,
  newSecretKey,
  onLattice,
  publicKeyOf,
  snap,
  watchtowerAt
} from '../src/index.js';

/** A seeded generator, so a failure names a case that can be run again. */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('forSend', () => {
  it('puts every coarse output on its lattice, over 100,000 points on the whole Earth', () => {
    const r = mulberry32(7);
    let made = 0;
    for (let k = 0; k < 100_000; k++) {
      const lat = (r() * 2 - 1) * 85;
      const lon = (r() * 2 - 1) * 180;
      const accuracy = r() < 0.9 ? r() * 400 : r() * 30_000;
      const out = forSend(new RawFix(lat, lon, accuracy, null, 0), r() < 0.5 ? 'coarse' : 'exact');
      expect(out, `${lat},${lon}`).not.toBeNull();
      expect(onLattice(out!.lat, out!.lon, out!.precision_m), `${lat},${lon}`).toBe(true);
      expect(isValidPosition(out)).toBe(true);
      made++;
    }
    expect(made).toBe(100_000);
  });

  it('leaves an exact fix where the phone put it, at precision 0', () => {
    const out = forSend(new RawFix(38.627, -90.199, 12, null, 5), 'exact')!;
    expect([out.lat, out.lon, out.precision_m, out.at]).toEqual([38.627, -90.199, 0, 5]);
  });

  it('is dated by the fix, never by when it was rounded', () => {
    expect(forSend(new RawFix(38.627, -90.199, 12, null, 1_000), 'coarse')!.at).toBe(1_000);
  });

  it('wraps at the antimeridian: nothing past 180, and no seam cell wider than a step', () => {
    for (let lat = -85; lat <= 85; lat += 0.37) {
      for (const lon of [179.9999, -179.9999, 180, -180, 179.996, -179.996]) {
        const out = forSend(new RawFix(lat, lon, 10, null, 0), 'coarse')!;
        expect(Math.abs(out.lon)).toBeLessThanOrEqual(180);
        expect(metresBetween(out, { lat, lon }), `${lat},${lon}`).toBeLessThanOrEqual(Math.SQRT2 * 250 + 1e-6);
      }
    }
  });

  it('refuses the base grid past 85°, where its bound in true metres does not hold', () => {
    expect(forSend(new RawFix(85.01, 10, 10, null, 0), 'coarse')).toBeNull();
    expect(forSend(new RawFix(-89.9, 10, 10, null, 0), 'coarse')).toBeNull();
    expect(forSend(new RawFix(84.99, 10, 10, null, 0), 'coarse')).not.toBeNull();
    // Exact is not rounded, so it has no bound to keep.
    expect(forSend(new RawFix(89.9, 10, 10, null, 0), 'exact')).not.toBeNull();
  });
});

describe('the lattice guard', () => {
  it("refuses 07's off-lattice example, which therefore can never become a SentFix", () => {
    expect(isSendablePosition({ lat: 40.7302, lon: -73.9921, precision_m: 500 })).toBe(false);
  });

  it('accepts the lattice point of the same place', () => {
    const cell = snap(40.7302, -73.9921, 500);
    expect(isSendablePosition({ ...cell, precision_m: 500 })).toBe(true);
  });

  it('is not in the reader: a reader still takes any point on the Earth, from any writer', () => {
    expect(isValidPosition({ lat: 40.7302, lon: -73.9921, precision_m: 500 })).toBe(true);
    // The watchtower CLI's default, and an older fleet's rough grid.
    expect(isValidPosition({ lat: 40.73, lon: -73.99, precision_m: 1000 })).toBe(true);
  });

  it('is not in buildSignal: the CLI and a dropped point go as they always did', () => {
    const me = newSecretKey();
    const to = watchtowerAt(publicKeyOf(newSecretKey()), []);
    expect(() => buildSignal(me, to, 'on-station', {
      area: 'Downtown', expected_duration: 3600, routine_interval: null, share_position: true,
      position: { lat: 40.7302, lon: -73.9921, precision_m: 1000 }
    }, 1_766_000_000)).not.toThrow();
    expect(() => buildSignal(me, to, 'spot', {
      visibility: 'internal' as const, tags: ['road closed' as const], position: { lat: 40.7302, lon: -73.9921, precision_m: 500 }, seen_at: 1
    }, 1_766_000_000)).not.toThrow();
  });
});

describe('the grid a fix goes on', () => {
  it('is the one chosen, for a fix as good as it or better', () => {
    expect(gridFor('coarse', 30)).toBe(500);
    expect(gridFor('coarse', 500)).toBe(500);
    expect(gridFor('exact', 12)).toBe(0);
    expect(gridFor('coarse', null)).toBe(500);
  });

  it('is the smallest rough grid that covers a fix the phone gave only roughly, never exact', () => {
    expect(gridFor('coarse', 1_800)).toBe(ROUGH_GRIDS[0]);
    expect(gridFor('exact', 1_800)).toBe(ROUGH_GRIDS[0]);
    expect(gridFor('coarse', 4_200)).toBe(ROUGH_GRIDS[1]);
    expect(gridFor('coarse', 25_000)).toBe(30_000);
  });
});
