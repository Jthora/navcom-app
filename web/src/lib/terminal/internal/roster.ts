/**
 * Who is on an internal mission's team, kept on the devices holding its watch and nowhere else.
 *
 * **Joining is the sign-on.** A member's sign-on carries the one-time token from their join link with
 * the watch's signature over it [core `join-link.ts`], so any holder that hears it can check it,
 * whether or not that holder made the link. The first key to use a token is on the roster, **waiting at
 * the door** until somebody lets them in: a holder's tap once the member has read them their short code
 * [core `joinCode`], or a letting-in signed by the key the mission names for that (HQ's) [core
 * `readAdmission`]. The operator's decision, 15 Dec: the link brings them to the door, a person admits.
 * While they wait, their check-ins show and their latest is kept, as for anybody out on the team's link.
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

import { checkJoinProof, readAdmission, tokenPrint, type JoinProof } from '@navcom/core';
import { clearField, get, set } from '../storage';
import type { HeldMission } from './mission';

/** Named here, as `mission.ts` names it, so the field registry's check can read every call [fields.test.ts]. */
const ROSTER = 'internal_roster';
import { forgetLastKnown } from './last-known';

export type Mark =
  /** A good link, used first by this key: at the door until somebody lets them in. */
  | 'waiting'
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
  /** Null: on the team. `waiting`: at the door. Anything else: heard, shown, and not on it. */
  mark: Mark | null;
  /** Who let them in, and when: a holder by name, or `HQ`. */
  admittedBy?: string;
  admittedAt?: number;
}

/** What each mark reads as, in plain words. */
export const MARK_WORDS: Record<Mark, string> = {
  waiting: 'waiting to be let in',
  'no-link': 'signed on without a join link',
  'link-used': 'used a link somebody else had already used',
  'link-expired': 'used a link after its time ran out',
  'link-not-valid': 'used a link this watch did not make',
  removed: 'removed by a holder'
};

function all(): Record<string, RosterEntry[]> {
  const v = get<Record<string, RosterEntry[]>>('wipeable', ROSTER);
  return v && typeof v === 'object' ? v : {};
}

function save(missionId: string, entries: RosterEntry[]): void {
  const v = all();
  if (entries.length === 0) delete v[missionId];
  else v[missionId] = entries;
  if (Object.keys(v).length === 0) clearField('wipeable', ROSTER);
  else set('wipeable', ROSTER, v);
}

/** Everybody heard signing on while the mission was open: on the team first, then the marked. */
export function rosterOf(missionId: string): RosterEntry[] {
  return [...(all()[missionId] ?? [])].sort((a, b) => Number(a.mark !== null) - Number(b.mark !== null) || a.joinedAt - b.joinedAt);
}

/** Whether this key is on the team: let in, and not removed. */
export function onTeam(missionId: string, pubkey: string): boolean {
  return (all()[missionId] ?? []).some((e) => e.pubkey === pubkey && e.mark === null);
}

/** Whether the watch keeps this key's latest check-in: on the team, or at the door with a good link. */
export function keptFor(missionId: string, pubkey: string): boolean {
  return (all()[missionId] ?? []).some((e) => e.pubkey === pubkey && (e.mark === null || e.mark === 'waiting'));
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
  // Used once is used: by a key let in, at the door, or turned away (which closes the link).
  const usedByOther = print !== null && entries.some((e) => e.pubkey !== from && e.print === print);

  let mark: Mark | null;
  if (was?.mark === 'removed') mark = 'removed';
  else if (was?.mark === null) mark = null;
  else if (was?.mark === 'waiting') mark = 'waiting';
  else if (usedByOther) mark = 'link-used';
  else if (verdict === 'ok') mark = 'waiting';
  else if (verdict === 'expired') mark = 'link-expired';
  else if (join !== undefined && verdict === 'not-signed') mark = 'link-not-valid';
  else mark = 'no-link';

  const entry: RosterEntry = {
    pubkey: from,
    callsign: callsign.slice(0, 48),
    print: was?.print ?? print,
    joinedAt: was?.joinedAt ?? at,
    lastSignOn: at,
    mark,
    ...(was?.admittedBy ? { admittedBy: was.admittedBy, admittedAt: was.admittedAt } : {})
  };
  save(mission.id, [...entries.filter((e) => e.pubkey !== from), entry]);
  return entry;
}

/**
 * Lets somebody in: a holder's tap, after the member read them their code, or a letting-in from the
 * mission's admitting key. Anybody heard can be let in — a member whose link a stranger used first
 * included — because the person admitting is the check.
 */
export function letIn(missionId: string, pubkey: string, by: string, at: number = Math.floor(Date.now() / 1000)): boolean {
  const entries = all()[missionId] ?? [];
  if (!entries.some((e) => e.pubkey === pubkey)) return false;
  save(
    missionId,
    entries.map((e) => (e.pubkey === pubkey ? { ...e, mark: null, admittedBy: by.slice(0, 48), admittedAt: at } : e))
  );
  return true;
}

/**
 * A letting-in from the mission's admitting key, as text handed to a holder. Returns the member let in,
 * or null if it is not one for this mission, from that key, for somebody this watch has heard.
 */
export function letInWith(mission: HeldMission, text: string): string | null {
  if (!mission.admitter) return null;
  const member = readAdmission(text, mission.watch, mission.id, mission.admitter);
  return member && letIn(mission.id, member, 'HQ') ? member : null;
}

/** A holder's tap: off the team, and nothing more kept of where they were. Their signals still show. */
export function removeMember(missionId: string, pubkey: string): void {
  forgetLastKnown(missionId, pubkey);
  const entries = all()[missionId] ?? [];
  save(
    missionId,
    entries.map((e) => (e.pubkey === pubkey ? { ...e, mark: 'removed' as const } : e))
  );
}

/** Whether a join link made here has been used, and by whom: the key at the door or let in with its print. */
export function usedBy(missionId: string, print: string): RosterEntry | null {
  return (all()[missionId] ?? []).find((e) => e.print === print && (e.mark === null || e.mark === 'waiting')) ?? null;
}

/** Rank of a mark when two laptops disagree: a removal stands, then let in, then at the door, then the rest. */
const RANK = (m: Mark | null): number => (m === 'removed' ? 3 : m === null ? 2 : m === 'waiting' ? 1 : 0);

/** Folds another holder's roster into this one at handover: each key once, the stronger state kept. */
export function mergeRoster(missionId: string, theirs: RosterEntry[]): void {
  const mine = all()[missionId] ?? [];
  const byKey = new Map(mine.map((e) => [e.pubkey, e]));
  for (const t of theirs) {
    if (!t || typeof t.pubkey !== 'string') continue;
    const m = byKey.get(t.pubkey);
    byKey.set(t.pubkey, !m || RANK(t.mark) > RANK(m.mark) ? { ...t, lastSignOn: Math.max(t.lastSignOn, m?.lastSignOn ?? 0) } : m);
  }
  save(missionId, [...byKey.values()]);
}
