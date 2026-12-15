/**
 * What the watch's board hands an internal mission, one signal at a time [`board.svelte.ts` `apply`].
 *
 * The board folds every signal it can open into what it shows, exactly as before. Alongside, while
 * this device holds an open internal mission on the watch, a sign-on is checked against the roster,
 * and anything from a member on the team updates their last-known record. Nothing here changes what
 * the board shows or decides, and nothing here can stop it: every failure is swallowed, because the
 * board is where a `Distress` is read [invariant 2].
 */

import type { Position } from '@navcom/core';
import { openMission, purgeExpired } from './mission';
import { admit, keptFor } from './roster';
import { noteHeard } from './last-known';

/** A signal's type, as the board read it: `on-station`, `routine`, `position`, a `distress`, and the rest. */
type Signal = string;

let purgedAt = 0;

export function internalHeard(type: Signal, from: string, callsign: string, payload: Record<string, unknown>, said: number, fix: Position | null): void {
  try {
    const now = Math.floor(Date.now() / 1000);
    // At most once a minute: past their keeping, a closed mission's records go even if nobody looks.
    if (now - purgedAt >= 60) {
      purgedAt = now;
      purgeExpired(now);
    }
    const mission = openMission();
    if (!mission) return;
    if (type === 'on-station') admit(mission, from, callsign, payload.join, said);
    if (keptFor(mission.id, from)) noteHeard(mission.id, from, callsign, type, payload, said, fix);
  } catch (e) {
    console.error('[internal] could not note a signal for the mission:', e);
  }
}

/**
 * The name the watch's public state gives its holder: none while this device holds an open internal
 * mission. The state stays readable before anybody signs on [invariant 9], and says a person holds
 * the watch, without saying who.
 */
export function shownHolder(callsign: string): string | null {
  try {
    return openMission() ? null : callsign;
  } catch {
    return null;
  }
}
