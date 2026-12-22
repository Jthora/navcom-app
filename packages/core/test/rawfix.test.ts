/**
 * A raw fix stays on the phone [S3 decision memo §2.1, A7; map audit LF6].
 *
 * Its coordinates are private fields read through methods, so it cannot be written down, cloned into
 * storage or posted to another context with them in it, and it has no `lat` a payload could take.
 */
import { describe, expect, it } from 'vitest';
import { RawFix, forSend } from '../src/index.js';

const fix = () => new RawFix(40.7302, -73.9921, 12, 1.2, 1_766_000_000);

describe('a raw fix', () => {
  it('reads back what the phone gave', () => {
    const r = fix();
    expect([r.lat(), r.lon(), r.accuracy(), r.speed(), r.at()]).toEqual([40.7302, -73.9921, 12, 1.2, 1_766_000_000]);
  });

  it('cannot be written down: JSON.stringify throws, alone or inside anything', () => {
    expect(() => JSON.stringify(fix())).toThrow(/stays on this phone/);
    expect(() => JSON.stringify({ position: fix() })).toThrow();
    expect(() => JSON.stringify([fix()])).toThrow();
  });

  it('carries no coordinate through structuredClone, which IndexedDB and postMessage use', () => {
    const cloned = structuredClone(fix()) as unknown as Record<string, unknown>;
    expect(JSON.stringify(cloned)).toBe('{}');
    expect(String(Object.values(cloned))).not.toMatch(/40\.73|73\.99/);
  });

  it('has no property a payload could read a coordinate from', () => {
    const r = fix() as unknown as Record<string, unknown>;
    expect(r.lat).toBeTypeOf('function');
    expect(Object.keys(r)).toEqual([]);
    expect(String(r)).not.toMatch(/40\.73/);
  });

  it('takes missing, zero or broken accuracy as unknown, never as 0', () => {
    for (const a of [undefined, null, 0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(new RawFix(1, 2, a as number, null, 0).accuracy()).toBeNull();
    }
  });

  it('is never a point off the Earth', () => {
    expect(() => new RawFix(91, 0, 5, null, 0)).toThrow();
    expect(() => new RawFix(0, 181, 5, null, 0)).toThrow();
    expect(RawFix.from({ coords: { latitude: Number.NaN, longitude: 0 } })).toBeNull();
  });

  it('is dated by when the phone took it, in seconds, or by now where it says nothing', () => {
    expect(RawFix.from({ coords: { latitude: 1, longitude: 2 }, timestamp: 1_766_000_000_900 })!.at()).toBe(1_766_000_000);
    expect(RawFix.from({ coords: { latitude: 1, longitude: 2 } }, 42)!.at()).toBe(42);
  });
});

describe('what may leave', () => {
  it('is made from it only by forSend, as a plain position with no raw fix inside', () => {
    const sent = forSend(fix(), 'coarse')!;
    expect(() => JSON.stringify(sent)).not.toThrow();
    for (const k of Object.keys(sent)) expect(['lat', 'lon', 'precision_m', 'at', 'accuracy_m']).toContain(k);
    expect(sent.precision_m).toBe(500);
  });
});
