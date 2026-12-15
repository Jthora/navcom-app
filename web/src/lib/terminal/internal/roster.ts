/**
 * Who is on an internal mission's team, kept on the devices holding its watch and nowhere else.
 *
 * **Joining is the sign-on.** A member's sign-on carries the one-time token from their join link with
 * the watch's signature over it [core `join-link.ts`], so any holder that hears it can check it,
 * whether or not that holder made the link. The first key to use a token is on the roster.
 *
 * **Nobody is hidden.** A sign-on from a key with no token, with a token somebody else already used,
 * with one past its time, or from somebody a holder removed, is kept here **marked**, so the screen
 * shows them as heard and not on the team. The board shows them as it shows anybody, and a `Distress`
 * from anybody always shows [invariant 2]. What a mark changes is only what is kept: nothing is kept of
 * where a marked key was [`last-known.ts`].
 *
 * Nothing here tells anybody anything: no holder is asked to approve, and no member is told they are
 * on or off a list. A holder removes somebody by their own tap, and the member leaves by theirs.
 */

import { checkJoinProof, tokenPrint, type JoinProof } from '@navcom/core';
import { clearField, get, set } from '../storage';
import { FIELDS, type HeldMission } from './mission';

export type Mark =
  /** Signed on to this watch with no join link for this mission. */
  | 'no-link'
  /** Their link was already used by another key. */
  | 'link-used'
  /** Their link's time ran out before they first used it. */
  | 'link-expired'
  /** Their link is not this watch's signature. */
  | 'link-not-valid'
  /** A holder removed them. */
  | 'removed';

export interface RosterEntry {
  pubkey: string;
  callsign: string;
  /** A print of the token they joined with, never the token. Null for a key with none. */
  print: string | null;
  joinedAt: number;
  lastSignOn: number;
  /** Null: on the team. Anything else: heard, shown, and not on it. */
  mark: Mark | null;
}

/** What each mark reads as, in plain words. */
export const MARK_WORDS: Record<Mark, string> = {
  'no-link': 'signed on without a join link',
  'link-used': 'used a link somebody else had already used',
  'link-expired': 'used a link after its time ran out',
  'link-not-valid': 'used a link this watch did not make',
  removed: 'removed by a holder'
};

function all(): Record<string, RosterEntry[]> {
  const v = get<Record<string, RosterEntry[]>>('wipeable', FIELDS.ROSTER);
  return v && typeof v === 'object' ? v : {};
}

function save(missionId: string, entries: RosterEntry[]): void {
  const v = all();
  if (entries.length === 0) delete v[missionId];
  else v[missionId] = entries;
  if (Object.keys(v).length === 0) clearField('wipeable', FIELDS.ROSTER);
  else set('wipeable', FIELDS.ROSTER, v);
}

/** Everybody heard signing on while the mission was open: on the team first, then the marked. */
export function rosterOf(missionId: string): RosterEntry[] {
  return [...(all()[missionId] ?? [])].sort((a, b) => Number(a.mark !== null) - Number(b.mark !== null) || a.joinedAt - b.joinedAt);
}

/** Whether this key is on the team: on the roster and unmarked. */
export function onTeam(missionId: string, pubkey: string): boolean {
  return (all()[missionId] ?? []).some((e) => e.pubkey === pubkey && e.mark === null);
}

/**
 * Folds one sign-on into the roster, by the rule above, and returns the entry as it now stands.
 * `join` is whatever the sign-on carried, unchecked.
 */
export function admit(mission: HeldMission, from: string, callsign: string, join: unknown, at: number): RosterEntry {
  const entries = all()[mission.id] ?? [];
  const was = entries.find((e) => e.pubkey === from);
  const verdict = checkJoinProof(mission.watch, join, mission.id, at);
  const print = verdict === 'ok' || verdict === 'expired' ? tokenPrint((join as JoinProof).token) : null;
  const usedByOther = print !== null && entries.some((e) => e.pubkey !== from && e.print === print && e.mark === null);

  let mark: Mark | null;
  if (was?.mark === 'removed') mark = 'removed';
  else if (was?.mark === null) mark = null;
  else if (usedByOther) mark = 'link-used';
  // Past its time only matters the first time: a member already on the team signs on again with it.
  else if (verdict === 'ok' || (verdict === 'expired' && was?.print === print && was !== undefined)) mark = null;
  else if (verdict === 'expired') mark = 'link-expired';
  else if (join !== undefined && verdict === 'not-signed') mark = 'link-not-valid';
  else mark = 'no-link';

  const entry: RosterEntry = {
    pubkey: from,
    callsign: callsign.slice(0, 48),
    print: was?.print ?? print,
    joinedAt: was?.joinedAt ?? at,
    lastSignOn: at,
    mark
  };
  save(mission.id, [...entries.filter((e) => e.pubkey !== from), entry]);
  return entry;
}

/** A holder's tap: off the team, and nothing more kept of where they were. Their signals still show. */
export function removeMember(missionId: string, pubkey: string): void {
  const entries = all()[missionId] ?? [];
  save(
    missionId,
    entries.map((e) => (e.pubkey === pubkey ? { ...e, mark: 'removed' as const } : e))
  );
}

/** Whether a join link made here has been used, and by whom: the first unmarked key with its print. */
export function usedBy(missionId: string, print: string): RosterEntry | null {
  return (all()[missionId] ?? []).find((e) => e.print === print && e.mark === null) ?? null;
}
