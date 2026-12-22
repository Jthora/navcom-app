/**
 * One sender's events in order, whatever order they arrive in (S2 decision AC3, §2.3).
 *
 * Eighteen messages from one sender, each with a true time it was signed, a stamp clock that steps
 * between messages (a measurement landing, a clock set, a measurement dropped), live or kept, and a
 * delay; every delivery order of length three or less, repeats included (18 + 18² + 18³ = 6,174). After
 * each delivery the holder -- as presence holds a peer's heartbeat -- is checked against a written
 * oracle on the true time line:
 *
 * - **an id is dated once**: a repeat from another relay moves nothing (T4)
 * - **nothing newer is lost by more than the reader can know**: what is held was signed no more than
 *   75 s before the newest event heard live, plus what the held one's own reading may be young by --
 *   R1 for a live one, `min(delay, skew + 75)`; its lead for a kept one. Both are zero for a correct
 *   clock heard promptly, where the memo's bound is 75 s exactly
 * - **payload order**: a stand-down signed after a beat is applied after it, including 20 s after a
 *   back step of 600 s (Adv F8)
 * - **a kept copy never displaces a live one on its arrival alone** (Eng S4), unless a step in the
 *   sender's clock lies between them, which no reader can see: then it is still *about*, and never
 *   fresh (R2)
 */
import { describe, expect, it } from 'vitest';
import { dateEvent, senderSeconds, senderValue, supersedes, type Dated, type LocalInstant, type Ordered } from '../src/dating';

const T0 = 1_800_000_000;
interface Message {
  id: number;
  /** True time it was signed. */
  signed: number;
  /** Its stamp clock against true time. */
  k: number;
  /** How long after signing it arrives, at the earliest. */
  d: number;
  stored: boolean;
  kind: 'beat' | 'stand-down';
}
/** [k, d, stored] for each: a forward step of 600 at 3, back at 6, slow 50, measured 33, fast 900, back. */
const SCHEDULE: [number, number, boolean][] = [
  [0, 0, false],
  [0, 5, false],
  [0, 30, true],
  [600, 0, false],
  [600, 74, false],
  [600, 5, true],
  [0, 0, false],
  [0, 5, false],
  [-50, 30, false],
  [-50, 0, true],
  [33, 74, false],
  [33, 0, false],
  [900, 30, false],
  [900, 5, true],
  [0, 0, false],
  [-60, 74, false],
  [0, 240, false],
  [0, 0, true]
];
const MESSAGES: Message[] = SCHEDULE.map(([k, d, stored], id) => ({
  id,
  signed: T0 + 20 * id,
  k,
  d,
  stored,
  kind: id === 7 ? 'stand-down' : 'beat'
}));
const BEAT_BEFORE = 6;
const STAND_DOWN = 7;

const here = (wall: number): LocalInstant => ({ wall, mono: wall - T0 });

interface Held {
  m: Message;
  dated: Dated;
  received: number;
}

/** Every sequence of `length` deliveries over the messages, repeats included. */
function* sequences(length: number): Generator<number[]> {
  if (length === 0) return yield [];
  for (const rest of sequences(length - 1)) for (let j = 0; j < MESSAGES.length; j++) yield [...rest, j];
}

/** The violations of the oracle over one delivery order, holding by `newer`. */
function deliver(order: number[], newer: (next: Ordered, held: Ordered) => boolean = supersedes): string[] {
  const found: string[] = [];
  let held: Held | null = null;
  let dLast: number | null = null;
  let liveAt: number | null = null;
  let received = -Infinity;
  const seen = new Set<number>();
  const firstDated = new Map<number, Dated>();
  let newestLive: Message | null = null;
  for (const id of order) {
    const m = MESSAGES[id]!;
    received = Math.max(received, m.signed + m.d);
    // A repeat from another relay: dropped by id, as a subscription drops it.
    if (seen.has(id)) {
      if (held && firstDated.has(held.m.id) && firstDated.get(held.m.id) !== held.dated) found.push(`id ${held.m.id} re-dated`);
      continue;
    }
    seen.add(id);
    const created = m.signed + m.k;
    const dated = dateEvent({
      created_at: senderSeconds(created),
      received: here(received),
      stored: m.stored,
      self: null,
      d_last: dLast,
      fixAt: created
    });
    firstDated.set(id, dated);
    if (dated.sentBasis === 'live' && (liveAt === null || dated.sent.wall >= liveAt)) {
      liveAt = dated.sent.wall;
      dLast = dated.sample;
    }
    const before = held;
    const next = { created_at: senderSeconds(created), sent: dated.sent, sentBasis: dated.sentBasis };
    if (!held || newer(next, { created_at: senderSeconds(held.m.signed + held.m.k), sent: held.dated.sent, sentBasis: held.dated.sentBasis })) {
      held = { m, dated, received };
    }
    if (!m.stored && (!newestLive || m.signed > newestLive.signed)) newestLive = m;

    const h = held!;
    // Nothing newer lost by more than the reader can know.
    if (newestLive) {
      const young = h.dated.sentBasis === 'live' ? Math.min(h.received - h.m.signed, Math.max(h.m.k, 0) + 75) : Math.max(h.m.k, 0);
      if (h.m.signed < newestLive.signed - 75 - young) {
        found.push(`held ${h.m.id} signed ${newestLive.signed - h.m.signed} s before ${newestLive.id}, heard live`);
      }
    }
    // Payload order.
    if (seen.has(STAND_DOWN) && !MESSAGES[STAND_DOWN]!.stored && h.m.id === BEAT_BEFORE) found.push('a beat applied after the stand-down signed after it');
    // A kept copy over a live one.
    if (before && before.dated.sentBasis === 'live' && h !== before && h.dated.sentBasis !== 'live') {
      if (!(h.m.signed > before.m.signed || h.m.k !== before.m.k)) found.push(`kept ${h.m.id} displaced live ${before.m.id} on its arrival alone`);
    }
  }
  return found;
}

describe('one sender’s events, in every delivery order of three or less (AC3)', () => {
  it('holds the oracle after every delivery', () => {
    let orders = 0;
    const violations: string[] = [];
    for (const length of [1, 2, 3])
      for (const order of sequences(length)) {
        orders++;
        for (const v of deliver(order)) if (violations.length < 20) violations.push(`${order.join(',')}: ${v}`);
      }
    expect(orders).toBe(18 + 18 ** 2 + 18 ** 3);
    expect(violations).toEqual([]);
  });

  it('kills ordering by the stamp across a step, and by arrival alone', () => {
    const all = (newer: (next: Ordered, held: Ordered) => boolean) => {
      const out: string[] = [];
      for (const length of [1, 2, 3]) for (const order of sequences(length)) out.push(...deliver(order, newer));
      return out;
    };
    // By the stamp alone: the stand-down signed after the correction is stamped before the fast beat.
    const byStamp = (next: Ordered, held: Ordered) => senderValue(next.created_at) > senderValue(held.created_at);
    expect(all(byStamp).some((v) => v.includes('heard live'))).toBe(true);
    // By arrival alone: a beat that arrives after the stand-down signed after it is applied last.
    const byArrival = (next: Ordered, held: Ordered) => next.sent.wall > held.sent.wall;
    expect(all(byArrival).some((v) => v.includes('stand-down'))).toBe(true);
  });

  it('a stand-down signed 20 s after a back step of 600 s is newer, in either order', () => {
    for (const order of [
      [3, 6, 7],
      [3, 7, 6],
      [7, 3, 6],
      [6, 7, 3]
    ]) {
      expect(deliver(order), order.join(',')).toEqual([]);
    }
  });
});
