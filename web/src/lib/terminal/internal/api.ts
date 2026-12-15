/**
 * What other parts of the app call to work with an internal mission. Stable names, kept small.
 *
 * For a member's phone (the Android shell's hourly wake calls these):
 *
 * - {@link onInternalTeam} — whether this phone is on an internal mission's team now.
 * - {@link internalTeam} — which mission, how often to check in, and until when; or null.
 * - {@link shareFixNow} — **the hourly tick**: tell the watch where the phone is, as a position update.
 *   Never a check-in: the phone is not the person [invariant 3].
 * - {@link checkInNow} — a check-in, **only from a person's tap** (the notification's *Check in*,
 *   after unlocking). Sealed to the holders exactly as a tapped check-in on Status is; held and sent by
 *   itself if no relay takes it.
 *
 * For the mission's sealed area and map (any device holding or joined to the mission):
 *
 * - {@link getMissionKey} — the mission's key, 32 bytes, handed over in the join link.
 * - {@link getMissionSubkey} — a key for one purpose (`'area'`, `'map'`), derived from it (HKDF-SHA256,
 *   info `navcom-internal-mission/<purpose>`), so no key is used for two things.
 * - {@link getMissionBundle} — the references the join link carried to the sealed area and map pack.
 * - {@link currentMissionId} — the mission this device is in now, as a member or a holder.
 *
 * Nothing here publishes anything public, and nothing here can: every send goes through the send guard
 * [`guard.ts`].
 */

import { coarsen, precision } from '../position.svelte';
import { operator } from '../session.svelte';
import { joinedMission, missionBundles, missionKeyHex, missionPurposeKey, openMission } from './mission';

/** Whether this phone is on an internal mission's team now, as a member. */
export function onInternalTeam(): boolean {
  return joinedMission() !== null;
}

/** The team this phone is on: which mission, check-in minutes, when it ends (unix seconds); or null. */
export function internalTeam(): { mission: string; cadenceMinutes: number; ends: number; signedOn: boolean } | null {
  const j = joinedMission();
  return j ? { mission: j.id, cadenceMinutes: j.cadence, ends: j.ends, signedOn: operator.session !== null } : null;
}

/** Rounds a fix the caller read to what the member chose to share, or null if they share none. */
function rounded(fix: { lat: number; lon: number; at?: number } | null | undefined) {
  const p = precision();
  const ok = fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon) && Math.abs(fix.lat) <= 90 && Math.abs(fix.lon) <= 180;
  if (!ok || (p !== 'coarse' && p !== 'exact')) return null;
  return { ...coarsen(fix.lat, fix.lon, p === 'coarse' ? 500 : 0), at: Math.floor(Number.isFinite(fix.at) ? (fix.at as number) : Date.now() / 1000) };
}

/**
 * The hourly tick: where the phone is, sent to the watch as a position update and never as a check-in.
 * `not-shared` when the member shares no position, whatever the caller read.
 */
export async function shareFixNow(fix: { lat: number; lon: number; at?: number }): Promise<'sent' | 'not-shared' | 'not-signed-on' | 'failed'> {
  if (!operator.session) return 'not-signed-on';
  const shared = rounded(fix);
  if (!shared) return 'not-shared';
  return (await operator.shareFix(shared)) ? 'sent' : 'failed';
}

export type CheckInOutcome =
  /** A relay took it. */
  | 'sent'
  /** No relay took it yet: kept, and sent by itself once one does. */
  | 'held'
  /** Not signed on, so there is nobody to check in with. Nothing was sent. */
  | 'not-signed-on'
  /** It could not be sent, and was not kept; `operator.error` says why. */
  | 'failed';

/**
 * A check-in, now: **only ever from a person's tap**, such as the notification's *Check in* after the
 * phone is unlocked. `fix` is a position the caller read (and when it was taken, if known); `null` or
 * nothing sends none. Rounded to what the member chose, and dropped if they share none.
 */
export async function checkInNow(fix?: { lat: number; lon: number; at?: number } | null): Promise<CheckInOutcome> {
  if (!operator.session) return 'not-signed-on';
  await operator.routine(rounded(fix));
  if (operator.heldCheckIn !== null) return 'held';
  return operator.error ? 'failed' : 'sent';
}

/** The mission this device is in now: the one it joined as a member, else the open one it holds. */
export function currentMissionId(): string | null {
  return joinedMission()?.id ?? openMission()?.id ?? null;
}

/** The mission's key, 32 bytes, or null where this device neither holds nor joined that mission. */
export function getMissionKey(missionId: string): Uint8Array | null {
  const hex = missionKeyHex(missionId);
  return hex ? Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16)) : null;
}

/** A 32-byte key for one purpose (`'area'`, `'map'`), derived from the mission's key. */
export function getMissionSubkey(missionId: string, purpose: string): Uint8Array | null {
  return missionPurposeKey(missionId, purpose);
}

/** The references a join link carried to the mission's sealed area and map pack: a digest or an https address. */
export function getMissionBundle(missionId: string): { area: string | null; map: string | null } | null {
  return missionBundles(missionId);
}
