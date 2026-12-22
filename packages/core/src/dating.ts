/**
 * When another device's event happened, and the times inside it, on this device's clock (S2 decision
 * §1, `docs/design/maps/foundations/S2-S3/S2-decision.md`).
 *
 * ## Why intervals, and one anchor
 *
 * A stamp is a reading of someone else's clock, and a clock here can be minutes off, set mid-night, or
 * corrected by a measurement that is itself dropped on every sleep. Learning each sender's offset from
 * what arrives carried a step in their clock into every later reading: a phone whose clock was set back
 * ten minutes read ten minutes old for the rest of the night. So nothing here is learned that makes
 * anything younger.
 *
 * A sender writes every time inside an event on the clock its `created_at` is on (S-6,
 * `signing-clock.ts` `onEventClock`), so a difference inside one event is an interval on one clock, and
 * its skew cancels. A reader adds that interval to one moment of its own, the **anchor**:
 *
 * - **live** (heard after the relay said what it had kept was over): when it arrived, and never later
 *   than its stamp plus {@link TRANSIT_CAP_SECONDS}, so a relay holding a correct clock's event and
 *   handing it over late cannot make it read new by more than that
 * - **stored** (handed over as kept, before the relay's end-of-stored-events): its stamp, never later
 *   than it arrived, and never later than the last live sample from this sender allows. Marked *about*,
 *   and never fresh
 *
 * The fix is the anchor less the interval. **A fix with no interval has no age and is never fresh.**
 *
 * ## What cannot be known, said rather than hidden
 *
 * A fast sender's event a relay delayed reads younger by up to `min(delay, skew + 75)` (R1); a stored
 * copy from a sender never heard live reads younger by up to its stamp's lead (R2); a sender slower than
 * 75 s on a relay that takes it reads older by the excess (R5). The memo names each, and its bound.
 *
 * Pure, and reads no clock: every time comes in through {@link Evidence}. Nothing under `escalation/`
 * reads this, and nothing here reads from or writes to the ladder [invariants 2, 3].
 */

declare const SENDER: unique symbol;
/**
 * A time another device wrote, in unix seconds, on the clock it stamps its `created_at` on.
 *
 * **Opaque on purpose.** At run time it is a number; to the compiler it is not, so `now - created_at`
 * and `created_at < heard` are type errors. The only way to read one against a time of this device's is
 * {@link dateEvent}. Made with {@link senderSeconds} where an event is first read.
 */
export type SenderSeconds = { readonly [SENDER]: 'seconds on the sender’s stamp clock' };

/** Marks a number read off another device's event as on that device's clock. */
export const senderSeconds = (n: number): SenderSeconds => n as unknown as SenderSeconds;
/** The number under a sender's time: for this module, and for a reader that only orders a sender's own events. */
export const senderValue = (s: SenderSeconds): number => s as unknown as number;

declare const INTERVAL: unique symbol;
/** A difference of two times inside one event: on one clock, so the sender's skew has cancelled. Seconds. */
export type Interval = number & { readonly [INTERVAL]: true };

/**
 * How long before `later` `earlier` was, where both are times inside **one** event and so on one clock
 * (S-6): the one subtraction of a sender's times that means anything. Not a finite number where either
 * is not one.
 */
export function interval(later: SenderSeconds, earlier: SenderSeconds): Interval {
  return (senderValue(later) - senderValue(earlier)) as Interval;
}

/** A moment on this device: its wall clock and its monotonic clock, in seconds, read together. */
export interface LocalInstant {
  readonly wall: number;
  readonly mono: number;
}

/** strfry refuses an ephemeral event stamped more than 60 s behind it; 15 s more for the trip (08 R-1). */
export const TRANSIT_CAP_SECONDS = 75;
/**
 * The most negative interval read as an age: a fix a little after its own message is clock jitter; a
 * fix an hour after it is not a time at all (Adv F9).
 */
export const LEAST_INTERVAL_SECONDS = -120;
/** The longest interval read as an age (08 R-2): past a day, a time is not one this night has. */
export const LONGEST_INTERVAL_SECONDS = 86_400;
/** A stored copy is dated no later than this sender's last live sample allows, plus this for the trip. */
export const STORED_GRACE_SECONDS = 15;

/** What a reader holds about one event, to date it. */
export interface Evidence {
  /** The event's stamp. */
  created_at: SenderSeconds;
  /** When this device first received it, across every relay it came from (08 X4). */
  received: LocalInstant;
  /**
   * Handed over as kept, before a real end-of-stored-events on its subscription (`subscribe.ts`). A
   * reader with no such flag -- the box -- passes true: it then needs no word from a relay.
   */
  stored: boolean;
  /**
   * This device's measured offset, in seconds to add to its clock (positive: it is behind), or null
   * where none holds. The box passes null.
   */
  self: number | null;
  /** `recv − s` of this sender's latest live event here, or null: what bounds a stored copy (Adv F7). */
  d_last: number | null;
  /** The fix's `at`, as received: validated here. Absent where the event carries no time for its fix. */
  fixAt?: unknown;
  /** Deadlines and presses inside it, as received: validated here. */
  deadlines?: { until?: unknown; expected_until?: unknown; checked_in_at?: unknown };
}

/** How an event's anchor was found. */
export type SentBasis =
  /** Heard live: its arrival, capped by its stamp. */
  | 'live'
  /** Handed over as kept: its stamp, bounded by its arrival and this sender's last live sample. */
  | 'about'
  /** Kept, from a sender never heard live here, its stamp ahead of its arrival: no clock time can be said. */
  | 'about-untimed';

/** An event dated on this device's clock. */
export interface Dated {
  /** When it was sent, on this device's clock: the anchor every time inside it is read from. */
  sent: LocalInstant;
  sentBasis: SentBasis;
  /** When its fix was taken, on this device's clock; null where its age cannot be known. */
  fix: LocalInstant | null;
  fixBasis: 'taken' | 'unknown';
  /** The time they gave to be back (presence `until`), on this device's clock. */
  until?: LocalInstant;
  /** The time they gave to be back on a sign-on restated, on this device's clock. */
  expected_until?: LocalInstant;
  /** When a check-in was pressed (`checked_in_at`), on this device's clock. */
  pressed?: LocalInstant;
  /**
   * `recv − s` for a live event: what the next stored copy from this sender is bounded by (`d_last`).
   * Null for a stored one, which is no sample.
   */
  sample: number | null;
}

/** `t` moved by `seconds` on both of this device's clocks. */
export function shifted(t: LocalInstant, seconds: number): LocalInstant {
  return { wall: t.wall + seconds, mono: t.mono + seconds };
}

/** A finite number, or null. */
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * An event on this device's clock (S2 decision §1.3).
 *
 * Four things hold by construction, and `dating.enumeration.test.ts` holds each against a corpus:
 * - **the anchor is never later than receipt**, so a wrong offset, a sender's clock or a relay can only
 *   make a reading older or leave it as it is against receipt
 * - **an interval read as an age is never negative**: a fix is never dated after its own message
 * - **a stored copy is never live**
 * - **an event with no readable fix time has no fix time**, and reads as never fresh
 */
export function dateEvent(e: Evidence): Dated {
  const stamp = finite(senderValue(e.created_at));
  const recv = e.received;
  const self = finite(e.self) ?? 0;
  // The stamp in this device's frame. A stamp that is not a number has no frame: it is kept, untimed.
  const s = stamp === null ? Infinity : stamp - self;

  let wall: number;
  let sentBasis: SentBasis;
  let sample: number | null = null;
  if (!e.stored && stamp !== null) {
    wall = Math.min(recv.wall, s + TRANSIT_CAP_SECONDS);
    sentBasis = 'live';
    sample = recv.wall - s;
  } else {
    const last = finite(e.d_last);
    wall = Math.min(recv.wall, s, last === null ? Infinity : s + last + STORED_GRACE_SECONDS);
    sentBasis = last === null && !(s <= recv.wall) ? 'about-untimed' : 'about';
  }
  const sent: LocalInstant = { wall, mono: recv.mono - (recv.wall - wall) };

  // The fix: the anchor less the interval its sender measured, or nothing at all.
  let fix: LocalInstant | null = null;
  const at = finite(e.fixAt);
  if (stamp !== null && at !== null) {
    const i = interval(e.created_at, senderSeconds(at));
    if (i >= LEAST_INTERVAL_SECONDS && i <= LONGEST_INTERVAL_SECONDS) fix = shifted(sent, -Math.min(Math.max(i, 0), LONGEST_INTERVAL_SECONDS));
  }

  const dated: Dated = { sent, sentBasis, fix, fixBasis: fix ? 'taken' : 'unknown', sample };
  if (stamp !== null && e.deadlines) {
    // What was left when it was sent, from when it was sent (08 R-3).
    const until = finite(e.deadlines.until);
    if (until !== null) dated.until = shifted(sent, until - stamp);
    const expected = finite(e.deadlines.expected_until);
    if (expected !== null) dated.expected_until = shifted(sent, expected - stamp);
    const pressed = finite(e.deadlines.checked_in_at);
    if (pressed !== null) dated.pressed = shifted(sent, -Math.min(Math.max(stamp - pressed, 0), LONGEST_INTERVAL_SECONDS));
  }
  return dated;
}

/**
 * How long ago `t` was, at `now`, in seconds: the longer of wall and monotonic time elapsed, so a wall
 * clock set back never makes anything younger, and never less than nothing (D6).
 */
export function age(t: LocalInstant, now: LocalInstant): number {
  const wall = now.wall - t.wall;
  const mono = now.mono - t.mono;
  const a = Math.max(Number.isFinite(wall) ? wall : 0, Number.isFinite(mono) ? mono : 0);
  return a > 0 ? a : 0;
}

/** One event as {@link supersedes} orders it. */
export interface Ordered {
  created_at: SenderSeconds;
  sent: LocalInstant;
  sentBasis: SentBasis;
}

/**
 * Whether `next` is a newer event from the same sender than `held` (S2 decision §2.3).
 *
 * **A stamp is not an order once a sender's clock can step**, and the measured clock steps a corrected
 * phone's stamps by design. So:
 * - two live events whose anchors fall within {@link TRANSIT_CAP_SECONDS} of each other are ordered by
 *   their stamps only where the stamps and the anchors agree within it -- no step lies between them;
 *   otherwise by anchor, which is arrival: a stand-down signed 30 s after a back step of 600 s is newer
 * - two stored copies, by their stamps
 * - a stored copy over a live event only where it is newer by its stamp **and** anchored later: a
 *   relay handing the same copies over again moves nothing, and a fast sender's kept copy never displaces
 *   what was heard live on its arrival alone (T5; property J)
 * - a live event over a stored copy where it is anchored later
 *
 * A tie keeps what is held.
 */
export function supersedes(next: Ordered, held: Ordered): boolean {
  const dC = senderValue(next.created_at) - senderValue(held.created_at);
  const dA = next.sent.wall - held.sent.wall;
  const nextLive = next.sentBasis === 'live';
  const heldLive = held.sentBasis === 'live';
  if (!nextLive && !heldLive) return dC > 0;
  if (!nextLive) return dC > 0 && dA > 0;
  if (!heldLive) return dA > 0 || (dA === 0 && dC > 0);
  if (Math.abs(dA) <= TRANSIT_CAP_SECONDS && Math.abs(dC - dA) <= TRANSIT_CAP_SECONDS) return dC > 0;
  return dA > 0;
}
