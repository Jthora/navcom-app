/**
 * A fix from the app, made into what the watch is sent: rounded as chosen, never finer than Android gave
 * it, and carrying its own time. Synthetic coordinates only.
 */
import { describe, expect, it } from 'vitest';
import { coarsen } from '$lib/terminal/position.svelte';
import { APPROXIMATE_GRIDS, gridFor, positionFromFix } from './fix';
import type { NativeFix } from './sharing';

const fix = (over: Partial<NativeFix> = {}): NativeFix => ({
  lat: 10.123456,
  lon: 20.654321,
  accuracy_m: 12,
  at: 1_000_000,
  kept: false,
  approximate: false,
  ...over
});

describe('rounding a background fix', () => {
  it('about 500 m by default: the same grid the page rounds every other fix to', () => {
    const made = positionFromFix(fix(), 'coarse', 1_000_100)!;
    const want = coarsen(10.123456, 20.654321, 500);
    expect(made.position).toMatchObject({ lat: want.lat, lon: want.lon, precision_m: 500 });
    expect(made.position.lat).not.toBe(10.123456);
  });

  it('exact only where the person chose exact', () => {
    const made = positionFromFix(fix(), 'exact', 1_000_100)!;
    expect(made.position).toMatchObject({ lat: 10.123456, lon: 20.654321, precision_m: 0 });
  });

  it('sends nothing when the person chose not to share where they are', () => {
    expect(positionFromFix(fix(), 'off', 1_000_100)).toBeNull();
    expect(positionFromFix(fix(), 'area', 1_000_100)).toBeNull();
  });

  it('never claims a precision Android did not give: an approximate location goes on a coarser grid', () => {
    expect(gridFor('coarse', { approximate: true, accuracy_m: 1_500 })).toBe(2_000);
    expect(gridFor('exact', { approximate: true, accuracy_m: 1_500 })).toBe(2_000);
    expect(gridFor('coarse', { approximate: true, accuracy_m: 3_000 })).toBe(5_000);
    expect(gridFor('coarse', { approximate: true, accuracy_m: 50_000 })).toBe(APPROXIMATE_GRIDS.at(-1));
    expect(positionFromFix(fix({ approximate: true, accuracy_m: 2_100 }), 'coarse', 1_000_100)!.position.precision_m).toBe(5_000);
  });

  it('a precise fix keeps the chosen grid whatever its accuracy, as the page does', () => {
    expect(gridFor('coarse', { approximate: false, accuracy_m: 900 })).toBe(500);
    expect(gridFor('exact', { approximate: false, accuracy_m: 900 })).toBe(0);
  });

  it('carries the moment the phone took it, as the signal time and as its own `at`', () => {
    const made = positionFromFix(fix({ at: 999_000, kept: true }), 'coarse', 1_000_100)!;
    expect(made.createdAt).toBe(999_000);
    expect(made.position.at).toBe(999_000);
  });

  it('never a time in the future, if the phone clock and the fix disagree', () => {
    const made = positionFromFix(fix({ at: 2_000_000 }), 'coarse', 1_000_100)!;
    expect(made.createdAt).toBe(1_000_100);
  });

  it('refuses a fix that is not on the Earth', () => {
    expect(positionFromFix(fix({ lat: 91 }), 'coarse', 1)).toBeNull();
    expect(positionFromFix(fix({ lon: Number.NaN }), 'coarse', 1)).toBeNull();
  });
});
