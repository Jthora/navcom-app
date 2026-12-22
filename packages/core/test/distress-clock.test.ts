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
import { CLOCK_APPLY_FROM_SECONDS, stampNow, stampOffset } from '../src/signing-clock';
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

describe('the fix inside a Distress whose stamp moved', () => {
  /** Every Distress a stand-in pool is handed, taken at once, for `attempts` attempts. */
  async function sealed(fixAt: number, clockOffset: number | null): Promise<{ event: Event; payload: DistressPayload }> {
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
      { ackWindowMs: 5, signal: controller.signal, clockOffset: () => clockOffset }
    ).catch(() => {});
    const event = events[0]!;
    expect(event.kind).toBe(KIND_DISTRESS);
    return { event, payload: openFromGroup<DistressPayload>(WATCH, OUR_PUBKEY, event.content) };
  }

  it('moves with the stamp on a fast phone, so its age inside the message is what the phone measured', async () => {
    const fixAt = nowS() - 40;
    const { event, payload } = await sealed(fixAt, -600);
    expect(event.created_at - payload.position!.at!).toBeGreaterThanOrEqual(40);
    expect(event.created_at - payload.position!.at!).toBeLessThanOrEqual(42);
    expect(payload.position!.at).toBe(fixAt - 600);
  });

  it('stays where it was on a slow phone: its age can only read older, never younger', async () => {
    const fixAt = nowS() - 40;
    const { event, payload } = await sealed(fixAt, 90);
    expect(payload.position!.at).toBe(fixAt);
    expect(event.created_at - payload.position!.at!).toBeGreaterThanOrEqual(130);
  });

  it('is untouched where nothing was measured', async () => {
    const fixAt = nowS() - 40;
    const { payload } = await sealed(fixAt, null);
    expect(payload.position!.at).toBe(fixAt);
  });
});
