/**
 * Where you are, on this phone and as it may leave it.
 *
 * The rounding itself is core's `forSend` [packages/core/test]; this is the plumbing around it, and the
 * line between the raw fix your own screen reads and the rounded one every payload takes (LF6).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snap } from '@navcom/core';
import { precision, setPrecision } from './position.svelte';

function installLocalStorage() {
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

/** St. Louis, Anchorage, Singapore — a spread of latitudes. The rounding's own tests are core's [position-lattice.test.ts]. */
const PLACES = [
  { name: 'St. Louis', lat: 38.627, lon: -90.199 },
  { name: 'Anchorage', lat: 61.217, lon: -149.863 },
  { name: 'Singapore', lat: 1.352, lon: 103.82 }
];

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6_371_000;
};

beforeEach(installLocalStorage);

describe('the setting', () => {
  it('is off until somebody chooses otherwise', () => {
    expect(precision()).toBe('off');
  });

  it('remembers what was chosen', () => {
    setPrecision('coarse');
    expect(precision()).toBe('coarse');
  });

  it('has no public option, and there is nowhere to put one', () => {
    // Not "do not set it to public" -- the type has no such member. A leak that cannot be
    // expressed does not need policing.
    const allowed = ['off', 'area', 'coarse', 'exact'];
    expect(allowed).not.toContain('public');
    expect(allowed).not.toContain('network');
  });
});

/*
 * A location the phone gives only roughly (the field bench, 2026-12): Android hands a page a fix a
 * kilometre or more wide where the person allowed only an approximate location, and a browser on a
 * cell's location does the same. It was put on the 500 m grid and labelled about 500 m, or exact.
 */
describe('a fix the phone gives only roughly', () => {
  type Success = (fix: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void;
  let give: Success | null = null;
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  beforeEach(() => {
    give = null;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { geolocation: { watchPosition: (ok: Success) => ((give = ok), 1), clearWatch: () => {} } }
    });
  });
  afterEach(() => {
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as Record<string, unknown>).navigator;
  });

  async function fixAt(choice: 'coarse' | 'exact', accuracy: number) {
    const { position } = await import('./position.svelte');
    setPrecision(choice);
    position.start();
    give!({ coords: { latitude: 38.627, longitude: -90.199, accuracy }, timestamp: Date.now() });
    const fix = position.current;
    position.stop();
    return fix;
  }

  it('goes with its real precision, rounded up, never as about 500 m', async () => {
    expect((await fixAt('coarse', 1_800))?.precision_m).toBe(2_000);
    expect((await fixAt('coarse', 4_200))?.precision_m).toBe(5_000);
    expect((await fixAt('coarse', 25_000))?.precision_m).toBe(30_000);
  });

  it('is never called exact', async () => {
    expect((await fixAt('exact', 1_800))?.precision_m).toBe(2_000);
  });

  it('lands on that coarser grid, so the point says no more than the number', async () => {
    const fix = (await fixAt('coarse', 1_800))!;
    expect(metres(fix, PLACES[0]!)).toBeLessThan(2_000);
    expect(fix).toEqual({ ...snap(38.627, -90.199, 2_000), precision_m: 2_000, at: fix.at });
  });

  it('a fix as good as the choice or better goes as chosen', async () => {
    expect((await fixAt('coarse', 30))?.precision_m).toBe(500);
    expect((await fixAt('coarse', 500))?.precision_m).toBe(500);
    expect((await fixAt('exact', 12))?.precision_m).toBe(0);
  });
});

/*
 * `unavailable` was cleared only by a fresh start, so a phone that walked out of a building with its
 * fix back still said it had none; and a refusal from one patrol outlived its stand-down (map audit LC3).
 */
describe('what the phone said about its fix', () => {
  type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
  type Fail = { code: number; PERMISSION_DENIED: 1; POSITION_UNAVAILABLE: 2; TIMEOUT: 3 };
  let give: ((fix: Fix) => void) | null = null;
  let fail: ((e: Fail) => void) | null = null;
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const error = (code: number): Fail => ({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  beforeEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        geolocation: {
          watchPosition: (ok: (fix: Fix) => void, no: (e: Fail) => void) => ((give = ok), (fail = no), 1),
          clearWatch: () => {}
        }
      }
    });
  });
  afterEach(() => {
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as Record<string, unknown>).navigator;
  });
  const fix = (t: number): Fix => ({ coords: { latitude: 38.627, longitude: -90.199, accuracy: 20 }, timestamp: t });

  it('is cleared by the next good fix, after none came', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('exact');
    position.start();
    fail!(error(3));
    expect(position.unavailable).toBe(true);
    expect(position.live).toBe(false);
    give!(fix(Date.now()));
    expect(position.unavailable).toBe(false);
    expect(position.live).toBe(true);
    position.stop();
  });

  it('keeps the time the last fix was taken, which the map dates you by', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('exact');
    position.start();
    const taken = Date.now() - 20_000;
    give!(fix(taken));
    fail!(error(2));
    expect(position.current?.at).toBe(Math.floor(taken / 1000));
    expect(position.unavailable).toBe(true);
    position.stop();
  });

  /*
   * A fix's `timestamp` may be the satellites' clock, not this phone's (S2 S-2). On a phone whose own
   * clock is minutes off, read against it, every fix was minutes old -- or from the future, and current
   * for ever. The browser hands back nothing older than it was asked for, so past that the difference is
   * the two clocks disagreeing: the fix is dated on this phone's clock, no older than that, and never
   * after it came.
   */
  it('is dated on this phone’s own clock, never older than it asked for, and never after it came', async () => {
    const { position, FOLLOW_MAX_AGE_MS } = await import('./position.svelte');
    setPrecision('exact');
    position.start();
    const before = Math.floor(Date.now() / 1000);
    // Ten minutes behind this phone: a phone ten minutes fast, its fix timed by the satellites.
    give!(fix(Date.now() - 600_000));
    expect(before - position.current!.at!).toBeGreaterThanOrEqual(FOLLOW_MAX_AGE_MS / 1000 - 1);
    expect(before - position.current!.at!).toBeLessThanOrEqual(FOLLOW_MAX_AGE_MS / 1000);
    // Ten minutes ahead: a phone ten minutes slow.
    give!(fix(Date.now() + 600_000));
    expect(position.current!.at).toBeGreaterThanOrEqual(before);
    expect(position.current!.at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    position.stop();
  });

  it('is forgotten with the patrol: a refusal does not outlive a stand-down', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('exact');
    position.start();
    fail!(error(1));
    expect(position.denied).toBe(true);
    position.stop();
    expect(position.denied).toBe(false);
    expect(position.unavailable).toBe(false);
  });
});

/*
 * Raw stays local; only what forSend made may leave [S3 decision memo §2.1; map audit LF6]. Your own mark
 * was drawn from the rounded fix, up to 495 m from where you stood, and the arrow pointed from there.
 */
describe('raw and sent', () => {
  type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
  let give: ((fix: Fix) => void) | null = null;
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  beforeEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { geolocation: { watchPosition: (ok: (fix: Fix) => void) => ((give = ok), 1), clearWatch: () => {} } }
    });
  });
  afterEach(() => {
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as Record<string, unknown>).navigator;
  });

  it('draws your own mark where the phone put you, and sends the rounded one', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('coarse');
    position.start();
    // Taken 20 s before the phone handed it over: inside the watch's `maximumAge`, so dated by it (S2 S-2).
    const taken = Date.now() - 20_000;
    give!({ coords: { latitude: 38.62712, longitude: -90.19934, accuracy: 20 }, timestamp: taken });
    // Your own ring is the phone's error, unrounded; what is sent carries the base grid's value.
    expect(position.mine).toEqual({ lat: 38.62712, lon: -90.19934, precision_m: 0, accuracy_m: 20, at: Math.floor(taken / 1000) });
    expect(position.current?.accuracy_m).toBe(100);
    expect(position.current).toMatchObject({ ...snap(38.62712, -90.19934, 500), precision_m: 500, at: Math.floor(taken / 1000) });
    expect(position.raw?.lat()).toBe(38.62712);
    expect(position.rounding).toBe(500);
    position.stop();
    expect(position.raw).toBeNull();
    expect(position.mine).toBeNull();
  });

  it('gives every builder in a moment the one rounded object, until the next fix', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('coarse');
    position.start();
    give!({ coords: { latitude: 38.62712, longitude: -90.19934, accuracy: 20 }, timestamp: Date.now() });
    const first = position.current;
    expect(position.current).toBe(first);
    give!({ coords: { latitude: 38.62713, longitude: -90.19934, accuracy: 20 }, timestamp: Date.now() });
    expect(position.current).not.toBe(first);
    position.stop();
  });

  it('never writes the raw fix anywhere: storage holds no coordinate finer than the grid', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('coarse');
    position.start();
    give!({ coords: { latitude: 38.62712, longitude: -90.19934, accuracy: 20 }, timestamp: Date.now() });
    const kept = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join(' ');
    expect(kept).not.toMatch(/38\.6271|90\.1993/);
    expect(() => JSON.stringify(position.raw)).toThrow();
    position.stop();
  });

  it('rounds a fix read some other way by the same path, and only where they share', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('off');
    expect(position.offer({ lat: 38.62712, lon: -90.19934 })).toBeNull();
    setPrecision('coarse');
    // A fix read with no accuracy is the worst on the base grid's two values, never the best.
    expect(position.offer({ lat: 38.62712, lon: -90.19934, at: 5 })).toEqual({ ...snap(38.62712, -90.19934, 500), precision_m: 500, at: 5, accuracy_m: 500 });
    // Not followed on this page, so nothing here was changed by it.
    expect(position.raw).toBeNull();
  });

  it('gives a spot report no finer than about 500 m, even to an exact sharer', async () => {
    const { position } = await import('./position.svelte');
    setPrecision('exact');
    position.start();
    give!({ coords: { latitude: 38.62712, longitude: -90.19934, accuracy: 8 }, timestamp: Date.now() });
    expect(position.current?.precision_m).toBe(0);
    expect(position.spot()).toMatchObject({ ...snap(38.62712, -90.19934, 500), precision_m: 500 });
    position.stop();
  });
});
