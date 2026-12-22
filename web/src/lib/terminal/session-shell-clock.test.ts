/**
 * A `Distress` from the Android app while navcom.app does not let it read the time [`measured-clock.ts`].
 *
 * The app asks `https://navcom.app/version.json` for its `Date`, which a page from another origin can
 * read only once `vercel.json` exposes it. Until that is deployed the read gets an answer with no
 * `Date` it can see; on a captive network it may get no answer at all. Either way the `Distress` must
 * go at once, on the phone's own clock, exactly as it did before there was a measured clock: the read
 * is beside the first attempt, never in front of it.
 *
 * The real measured clock here, and a stand-in relay that keeps strfry's time rules.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { KIND_DISTRESS, newSecretKey, publicKeyOf } from '@navcom/core';

const WATCH = newSecretKey();
const W = publicKeyOf(WATCH);
const ME = newSecretKey();
const MY = publicKeyOf(ME);

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./config', () => ({ loadConfig: () => ({ pubkey: W, relays: ['wss://r'], holders: [] }), storedWatch: () => null }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));

const taken: Event[] = [];
type Handlers = { onevent: (e: Event) => void; oneose?: () => void };
const subscribe = (_f: Filter[], h: Handlers) => {
  queueMicrotask(() => h.oneose?.());
  return { close() {} };
};
const bus = {
  subscribeMany: (_urls: string[], filter: Filter, h: Handlers) => subscribe([filter], h),
  subscribeMap: (requests: { url: string; filter: Filter }[], h: Handlers) => subscribe(requests.map((r) => r.filter), h),
  publish: (urls: string[], event: Event) =>
    urls.map(() => {
      // strfry's minute, against a relay whose clock agrees with this phone's.
      if (event.kind >= 20_000 && event.kind < 30_000 && event.created_at < Math.floor(Date.now() / 1000) - 60) {
        return Promise.reject(new Error('invalid: ephemeral event expired'));
      }
      taken.push(event);
      return Promise.resolve('');
    }),
  close: () => {}
};
vi.mock('./pool', () => ({ pool: () => bus }));

/** Every address the page asked, and how the site answers. */
let asked: string[] = [];
let answers: 'no-date' | 'never' = 'no-date';

let session: typeof import('./session.svelte');
let clock: typeof import('./measured-clock');

beforeEach(async () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  };
  taken.length = 0;
  asked = [];
  // The app: its pages are its own, served at https://localhost.
  vi.stubGlobal('location', { protocol: 'https:', hostname: 'localhost', origin: 'https://localhost' });
  vi.stubGlobal('fetch', async (url: RequestInfo | URL) => {
    asked.push(String(url));
    // A cross-origin answer whose `Date` is not exposed reads as no `Date` at all.
    if (answers === 'no-date') return new Response('{"commit":"abc1234"}');
    return new Promise<Response>(() => {});
  });
  vi.resetModules();
  clock = await import('./measured-clock');
  session = await import('./session.svelte');
});

afterEach(() => {
  session.operator.forget();
  vi.unstubAllGlobals();
});

async function until(check: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('a Distress from the Android app before navcom.app exposes its Date', () => {
  it.each(['no-date', 'never'] as const)('with the site answering %s: goes at once on the phone’s own clock, measured as nothing', async (how) => {
    answers = how;
    const before = Math.floor(Date.now() / 1000);
    void session.operator.raiseDistress('');
    await until(() => session.operator.distress.some((p) => p.phase === 'sent'), 1_500, 'the first attempt taken');
    expect(session.operator.distress.find((p) => p.phase === 'sent')).toMatchObject({ attempt: 1 });
    expect(session.operator.distress.some((p) => p.phase === 'unreachable')).toBe(false);
    const first = taken.find((e) => e.kind === KIND_DISTRESS)!;
    expect(first.created_at).toBeGreaterThanOrEqual(before);
    expect(first.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    // It did ask, where the app asks, and measured nothing from it.
    expect(asked).toContain(clock.DEPLOYED_VERSION);
    expect(clock.measuredClock.offset()).toBeNull();
    session.operator.standDownDistress();
  });
});
