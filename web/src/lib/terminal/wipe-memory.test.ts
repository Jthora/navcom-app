/**
 * What the map draws, after a panic wipe or a burn in this tab or another [invariant 5].
 *
 * The wipe screen cleared storage and stopped what it could name, and went back to Status without a
 * reload: the tab that wiped went on holding peers' callsigns and where they were, and a second tab
 * went on drawing its whole board (map audit F4, 2026-12-22). These fill every source the map draws
 * from, then wipe, as this tab runs it and as another tab hears it, with nothing else: no `forget` the
 * wipe screen calls by name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { finalizeEvent } from 'nostr-tools/pure';
import { buildDistress, buildPresence, buildSignal, newSecretKey, publicKeyOf } from '@navcom/core';

/** This phone: holding the watch, and paired with Raven. */
const ME = newSecretKey();
const MY = publicKeyOf(ME);
const raven = newSecretKey();
const ravenPub = publicKeyOf(raven);
const wren = newSecretKey();
const wrenPub = publicKeyOf(wren);
const kite = newSecretKey();
const to = { pubkey: MY, holders: [MY] };

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Watch' }) }));
vi.mock('./config', () => ({ loadConfig: () => ({ watchtower: MY, relays: ['wss://r'] }) }));
vi.mock('./watch-key', () => ({ watchKey: () => ME, watchPubkey: () => MY }));
vi.mock('./relays', () => ({ relays: () => ['wss://r'], watchRelays: () => ['wss://r'] }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {}, pq: { known: {} } }));
vi.mock('./peers', () => ({
  peers: () => [{ pubkey: ravenPub, callsign: 'Raven', since: 0 }],
  peerPubkeys: () => [ravenPub],
  buddies: () => []
}));

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
const subs: { filters: Filter[]; h: Handlers; open: boolean }[] = [];
const matches = (f: Filter, e: Event) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (!f['#p'] || e.tags.some((t) => t[0] === 'p' && f['#p']!.includes(t[1]!)));
function subscribe(filters: Filter[], h: Handlers) {
  const sub = { filters, h, open: true };
  subs.push(sub);
  // Answered at once with nothing kept, so what arrives after is heard live.
  queueMicrotask(() => sub.open && h.oneose?.());
  return { close: () => void (sub.open = false) };
}
vi.mock('./pool', () => ({
  pool: () => ({
    subscribeMany: (_u: string[], filter: Filter, h: Handlers) => subscribe([filter], h),
    subscribeMap: (requests: { url: string; filter: Filter }[], h: Handlers) => subscribe(requests.map((r) => r.filter), h),
    publish: (urls: string[]) => urls.map(() => Promise.resolve('ok'))
  })
}));
const deliver = (e: Event) => {
  for (const s of [...subs]) if (s.open && s.filters.some((f) => matches(f, e))) s.h.onevent(e);
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** The phone's GPS: a watch that calls back when told to. */
type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
let give: ((fix: Fix) => void) | null = null;
const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

const there = { lat: 40.7128, lon: -74.006, precision_m: 0 };
const NOW = () => Math.floor(Date.now() / 1000);

let storage: typeof import('./storage');
let board: typeof import('./board.svelte').board;
let presence: typeof import('./presence.svelte').presence;
let position: typeof import('./position.svelte').position;
let passedOn: typeof import('./passed-on.svelte').passedOn;
let blips: typeof import('$lib/map/blips');

beforeEach(async () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
  (globalThis as Record<string, unknown>).sessionStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    length: 0,
    key: () => null
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { geolocation: { watchPosition: (ok: (fix: Fix) => void) => ((give = ok), 1), clearWatch: () => {} } }
  });
  subs.length = 0;
  vi.resetModules();
  storage = await import('./storage');
  ({ board } = await import('./board.svelte'));
  ({ presence } = await import('./presence.svelte'));
  ({ position } = await import('./position.svelte'));
  ({ passedOn } = await import('./passed-on.svelte'));
  blips = await import('$lib/map/blips');
});

afterEach(() => {
  board.forget();
  presence.forget();
  position.stop();
  if (had) Object.defineProperty(globalThis, 'navigator', had);
  else delete (globalThis as Record<string, unknown>).navigator;
});

/** Everything the map draws from, filled the way a night fills it. */
async function aNight(): Promise<void> {
  // Your own fix.
  (await import('./position.svelte')).setPrecision('exact');
  position.start();
  give!({ coords: { latitude: there.lat, longitude: there.lon, accuracy: 10 }, timestamp: Date.now() });
  // A peer's heartbeat, with where they are.
  presence.start();
  // The watch's board: somebody out and moving, so a trail, and somebody's Distress with where they are.
  board.start();
  await settle();
  const at = NOW();
  deliver(buildPresence(raven, [MY], { callsign: 'Raven', status: 'out', area: 'north side', until: at + 3600, position: { ...there, at } }, at)[0]!);
  deliver(
    finalizeEvent(
      buildSignal(wren, to, 'on-station', {
        callsign: 'Wren', area: 'Downtown', expected_duration: 7200, routine_interval: 1800, share_position: true, position: { ...there, at: at - 60 }
      }, at - 60),
      wren
    )
  );
  deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: { lat: there.lat + 0.001, lon: there.lon, precision_m: 0, at } }, at), wren));
  deliver(finalizeEvent(buildDistress(kite, to, { position: { ...there, at }, area: 'Midtown', callsign: 'Kite' }, at), kite));
  passedOn.heard('Kite asked for a hand at the corner', 'Watch', at);
}

/** Every blip the map would draw, on the watch and off it: the screen's own two derivations. */
function drawn(now = NOW()) {
  const watching = blips
    .watchBlips(board.entriesAt(now), [...board.distress, ...board.waiting])
    .map((b) => ({ ...b, trail: board.trailOf(b.id, now) }));
  const out = blips.operatorBlips(position.current, now, presence.lastHeard, (p) => presence.stateOf(p as never, now), null);
  return { watching, out };
}

describe('after a wipe or a burn, the map has nobody to draw (map audit F4)', () => {
  it('draws somebody before, so the test can tell', async () => {
    await aNight();
    const { watching, out } = drawn();
    expect(watching.map((b) => b.label).sort()).toEqual(['Kite', 'Wren']);
    expect(watching.find((b) => b.label === 'Wren')!.trail.length).toBeGreaterThan(0);
    expect(out.map((b) => b.kind).sort()).toEqual(['operator', 'self']);
    expect(out.find((b) => b.kind === 'operator')!.label).toBe('Raven');
    expect(passedOn.text).not.toBeNull();
  });

  const ways: [string, () => void][] = [
    ['a panic wipe in this tab', () => storage.panicWipe()],
    ['a burn in this tab', () => storage.burn()],
    ['a panic wipe in another tab', () => storage.wiped('wipe')],
    ['a burn in another tab', () => storage.wiped('burn')]
  ];

  it.each(ways)('%s leaves no blip, no trail and nobody heard', async (_how, wipe) => {
    await aNight();
    wipe();
    const now = NOW();
    expect(drawn(now)).toEqual({ watching: [], out: [] });
    expect(board.entriesAt(now)).toEqual([]);
    expect(board.distress).toEqual([]);
    expect(board.waiting).toEqual([]);
    expect(board.trailOf(wrenPub, now)).toEqual([]);
    expect(presence.lastHeard).toEqual([]);
    expect(presence.out).toEqual([]);
    expect(position.current).toBeNull();
    expect(passedOn.text).toBeNull();
  });

  it.each(ways)('%s stops listening for peers, so nothing heard before refills it', async (_how, wipe) => {
    await aNight();
    wipe();
    expect(presence.connected).toBe(false);
    const at = NOW();
    deliver(buildPresence(raven, [MY], { callsign: 'Raven', status: 'out', area: 'north side', until: at + 3600, position: { ...there, at } }, at)[0]!);
    expect(presence.lastHeard).toEqual([]);
  });
});
