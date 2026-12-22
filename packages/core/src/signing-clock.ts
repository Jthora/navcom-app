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
