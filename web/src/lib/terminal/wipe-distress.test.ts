/**
 * A panic wipe in one tab while another tab is sending a `Distress` (decided by the owner, 2026-12-22, B3).
 *
 * The wipe screen forgets the operator's session in its own tab and stops a `Distress` there. Another
 * tab heard the wipe and kept its whole session -- signed on, its check-in due -- because forgetting it
 * would have stopped a `Distress` the person in that tab was sending. Now: with none going, that tab
 * forgets at once; with one going, it is left alone until the `Distress` ends, then forgotten, and
 * nothing about the `Distress` is cancelled or changed [invariant 2].
 *
 * Two tabs, as two module graphs over one `localStorage`: tab A runs the wipe the way the wipe screen
 * does, and tab B hears it the way a browser tells another tab, as a `storage` event.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { finalizeEvent } from 'nostr-tools/pure';
import { KIND_DISTRESS, KIND_RESPONSE, KIND_SIGNAL, newSecretKey, publicKeyOf, seal, type ResponsePayload } from '@navcom/core';

const WATCH = newSecretKey();
const W = publicKeyOf(WATCH);
const EXECUTOR = newSecretKey();
const X = publicKeyOf(EXECUTOR);
const ME = newSecretKey();
const MY = publicKeyOf(ME);

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./config', () => ({
  loadConfig: () => ({ pubkey: W, relays: ['wss://r'], holders: [], executor: X }),
  storedWatch: () => ({ pubkey: W, relays: ['wss://r'], holders: [], executor: X })
}));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
const subs: { filters: Filter[]; h: Handlers; open: boolean }[] = [];
const published: Event[] = [];
/** What the relay hands back after something is published: the watch's answers. */
let replies: (event: Event) => Event[] = () => [];

const matches = (f: Filter, e: Event) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (!f['#p'] || e.tags.some((t) => t[0] === 'p' && f['#p']!.includes(t[1]!))) &&
  (!f['#e'] || e.tags.some((t) => t[0] === 'e' && f['#e']!.includes(t[1]!)));
const deliver = (event: Event) => {
  for (const s of [...subs]) if (s.open && s.filters.some((f) => matches(f, event))) s.h.onevent(event);
};
function subscribe(filters: Filter[], h: Handlers) {
  const sub = { filters, h, open: true };
  subs.push(sub);
  queueMicrotask(() => sub.open && h.oneose?.());
  return { close: () => void (sub.open = false) };
}
/** One relay, shared by both tabs, as a real one is. */
const bus = {
  subscribeMany: (_urls: string[], filter: Filter, h: Handlers) => subscribe([filter], h),
  subscribeMap: (requests: { url: string; filter: Filter }[], h: Handlers) => subscribe(requests.map((r) => r.filter), h),
  publish: (urls: string[], event: Event) => {
    published.push(event);
    for (const r of replies(event)) setTimeout(() => deliver(r), 5);
    return urls.map(() => Promise.resolve('ok'));
  },
  close: () => {}
};
vi.mock('./pool', () => ({ pool: () => bus }));

/** A `20912` from `author`, sealed by it to this phone, answering `ids`. */
function answer(author: Uint8Array, ids: string[], body: Partial<ResponsePayload>): Event {
  return finalizeEvent(
    {
      kind: KIND_RESPONSE,
      created_at: Math.floor(Date.now() / 1000),
      tags: [['p', MY], ...ids.map((id) => ['e', id])],
      content: seal(author, MY, { text: null, provenance: null, ...body })
    },
    author
  );
}
const aPerson = { type: 'ack' as const, responder: { kind: 'human' as const, callsign: 'Raven' }, text: 'on my way' };
const nobodyLeft = {
  type: 'escalation-status' as const,
  responder: { kind: 'node' as const, callsign: 'escalation' },
  text: 'Nobody on call answered.',
  ladder: 'exhausted' as const
};
const distresses = () => published.filter((e) => e.kind === KIND_DISTRESS);

type Tab = { session: typeof import('./session.svelte'); storage: typeof import('./storage') };
let A: Tab;
let B: Tab;
/** What tab B's `wiped-elsewhere.ts` listens with, as a browser would call it. */
let heardInB: Record<string, (e: unknown) => void> = {};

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
  (globalThis as Record<string, unknown>).sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, length: 0, key: () => null };
  subs.length = 0;
  published.length = 0;
  // The watch answers every signal; a Distress waits for whoever answers it in the test.
  replies = (event) => (event.kind === KIND_SIGNAL ? [answer(WATCH, [event.id], { type: 'ack', responder: { kind: 'agent', callsign: 'desk' } })] : []);
  vi.useFakeTimers();

  // Tab B: the one somebody may be sending a Distress from.
  vi.resetModules();
  heardInB = {};
  vi.stubGlobal('addEventListener', (type: string, fn: (e: unknown) => void) => void (heardInB[type] = fn));
  B = { session: await import('./session.svelte'), storage: await import('./storage') };
  await import('./wiped-elsewhere');
  vi.unstubAllGlobals();

  // Tab A: the one the wipe is pressed in.
  vi.resetModules();
  A = { session: await import('./session.svelte'), storage: await import('./storage') };
});

afterEach(() => {
  B.session.operator.forget();
  A.session.operator.forget();
  vi.useRealTimers();
});

/** Signs on in tab B, the watch answering. */
async function signOnInB(area = 'Downtown'): Promise<void> {
  const going = B.session.operator.signOn(area, 2, 30);
  await vi.advanceTimersByTimeAsync(100);
  await going;
  expect(B.session.operator.session?.area).toBe(area);
}

/** A Distress from tab B, its first attempt taken. */
async function distressInB(): Promise<void> {
  void B.session.operator.raiseDistress('');
  await vi.advanceTimersByTimeAsync(100);
  expect(B.session.operator.distressRunning).toBe(true);
  expect(distresses().length).toBeGreaterThan(0);
}

/** The wipe screen's own two steps in tab A, then tab B hearing it as a browser tells another tab. */
function wipeInA(): void {
  A.storage.panicWipe();
  A.session.operator.forget();
  expect(localStorage.getItem('navcom.wipeable'), 'tab A’s wipe left tonight on the phone').toBeNull();
  heardInB.storage!({ key: 'navcom.wipeable', newValue: null, oldValue: '{}' });
}

/** A person, through the executor, answering the latest attempt. */
function aPersonHasIt(): void {
  deliver(answer(EXECUTOR, [distresses().at(-1)!.id], aPerson));
}

describe('a wipe in another tab, with no Distress going here', () => {
  it('forgets the operator’s session at once', async () => {
    await signOnInB();
    wipeInA();
    expect(B.session.operator.session, 'tab B stayed signed on after the phone was wiped').toBeNull();
    expect(B.session.operator.lastCheckIn).toBeNull();
    expect(B.session.operator.checkInDue).toBeNull();
  });

  it('sends nothing for it: no stand-down, no Distress', async () => {
    await signOnInB();
    const before = published.length;
    wipeInA();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(published.slice(before).filter((e) => e.kind === KIND_SIGNAL || e.kind === KIND_DISTRESS)).toEqual([]);
  });
});

describe('a wipe in another tab while a Distress is going here', () => {
  it('leaves the session alone, and the Distress going: not stopped, and still sending', async () => {
    await signOnInB();
    await distressInB();
    const phasesBefore = B.session.operator.distress.length;
    wipeInA();
    expect(B.session.operator.distressRunning, 'the wipe stopped a Distress somebody else was sending').toBe(true);
    expect(B.session.operator.session?.area, 'the session went while its Distress was still going').toBe('Downtown');
    expect(B.session.operator.distress.length, 'what the Distress screen said was taken away').toBeGreaterThanOrEqual(phasesBefore);
    expect(B.session.operator.error).toBeNull();

    // Nobody answers: it goes again, as it would have.
    const attempts = distresses().length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(distresses().length, 'no attempt went after the wipe').toBeGreaterThan(attempts);
    // Each still says where they were and who: nothing about the Distress changed.
    expect(B.session.operator.distressRunning).toBe(true);
  });

  it('forgets the session once a person has it, and the answer stays on the Distress screen', async () => {
    await signOnInB();
    await distressInB();
    const raisedAt = B.session.operator.distressRaisedAt;
    wipeInA();
    aPersonHasIt();
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distressRunning).toBe(false);
    expect(B.session.operator.session, 'still signed on after the Distress ended').toBeNull();
    expect(B.session.operator.checkInDue).toBeNull();
    // Who has them is not taken off the screen of somebody who just asked for help.
    expect(B.session.operator.distress.at(-1)).toMatchObject({ phase: 'acknowledged' });
    expect(B.session.operator.distressRaisedAt).toBe(raisedAt);
    // And nothing more goes.
    const after = distresses().length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(distresses()).toHaveLength(after);
  });

  it('is not ended by the ladder saying nobody is left to try, so nothing is forgotten then', async () => {
    await signOnInB();
    await distressInB();
    wipeInA();
    deliver(answer(EXECUTOR, [distresses().at(-1)!.id], nobodyLeft));
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distress.some((p) => p.phase === 'watch-exhausted')).toBe(true);
    expect(B.session.operator.distressRunning, 'the ladder’s end stopped the Distress').toBe(true);
    expect(B.session.operator.session?.area).toBe('Downtown');
  });

  it('forgets the session once the operator stops it, and what it said stays', async () => {
    await signOnInB();
    await distressInB();
    wipeInA();
    deliver(answer(EXECUTOR, [distresses().at(-1)!.id], nobodyLeft));
    await vi.advanceTimersByTimeAsync(100);
    B.session.operator.standDownDistress();
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distressRunning).toBe(false);
    expect(B.session.operator.session).toBeNull();
    expect(B.session.operator.distress.some((p) => p.phase === 'watch-exhausted')).toBe(true);
  });

  it('a Distress raised with nobody signed on: forgets what else this tab held once it ends', async () => {
    await distressInB();
    wipeInA();
    expect(B.session.operator.distressRunning).toBe(true);
    aPersonHasIt();
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distressRunning).toBe(false);
    expect(B.session.operator.session).toBeNull();
    expect(B.session.operator.distress.at(-1)).toMatchObject({ phase: 'acknowledged' });
  });

  it('does not forget a sign-on made after the wipe, while the Distress was going', async () => {
    await signOnInB();
    await distressInB();
    wipeInA();
    await signOnInB('Midtown');
    aPersonHasIt();
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distressRunning).toBe(false);
    expect(B.session.operator.session?.area, 'a sign-on the operator made after the wipe was undone').toBe('Midtown');
  });

  it('forgets once only: a later Distress ending forgets nothing it was not asked to', async () => {
    await signOnInB();
    await distressInB();
    wipeInA();
    aPersonHasIt();
    await vi.advanceTimersByTimeAsync(100);
    await signOnInB('Midtown');
    await distressInB();
    aPersonHasIt();
    await vi.advanceTimersByTimeAsync(100);
    expect(B.session.operator.distressRunning).toBe(false);
    expect(B.session.operator.session?.area).toBe('Midtown');
  });
});

describe('the tab the wipe was pressed in', () => {
  it('still stops its own Distress, as its screen says (2026-09-13)', async () => {
    void A.session.operator.raiseDistress('');
    await vi.advanceTimersByTimeAsync(100);
    expect(A.session.operator.distressRunning).toBe(true);
    A.storage.panicWipe();
    A.session.operator.forget();
    expect(A.session.operator.distressRunning).toBe(false);
    const after = distresses().length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(distresses()).toHaveLength(after);
  });

  it('forgets its session on the wipe alone, before the screen asks', async () => {
    const going = A.session.operator.signOn('Downtown', 2, 30);
    await vi.advanceTimersByTimeAsync(100);
    await going;
    A.storage.panicWipe();
    expect(A.session.operator.session).toBeNull();
  });
});
