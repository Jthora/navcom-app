/**
 * The departure rule, on this phone: nothing leaves near where you signed on [S3 decision memo §1.5,
 * A25, A28; owner rulings D5 = B, D6 = A].
 *
 * The moment somebody signs on is an anchor: read beside the first cells they send, it put the home on
 * its walking axis to 34 m in one night. So for anybody who shares where they are, coarse or exact,
 * nothing leaves (the sign-on, presence, a position, the public *out tonight*) until the phone is a
 * hidden H, drawn from 100 to 400 m each night, from where it started; and nothing that carries a
 * position leaves within H of it on the way back. Their own act ends the hold at once, and a Distress
 * goes first. The real position module, a stand-in GPS and one stand-in relay; the unit twin of
 * `e2e/departure-hold.spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import {
  KIND_DISTRESS,
  KIND_KEY_BUNDLE,
  KIND_SIGNAL,
  METRES_PER_DEGREE,
  newSecretKey,
  onLattice,
  openFromGroup,
  publicKeyOf,
  type Position
} from '@navcom/core';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
const HOLDER = newSecretKey();
const HOLDER_PUB = publicKeyOf(HOLDER);
const WATCH_PUB = publicKeyOf(newSecretKey());

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./config', () => ({
  loadConfig: () => ({ pubkey: WATCH_PUB, relays: ['wss://r'], holders: [HOLDER_PUB] }),
  storedWatch: () => null
}));
// The real key module, as Status starts it when a sign-on lands: its bundle is signed with this key too.

/** What peers were told, and the heartbeat that would go on telling them. */
const peersTold: Record<string, unknown>[] = [];
let heartbeat: (() => Record<string, unknown> | null) | null = null;
vi.mock('./presence.svelte', () => ({
  presence: {
    announce: async (p: Record<string, unknown>) => void peersTold.push(p),
    beat: (fn: () => Record<string, unknown> | null) => void (heartbeat = fn),
    stopBeat: () => void (heartbeat = null),
    stop: () => {}
  }
}));
/** The public *out tonight* listing, started or not. */
let listed = 0;
vi.mock('./public.svelte', () => ({ beatListed: () => void listed++, stopListed: () => {} }));

type Handlers = { onevent: (e: Event) => void; oneose?: () => void };
const published: Event[] = [];
/** Where a test says, a Distress's attempts are not taken until it lets them be. */
let distressTaken: Promise<void> | null = null;
const bus = {
  subscribeMany: (_u: string[], _f: Filter, h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  subscribeMap: (_r: unknown[], h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  publish: (urls: string[], event: Event) => {
    published.push(event);
    const held = event.kind === KIND_DISTRESS ? distressTaken : null;
    return urls.map(() => (held ? held.then(() => 'ok') : Promise.resolve('ok')));
  },
  close: () => {}
};
vi.mock('./pool', () => ({ pool: () => bus }));

const typeOf = (e: Event) => e.tags.find((t) => t[0] === 't')?.[1];
const signals = (type?: string) => published.filter((e) => e.kind === KIND_SIGNAL && (type === undefined || typeOf(e) === type));
const opened = (e: Event) => openFromGroup<Record<string, unknown>>(HOLDER, MY, e.content);
/** Everything that carries where they are, to the watch or to peers. */
function positionsOut(): Position[] {
  const toWatch = published
    .filter((e) => e.kind === KIND_SIGNAL || e.kind === KIND_DISTRESS)
    .map((e) => opened(e).position as Position | null | undefined);
  const toPeers = peersTold.map((p) => p.position as Position | undefined);
  return [...toWatch, ...toPeers].filter((p): p is Position => !!p);
}

/** The door, and a walk north from it, a few metres at a time. */
const DOOR = { lat: 40.71, lon: -74.006 };
const north = (metres: number) => ({ latitude: DOOR.lat + metres / METRES_PER_DEGREE, longitude: DOOR.lon, accuracy: 10 });

type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
let gps: ((fix: Fix) => void) | null = null;
const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
let session: typeof import('./session.svelte');
let pos: typeof import('./position.svelte');
let keys: typeof import('./pq.svelte');

/** The phone reports itself `metres` north of the door, now. */
async function at(metres: number): Promise<void> {
  gps!({ coords: north(metres), timestamp: Date.now() });
  await vi.advanceTimersByTimeAsync(20);
}
/** Walks from `from` to `to` metres north of the door, a fix every 5 m and every 4 s. */
async function walk(from: number, to: number): Promise<void> {
  const step = from < to ? 5 : -5;
  for (let m = from; step > 0 ? m <= to : m >= to; m += step) {
    gps!({ coords: north(m), timestamp: Date.now() });
    await vi.advanceTimersByTimeAsync(4_000);
  }
}

beforeEach(async () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { geolocation: { watchPosition: (ok: (f: Fix) => void) => ((gps = ok), 1), clearWatch: () => {} } }
  });
  published.length = 0;
  peersTold.length = 0;
  heartbeat = null;
  listed = 0;
  gps = null;
  distressTaken = null;
  vi.useFakeTimers();
  vi.resetModules();
  pos = await import('./position.svelte');
  pos.setPrecision('coarse');
  session = await import('./session.svelte');
  keys = await import('./pq.svelte');
});

afterEach(() => {
  session.operator.forget();
  vi.useRealTimers();
  if (had) Object.defineProperty(globalThis, 'navigator', had);
  else delete (globalThis as Record<string, unknown>).navigator;
});

describe('signed on at the door, sharing roughly', () => {
  it('sends nothing of any kind while the phone is within 100 m of where it started', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    // Status opens as the sign-on lands, and starts the key module: its bundle is held too.
    keys.pq.start();
    expect(session.operator.holding).toBe(true);
    expect(pos.position.holding).toBe(true);
    await at(0);
    await walk(0, 100);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(published).toEqual([]);
    expect(peersTold).toEqual([]);
    expect(heartbeat).toBeNull();
    expect(listed).toBe(0);
    // Their own mark is drawn all the while: the hold is about what leaves, not what they see.
    expect(pos.position.mine).not.toBeNull();
  });

  it('tells the watch and peers once the phone is past H, by 400 m and both accuracies, with the cell it is in there', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 425);
    const [signOn] = signals('on-station').map(opened);
    expect(signOn, 'no sign-on by 425 m').toBeDefined();
    const fix = signOn!.position as Position;
    expect(onLattice(fix.lat, fix.lon, 500)).toBe(true);
    expect(fix.precision_m).toBe(500);
    expect(session.operator.holding).toBe(false);
    expect(pos.position.holding).toBe(false);
    // Presence, the public listing and the watch's position all start from that moment, with the same cell.
    expect(peersTold[0]?.position).toEqual(fix);
    expect(heartbeat).not.toBeNull();
    expect(listed).toBe(1);
    expect(opened(signals('position')[0]!).position).toEqual(fix);
  });

  /*
   * The bundle is a key and nothing else, but it is signed with this key and stamped when it is made, and
   * Status made it as the sign-on landed: the press's own time, on the relays the watch reads. Caught by
   * `e2e/departure-hold.spec.ts`, which counted a `10912` within 100 m of the door.
   */
  it('publishes its key bundle only once the hold ends, after the sign-on, and never again from Status in the hold', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    keys.pq.start();
    await at(0);
    await walk(0, 90);
    keys.pq.start();
    expect(published.filter((e) => e.kind === KIND_KEY_BUNDLE)).toEqual([]);
    await walk(90, 425);
    const bundle = published.findIndex((e) => e.kind === KIND_KEY_BUNDLE);
    const signOn = published.findIndex((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'on-station');
    expect(signOn).toBeGreaterThanOrEqual(0);
    expect(bundle, 'the bundle never went once the hold ended').toBeGreaterThan(signOn);
    // Out now: Status publishes it as it always did.
    keys.pq.start();
    expect(published.filter((e) => e.kind === KIND_KEY_BUNDLE)).toHaveLength(2);
  });

  it('released somewhere between 100 and 400 m, as H is drawn', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    let released: number | null = null;
    for (let m = 0; m <= 425 && released === null; m += 5) {
      await at(m);
      if (signals('on-station').length > 0) released = m;
    }
    expect(released).not.toBeNull();
    // Past H less both fixes' 10 m accuracies.
    expect(released!).toBeGreaterThan(100 + 20);
    expect(released!).toBeLessThanOrEqual(400 + 20 + 5);
  });

  it('carries nothing that places them once they come back within 100 m, to the watch or to peers', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 600);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const before = positionsOut().length;
    expect(before).toBeGreaterThan(0);
    await walk(600, 100);
    const atBoundary = positionsOut().length;
    await walk(100, 0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(positionsOut()).toHaveLength(atBoundary);
    // A heartbeat inside the disc still says they are out, with no cell, as every reader accepts.
    const beat = heartbeat!();
    expect(beat).toMatchObject({ status: 'out' });
    expect(beat).not.toHaveProperty('position');
  });

  it('sends nothing at a stand-down near the door when nothing ever went', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await session.operator.standDown();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(published).toEqual([]);
    expect(peersTold).toEqual([]);
  });

  it('a wipe another tab ran, in the hold: the held sign-on never goes', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    (await import('./storage')).wiped('wipe');
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(published).toEqual([]);
  });

  /*
   * The tab that heard the wipe keeps its session while its Distress goes (owner ruling B3), and the
   * Distress is their act, which ends the hold. Telling the sign-on then would send tonight's sign-on
   * after the wipe and write it back into the tier the wipe destroyed, where a reload picks it up again.
   */
  it('a wipe another tab ran while a Distress goes from the hold: the held sign-on never goes, nor is kept again', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    let take!: () => void;
    distressTaken = new Promise<void>((r) => (take = r));
    void session.operator.raiseDistress('');
    await vi.advanceTimersByTimeAsync(20);
    expect(published.filter((e) => e.kind === KIND_DISTRESS)).toHaveLength(1);
    // The other tab's wipe: what it destroyed, then heard here as a browser tells another tab.
    for (const k of Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)) localStorage.removeItem(k);
    const storage = await import('./storage');
    storage.wiped('wipe');
    take();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(signals('on-station')).toEqual([]);
    expect(storage.get('wipeable', 'signon')).toBeNull();
    session.operator.standDownDistress();
  });

  it('a wipe in the hold: nothing goes, then or after', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    keys.pq.start();
    await at(0);
    session.operator.forget();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(published).toEqual([]);
  });
});

describe('the press’s own time leaves in nothing', () => {
  it('a sign-on that went later is counted from when it went, on this phone as on the watch', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    const pressed = session.operator.session!.at;
    await at(0);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await walk(0, 425);
    const went = signals('on-station')[0]!;
    const signOn = opened(went);
    expect(signOn.expected_duration).toBe(2 * 3600);
    expect(signOn).not.toHaveProperty('checked_in_at');
    expect(signOn).not.toHaveProperty('expected_until');
    const s = session.operator.session!;
    expect(s.at).toBeGreaterThan(pressed);
    expect(Math.abs(went.created_at - s.at)).toBeLessThanOrEqual(2);
    expect(s.expectedUntil - s.at).toBe(2 * 3600);
    // Peers' `until` is counted from the same moment.
    expect(peersTold[0]?.until).toBe(s.expectedUntil);
  });

  /*
   * Re-dated as the press was, on both this phone's clocks [`measured-clock.ts` `moment`; S2 S-6], so a
   * restate seals when it went as how long ago that was. Dated by the wall alone, a wall clock set back
   * since (automatic time turned on) read the sign-on as made at the moment the restate went.
   */
  it('re-dated on this phone’s own clocks, so a restate after the wall clock is set back counts from when it went', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    // Nothing placed in ten minutes, so it goes without a fix: no fix's moment falls on when it went.
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1_000);
    expect(signals('on-station')).toHaveLength(1);
    const s = session.operator.session!;
    await vi.advanceTimersByTimeAsync(300_000);
    const elapsed = Math.floor(Date.now() / 1000) - s.at;
    // Ten minutes back, by a person or the network: the wall now says the sign-on is in the future.
    vi.setSystemTime(Date.now() - 600_000);
    await session.operator.stopSharing();
    const restate = signals('on-station').find((e) => opened(e).restated === true)!;
    const ago = restate.created_at - (opened(restate).checked_in_at as number);
    expect(ago).toBeGreaterThanOrEqual(elapsed - 1);
    expect(ago).toBeLessThanOrEqual(elapsed);
  });
});

describe('their own act ends the hold at once', () => {
  it('a Distress at the door goes first, carrying the held cell, never raw; the sign-on and the key bundle follow it', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    keys.pq.start();
    await at(0);
    await at(3);
    void session.operator.raiseDistress('');
    await vi.advanceTimersByTimeAsync(1_000);
    const distress = published.findIndex((e) => e.kind === KIND_DISTRESS);
    const signOn = published.findIndex((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'on-station');
    expect(distress, 'no Distress within a second of the press').toBe(0);
    expect(signOn).toBeGreaterThan(distress);
    expect(published.findIndex((e) => e.kind === KIND_KEY_BUNDLE)).toBeGreaterThan(signOn);
    const fix = opened(published[distress]!).position as Position;
    expect(fix.precision_m).toBe(500);
    expect(onLattice(fix.lat, fix.lon, 500)).toBe(true);
    expect(fix.lat).not.toBe(north(3).latitude);
    // The cell the sign-on carries is the same: one cell for the moment.
    expect(opened(published[signOn]!).position).toEqual(fix);
    session.operator.standDownDistress();
  });

  it('a Distress past an edge carries the held cell, never the fresh snap there, nor the raw fix [A25]', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 700);
    const held = pos.position.current!;
    // 50 m into the margin past the held row's northern edge: held there, where a fresh snap is the next row.
    const past = (held.lat - DOOR.lat) * METRES_PER_DEGREE + 250 + 50;
    await at(past);
    expect(pos.position.current).toEqual(expect.objectContaining({ lat: held.lat, lon: held.lon }));
    void session.operator.raiseDistress('');
    await vi.advanceTimersByTimeAsync(1_000);
    const fix = opened(published.find((e) => e.kind === KIND_DISTRESS)!).position as Position;
    expect([fix.lat, fix.lon, fix.precision_m]).toEqual([held.lat, held.lon, 500]);
    session.operator.standDownDistress();
  });

  it('a check-in at the door carries the held cell, and the watch hears they are out', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    keys.pq.start();
    await at(0);
    await session.operator.routine();
    await vi.advanceTimersByTimeAsync(20);
    // The bundle the hold kept goes once the watch has been told they are out.
    expect(published.findIndex((e) => e.kind === KIND_KEY_BUNDLE)).toBeGreaterThan(published.indexOf(signals('on-station')[0]!));
    const [checkIn] = signals('routine').map(opened);
    expect((checkIn!.position as Position).precision_m).toBe(500);
    expect(signals('on-station')).toHaveLength(1);
    expect(session.operator.holding).toBe(false);
    // Ended by their act before the phone was ever past H: what they share goes from here.
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(signals('position').length).toBeGreaterThan(0);
  });

  it('an Assist or a Query at the door goes with the held cell as well', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    void session.operator.assist('now', '');
    await vi.advanceTimersByTimeAsync(100);
    expect((opened(signals('assist')[0]!).position as Position).precision_m).toBe(500);
    expect(signals('on-station')).toHaveLength(1);
  });

  it('even within H on the way back, an act carries its position, and the beats stay held', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 600);
    await walk(600, 0);
    const before = signals('position').length;
    await session.operator.routine();
    expect((opened(signals('routine')[0]!).position as Position).precision_m).toBe(500);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(signals('position')).toHaveLength(before);
  });
});

describe('nothing placed in ten minutes', () => {
  it('the sign-on goes without a position, and positions wait until the phone is past H', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1_000);
    const [signOn] = signals('on-station').map(opened);
    expect(signOn).toMatchObject({ share_position: false, position: null });
    expect(positionsOut()).toEqual([]);
    // The disc centres on the first fix, whenever it comes.
    await at(0);
    await walk(0, 90);
    expect(positionsOut()).toEqual([]);
    await walk(90, 425);
    expect(positionsOut().length).toBeGreaterThan(0);
  });

  it('a patrol that stays inside its disc is seen signed on, and never placed', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    for (let k = 0; k < 40; k++) await at((k % 2) * 60);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(signals('on-station')).toHaveLength(1);
    expect(positionsOut()).toEqual([]);
  });
});

describe('who the rule holds', () => {
  it('an exact sharer too, the same way (owner ruling D5 = B)', async () => {
    pos.setPrecision('exact');
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 90);
    expect(published).toEqual([]);
    await walk(90, 425);
    const fix = opened(signals('on-station')[0]!).position as Position;
    expect(fix.precision_m).toBe(0);
  });

  it('not somebody who shares no position: the sign-on goes at the press, as it always did', async () => {
    pos.setPrecision('off');
    await session.operator.signOn('Downtown', 2, 30);
    expect(session.operator.holding).toBe(false);
    expect(signals('on-station')).toHaveLength(1);
  });

  it('a refused location holds nothing: no position will come, so the sign-on goes', async () => {
    let fail: ((e: { code: number; PERMISSION_DENIED: 1 }) => void) | null = null;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { geolocation: { watchPosition: (_ok: unknown, no: typeof fail) => ((fail = no), 1), clearWatch: () => {} } }
    });
    await session.operator.signOn('Downtown', 2, 30);
    expect(signals('on-station')).toHaveLength(0);
    fail!({ code: 1, PERMISSION_DENIED: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(signals('on-station').map(opened)[0]).toMatchObject({ position: null });
  });

  it('stopping sharing in the hold sends the sign-on, sharing nothing', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await session.operator.stopSharing();
    expect(signals('on-station').map(opened)).toEqual([expect.objectContaining({ share_position: false, position: null })]);
    expect(session.operator.holding).toBe(false);
  });
});

describe('a reload', () => {
  it('in the hold starts it again from where the phone is now: the start fix was never kept', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 90);
    expect(JSON.stringify(Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [i, localStorage.getItem(localStorage.key(i)!)])))).not.toMatch(
      new RegExp(String(DOOR.lat).replace('.', '\\.') + '\\d')
    );
    vi.resetModules();
    pos = await import('./position.svelte');
    session = await import('./session.svelte');
    session.operator.resume();
    expect(session.operator.holding).toBe(true);
    await at(90);
    await walk(90, 180);
    expect(published).toEqual([]);
  });

  it('after the sign-on went holds nothing more that night', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    await at(0);
    await walk(0, 425);
    vi.resetModules();
    pos = await import('./position.svelte');
    session = await import('./session.svelte');
    const before = positionsOut().length;
    session.operator.resume();
    expect(session.operator.holding).toBe(false);
    await at(0);
    expect(positionsOut().length).toBeGreaterThan(before);
  });
});
