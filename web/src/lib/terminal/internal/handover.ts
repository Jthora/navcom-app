/**
 * Handing the private team to the other person on watch, at a change of shift.
 *
 * The incoming laptop's board starts empty: nothing on a relay says who is out, and a board kept
 * nowhere cannot be read from anywhere. So the outgoing holder copies the team across, **sealed with
 * the watch key to itself**, so only a device holding the same watch opens it: the mission, the roster
 * with who was let in, and each member's latest check-in and fix with their ages. Handed over the way
 * the watch key is: in person, or over Signal. Nothing here goes to a relay.
 *
 * On the incoming laptop each record is marked as from the handover until that member is heard there.
 */

import { open, publicKeyOf, seal } from '@navcom/core';
import { watchKey } from '../watch-key';
import { MissionError, importFromHolder, exportForHolder, type HeldMission } from './mission';
import { mergeRoster, rosterOf, type RosterEntry } from './roster';
import { lastKnownOf, mergeLastKnown, type LastKnown } from './last-known';

const HANDOVER = 'navcom-handover:1:';

interface Carried {
  mission: string;
  roster: RosterEntry[];
  lastKnown: LastKnown[];
}

/** The team, the roster and the latest check-ins, sealed for whoever else holds this watch. */
export function handOverText(id: string): string {
  const secret = watchKey();
  if (!secret) throw new MissionError('This device holds no watch.');
  const carried: Carried = { mission: exportForHolder(id), roster: rosterOf(id), lastKnown: lastKnownOf(id) };
  return HANDOVER + seal(secret, publicKeyOf(secret), carried);
}

/** Takes a handover (or a bare mission copy) on the incoming laptop. Returns the mission. */
export function takeOver(text: string): HeldMission {
  const t = text.trim();
  if (!t.startsWith(HANDOVER)) return importFromHolder(t);
  const secret = watchKey();
  if (!secret) throw new MissionError('Join the watch on this device first: the handover is sealed to it.');
  let carried: Carried;
  try {
    carried = open<Carried>(secret, publicKeyOf(secret), t.slice(HANDOVER.length));
  } catch {
    throw new MissionError('This device cannot open that: it was made on another watch.');
  }
  const mission = importFromHolder(carried.mission);
  mergeRoster(mission.id, Array.isArray(carried.roster) ? carried.roster : []);
  mergeLastKnown(mission.id, Array.isArray(carried.lastKnown) ? carried.lastKnown : []);
  return mission;
}
