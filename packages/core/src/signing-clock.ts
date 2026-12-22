/**
 * The time a phone writes on what it signs, when what it signs has to arrive inside a window.
 *
 * Every relay in the commons runs strfry, which refuses an ephemeral event stamped more than 60 s
 * behind its own clock (`rejectEphemeralEventsOlderThanSeconds`, read in `src/events.cpp`,
 * `verifyEventTimestamp`, 2026-12-22), and anything stamped more than 900 s ahead of it. So a phone
 * whose clock runs a minute slow has every `Distress` it sends refused, on every attempt, however
 * long it keeps trying: re-signing on the same wrong clock is the same refusal. Nothing told the
 * operator why.
 *
 * The phone learns how far off its clock is from a clock it already trusts (the site that served
 * it, `web/src/lib/terminal/measured-clock.ts`), and the time-sensitive signals it signs are
 * stamped on that measurement. Two rules keep the correction from making anything worse than no
 * correction:
 *
 * - **Nothing moves for a small offset.** Under {@link CLOCK_APPLY_FROM_SECONDS} a stamp is the
 *   phone's own clock, exactly as before: a measurement good to a second or two moves nothing a
 *   relay or a reader would notice, and an unmoved stamp is one fewer thing to reason about
 * - **A stamp moves by no more than was measured**, and the caller hands over the measurement's
 *   bound nearest zero, so a stamp is never put further into the future than the measurement proves
 *
 */

/**
 * How far off a phone's clock must be measured before a stamp is moved.
 *
 * Under it, the phone's clock is used as it reads. Half of strfry's 60 s, so a phone the correction
 * leaves alone still has 30 s for transit and for the relay's own error.
 */
export const CLOCK_APPLY_FROM_SECONDS = 30;

/**
 * How many attempts of one `Distress` may go at once, on another stamp, after a refusal for their
 * time, rather than after the ladder's wait.
 *
 * Two are what the cases need: a measurement that lands after an attempt was signed, and a
 * measurement the relays refuse in the direction it moved the stamp, so the next goes on the phone's
 * own clock. Past that, a stamp the relays keep refusing is no longer the phone's to fix by sending
 * faster, and the ladder's backoff is what keeps a phone that cannot be helped from flooding relays
 * that are already refusing it. An attempt sent at once is never followed by another at once.
 */
export const RESIGN_AT_ONCE_AT_MOST = 2;

/**
 * The whole seconds to add to this phone's clock when stamping, from its measured offset (positive:
 * the phone is behind). Zero where nothing has been measured, or the offset is too small to move.
 */
export function stampOffset(measured: number | null | undefined): number {
  if (typeof measured !== 'number' || !Number.isFinite(measured)) return 0;
  const whole = Math.trunc(measured);
  return Math.abs(whole) < CLOCK_APPLY_FROM_SECONDS ? 0 : whole;
}

/** Now, as a stamp: this phone's clock, moved by {@link stampOffset} of what was measured. */
export function stampNow(measured: number | null | undefined, nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000) + stampOffset(measured);
}

/*
 * ## One clock inside an event (S2 S-6)
 *
 * Once `created_at` is stamped on the measured clock, a time a phone keeps on its own clock and seals
 * inside the payload -- when a check-in was pressed, when a fix was taken, when they said they would be
 * back -- is on another clock than the stamp beside it, by the whole correction. Every reader that
 * subtracts one from the other reads the difference as an age or a deadline, so a phone measured ten
 * minutes slow had its check-in read ten minutes early and its fix ten minutes old.
 *
 * So every time inside an event is written on the clock its `created_at` is stamped on, from one read
 * of that clock: a moment before the event as `created_at` less how long ago it was, as this phone
 * measured that; a time after it (a deadline) moved by the same offset as the stamp. A difference inside
 * one event is then an interval on one clock, and a reader adds it to a time of its own.
 */

/**
 * A moment this phone noted, on its own clocks, so a time inside an event can be said as how long ago
 * it was rather than as a reading of a wall clock that may have been set since.
 */
export interface Moment {
  /** Its wall clock, in whole unix seconds: the number a payload carries for it. */
  at: number;
  /** Its monotonic clock then, in milliseconds, where the page that noted it is still the one running. */
  mono?: number;
  /** This phone's measured offset then, in seconds (positive: behind), or null where none held. */
  measured?: number | null;
}

/** One read of the clock, for one event: its `created_at`, and every time inside it on the same clock. */
export interface EventClock {
  readonly created_at: number;
  /** The seconds added to this phone's clock for the stamp. */
  readonly offset: number;
  /**
   * A moment before this event, on this phone's wall clock, as a time on the event's clock: `created_at`
   * less how long ago it was. Never after `created_at`. A value that is not a finite number is handed
   * back as it came, for a reader to read as unknown.
   */
  past(at: number): number;
  /** A time after this event -- a deadline -- on its clock: moved by the stamp's offset. */
  ahead(at: number): number;
}

/**
 * The clock one event is sealed on.
 *
 * - `offset`: what the stamp adds to this phone's clock ({@link stampOffset} of the measurement, or
 *   whatever a `Distress` attempt was stamped with)
 * - `measured`: the measurement this read gave, unthresholded, or null
 * - `wallMs`, `monoMs`: this phone's clocks now, read together
 * - `moment`: what this page noted about a time it holds, where it noted it
 *
 * How long ago a moment was is the longest of three readings, each of which can only undercount: wall
 * time elapsed (a clock set back since undercounts it), monotonic time elapsed (stops while a phone
 * sleeps, on some), and, where both ends were measured, wall time corrected by each end's measurement,
 * which is true time elapsed whatever the wall did. The third is read from the measurements themselves,
 * not from the stamps, since a stamp under {@link CLOCK_APPLY_FROM_SECONDS} is not moved and would add
 * up to that much false age. Never negative: a moment this phone dates after now is now.
 */
export function eventClock(o: {
  offset: number;
  measured?: number | null;
  wallMs: number;
  monoMs?: number;
  moment?: (at: number) => Moment | undefined;
}): EventClock {
  const offset = Number.isFinite(o.offset) ? Math.trunc(o.offset) : 0;
  const nowS = Math.floor(o.wallMs / 1000);
  const created_at = nowS + offset;
  const measured = typeof o.measured === 'number' && Number.isFinite(o.measured) ? o.measured : null;
  return {
    created_at,
    offset,
    past(at: number): number {
      if (typeof at !== 'number' || !Number.isFinite(at)) return at;
      let ago = nowS - at;
      const m = o.moment?.(at);
      if (m) {
        if (typeof m.mono === 'number' && typeof o.monoMs === 'number' && Number.isFinite(m.mono) && Number.isFinite(o.monoMs)) {
          ago = Math.max(ago, Math.floor((o.monoMs - m.mono) / 1000));
        }
        if (typeof m.measured === 'number' && Number.isFinite(m.measured) && measured !== null) {
          ago = Math.max(ago, nowS + measured - (at + m.measured));
        }
      }
      return created_at - Math.max(0, ago);
    },
    ahead(at: number): number {
      return typeof at === 'number' && Number.isFinite(at) ? at + offset : at;
    }
  };
}

/**
 * Every time a payload carries, by its field, and which way it points from the event: a moment before it
 * (`past`), or a time after it (`ahead`). `at` is a fix's own, inside `position`.
 *
 * A field holding a time that is added to any payload belongs here, or it is sealed on the phone's own
 * clock beside a stamp on the measured one; `signing-clock.test.ts` reads the payload types and fails on
 * a time field that is not.
 */
export const SEALED_TIMES = {
  checked_in_at: 'past',
  seen_at: 'past',
  since: 'past',
  expected_until: 'ahead',
  until: 'ahead',
  'position.at': 'past'
} as const;

/**
 * A payload with every time inside it on its event's clock ({@link SEALED_TIMES}): a copy, the rest of
 * it untouched. What does not hold a time where one is named is left alone.
 */
export function onEventClock<P>(payload: P, clock: EventClock): P {
  if (payload === null || typeof payload !== 'object') return payload;
  const out: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
  for (const [field, way] of Object.entries(SEALED_TIMES)) {
    if (field === 'position.at') continue;
    const t = out[field];
    if (typeof t === 'number' && Number.isFinite(t)) out[field] = way === 'past' ? clock.past(t) : clock.ahead(t);
  }
  const fix = out.position;
  if (fix !== null && typeof fix === 'object' && typeof (fix as { at?: unknown }).at === 'number') {
    const at = (fix as { at: number }).at;
    if (Number.isFinite(at)) out.position = { ...(fix as object), at: clock.past(at) };
  }
  return out as P;
}

/**
 * Which way a relay says an event's time is wrong: `behind` when the stamp is too old for it, `ahead`
 * when it is too far in the future.
 */
export type ClockRefusal = 'behind' | 'ahead';

/*
 * The words relays use, matched as their own words and nothing looser.
 *
 * strfry: `invalid: ephemeral event expired` and `invalid: created_at too early` (too old for it),
 * `invalid: created_at too late` (too far ahead), `src/events.cpp`. khatru's policies: `event too
 * old`, `event too much in the future`. Other relays say "N seconds in the future" or "too far in the past".
 * Anything else -- `blocked:`, `rate-limited:`, a timeout -- is not about the clock, and reading it as
 * the clock would send an operator to change a setting that was never the problem.
 */
const BEHIND = /ephemeral event expired|created_at too early|\bevent too old\b|too far in the past/i;
const AHEAD = /created_at too late|too (?:much |far )?in the future|\bin the future\b|too far ahead/i;

/** Whether a relay's refusal is about the event's time, and which way; null when it is about anything else. */
export function clockRefusalOf(reason: unknown): ClockRefusal | null {
  if (typeof reason !== 'string' || reason === '') return null;
  if (BEHIND.test(reason)) return 'behind';
  if (AHEAD.test(reason)) return 'ahead';
  return null;
}

/** Why no relay took an attempt, where the reason was its time. */
export interface ClockCause {
  /** Which way the relays said its time is wrong: the most relays' word. */
  refused: ClockRefusal;
  /**
   * How many relays refused it for its time, that way. One relay's word is about that relay's clock as
   * much as this phone's: a reader says the phone's clock is wrong only where the measurement says so,
   * or where more than one relay does.
   */
  relays: number;
  /**
   * Every other relay that did not take it, in its own words: refused for anything else, not reached,
   * not confirmed, or never sent. Never dropped for being beside a clock: `rate-limited:` is what
   * somebody needs to read next to `ephemeral event expired`.
   */
  others: { url: string; reason: string }[];
  /**
   * This phone's clock as measured when they said it, in whole seconds to add to it (positive:
   * behind), as the caller measured it; null where it has never been measured.
   */
  measured: number | null;
  /** How far the refused attempt's stamp was moved from this phone's clock, in seconds. */
  stamped: number;
  /** How far the next attempt's will be. */
  next: number;
  /**
   * Whether the next attempt goes at once rather than after the wait: it is stamped differently, the
   * way the relays asked for, on a stamp that has not gone at once before in this `Distress`.
   */
  again: boolean;
}
