/**
 * What the Distress screen says when no relay took an attempt because of this phone's clock.
 *
 * The screen said `no relay took it:` and each relay's own words -- `invalid: ephemeral event
 * expired` -- on every attempt, to somebody who could do nothing with that, while the one thing they
 * could do was in the phone's settings. Now it says the cause in plain words, what to do about it,
 * and that there are other ways to reach somebody [invariant 2]: it may fail, never silently, and
 * never as a riddle.
 *
 * Never warmer than the truth. A refused attempt is said as refused; that the next one goes at once
 * on another stamp is said as that, and never as delivery.
 */
import { CLOCK_APPLY_FROM_SECONDS, type ClockCause } from '@navcom/core';

/** A span of seconds, said the way a person would: about 3 minutes, about 2 hours. */
export function span(seconds: number): string {
  const s = Math.abs(Math.round(seconds));
  if (s < 120) return `${s} seconds`;
  if (s < 2 * 3600) return `${Math.round(s / 60)} minutes`;
  if (s < 2 * 86_400) return `${Math.round(s / 3600)} hours`;
  return `${Math.round(s / 86_400)} days`;
}

/** How this phone's clock reads by the site's, in words. */
function reads(m: number): string {
  if (Math.abs(m) < CLOCK_APPLY_FROM_SECONDS) return 'right';
  return `about ${span(m)} ${m > 0 ? 'behind' : 'ahead'}`;
}

/** Whether the site's time says this phone is off the way the relays say, by enough to matter. */
const agrees = (c: ClockCause): boolean =>
  c.measured !== null && (c.refused === 'behind' ? c.measured : -c.measured) >= CLOCK_APPLY_FROM_SECONDS;

/** What is wrong with this phone's clock, as far as it is known. */
function what(c: ClockCause): string {
  const way = c.refused === 'behind' ? 'behind' : 'ahead';
  const m = c.measured;
  if (m === null) return `this phone’s clock is ${way}, by more than the relays allow`;
  // Measured off the way the relays say: by how much, and whether they refused even the site's time.
  if (agrees(c)) {
    return `this phone’s clock is about ${span(m)} ${way}${c.stamped !== 0 ? ', and the relays refused even the site’s time' : ''}`;
  }
  // Measured, and it does not read that way: the relays' clock, or the measurement, is what is off.
  return `the relays say this phone’s clock is ${way}, though by the site’s it reads ${reads(m)}`;
}

/** The line for an attempt no relay took because of its time. */
export function clockLine(attempt: number, c: ClockCause): string {
  const head = `Attempt ${attempt} — refused: ${what(c)}.`;
  if (c.again) {
    return `${head} Sending again now, on ${c.next === 0 ? 'this phone’s own clock' : 'the site’s time'}.`;
  }
  // Already signed on the site's time, or the site does not read the phone that way: changing its
  // setting is not what helps, and saying so would send somebody into their settings for nothing.
  const settingHelps = c.measured === null || (agrees(c) && c.stamped === 0);
  return settingHelps
    ? `${head} Set the time to automatic — it keeps trying by itself — or reach somebody another way.`
    : `${head} It keeps trying by itself — reach somebody another way.`;
}
