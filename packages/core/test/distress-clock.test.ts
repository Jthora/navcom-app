/**
 * A `Distress` from a phone whose clock is wrong, against relays that keep strfry's time rules.
 *
 * Every relay in the commons runs strfry, which refuses an ephemeral event stamped more than 60 s
 * behind its own clock (`invalid: ephemeral event expired`) and any event more than 900 s ahead of it
 * (`invalid: created_at too late`): `strfry.conf` and `src/events.cpp`, read 2026-12-22. A phone a
 * minute slow had every attempt refused by every such relay, each re-signed on the same wrong clock.
 *
 * The relays here are real ones on 127.0.0.1 (`helpers/distress.ts`) whose clock is set apart from
 * this machine's: a relay reading 90 s ahead is a phone 90 s slow, which is the case that matters,
 * without touching the clock the loop's own timers run on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Event } from 'nostr-tools/core';
import { openFromGroup, watchtowerAt } from '../src/crypto/group';
import { KIND_DISTRESS } from '../src/events/kinds';
import type { DistressPayload } from '../src/events/signal';
import { CLOCK_APPLY_FROM_SECONDS, RESIGN_AT_ONCE_AT_MOST, clockRefusalOf, eventClock, stampNow, stampOffset } from '../src/signing-clock';
import { sendDistressUntilAcknowledged, type DistressOptions } from '../src/transport';
import {
  OPERATOR,
  OUR_PUBKEY,
  WATCH,
  WATCH_PUBKEY,
  cleanup,
  distress,
  eventually,
  guardedPool,
  relay,
  type LocalRelay
} from './helpers/distress';

afterEach(cleanup);

const nowS = () => Math.floor(Date.now() / 1000);

/**
 * strfry's default time rules on `r`, with its clock `ahead` seconds ahead of this machine's (a phone
 * that many seconds slow; negative for a fast one). Returns what it took.
 */
function strfryClock(r: LocalRelay, ahead: number): Event[] {
  const taken: Event[] = [];
  r.refuseEvent = (e) => {
    const now = nowS() + ahead;
    const ephemeral = e.kind >= 20_000 && e.kind < 30_000;
    if (ephemeral && e.created_at < now - 60) return 'invalid: ephemeral event expired';
    if (!ephemeral && e.created_at < now - 94_608_000) return 'invalid: created_at too early';
    if (e.created_at > now + 900) return 'invalid: created_at too late';
    taken.push(e);
    return null;
  };
  return taken;
}

describe('the stamp a measured offset gives', () => {
  it('moves nothing under the threshold, nothing for no measurement, and never more than was measured', () => {
    expect(stampOffset(null)).toBe(0);
    expect(stampOffset(undefined)).toBe(0);
    expect(stampOffset(Number.NaN)).toBe(0);
    expect(stampOffset(Number.POSITIVE_INFINITY)).toBe(0);
    expect(stampOffset(20)).toBe(0);
    expect(stampOffset(-(CLOCK_APPLY_FROM_SECONDS - 1))).toBe(0);
    expect(stampOffset(CLOCK_APPLY_FROM_SECONDS)).toBe(CLOCK_APPLY_FROM_SECONDS);
    // Whole seconds, cut toward zero: a stamp never moves past what was measured.
    expect(stampOffset(90.9)).toBe(90);
    expect(stampOffset(-600.9)).toBe(-600);
    expect(stampNow(90, 1_000_000_500)).toBe(1_000_090);
    expect(stampNow(20, 1_000_000_500)).toBe(1_000_000);
  });
});

describe('a Distress from a phone whose clock is off, with its offset measured', () => {
  it('a phone 90 s slow: refused on every attempt on its own clock, taken on the first once it is measured', async () => {
    // The failure first, or the rest proves nothing: on its own clock, every attempt is refused.
    const slow = await relay();
    const refusedTaken = strfryClock(slow, 90);
    const before = distress(guardedPool().pool, [slow.url]);
    await eventually(() => expect(before.said('unreachable').length).toBeGreaterThanOrEqual(2));
    expect(refusedTaken, 'a relay took a stamp 90 s behind its clock').toHaveLength(0);
    expect(before.said('unreachable')[0]!.error).toMatch(/ephemeral event expired/);
    before.controller.abort();

    const r = await relay();
    const taken = strfryClock(r, 90);
    // The measurement's bound nearest zero, as the web hands it over.
    const run = distress(guardedPool().pool, [r.url], { clockOffset: () => 88 });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1));
    expect(run.said('unreachable'), 'refused with its offset known before it was signed').toHaveLength(0);
    expect(run.said('sent')[0]!.attempt).toBe(1);
    const stamp = taken[0]!.created_at;
    // Moved by what was measured, and never further: not into the future past the measurement.
    expect(stamp).toBeGreaterThanOrEqual(nowS() - 5 + 88);
    expect(stamp).toBeLessThanOrEqual(nowS() + 88);
  });

  it('a phone 20 s slow is unaffected: stamped on its own clock, taken on the first attempt', async () => {
    const r = await relay();
    const taken = strfryClock(r, 20);
    const signedAt = nowS();
    const run = distress(guardedPool().pool, [r.url], { clockOffset: () => 20 });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1));
    expect(run.said('unreachable')).toHaveLength(0);
    expect(taken[0]!.created_at, 'a 20 s offset moved the stamp').toBeGreaterThanOrEqual(signedAt);
    expect(taken[0]!.created_at).toBeLessThanOrEqual(nowS());
  });

  it('a phone 20 minutes fast: refused as too late on its own clock, taken once the offset is measured', async () => {
    const fast = await relay();
    strfryClock(fast, -1_200);
    const before = distress(guardedPool().pool, [fast.url]);
    await eventually(() => expect(before.said('unreachable').length).toBeGreaterThanOrEqual(1));
    expect(before.said('unreachable')[0]!.error).toMatch(/created_at too late/);
    before.controller.abort();

    const r = await relay();
    const taken = strfryClock(r, -1_200);
    const run = distress(guardedPool().pool, [r.url], { clockOffset: () => -1_198 });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1));
    expect(taken[0]!.created_at).toBeLessThanOrEqual(nowS() - 1_198);
  });

  it('a measurement that throws, or is not a number, is no correction, and never stops the Distress', async () => {
    for (const clockOffset of [
      () => {
        throw new Error('broken');
      },
      () => Number.NaN,
      () => undefined
    ] as DistressOptions['clockOffset'][]) {
      const r = await relay();
      const taken = strfryClock(r, 0);
      const signedAt = nowS();
      const run = distress(guardedPool().pool, [r.url], { clockOffset });
      await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1));
      expect(taken[0]!.created_at).toBeGreaterThanOrEqual(signedAt);
      expect(taken[0]!.created_at).toBeLessThanOrEqual(nowS());
      run.controller.abort();
    }
  });

  it('is read again before every attempt: a measurement that lands mid-Distress stamps the next one', async () => {
    const r = await relay();
    const taken = strfryClock(r, 90);
    let measured: number | null = null;
    const run = distress(guardedPool().pool, [r.url], { clockOffset: () => measured });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(1));
    expect(taken).toHaveLength(0);
    measured = 89;
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1));
    expect(taken[0]!.created_at).toBeGreaterThanOrEqual(nowS() - 5 + 89);
  });
});

/*
 * One clock inside the event (S2 S-6). The fix moved with the stamp only when the stamp moved earlier,
 * so on a phone measured slow its time stayed on the phone's clock beside a stamp on the measured one,
 * and a watch read the fix older by the whole correction.
 */
describe('the fix inside a Distress whose stamp moved', () => {
  /** Every Distress a stand-in pool is handed, taken at once, for `attempts` attempts. */
  async function sealed(
    fixAt: number,
    clockOffset: number | null,
    extra: Partial<DistressOptions> = {}
  ): Promise<{ event: Event; payload: DistressPayload }> {
    const events: Event[] = [];
    const controller = new AbortController();
    const pool = {
      publish: (_urls: string[], event: Event) => {
        events.push(event);
        controller.abort();
        return [Promise.resolve('')];
      },
      subscribeMany: (_u: string[], _f: unknown, p: { oneose?: () => void }) => {
        queueMicrotask(() => p.oneose?.());
        return { close() {} };
      },
      close() {}
    };
    await sendDistressUntilAcknowledged(
      pool as never,
      ['wss://r'],
      OPERATOR,
      OUR_PUBKEY,
      watchtowerAt(WATCH_PUBKEY),
      { position: { lat: 40.75, lon: -73.99, precision_m: 0, at: fixAt }, area: null },
      { ackWindowMs: 5, signal: controller.signal, clockOffset: () => clockOffset, ...extra }
    ).catch(() => {});
    const event = events[0]!;
    expect(event.kind).toBe(KIND_DISTRESS);
    return { event, payload: openFromGroup<DistressPayload>(WATCH, OUR_PUBKEY, event.content) };
  }

  for (const measured of [-600, 90, null]) {
    it(`carries the fix's age as the phone measured it, on a phone measured ${String(measured)}`, async () => {
      const fixAt = nowS() - 40;
      const { event, payload } = await sealed(fixAt, measured);
      expect(event.created_at - payload.position!.at!).toBeGreaterThanOrEqual(40);
      expect(event.created_at - payload.position!.at!).toBeLessThanOrEqual(42);
    });
  }

  it('is never dated after the attempt it rides on', async () => {
    const { event, payload } = await sealed(nowS() + 3600, 90);
    expect(payload.position!.at).toBe(event.created_at);
  });

  it('is sealed on the clock the caller gives for the attempt, and on the wall clock if that throws', async () => {
    const fixAt = nowS() - 40;
    // The caller knows the fix was taken 300 s ago by the monotonic clock: the wall was set back since.
    const { event, payload } = await sealed(fixAt, 90, {
      eventClock: (offset) => eventClock({ offset, wallMs: Date.now(), monoMs: 1_000_000, moment: () => ({ at: fixAt, mono: 700_000 }) })
    });
    expect(event.created_at - payload.position!.at!).toBeGreaterThanOrEqual(300);
    expect(event.created_at - payload.position!.at!).toBeLessThanOrEqual(301);
    const thrown = await sealed(fixAt, 90, {
      eventClock: () => {
        throw new Error('no clock');
      }
    });
    expect(thrown.event.created_at - nowS()).toBeGreaterThanOrEqual(89);
    expect(thrown.event.created_at - thrown.payload.position!.at!).toBeGreaterThanOrEqual(40);
    expect(thrown.event.created_at - thrown.payload.position!.at!).toBeLessThanOrEqual(42);
  });
});

describe('a relay’s reason, read as the clock only where it is about the clock', () => {
  it('reads strfry’s and khatru’s words for a stamp too old or too new, and nothing else', () => {
    expect(clockRefusalOf('invalid: ephemeral event expired')).toBe('behind');
    expect(clockRefusalOf('invalid: created_at too early')).toBe('behind');
    expect(clockRefusalOf('invalid: event too old')).toBe('behind');
    expect(clockRefusalOf('invalid: created_at too late')).toBe('ahead');
    expect(clockRefusalOf('invalid: event too much in the future')).toBe('ahead');
    expect(clockRefusalOf('invalid: created_at is more than 900 seconds in the future')).toBe('ahead');
    for (const other of [
      'blocked: not on the list',
      'rate-limited: slow down',
      'publish timed out',
      'auth-required: members only',
      'invalid: bad signature',
      'duplicate: already have this event',
      '',
      undefined,
      42
    ]) {
      expect(clockRefusalOf(other), String(other)).toBeNull();
    }
  });
});

describe('a Distress a relay refuses for its time', () => {
  it('with no offset known: says the cause on every attempt, never claims it left, and keeps its wait', async () => {
    const r = await relay();
    const taken = strfryClock(r, 90);
    const run = distress(guardedPool().pool, [r.url], { backoffMs: 300, maxBackoffMs: 300 });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(3), 10_000);
    expect(taken).toHaveLength(0);
    expect(run.said('sent'), 'claimed an attempt left that every relay refused').toHaveLength(0);
    for (const u of run.said('unreachable')) {
      expect(u.clock).toEqual({ refused: 'behind', relays: 1, others: [], measured: null, stamped: 0, next: 0, again: false });
      // The relay's own words are still there for whoever reads the detail.
      expect(u.error).toMatch(/ephemeral event expired/);
    }
    // Nothing to sign differently, so every attempt waits its turn: no loop of refusals.
    const [a, b] = run.said('unreachable');
    expect(b!.at - a!.at).toBeGreaterThanOrEqual(250);
  });

  it('a phone 90 s slow whose offset lands after the attempt is signed: sent again at once on it, and taken', async () => {
    const r = await relay();
    const taken = strfryClock(r, 90);
    // Not measured when the first attempt is signed; measured by the time its refusal comes back.
    let reads = 0;
    const slept: number[] = [];
    const run = distress(guardedPool().pool, [r.url], {
      // A long wait, so an attempt that waited it out could not pass for one sent at once.
      backoffMs: 30_000,
      maxBackoffMs: 30_000,
      clockOffset: () => (reads++ === 0 ? null : 89),
      sleep: async (ms, signal) => {
        slept.push(ms);
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, ms);
          signal?.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1), 5_000);
    const first = run.said('unreachable')[0]!;
    expect(first.attempt).toBe(1);
    expect(first.clock).toEqual({ refused: 'behind', relays: 1, others: [], measured: 89, stamped: 0, next: 89, again: true });
    expect(run.said('sent')[0]!.attempt).toBe(2);
    expect(slept.filter((ms) => ms === 30_000), 'waited out the backoff before signing again').toHaveLength(0);
    expect(taken).toHaveLength(1);
    expect(taken[0]!.created_at).toBeGreaterThanOrEqual(nowS() - 5 + 89);
    expect(taken[0]!.created_at).toBeLessThanOrEqual(nowS() + 89);
  });

  it('a site whose Date is wrong cannot make it worse: a stamp refused the way it was moved is signed again on the phone’s own clock', async () => {
    // The phone is right; the measurement says it is twenty minutes fast.
    const r = await relay();
    const taken = strfryClock(r, 0);
    const run = distress(guardedPool().pool, [r.url], { backoffMs: 30_000, maxBackoffMs: 30_000, clockOffset: () => -1_200 });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1), 5_000);
    expect(run.said('unreachable')[0]!.clock).toEqual({ refused: 'behind', relays: 1, others: [], measured: -1_200, stamped: -1_200, next: 0, again: true });
    expect(run.said('sent')[0]!.attempt).toBe(2);
    expect(Math.abs(taken[0]!.created_at - nowS())).toBeLessThanOrEqual(2);
  });

  it('measured, signed on it, and still refused: says so with the measurement, once, and keeps its wait', async () => {
    // The relay's clock is ten minutes ahead of what the site says: nothing this phone can sign fixes it.
    const r = await relay();
    strfryClock(r, 600);
    const run = distress(guardedPool().pool, [r.url], { backoffMs: 300, maxBackoffMs: 300, clockOffset: () => 89 });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(2), 10_000);
    expect(run.said('sent')).toHaveLength(0);
    for (const u of run.said('unreachable')) {
      expect(u.clock).toEqual({ refused: 'behind', relays: 1, others: [], measured: 89, stamped: 89, next: 89, again: false });
    }
  });

  it('a mixed set of relays where one takes it: taken, and no clock is blamed', async () => {
    const strict = await relay();
    const strictTaken = strfryClock(strict, 90);
    const loose = await relay();
    const run = distress(guardedPool().pool, [strict.url, loose.url]);
    await eventually(() => expect(run.said('accounted').length).toBeGreaterThanOrEqual(1));
    expect(run.said('sent')[0]!.attempt).toBe(1);
    expect(run.said('unreachable')).toHaveLength(0);
    const account = run.said('accounted')[0]!;
    expect(account.took).toEqual([loose.url]);
    expect(account.refused).toEqual([{ url: strict.url, reason: 'invalid: ephemeral event expired' }]);
    expect(strictTaken).toHaveLength(0);
  });

  it('refused for anything but its time: no clock in it, and nothing signed again at once', async () => {
    const r = await relay();
    r.refuseEvent = () => 'blocked: not on the list';
    const run = distress(guardedPool().pool, [r.url], { backoffMs: 300, maxBackoffMs: 300, clockOffset: () => 89 });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(2), 10_000);
    for (const u of run.said('unreachable')) expect(u.clock).toBeUndefined();
  });

  it('relays whose window holds neither stamp it could use: a few at once at most, then its wait', async () => {
    // The relay reads 1,000 s behind this machine; the site says the phone is 1,200 s fast. On the
    // phone's own clock the stamp is too new for the relay, and on the site's too old.
    const r = await relay();
    strfryClock(r, -1_000);
    const before: number[] = [];
    let attempts = 0;
    const controller = new AbortController();
    const run = distress(guardedPool().pool, [r.url], {
      backoffMs: 30_000,
      maxBackoffMs: 30_000,
      clockOffset: () => -1_200,
      signal: controller.signal,
      onPhase: (p) => {
        if (p.phase === 'sending') attempts = p.attempt;
      },
      sleep: async () => {
        before.push(attempts);
        controller.abort();
      }
    });
    await eventually(() => expect(before.length).toBeGreaterThanOrEqual(1), 5_000);
    expect(before[0], 'signed again at once with no end').toBeLessThanOrEqual(3);
    expect(run.said('sent')).toHaveLength(0);
    // Each refusal was said, with its cause.
    expect(run.said('unreachable').every((u) => u.clock !== undefined)).toBe(true);
  });

  it('a phone 20 minutes fast with nothing measured: told its clock is ahead', async () => {
    const r = await relay();
    strfryClock(r, -1_200);
    const run = distress(guardedPool().pool, [r.url]);
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(1));
    expect(run.said('unreachable')[0]!.clock).toEqual({ refused: 'ahead', relays: 1, others: [], measured: null, stamped: 0, next: 0, again: false });
  });
});

describe('one relay’s word about the time', () => {
  const unreachable = 'wss://relay.unreachable.example';

  it('a phone that is right, one relay ten minutes ahead, a second not reached: one relay counted, and the other’s words kept', async () => {
    for (const clockOffset of [() => 0, () => null] as DistressOptions['clockOffset'][]) {
      const wrong = await relay();
      strfryClock(wrong, 600);
      const run = distress(guardedPool().pool, [wrong.url, unreachable], { backoffMs: 300, maxBackoffMs: 300, clockOffset });
      await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(1), 10_000);
      const u = run.said('unreachable')[0]!;
      expect(u.clock).toMatchObject({ refused: 'behind', relays: 1, stamped: 0, next: 0, again: false });
      expect(u.clock!.others).toEqual([{ url: unreachable, reason: expect.stringMatching(/^connection failure/) }]);
      // Every relay's own words are still in the account of the attempt.
      expect(u.error).toMatch(/ephemeral event expired/);
      expect(u.error).toContain(unreachable);
      run.controller.abort();
    }
  });

  it('two relays refusing it for its time are two, and a third refusing for anything else is kept in its own words', async () => {
    const a = await relay();
    strfryClock(a, 90);
    const b = await relay();
    strfryClock(b, 90);
    const c = await relay();
    c.refuseEvent = () => 'rate-limited: slow down';
    const run = distress(guardedPool().pool, [a.url, b.url, c.url], { backoffMs: 300, maxBackoffMs: 300 });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(1), 10_000);
    expect(run.said('unreachable')[0]!.clock).toEqual({
      refused: 'behind',
      relays: 2,
      others: [{ url: c.url, reason: 'rate-limited: slow down' }],
      measured: null,
      stamped: 0,
      next: 0,
      again: false
    });
  });

  it('relays that disagree about which way are the most relays’ word, and the one the other way is kept in its words', async () => {
    const a = await relay();
    strfryClock(a, 600);
    const b = await relay();
    strfryClock(b, -1_200);
    const c = await relay();
    strfryClock(c, 600);
    const run = distress(guardedPool().pool, [a.url, b.url, c.url], { backoffMs: 300, maxBackoffMs: 300 });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(1), 10_000);
    expect(run.said('unreachable')[0]!.clock).toMatchObject({
      refused: 'behind',
      relays: 2,
      others: [{ url: b.url, reason: 'invalid: created_at too late' }]
    });
  });
});

describe('how often an attempt goes again at once after a refusal for its time', () => {
  /**
   * A Distress against `r` for at least `attempts` attempts, the ladder's wait taking no time: which
   * attempts went at once (no wait before them), and the stamp each went on, in seconds from this
   * machine's clock.
   */
  async function attemptsAgainst(r: LocalRelay, clockOffset: () => number | null, attempts: number) {
    const stamps: number[] = [];
    r.refuseEvent = (e) => {
      stamps.push(e.created_at - nowS());
      return 'invalid: ephemeral event expired';
    };
    const log: ('waited' | number)[] = [];
    const run = distress(guardedPool().pool, [r.url], {
      backoffMs: 30_000,
      maxBackoffMs: 30_000,
      clockOffset,
      onPhase: (p) => {
        if (p.phase === 'sending') log.push(p.attempt);
      },
      sleep: async () => {
        log.push('waited');
      }
    });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(attempts), 20_000);
    run.controller.abort();
    const atOnce = log.filter((x, i) => typeof x === 'number' && x > 1 && log[i - 1] !== 'waited') as number[];
    return { run, atOnce, stamps };
  }

  it('an offset that moves the way the relay asks on every read, fifteen attempts: at most two at once in all, never two in a row', async () => {
    let reads = 0;
    const { run, atOnce, stamps } = await attemptsAgainst(await relay(), () => 40 * ++reads, 15);
    expect(atOnce.length, `went at once on attempts ${atOnce.join(', ')}`).toBeLessThanOrEqual(RESIGN_AT_ONCE_AT_MOST);
    for (const n of atOnce) expect(atOnce, 'two at once in a row').not.toContain(n + 1);
    // An attempt that goes at once goes on the stamp its cause named, not on another read.
    const refused = run.said('unreachable');
    for (const n of atOnce) {
      const named = refused.find((u) => u.attempt === n - 1)!.clock!.next;
      expect(Math.abs(stamps[n - 1]! - named)).toBeLessThanOrEqual(2);
    }
  });

  it('an offset drifting by a second on every read is the same clock read again: nothing goes at once', async () => {
    let reads = 0;
    const { atOnce } = await attemptsAgainst(await relay(), () => 89 + reads++, 6);
    expect(atOnce).toEqual([]);
  });

  it('sent again at once only to the relays that refused it for its time: one that said rate-limited waits for the ladder', async () => {
    const a = await relay();
    const takenA = strfryClock(a, 90);
    const b = await relay();
    let toB = 0;
    b.refuseEvent = () => {
      toB++;
      return 'rate-limited: slow down';
    };
    let reads = 0;
    const waited: number[] = [];
    const run = distress(guardedPool().pool, [a.url, b.url], {
      backoffMs: 30_000,
      maxBackoffMs: 30_000,
      // Not measured when the first attempt is signed; measured by the time its refusal comes back.
      clockOffset: () => (reads++ === 0 ? null : 89),
      sleep: async (ms, signal) => {
        waited.push(ms);
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, ms);
          signal?.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    });
    await eventually(() => expect(run.said('sent').length).toBeGreaterThanOrEqual(1), 5_000);
    expect(run.said('unreachable')[0]!.clock).toMatchObject({
      relays: 1,
      others: [{ url: b.url, reason: 'rate-limited: slow down' }],
      next: 89,
      again: true
    });
    expect(run.said('sent')[0]!.attempt).toBe(2);
    expect(waited.filter((ms) => ms === 30_000), 'waited out the backoff before signing again').toHaveLength(0);
    expect(takenA).toHaveLength(1);
    expect(toB, 'sent again at once to a relay that had asked it to slow down').toBe(1);
    // The attempt that went at once says where it did not go, and why.
    await eventually(() => expect(run.said('accounted').some((x) => x.attempt === 2)).toBe(true));
    const account = run.said('accounted').find((x) => x.attempt === 2)!;
    expect(account.took).toEqual([a.url]);
    expect(account.withheld).toEqual([{ url: b.url, reason: expect.stringMatching(/^waits for the next attempt/) }]);
  });

  it('refused for anything but its time by every relay: nothing at once, whatever the offset does', async () => {
    const r = await relay();
    r.refuseEvent = () => 'rate-limited: slow down';
    let reads = 0;
    const log: ('waited' | number)[] = [];
    const run = distress(guardedPool().pool, [r.url], {
      backoffMs: 30_000,
      maxBackoffMs: 30_000,
      clockOffset: () => (reads++ === 0 ? null : 89),
      onPhase: (p) => {
        if (p.phase === 'sending') log.push(p.attempt);
      },
      sleep: async () => {
        log.push('waited');
      }
    });
    await eventually(() => expect(run.said('unreachable').length).toBeGreaterThanOrEqual(4), 10_000);
    run.controller.abort();
    expect(log.filter((x, i) => typeof x === 'number' && x > 1 && log[i - 1] !== 'waited')).toEqual([]);
  });
});

