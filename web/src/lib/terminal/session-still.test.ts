/**
 * A phone standing still, telling a watch held on phones where it is (map audit I3-10, 2026-12-22).
 *
 * A watch is called back only on a significant change of position, so a phone that stops moving may
 * stop being called back. Its last fix then grows old while the person sits on a bench being fine, and
 * now that a fix goes dated by when it was taken, re-sending that one every four minutes drew them as
 * not heard for most of the time. The real position module here, over a stand-in GPS that answers the
 * watch once and then only when asked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { KIND_SIGNAL, newSecretKey, openFromGroup, publicKeyOf, type Position } from '@navcom/core';
import { BLIP_STALE_SECONDS } from '$lib/map/blips';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
const HOLDER = newSecretKey();
const HOLDER_PUB = publicKeyOf(HOLDER);
const WATCH_PUB = publicKeyOf(newSecretKey());

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./config', () => {
  const config = { pubkey: WATCH_PUB, relays: ['wss://r'], holders: [HOLDER_PUB] };
  return { loadConfig: () => config, storedWatch: () => config };
});
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
const published: Event[] = [];
const bus = {
  subscribeMany: (_u: string[], _f: Filter, h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  subscribeMap: (_r: unknown[], h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  publish: (urls: string[], event: Event) => {
    published.push(event);
    return urls.map(() => Promise.resolve('ok'));
  },
  close: () => {}
};
vi.mock('./pool', () => ({ pool: () => bus }));

/** Each fix this phone sent the watch, as the holder opens it, with when the message was signed. */
const fixesSent = () =>
  published
    .filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === 'position'))
    .map((e) => ({ sentAt: e.created_at, fix: openFromGroup<{ position: Position }>(HOLDER, MY, e.content).position }));

/**
 * The phone's GPS. The watch is called back once, and never again while the phone stands still; a fix
 * asked for once answers as told: in two seconds with a fix taken then, with an error at its timeout,
 * or never at all.
 */
type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
type Fail = { code: number; PERMISSION_DENIED: 1; POSITION_UNAVAILABLE: 2; TIMEOUT: 3 };
type Options = { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number };
let watchCallback: ((fix: Fix) => void) | null = null;
let asked: Options[] = [];
let answers: 'fresh' | 'fails' | 'never' | 'satellite' = 'fresh';
const HERE = { latitude: 40.7128, longitude: -74.006, accuracy: 8 };
const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

let session: typeof import('./session.svelte');
let pos: typeof import('./position.svelte');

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
  watchCallback = null;
  asked = [];
  answers = 'fresh';
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      geolocation: {
        watchPosition: (ok: (fix: Fix) => void) => ((watchCallback = ok), 1),
        clearWatch: () => {},
        getCurrentPosition: (ok: (fix: Fix) => void, no: (e: Fail) => void, options: Options) => {
          asked.push(options);
          if (answers === 'fresh') setTimeout(() => ok({ coords: HERE, timestamp: Date.now() }), 2_000);
          // Taken now, but timed by the satellites on a phone whose own clock runs ten minutes fast.
          else if (answers === 'satellite') setTimeout(() => ok({ coords: HERE, timestamp: Date.now() - 600_000 }), 2_000);
          else if (answers === 'fails') {
            setTimeout(() => no({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }), options.timeout ?? 0);
          }
        }
      }
    }
  });
  published.length = 0;
  vi.useFakeTimers();
  vi.resetModules();
  pos = await import('./position.svelte');
  pos.setPrecision('exact');
  session = await import('./session.svelte');
});

afterEach(() => {
  session.operator.forget();
  vi.useRealTimers();
  if (had) Object.defineProperty(globalThis, 'navigator', had);
  else delete (globalThis as Record<string, unknown>).navigator;
});

/**
 * Where they signed on, a kilometre and more north of where they stand still: past any H the departure
 * rule draws, so the fix at HERE is the one that ends the hold [S3 decision memo §1.5].
 */
const DOOR = { latitude: 40.7228, longitude: -74.006, accuracy: 8 };

/** Signs on, walks out of the departure rule's disc, and lets the first fix go to the watch: the phone then stands still. */
async function outAndStill(): Promise<number> {
  await session.operator.signOn('Downtown', 2, 30);
  watchCallback!({ coords: DOOR, timestamp: Date.now() });
  await vi.advanceTimersByTimeAsync(10);
  expect(fixesSent()).toHaveLength(0);
  const taken = Date.now();
  watchCallback!({ coords: HERE, timestamp: taken });
  await vi.advanceTimersByTimeAsync(10);
  expect(fixesSent()).toHaveLength(1);
  return Math.floor(taken / 1000);
}

describe('a phone standing still, on its four-minute beat', () => {
  it('sends a fix taken now, never older than the time it waits for one', async () => {
    await outAndStill();
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    const sent = fixesSent();
    expect(sent.length).toBeGreaterThanOrEqual(7);
    for (const { sentAt, fix } of sent.slice(1)) {
      expect(sentAt - fix.at!).toBeGreaterThanOrEqual(0);
      expect(sentAt - fix.at!).toBeLessThanOrEqual(pos.REFIX_TIMEOUT_MS / 1000);
    }
  });

  it('is never drawn as not heard over thirty minutes of sitting still', async () => {
    await outAndStill();
    const end = Math.floor(Date.now() / 1000) + 30 * 60;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    const sent = fixesSent();
    // How old the watch's newest fix of them is just before each next one lands, and at the end.
    const oldest = sent.map(({ fix }, i) => (sent[i + 1]?.sentAt ?? end) - fix.at!);
    expect(Math.max(...oldest)).toBeLessThan(BLIP_STALE_SECONDS);
  });

  it('asks with the accuracy the sharing uses, a small cache and about ten seconds', async () => {
    await outAndStill();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(asked.length).toBeGreaterThan(0);
    for (const options of asked) {
      expect(options).toEqual({ enableHighAccuracy: true, maximumAge: pos.REFIX_MAX_AGE_MS, timeout: pos.REFIX_TIMEOUT_MS });
    }
    expect(pos.REFIX_TIMEOUT_MS).toBe(10_000);
    expect(pos.REFIX_MAX_AGE_MS).toBeLessThanOrEqual(pos.REFIX_TIMEOUT_MS);
  });

  it('asks nothing while the watch still calls back', async () => {
    await outAndStill();
    // A phone that keeps being called back with fixes taken now has one to send.
    const ticking = setInterval(() => watchCallback!({ coords: HERE, timestamp: Date.now() }), 5_000);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    clearInterval(ticking);
    expect(asked).toEqual([]);
    expect(fixesSent().length).toBeGreaterThan(1);
  });
});

/*
 * Whether a fix asked for once is older than the one the watch gave meanwhile is read on this phone's
 * own clock for both (S2 S-2): read by its own timestamp against the other's date, a fix timed by the
 * satellites on a phone whose clock runs fast was always older, and the still beat sent the old one.
 */
describe('a fix asked for once, timed by another clock than this phone’s', () => {
  it('is taken as the fix it is, dated on this phone’s clock, not refused as older', async () => {
    const taken = await outAndStill();
    answers = 'satellite';
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const sent = fixesSent();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.fix.at).toBeGreaterThan(taken + 200);
    expect(sent[1]!.sentAt - sent[1]!.fix.at!).toBeLessThanOrEqual(pos.REFIX_TIMEOUT_MS / 1000);
  });
});

describe('when no fresh fix comes', () => {
  it('sends the fix it had, with the time that fix was taken, when asking fails', async () => {
    const taken = await outAndStill();
    answers = 'fails';
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const sent = fixesSent();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.fix.at).toBe(taken);
    expect(sent[1]!.sentAt - taken).toBeGreaterThanOrEqual(240);
  });

  it('does the same when the phone never answers at all, and does not wait for ever', async () => {
    const taken = await outAndStill();
    answers = 'never';
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const sent = fixesSent();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.fix.at).toBe(taken);
    // And the beat after it is not held up: four minutes on, it goes again.
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(fixesSent()).toHaveLength(3);
    expect(fixesSent()[2]!.fix.at).toBe(taken);
  });
});

describe('a stand-down or a wipe while a fix is being asked for', () => {
  it('sends nothing, and keeps nothing, when the fix comes after', async () => {
    await outAndStill();
    // The still beat falls due at four minutes, and asks; the answer is two seconds away.
    await vi.advanceTimersByTimeAsync(240_000);
    expect(asked).toHaveLength(1);
    const before = fixesSent().length;
    session.operator.forget();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fixesSent()).toHaveLength(before);
    expect(pos.position.current).toBeNull();
  });

  it('sends nothing, and keeps nothing, after a wipe another tab ran', async () => {
    await outAndStill();
    await vi.advanceTimersByTimeAsync(240_000);
    expect(asked).toHaveLength(1);
    const before = fixesSent().length;
    // Heard as another tab hears it: nothing here stood the patrol down by name.
    (await import('./storage')).wiped('wipe');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fixesSent()).toHaveLength(before);
    expect(pos.position.current).toBeNull();
  });
});
