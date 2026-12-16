/**
 * Each team member's last check-in and last fix, kept on the devices holding an internal mission's
 * watch so a reload does not lose them.
 *
 * **The latest only, never a history** [anti-pattern: persist the board for history]. One record per
 * member, replaced by each newer one. Only for keys on the team [`roster.ts`]: a marked key is shown
 * on the board and nothing of where it was is kept.
 *
 * **Sealed at rest** to this holder's own key (NIP-44, core `seal`), so the Wipeable blob never holds
 * a coordinate in plain text. The limit, said plainly: the key that opens it is on this device too, so
 * this keeps positions out of anything that copies the blob, not from somebody holding the unlocked
 * device. A burn takes the key; a panic wipe takes the records [invariant 5].
 *
 * **Deleted** when the mission's keeping runs out after it closes [`mission.ts` `purgeExpired`].
 *
 * **Every fix shows its age** [invariant 7]: the time the phone took it where it said, never later
 * than the signal it came in. A fix older than one check-in interval is stale, and reads so.
 */

import { isValidPosition, open, pressedAt, seal, type Position } from '@navcom/core';
import { loadIdentity } from '../identity';
import { clearField, get, set } from '../storage';
/** Named here, as `mission.ts` names it, so the field registry's check can read every call [fields.test.ts]. */
const LAST_KNOWN = 'internal_last_known';

export interface LastKnown {
  member: string;
  callsign: string;
  /** Their last check-in or sign-on: something they did. Null: none heard since joining. */
  checkedInAt: number | null;
  /** The last fix, as precise as they chose to share it, and when the phone took it. */
  fix: Position | null;
  fixAt: number | null;
  /** When they stopped sharing where they are, with the fix from before kept and marked. */
  stoppedSharingAt: number | null;
  /** The last time anything from them was heard. */
  heardAt: number;
  /** True while this record came from another holder's laptop at handover and nothing was heard here since. */
  viaHandover?: boolean;
}

/** A signal's type, as the board read it: `on-station`, `routine`, `position`, a `distress`, and the rest. */
type Signal = string;

function sealedAll(): Record<string, string> {
  const v = get<Record<string, string>>('wipeable', LAST_KNOWN);
  return v && typeof v === 'object' ? v : {};
}

/** Every member's record for a mission, opened with this device's key. None, if this key cannot open them. */
export function lastKnownOf(missionId: string): LastKnown[] {
  const me = loadIdentity();
  const text = sealedAll()[missionId];
  if (!me || !text) return [];
  try {
    const records = open<LastKnown[]>(me.secretKey, me.pubkey, text);
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function keep(missionId: string, records: LastKnown[]): boolean {
  const me = loadIdentity();
  if (!me) return false;
  const v = sealedAll();
  if (records.length === 0) delete v[missionId];
  else v[missionId] = seal(me.secretKey, me.pubkey, records);
  if (Object.keys(v).length === 0) {
    clearField('wipeable', LAST_KNOWN);
    return true;
  }
  return set('wipeable', LAST_KNOWN, v);
}

/** Only the parts of a fix that are a fix: nothing else a sender put beside it is kept. */
function clean(fix: Position): Position {
  return { lat: fix.lat, lon: fix.lon, precision_m: fix.precision_m };
}

/**
 * Folds one signal from a team member into their record. `said` is when it was said, never later than
 * it arrived; `fix` is the position it carried, already checked by the board.
 */
export function noteHeard(
  missionId: string,
  member: string,
  callsign: string,
  type: Signal,
  payload: Record<string, unknown>,
  said: number,
  fix: Position | null
): LastKnown | null {
  if (!loadIdentity()) return null;
  const records = lastKnownOf(missionId);
  const was = records.find((r) => r.member === member);
  const next: LastKnown = was
    ? { ...was, callsign, heardAt: Math.max(was.heardAt, said), viaHandover: false }
    : { member, callsign, checkedInAt: null, fix: null, fixAt: null, stoppedSharingAt: null, heardAt: said };
  /**
   * When a check-in was pressed: one held with no signal goes signed when it leaves and says when it was
   * pressed, read never later than the message [core `pressedAt`] (the field bench, 2026-12). It counts
   * from then, and so does its fix; heard is when it was said.
   */
  const pressed = type === 'routine' ? (pressedAt(payload.checked_in_at, said) ?? said) : said;

  if (type === 'on-station' && payload.restated === true) {
    // A sign-on their phone restated by itself, when the watch changed hands or sharing stopped: heard,
    // never a check-in [invariant 3]. Its own record of their last tap counts, read never later than
    // the message, and only where it is newer than what this record already holds.
    const told = payload.checked_in_at;
    const at = typeof told === 'number' && Number.isFinite(told) && told > 0 ? Math.min(told, said) : null;
    if (at !== null && (next.checkedInAt === null || at > next.checkedInAt)) next.checkedInAt = at;
  } else if (type === 'routine' || type === 'on-station') {
    if (next.checkedInAt === null || pressed >= next.checkedInAt) next.checkedInAt = pressed;
  }
  const usable = fix && isValidPosition(fix) ? fix : null;
  if (usable) {
    const at = Math.min(typeof usable.at === 'number' && Number.isFinite(usable.at) ? usable.at : pressed, pressed);
    if (next.fixAt === null || at >= next.fixAt) {
      next.fix = clean(usable);
      next.fixAt = at;
      next.stoppedSharingAt = null;
    }
  } else if (type === 'on-station' && payload.share_position === false && next.fix && next.stoppedSharingAt === null) {
    // Told once, by a sign-on restated with sharing off: the fix from before is kept, and marked.
    next.stoppedSharingAt = said;
  }
  keep(missionId, [...records.filter((r) => r.member !== member), next]);
  return next;
}

/** Forgets one member's record, or a whole mission's. */
export function forgetLastKnown(missionId: string, member?: string): void {
  if (member === undefined) {
    keep(missionId, []);
    return;
  }
  keep(missionId, lastKnownOf(missionId).filter((r) => r.member !== member));
}

/**
 * What a fix is worth now: `unknown` with none, `stale` once it is older than one check-in interval,
 * `fresh` otherwise. Stale reads "call first" [invariant 7].
 */
export function fixState(record: Pick<LastKnown, 'fix' | 'fixAt'>, now: number, intervalSeconds: number): 'unknown' | 'fresh' | 'stale' {
  if (!record.fix || record.fixAt === null) return 'unknown';
  return now - record.fixAt > intervalSeconds ? 'stale' : 'fresh';
}

/** Folds another holder's records in at handover: the newer of each kept, marked as from the handover. */
export function mergeLastKnown(missionId: string, theirs: LastKnown[]): void {
  const mine = lastKnownOf(missionId);
  const byKey = new Map(mine.map((r) => [r.member, r]));
  for (const t of theirs) {
    if (!t || typeof t.member !== 'string') continue;
    const m = byKey.get(t.member);
    if (!m || t.heardAt > m.heardAt) byKey.set(t.member, { ...t, fix: t.fix && isValidPosition(t.fix) ? clean(t.fix) : null, viaHandover: true });
  }
  keep(missionId, [...byKey.values()]);
}
