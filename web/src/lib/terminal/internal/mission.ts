/**
 * Internal missions, on the devices that hold the watch and on the phones of the people on the team.
 *
 * **Internal is the only visibility a mission here has.** There is no `public` value to set by mistake:
 * an internal mission is never a mission package, never on the grid, and has no wire form of its own.
 * It travels only as what is sealed to the holders (a member's sign-on and check-ins) and as a join
 * link handed to one person.
 *
 * Two halves, each Wipeable (tonight's, so a panic wipe takes it and a backup never holds it):
 *
 * - **Held**, on a device holding the watch: the mission's label (this device only, never in a link
 *   or an event), its settings, its key, and a print of each join link made here.
 * - **Joined**, on a member's phone: what their join link said, and the token proof their sign-on
 *   carries. Joining is the sign-on [`join/+page.svelte`].
 *
 * Holders hand a mission to each other with {@link exportForHolder}, sealed so only a device holding
 * the same watch key opens it. The roster needs no handing over: every member's sign-on carries its
 * token, and any holder checks it [`roster.ts`].
 */

import {
  JOIN_LIMITS,
  isPubkey,
  joinLink,
  missionSubkey,
  newJoinToken,
  newMissionId,
  newMissionKey,
  open,
  publicKeyOf,
  seal,
  tokenPrint,
  withinLimit,
  CALLSIGN_MAX,
  proofOf,
  type JoinLink,
  type JoinPrecision,
  type JoinProof
} from '@navcom/core';
import { clearField, get, set } from '../storage';
import { watchKey } from '../watch-key';

/** The only visibility an internal mission has. A hand-off to the liaison is `liaison`; nothing is `public`. */
export type MissionVisibility = 'internal';

export interface HeldMission {
  id: string;
  visibility: MissionVisibility;
  /** What the holders call it. On this device only: never in a link, an event or a hand-off. */
  label: string;
  /** 64 hex. Opens the mission's sealed bundles; every member's link carries it. */
  key: string;
  /** The watch it runs on. */
  watch: string;
  cadence: number;
  grace: number;
  precision: JoinPrecision;
  startedAt: number;
  ends: number;
  keepDays: number;
  /** The names members are told are on watch. */
  holderNames: string[];
  /** The one person who may give a member's last check-in to the police. */
  liaison?: { name: string; pubkey?: string };
  /** The key whose signed letting-in admits a member at the door (HQ's), where there is one. */
  admitter?: string;
  /** Opaque references to the mission's sealed bundles (an area, a map pack). */
  area?: string;
  map?: string;
  /** The sealed area's key and address, from the sealing tool's ticket: every link made carries them. */
  areaKey?: string;
  areaFrom?: string;
  closedAt?: number;
  /** Join links made on this device: a print of each token, never the token, and who it was for. */
  links: { print: string; for: string; at: number; until: number }[];
}

export interface JoinedMission {
  id: string;
  visibility: MissionVisibility;
  key: string;
  watch: string;
  cadence: number;
  grace: number;
  precision: JoinPrecision;
  ends: number;
  keepDays: number;
  holderNames: string[];
  liaison?: string;
  area?: string;
  map?: string;
  areaKey?: string;
  areaFrom?: string;
  joinedAt: number;
  proof: JoinProof;
}

const HELD = 'internal_held';
const JOINED = 'internal_joined';
const ROSTER = 'internal_roster';
const LAST_KNOWN = 'internal_last_known';

export class MissionError extends Error {}

const now = () => Math.floor(Date.now() / 1000);

function heldAll(): Record<string, HeldMission> {
  const v = get<Record<string, HeldMission>>('wipeable', HELD);
  return v && typeof v === 'object' ? v : {};
}

function saveHeld(all: Record<string, HeldMission>): boolean {
  if (Object.keys(all).length === 0) {
    clearField('wipeable', HELD);
    return true;
  }
  return set('wipeable', HELD, all);
}

/** Every mission this device holds, open or closed and not yet past its keeping. */
export function heldMissions(): HeldMission[] {
  return Object.values(heldAll()).sort((a, b) => b.startedAt - a.startedAt);
}

/** The open mission on the watch this device holds now, if there is one. One at a time per watch. */
export function openMission(): HeldMission | null {
  const secret = watchKey();
  if (!secret) return null;
  const watch = publicKeyOf(secret);
  return heldMissions().find((m) => m.watch === watch && m.closedAt === undefined) ?? null;
}

export interface StartInput {
  label: string;
  ends: number;
  cadence?: number;
  grace?: number;
  precision?: JoinPrecision;
  keepDays?: number;
  holderNames: string[];
  liaisonName?: string;
  liaisonKey?: string;
  /** HQ's key, 64 hex, if HQ lets people in. */
  admitter?: string;
  area?: string;
  map?: string;
  /** The sealed area's key (base64url) and https address, from the sealing tool's ticket [`areaFromPaste`]. */
  areaKey?: string;
  areaFrom?: string;
}

/**
 * What a holder pasted for the team's area: the sealing tool's ticket (`ticket.json`, holding `a`, `ak`
 * and `au`), or a bare reference as before. A ticket with no digest or no key is refused.
 */
export function areaFromPaste(text: string): { area?: string; areaKey?: string; areaFrom?: string } {
  const t = text.trim();
  if (!t) return {};
  if (!t.startsWith('{')) return { area: t };
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(t) as Record<string, unknown>;
  } catch {
    throw new MissionError('That area ticket is damaged. Paste the whole of ticket.json.');
  }
  const field = (k: string) => (typeof v?.[k] === 'string' ? (v[k] as string).trim() : '');
  const [a, ak, au] = [field('a'), field('ak'), field('au')];
  if (!a || !ak) throw new MissionError('That area ticket has no digest or no key. Paste the whole of ticket.json.');
  return { area: a, areaKey: ak, ...(au ? { areaFrom: au } : {}) };
}

/** Starts an internal mission on the watch this device holds. Refused while one is open on it. */
export function startMission(input: StartInput, at: number = now()): HeldMission {
  const secret = watchKey();
  if (!secret) throw new MissionError('Start or join a watch on this device first: a mission runs on a watch.');
  if (openMission()) throw new MissionError('A mission is already open on this watch. Close it first.');
  const label = input.label.trim();
  if (!withinLimit(label, 80)) throw new MissionError('Give the mission a short name, for you and the other holders only.');
  if (!Number.isInteger(input.ends) || input.ends <= at) throw new MissionError('The end has to be in the future.');
  const names = input.holderNames.map((n) => n.trim()).filter(Boolean).slice(0, JOIN_LIMITS.holderNames);
  if (names.length === 0 || names.some((n) => !withinLimit(n, CALLSIGN_MAX))) {
    throw new MissionError('Name who is on watch, as members will see them.');
  }
  const liaisonKey = input.liaisonKey?.trim().toLowerCase();
  if (liaisonKey && !isPubkey(liaisonKey)) throw new MissionError('The liaison’s key is 64 hexadecimal characters, from their own NavCom.');
  for (const ref of [input.area?.trim(), input.map?.trim()]) {
    if (ref && (ref.length > JOIN_LIMITS.ref || !/^(?:[0-9a-f]{64}|https:\/\/[^\s#]+)$/.test(ref))) {
      throw new MissionError('An area or map is a 64-character digest or an https address, as the tool that made it gave it.');
    }
  }
  const areaKey = input.areaKey?.trim();
  const areaFrom = input.areaFrom?.trim();
  if (areaKey && (!/^[A-Za-z0-9_-]{43}$/.test(areaKey) || !/^[0-9a-f]{64}$/.test(input.area?.trim() ?? ''))) {
    throw new MissionError('An area key goes with the 64-character digest of the area it opens, as the sealing tool’s ticket gives them.');
  }
  if (areaFrom && (!areaKey || areaFrom.length > JOIN_LIMITS.ref || !/^https:\/\/[^\s#]+$/.test(areaFrom))) {
    throw new MissionError('The area’s address is an https address, and goes with its key.');
  }
  const admitter = input.admitter?.trim().toLowerCase();
  if (admitter && !isPubkey(admitter)) throw new MissionError('HQ’s key is 64 hexadecimal characters.');
  const liaisonName = input.liaisonName?.trim();
  if (liaisonName && !withinLimit(liaisonName, CALLSIGN_MAX)) throw new MissionError('Keep the liaison’s name short.');
  const mission: HeldMission = {
    id: newMissionId(),
    visibility: 'internal',
    label,
    key: newMissionKey(),
    watch: publicKeyOf(secret),
    cadence: input.cadence ?? 60,
    grace: input.grace ?? 30,
    precision: input.precision ?? 'coarse',
    startedAt: at,
    ends: input.ends,
    keepDays: input.keepDays ?? 7,
    holderNames: names,
    ...(liaisonName ? { liaison: { name: liaisonName, ...(liaisonKey ? { pubkey: liaisonKey } : {}) } } : {}),
    ...(admitter ? { admitter } : {}),
    ...(input.area?.trim() ? { area: input.area.trim() } : {}),
    ...(input.map?.trim() ? { map: input.map.trim() } : {}),
    ...(areaKey ? { areaKey } : {}),
    ...(areaFrom ? { areaFrom } : {}),
    links: []
  };
  if (!saveHeld({ ...heldAll(), [mission.id]: mission })) throw new MissionError('That could not be saved on this device.');
  return mission;
}

/** Changes what a held mission says, for links made from now on. Links already made keep what they said. */
export function updateMission(id: string, change: Partial<Pick<HeldMission, 'holderNames' | 'liaison' | 'admitter' | 'area' | 'map' | 'areaKey' | 'areaFrom' | 'ends'>>): HeldMission {
  const all = heldAll();
  const m = all[id];
  if (!m) throw new MissionError('That mission is not on this device.');
  const next = { ...m, ...change };
  saveHeld({ ...all, [id]: next });
  return next;
}

/**
 * Makes one member's join link. `watch` is what this device's watch code names: its relays and its
 * holders' keys. The token itself is in the link only; this device keeps a print of it.
 */
export function addMember(
  id: string,
  forWhom: string,
  watch: { relays: readonly string[]; holders: readonly string[] },
  at: number = now()
): { url: string; print: string; until: number } {
  const secret = watchKey();
  const m = heldAll()[id];
  if (!secret || !m) throw new MissionError('That mission is not on this device.');
  if (m.closedAt !== undefined) throw new MissionError('That mission is closed. Start a new one to add people.');
  if (publicKeyOf(secret) !== m.watch) throw new MissionError('This device no longer holds the watch that mission runs on.');
  const token = newJoinToken();
  const until = Math.min(at + JOIN_LIMITS.usableSeconds, m.ends);
  const url = joinLink(
    {
      pubkey: m.watch,
      relays: watch.relays,
      holders: watch.holders,
      mission: m.id,
      key: m.key,
      token,
      usableUntil: until,
      cadence: m.cadence,
      grace: m.grace,
      precision: m.precision,
      ends: m.ends,
      keepDays: m.keepDays,
      holderNames: m.holderNames,
      ...(m.liaison?.name ? { liaison: m.liaison.name } : {}),
      ...(m.area ? { area: m.area } : {}),
      ...(m.map ? { map: m.map } : {}),
      ...(m.areaKey ? { areaKey: m.areaKey } : {}),
      ...(m.areaFrom ? { areaFrom: m.areaFrom } : {})
    },
    secret,
    at
  );
  const print = tokenPrint(token);
  const note = forWhom.trim().slice(0, CALLSIGN_MAX);
  saveHeld({ ...heldAll(), [id]: { ...m, links: [...m.links, { print, for: note, at, until }] } });
  return { url, print, until };
}

/** Closes a mission: no more links, nothing more kept, and its records deleted `keepDays` from now. */
export function closeMission(id: string, at: number = now()): void {
  const all = heldAll();
  const m = all[id];
  if (!m || m.closedAt !== undefined) return;
  saveHeld({ ...all, [id]: { ...m, closedAt: at } });
}

/** When a closed mission's records go, in unix seconds; null while it is open. */
export const deletedAt = (m: HeldMission): number | null => (m.closedAt === undefined ? null : m.closedAt + m.keepDays * 86400);

/** Removes a held mission and everything kept for it: its roster and its last check-ins. */
export function forgetMission(id: string): void {
  const all = heldAll();
  delete all[id];
  saveHeld(all);
  // Each field by its own name, so the field registry's check can read every call [fields.test.ts].
  const roster = get<Record<string, unknown>>('wipeable', ROSTER);
  if (roster && id in roster) {
    delete roster[id];
    if (Object.keys(roster).length === 0) clearField('wipeable', ROSTER);
    else set('wipeable', ROSTER, roster);
  }
  const lastKnown = get<Record<string, unknown>>('wipeable', LAST_KNOWN);
  if (lastKnown && id in lastKnown) {
    delete lastKnown[id];
    if (Object.keys(lastKnown).length === 0) clearField('wipeable', LAST_KNOWN);
    else set('wipeable', LAST_KNOWN, lastKnown);
  }
}

/** Deletes every closed mission past its keeping. Called whenever the watch side reads or writes. */
export function purgeExpired(at: number = now()): number {
  let gone = 0;
  for (const m of heldMissions()) {
    const d = deletedAt(m);
    if (d !== null && at >= d) {
      forgetMission(m.id);
      gone++;
    }
  }
  return gone;
}

const EXPORT = 'navcom-mission:1:';

/**
 * The mission, for the other holder: sealed with the watch key to itself, so only a device holding the
 * same watch key opens it. Handed over as the watch key is: in person, or over Signal.
 */
export function exportForHolder(id: string): string {
  const secret = watchKey();
  const m = heldAll()[id];
  if (!secret || !m) throw new MissionError('That mission is not on this device.');
  return EXPORT + seal(secret, publicKeyOf(secret), m);
}

/** Adds a mission another holder exported. It must run on the watch this device holds. */
export function importFromHolder(text: string): HeldMission {
  const secret = watchKey();
  if (!secret) throw new MissionError('Join the watch on this device first: the mission is sealed to it.');
  const t = text.trim();
  if (!t.startsWith(EXPORT)) throw new MissionError('That is not a mission from another holder.');
  let m: HeldMission;
  try {
    m = open<HeldMission>(secret, publicKeyOf(secret), t.slice(EXPORT.length));
  } catch {
    throw new MissionError('This device cannot open that: it was made on another watch.');
  }
  if (m.visibility !== 'internal' || m.watch !== publicKeyOf(secret) || !/^[0-9a-f]{32}$/.test(m.id)) {
    throw new MissionError('That mission is for another watch, or is damaged.');
  }
  const mine = heldAll()[m.id];
  saveHeld({ ...heldAll(), [m.id]: { ...m, links: [...(mine?.links ?? []), ...m.links.filter((l) => !mine?.links.some((x) => x.print === l.print))] } });
  return m;
}

/** The mission this phone joined as a member, or null. */
export function joinedMission(): JoinedMission | null {
  const j = get<JoinedMission>('wipeable', JOINED);
  return j && typeof j === 'object' && j.visibility === 'internal' ? j : null;
}

/** Keeps what a join link said, on the member's phone. The join screen calls this, then signs on. */
export function keepJoined(link: JoinLink, at: number = now()): JoinedMission {
  const joined: JoinedMission = {
    id: link.mission,
    visibility: 'internal',
    key: link.key,
    watch: link.pubkey,
    cadence: link.cadence,
    grace: link.grace,
    precision: link.precision,
    ends: link.ends,
    keepDays: link.keepDays,
    holderNames: [...link.holderNames],
    ...(link.liaison ? { liaison: link.liaison } : {}),
    ...(link.area ? { area: link.area } : {}),
    ...(link.map ? { map: link.map } : {}),
    ...(link.areaKey ? { areaKey: link.areaKey } : {}),
    ...(link.areaFrom ? { areaFrom: link.areaFrom } : {}),
    joinedAt: at,
    proof: proofOf(link)
  };
  if (!set('wipeable', JOINED, joined)) throw new MissionError('That could not be saved on this phone.');
  return joined;
}

/** Leaves the team on this phone: the mission's copy and its key go. Leaving costs nothing [invariant 8]. */
export function forgetJoined(): void {
  clearField('wipeable', JOINED);
}

/**
 * Whether this device is inside an internal mission now: joined to one as a member, or holding an
 * open one. While it is, the send guard refuses every public event [`guard.ts`].
 *
 * Read from storage each time rather than remembered, so a wipe, a leave or a close in another tab is
 * true here at once. Storage that will not read is not a mission.
 */
export function internalActive(): boolean {
  try {
    if (joinedMission()) return true;
    return heldMissions().some((m) => m.closedAt === undefined);
  } catch {
    return false;
  }
}

/** The mission's key, from a held or a joined copy, as bytes. */
export function missionKeyHex(missionId: string): string | null {
  const held = heldAll()[missionId];
  if (held) return held.key;
  const joined = joinedMission();
  return joined?.id === missionId ? joined.key : null;
}

/** The references to a mission's sealed bundles, from a held or a joined copy. */
export function missionBundles(missionId: string): { area: string | null; map: string | null } | null {
  const held = heldAll()[missionId];
  const m = held ?? (joinedMission()?.id === missionId ? joinedMission() : null);
  return m ? { area: m.area ?? null, map: m.map ?? null } : null;
}

/** A key for one purpose, derived from the mission's key: `'area'`, `'map'`. */
export function missionPurposeKey(missionId: string, purpose: string): Uint8Array | null {
  const hex = missionKeyHex(missionId);
  return hex ? missionSubkey(hex, purpose) : null;
}

export const FIELDS = { HELD, JOINED, ROSTER, LAST_KNOWN } as const;
