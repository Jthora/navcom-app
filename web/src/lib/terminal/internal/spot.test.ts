/**
 * Spot reports: built only from the list, a position only when asked for and rounded, kept with no
 * signal and sent later, and read on the watch only when internal. Synthetic data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Position, SpotPayload } from '@navcom/core';

let fix: Position | null = null;
let signal = false;
const sentSpots: SpotPayload[] = [];
vi.mock('../session.svelte', () => ({
  operator: {
    sendSpot: async (s: SpotPayload) => {
      if (!signal) return false;
      sentSpots.push(s);
      return true;
    }
  }
}));
vi.mock('../position.svelte', async () => {
  const core = await vi.importActual<typeof import('@navcom/core')>('@navcom/core');
  // The phone's raw fix, rounded to about 500 m by core's one path, as the real module's `spot()` does.
  return { position: { spot: () => (fix ? core.forSend(new core.RawFix(fix.lat, fix.lon, null, null, 0), 'coarse') : null) } };
});

function installStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    get length() { return store.size; },
    key: (i: number) => [...store.keys()][i] ?? null
  };
}

let spot: typeof import('./spot');
beforeEach(async () => {
  vi.resetModules();
  installStorage();
  sentSpots.length = 0;
  signal = false;
  fix = { lat: 10.123456, lon: 20.654321, precision_m: 0 };
  spot = await import('./spot');
});
afterEach(() => {
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe('a spot report from a member', () => {
  it('carries a position only when asked for, rounded to about 500 m', () => {
    expect(spot.spotOf(['road closed'], '', false).position).toBeUndefined();
    const s = spot.spotOf(['road closed'], ' drift ', true, 5);
    expect(s).toMatchObject({ visibility: 'internal', tags: ['road closed'], text: 'drift', seen_at: 5 });
    expect(s.position?.precision_m).toBe(500);
    expect(s.position?.lat).not.toBe(10.123456);
  });

  it('is kept with no signal, and sent later, oldest first', async () => {
    expect(await spot.sendSpot(spot.spotOf(['long queue'], '', false, 1))).toBe('kept');
    expect(await spot.sendSpot(spot.spotOf(['road open'], '', false, 2))).toBe('kept');
    expect(spot.spotsWaiting()).toBe(2);
    signal = true;
    expect(await spot.flushSpots()).toBe(2);
    expect(sentSpots.map((s) => s.seen_at)).toEqual([1, 2]);
    expect(spot.spotsWaiting()).toBe(0);
  });

  it('is gone with a panic wipe', async () => {
    await spot.sendSpot(spot.spotOf(['flooding'], '', false));
    (await import('../storage')).panicWipe();
    expect(spot.spotsWaiting()).toBe(0);
  });
});
