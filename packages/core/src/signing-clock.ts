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
