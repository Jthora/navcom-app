/**
 * A `Distress` the operator stopped on this phone, and what is true after it.
 *
 * Stopping only ends the sending here. Nothing goes to the watch [`operator.standDownDistress`]: a
 * stop can be forced, so a stop must never close anything, and the watch goes on seeing the Distress
 * until a person there deals with it [invariant 2]. The screen used to say *"Stopped. Nobody
 * answered. Anyone already paged wasn't told it stopped."*, which told somebody who had stopped a
 * mistaken Distress nothing about the watch, that still believed they needed help and was going to
 * try to reach them.
 *
 * So the stop is recorded, by which run it ended, and the screen says what follows from it.
 *
 * Here rather than in the session, because only the Distress screen's hold records it and only that
 * screen reads it. In memory, like the run it is about: a reload ends both.
 */
import type { DistressPhase } from '@navcom/core';

/** When the run this phone's person stopped was raised, or null. */
let stopped = $state<number | null>(null);

export const yourStop = {
  /** The hold on the Distress screen, as it fires, and nothing else. */
  record(raisedAt: number | null): void {
    stopped = raisedAt;
  },

  /** Whether the run raised at `raisedAt` is the one stopped here. A new run is never it. */
  was(raisedAt: number | null): boolean {
    return raisedAt !== null && stopped === raisedAt;
  }
};

/**
 * Whether anything this run heard says it got out to where the watch listens: a relay took an
 * attempt, or may have it, or the watch, its agent or a person answered.
 *
 * Not proof that a person saw it. It decides only between *the watch still sees your Distress* and
 * *no relay confirmed taking it*, so neither is said where it is not true.
 */
export function gotOut(phases: readonly DistressPhase[]): boolean {
  return phases.some((p) => {
    switch (p.phase) {
      case 'sent':
      case 'agent-holding':
      case 'watch-status':
      case 'watch-exhausted':
      case 'human-unconfirmed':
      case 'acknowledged-earlier':
      case 'acknowledged':
        return true;
      case 'accounted':
        return p.took.length > 0 || p.unconfirmed.length > 0;
      default:
        return false;
    }
  });
}
