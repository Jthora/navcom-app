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
 *
 * **And never on one relay's word.** A relay that says the stamp is too old is saying something about
 * its own clock as much as this phone's, and one relay with a wrong clock beside another that could
 * not be reached would have sent a person whose phone was right into its settings, with the second
 * relay's words gone from the screen. The phone's clock is said to be wrong only where the site's
 * time says so, or more than one relay does; otherwise the line is each relay's own words. Other
 * relays' words are never dropped from it.
 */
import { CLOCK_APPLY_FROM_SECONDS, type ClockCause } from '@navcom/core';

/** A relay by its host, which is what a person can recognise. */
function host(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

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

/**
 * Whether this phone's clock may be said to be wrong: the site's time says so, or, with nothing
 * measured, more than one relay does.
 */
const phoneWrong = (c: ClockCause): boolean => agrees(c) || (c.measured === null && (c.relays ?? 0) >= 2);

/** The relays that refused it for anything else, in their own words, or nothing. */
function also(c: ClockCause): string {
  const others = c.others ?? [];
  return others.length === 0 ? '' : ` Other relays: ${others.map((o) => `${host(o.url)}: ${o.reason}`).join('; ')}.`;
}

/** What goes next, where it goes at once: on which clock, and never as delivery. */
const againLine = (c: ClockCause): string =>
  ` Sending again now, on ${c.next === 0 ? 'this phone’s own clock' : 'the site’s time'}.`;

/** What is wrong with this phone's clock, as far as it is known. */
function what(c: ClockCause): string {
  const way = c.refused === 'behind' ? 'behind' : 'ahead';
  const m = c.measured;
  if (m === null) return `this phone’s clock is ${way}, by more than the relays allow`;
  // Measured off the way the relays say: by how much, and whether they refused even the site's time.
  if (agrees(c)) {
    const they = (c.relays ?? 0) === 1 ? 'the relay' : 'the relays';
    return `this phone’s clock is about ${span(m)} ${way}${c.stamped !== 0 ? `, and ${they} refused even the site’s time` : ''}`;
  }
  // Measured, and it does not read that way: the relays' clock, or the measurement, is what is off.
  return `the relays say this phone’s clock is ${way}, though by the site’s it reads ${reads(m)}`;
}

/**
 * The line for an attempt no relay took because of its time, where it may be said as that: the
 * phone's clock is wrong ({@link phoneWrong}), or more than one relay says so against the site's time.
 * Null where it is one relay's word: say each relay's own, as {@link unreachableLine} does.
 */
export function clockLine(attempt: number, c: ClockCause): string | null {
  if (!phoneWrong(c) && (c.relays ?? 0) < 2) return null;
  const head = `Attempt ${attempt} — refused: ${what(c)}.${also(c)}`;
  if (c.again) return `${head}${againLine(c)}`;
  // Already signed on the site's time, or the site does not read the phone that way: changing its
  // setting is not what helps, and saying so would send somebody into their settings for nothing.
  const settingHelps = c.measured === null || (agrees(c) && c.stamped === 0);
  return settingHelps
    ? `${head} Set the time to automatic — it keeps trying by itself — or reach somebody another way.`
    : `${head} It keeps trying by itself — reach somebody another way.`;
}

/**
 * What the Distress screen says of an attempt no relay took: the cause in plain words where its time
 * was the cause and that may be said ({@link clockLine}), and otherwise every relay's own words --
 * with that the next goes at once, where it does.
 */
export function unreachableLine(p: { attempt: number; error: string; clock?: ClockCause }): string {
  const plain = `Attempt ${p.attempt} — no relay took it: ${p.error}`;
  if (!p.clock) return plain;
  return clockLine(p.attempt, p.clock) ?? (p.clock.again ? `${plain}.${againLine(p.clock)}` : plain);
}
