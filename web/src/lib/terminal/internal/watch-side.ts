/**
 * What the watch's board hands an internal mission, one signal at a time [`board.svelte.ts` `apply`].
 *
 * The board folds every signal it can open into what it shows, exactly as before. Alongside, while
 * this device holds an open internal mission on the watch, a sign-on is checked against the roster,
 * and anything from a member on the team updates their last-known record. Nothing here changes what
 * the board shows or decides, and nothing here can stop it: every failure is swallowed, because the
 * board is where a `Distress` is read [invariant 2].
 */

import { DEFAULT_LIFETIMES, readSpot, type BoardEntry, type Lifetimes, type Position, type SpotPayload } from '@navcom/core';
import { openMission, purgeExpired } from './mission';
import { admit, keptFor, rosterOf } from './roster';
import { lastKnownOf, noteHeard, type LastKnown } from './last-known';

/** A signal's type, as the board read it: `on-station`, `routine`, `position`, a `distress`, and the rest. */
type Signal = string;

let purgedAt = 0;

/**
 * Spot reports heard while this page holds the board: in memory only, and gone with the board, a
 * reload, or after twelve hours [anti-pattern: persist the board for history]. Anybody's is kept —
 * a spot is about a place, never a person — and each says who sent it.
 */
const SPOT_SECONDS = 12 * 3600;
let heardSpots: { from: string; callsign: string; spot: SpotPayload; heardAt: number }[] = [];
export function spotsHeard(now: number = Math.floor(Date.now() / 1000)) {
  return heardSpots.filter((s) => now - s.heardAt < SPOT_SECONDS);
}
export function forgetSpots(): void {
  heardSpots = [];
}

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
    if (type === 'spot') {
      const spot = readSpot(payload);
      if (spot) heardSpots = [{ from, callsign, spot, heardAt: now }, ...heardSpots.filter((s) => now - s.heardAt < SPOT_SECONDS)].slice(0, 100);
      return;
    }
    if (type === 'on-station') admit(mission, from, callsign, payload.join, said);
    if (keptFor(mission.id, from)) noteHeard(mission.id, from, callsign, type, payload, said, fix);
  } catch (e) {
    console.error('[internal] could not note a signal for the mission:', e);
  }
}

/**
 * The private team open on this watch, as its board reads it (the field bench, 2026-12).
 *
 * **Its grace.** The team's members were told it in their link, and the team panel marks them past their
 * time by it; the board used the watch's default (30 minutes), so with 15 the panel said "past their
 * time" a quarter of an hour before the board did. For the team's members it is the board's grace too.
 * Anybody else on the board keeps the default: nobody told them the team's.
 *
 * **Who is out and silent.** A board makes a row only from a sign-on, and once the relays' five-minute
 * copy of a member's last one has gone, a board that has just opened (a reload, a new holder) never
 * hears it: a member whose phone is in a tunnel or in airplane mode was off the board for the night,
 * past their time, while the team panel still had them. This laptop keeps each member's latest record
 * already, with tonight's data [`last-known.ts`]; a member on it whose latest word was a sign-on, not a
 * stand-down, is on the board from it. The row says only what the record holds: the last check-in they
 * pressed, which sets when the next is due as a restate's does [invariant 3], when they were last heard,
 * and the last fix with its age, none if they stopped sharing it. A signal heard from them here puts
 * their own row in its place.
 *
 * Null while no team is open here. Nothing here can stop the board: every failure is swallowed.
 */
export interface TeamOnBoard {
  /** The board's lifetimes for the team's members. */
  lifetimes: Lifetimes;
  /** On the team: let in, or at the door with a good link (`keptFor`). */
  members: ReadonlySet<string>;
  /** A row for each member this laptop keeps who last said they were out. */
  kept: BoardEntry[];
}

export function teamOnBoard(): TeamOnBoard | null {
  try {
    const mission = openMission();
    if (!mission) return null;
    const members = new Set(rosterOf(mission.id).filter((e) => e.mark === null || e.mark === 'waiting').map((e) => e.pubkey));
    const interval = mission.cadence * 60;
    const kept = lastKnownOf(mission.id)
      .filter((r) => members.has(r.member) && stillOut(r))
      .map((r) => keptRow(r, interval, mission.ends));
    return { lifetimes: { ...DEFAULT_LIFETIMES, overdueGrace: mission.grace * 60 }, members, kept };
  } catch (e) {
    console.error('[internal] could not read the team for the board:', e);
    return null;
  }
}

/** Out, by their own last word: a sign-on later than any stand-down. A record from before either was kept is out. */
function stillOut(r: LastKnown): boolean {
  return r.stoodDownAt == null || (r.signedOnAt ?? -Infinity) > r.stoodDownAt;
}

function keptRow(r: LastKnown, interval: number, ends: number): BoardEntry {
  const shared = r.fix && r.fixAt !== null && r.stoppedSharingAt == null;
  return {
    operator: r.member,
    callsign: r.callsign,
    area: 'unknown',
    signed_on: r.signedOnAt ?? r.heardAt,
    expected_until: r.expectedUntil ?? ends,
    routine_interval: interval,
    // From the last check-in they pressed; with none known, one is due from when they were last heard.
    routine_due: r.checkedInAt !== null ? r.checkedInAt + interval : r.heardAt,
    last_contact: r.heardAt,
    position: shared ? r.fix : null,
    position_at: shared ? r.fixAt : null,
    status: 'active'
  };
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
