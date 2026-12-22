/**
 * What this phone signs on its measured clock [`measured-clock.ts`]: a `Distress` and an
 * acknowledgement from somebody on call, both ephemeral, both refused by every relay running strfry
 * when the phone's clock is a minute slow.
 *
 * One stand-in relay that keeps strfry's time rules, with a clock read separately from this phone's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { KIND_DISTRESS, KIND_SIGNAL, eventClock, newSecretKey, openFromGroup, publicKeyOf, stampNow, stampOffset } from '@navcom/core';

const WATCH = newSecretKey();
const W = publicKeyOf(WATCH);
const ME = newSecretKey();
const MY = publicKeyOf(ME);

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
/** The watch: held on phones where a test says, so what it is told goes without waiting on a box's answer. */
const watchCfg = vi.hoisted(() => ({ holders: [] as string[] }));
vi.mock('./config', () => ({ loadConfig: () => ({ pubkey: W, relays: ['wss://r'], holders: watchCfg.holders }), storedWatch: () => null }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));

/** This phone's clock against the site's, as the measurement would hand it over. */
const clock = vi.hoisted(() => ({ offset: null as number | null, reads: 0 }));
vi.mock('./measured-clock', () => ({
  measuredClock: {
    offset: () => clock.offset,
    current: () => clock.offset,
    now: () => stampNow(clock.offset),
    stamp: (at: number) => at + stampOffset(clock.offset),
    moment: (at?: number) => at ?? Math.floor(Date.now() / 1000),
    event: (stamped?: number) => eventClock({ offset: stamped ?? stampOffset(clock.offset), measured: clock.offset, wallMs: Date.now() }),
    read: async () => void clock.reads++
  }
}));

/** How far the relay's clock reads ahead of this phone's: a phone that many seconds slow. */
let relayAhead = 0;
const published: Event[] = [];
const taken: Event[] = [];

/** strfry's time rules, as `packages/core/test/distress-clock.test.ts` keeps them. */
function strfry(e: Event): string | null {
  const now = Math.floor(Date.now() / 1000) + relayAhead;
  const ephemeral = e.kind >= 20_000 && e.kind < 30_000;
  if (ephemeral && e.created_at < now - 60) return 'invalid: ephemeral event expired';
  if (e.created_at > now + 900) return 'invalid: created_at too late';
  return null;
}

type Handlers = { onevent: (e: Event) => void; oneose?: () => void };
const subscribe = (_f: Filter[], h: Handlers) => {
  queueMicrotask(() => h.oneose?.());
  return { close() {} };
};
const bus = {
  subscribeMany: (_urls: string[], filter: Filter, h: Handlers) => subscribe([filter], h),
  subscribeMap: (requests: { url: string; filter: Filter }[], h: Handlers) => subscribe(requests.map((r) => r.filter), h),
  publish: (urls: string[], event: Event) => {
    published.push(event);
    return urls.map(() => {
      const why = strfry(event);
      if (why) return Promise.reject(new Error(why));
      taken.push(event);
      return Promise.resolve('');
    });
  },
  close: () => {}
};
vi.mock('./pool', () => ({ pool: () => bus }));

let session: typeof import('./session.svelte');

beforeEach(async () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  };
  published.length = 0;
  taken.length = 0;
  relayAhead = 0;
  clock.offset = null;
  clock.reads = 0;
  watchCfg.holders = [];
  vi.resetModules();
  session = await import('./session.svelte');
});

afterEach(() => {
  session.operator.forget();
});

async function until(check: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const A = 'a'.repeat(64);

describe('an acknowledgement from somebody on call, whose phone is 90 s slow', () => {
  it('is refused on the phone’s own clock: the failure, said as one', async () => {
    relayAhead = 90;
    await expect(session.operator.acknowledge(A)).rejects.toThrow(/ephemeral event expired/);
    expect(taken).toHaveLength(0);
  });

  it('is taken once the offset is measured, stamped by it and no further', async () => {
    relayAhead = 90;
    clock.offset = 89;
    const before = Math.floor(Date.now() / 1000);
    await session.operator.acknowledge(A);
    expect(taken).toHaveLength(1);
    expect(taken[0]!.kind).toBe(KIND_SIGNAL);
    expect(taken[0]!.created_at).toBeGreaterThanOrEqual(before + 89);
    expect(taken[0]!.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 89);
  });

  it('from a phone 20 s slow, is stamped on its own clock', async () => {
    relayAhead = 20;
    clock.offset = 20;
    const before = Math.floor(Date.now() / 1000);
    await session.operator.acknowledge(A);
    expect(taken[0]!.created_at).toBeGreaterThanOrEqual(before);
    expect(taken[0]!.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });
});

describe('a Distress from a phone 90 s slow', () => {
  it('asks for the time beside the first attempt, and each attempt is stamped on what is measured by then', async () => {
    relayAhead = 90;
    void session.operator.raiseDistress('');
    await until(() => session.operator.distress.some((p) => p.phase === 'unreachable'), 4_000, 'the first attempt refused');
    expect(clock.reads, 'nothing asked for the time when the Distress was raised').toBe(1);
    expect(taken).toHaveLength(0);

    // The measurement lands; the next attempt is stamped on it.
    clock.offset = 89;
    await until(() => session.operator.distress.some((p) => p.phase === 'sent'), 8_000, 'an attempt taken');
    expect(taken[0]!.kind).toBe(KIND_DISTRESS);
    expect(taken[0]!.created_at).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 10 + 89);
    session.operator.standDownDistress();
  });
});

describe('a Distress from a phone 90 s slow that has never been measured', () => {
  it('says on the operator’s screen that the clock is the cause, and never that it left', async () => {
    relayAhead = 90;
    void session.operator.raiseDistress('');
    await until(() => session.operator.distress.filter((p) => p.phase === 'unreachable').length >= 2, 8_000, 'two attempts refused');
    const refused = session.operator.distress.filter((p) => p.phase === 'unreachable');
    for (const p of refused) {
      expect(p).toMatchObject({ clock: { refused: 'behind', measured: null, again: false } });
    }
    expect(session.operator.distress.some((p) => p.phase === 'sent')).toBe(false);
    expect(taken).toHaveLength(0);
    session.operator.standDownDistress();
  });
});

describe('every other signal this phone sends the watch, from a phone 90 s slow', () => {
  /** What the relay took of one type, by its `t` tag. */
  const tookOf = (type: string) => taken.filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === type));
  const sentOf = (type: string) => published.filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === type));

  beforeEach(() => {
    // A watch held on phones: a signal is told once a relay has it, with no box's answer to wait on.
    watchCfg.holders = [W];
    relayAhead = 90;
  });

  it('on its own clock, its sign-on is refused: the failure this fixes', async () => {
    await session.operator.signOn('Downtown', 2, 30);
    expect(sentOf('on-station')).toHaveLength(1);
    expect(tookOf('on-station')).toHaveLength(0);
  });

  it('measured, its sign-on, check-in, question and stand-down are all taken, each stamped by the offset and no further', async () => {
    clock.offset = 89;
    const before = Math.floor(Date.now() / 1000);
    await session.operator.signOn('Downtown', 2, 30);
    await session.operator.routine(null);
    await session.operator.query('bed tonight');
    await session.operator.standDown();
    for (const type of ['on-station', 'routine', 'query', 'stood-down']) {
      const got = tookOf(type);
      expect(got, `${type} was refused`).toHaveLength(1);
      expect(got[0]!.created_at).toBeGreaterThanOrEqual(before + 89);
      expect(got[0]!.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 89);
    }
  });

  it('a check-in held for signal goes once it can, on the measured clock, and still says when it was pressed', async () => {
    const window = new EventTarget();
    vi.stubGlobal('window', window);
    try {
      await session.operator.signOn('Downtown', 2, 30);
      const pressed = Math.floor(Date.now() / 1000);
      await session.operator.routine(null);
      expect(tookOf('routine'), 'taken on the phone’s own clock').toHaveLength(0);
      expect(session.operator.heldCheckIn).not.toBeNull();

      clock.offset = 89;
      window.dispatchEvent(new Event('online'));
      await until(() => tookOf('routine').length === 1, 4_000, 'the held check-in taken');
      const sent = tookOf('routine')[0]!;
      expect(sent.created_at).toBeGreaterThanOrEqual(pressed + 89);
      // The press, on the clock the check-in is stamped on (S2 S-6): how long before it went, as this
      // phone measured that. On its own clock it read 89 s earlier than it was pressed.
      const inside = openFromGroup<{ checked_in_at?: number }>(WATCH, MY, sent.content);
      const waited = Math.floor(Date.now() / 1000) - pressed;
      expect(sent.created_at - inside.checked_in_at!).toBeGreaterThanOrEqual(0);
      expect(sent.created_at - inside.checked_in_at!).toBeLessThanOrEqual(waited + 1);
      await until(() => session.operator.heldCheckIn === null, 2_000, 'the held check-in let go once it went');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('somebody on call waking the others is taken', async () => {
    clock.offset = 89;
    // It goes at once and then waits on the watch's answer, which nothing here sends.
    void session.operator.wakeOthers(A);
    await until(() => sentOf('wake-others').length === 1, 2_000, 'the wake sent');
    expect(tookOf('wake-others')).toHaveLength(1);
  });
});

/*
 * One clock inside the event (S2 S-6). Every signal is stamped on the measured clock, and the times it
 * carries -- when the fix was taken, when a check-in was pressed, when they said they would be back --
 * stayed on the phone's own: a watch reading them against the stamp read each off by the correction. A
 * check-in from a phone measured ten minutes slow was counted from ten minutes before it was pressed.
 */
describe('every time inside a signal, from a phone measured 90 s slow or 600 s fast', () => {
  type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };
  const sealedOf = (type: string) =>
    taken
      .filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === type))
      .map((e) => ({ e, inside: openFromGroup<Record<string, unknown>>(WATCH, MY, e.content) }));
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  /** When the fix the phone hands over was taken, by the wall clock. */
  let fixTakenMs = 0;
  /** The watch's callback, for a fix after the first. */
  let give: ((fix: Fix) => void) | null = null;

  beforeEach(async () => {
    watchCfg.holders = [W];
    // Only the wall clock is moved: the relays' and the waits' timers run as ever.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    fixTakenMs = Date.now() - 20_000;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        geolocation: {
          watchPosition: (ok: (fix: Fix) => void) => {
            give = ok;
            ok({ coords: { latitude: 40.7506, longitude: -73.9935, accuracy: 10 }, timestamp: fixTakenMs });
            return 1;
          },
          clearWatch: () => {}
        }
      }
    });
    const { setPrecision } = await import('./position.svelte');
    setPrecision('exact');
  });
  afterEach(() => {
    // Stopped while the stand-in still answers: the outer forget comes after this puts the real one back.
    session.operator.forget();
    vi.useRealTimers();
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as Record<string, unknown>).navigator;
  });

  /** How long ago, in whole seconds of this phone's wall clock, a wall time in ms was. */
  const since = (ms: number) => Math.floor(Date.now() / 1000) - Math.floor(ms / 1000);

  it.each([
    [89, 90],
    [-600, -600]
  ])('measured %s s, every one differs from the stamp by the interval the phone measured', async (offset, ahead) => {
    clock.offset = offset;
    relayAhead = ahead;
    await session.operator.signOn('Downtown', 2, 30);
    /*
     * Held by the departure rule until the phone is a short way off [S3 decision memo §1.5]: a fix
     * about 550 m from the first, past any H, and the sign-on goes with it, dated from here.
     */
    expect(sealedOf('on-station'), 'the sign-on went before the hold ended').toHaveLength(0);
    const out = Date.now();
    give!({ coords: { latitude: 40.7556, longitude: -73.9935, accuracy: 10 }, timestamp: fixTakenMs });
    await until(() => sealedOf('on-station').length === 1, 4_000, 'the sign-on once the hold ended');
    const [on] = sealedOf('on-station');
    expect(on, 'the sign-on was refused').toBeDefined();
    // The fix was 20 s old when the phone handed it over.
    expect(on!.e.created_at - (on!.inside.position as { at: number }).at).toBe(since(fixTakenMs));

    vi.setSystemTime(Date.now() + 600_000);
    const pressed = Date.now();
    await session.operator.routine();
    const [checkIn] = sealedOf('routine');
    expect(checkIn!.e.created_at - (checkIn!.inside.position as { at: number }).at).toBe(since(fixTakenMs));

    await session.operator.query('bed tonight');
    const [query] = sealedOf('query');
    expect(query!.e.created_at - (query!.inside.position as { at: number }).at).toBe(since(fixTakenMs));

    expect(await session.operator.sendSpot({ visibility: 'internal', tags: ['road closed'], seen_at: Math.floor(Date.now() / 1000) - 120 })).toBe(true);
    const [spot] = sealedOf('spot');
    expect(spot!.e.created_at - (spot!.inside.seen_at as number)).toBe(120);

    // Sharing stops: the sign-on restated, with their last check-in and the time they gave.
    vi.setSystemTime(Date.now() + 300_000);
    await session.operator.stopSharing();
    const restate = sealedOf('on-station').find((s) => s.inside.restated === true);
    expect(restate, 'no restate went').toBeDefined();
    expect(restate!.e.created_at - (restate!.inside.checked_in_at as number)).toBe(since(pressed));
    // The night counted from when the hold ended, the moment the sign-on was re-dated to.
    expect((restate!.inside.expected_until as number) - restate!.e.created_at).toBe(2 * 3600 - since(out));
  });

  it('a Distress’s fix, on each attempt’s clock', async () => {
    clock.offset = 89;
    relayAhead = 90;
    await session.operator.signOn('Downtown', 2, 30);
    void session.operator.raiseDistress('');
    await until(() => taken.some((e) => e.kind === KIND_DISTRESS), 4_000, 'an attempt taken');
    const attempt = taken.find((e) => e.kind === KIND_DISTRESS)!;
    const inside = openFromGroup<{ position: { at: number } }>(WATCH, MY, attempt.content);
    expect(attempt.created_at - inside.position.at).toBe(since(fixTakenMs));
    session.operator.standDownDistress();
  });
});
