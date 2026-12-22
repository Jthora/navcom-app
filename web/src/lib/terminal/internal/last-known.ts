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

import { accuracyOf, isValidPosition, open, pressedAt, seal, type Position } from '@navcom/core';
import { loadIdentity } from '../identity';
import { clearField, get, onWipe, set } from '../storage';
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
  /**
   * Their latest sign-on, pressed or restated, and their latest stand-down, each by when it was said: out
   * while the first is the later, or there is no stand-down (the field bench, 2026-12). So a board that
   * has just opened shows a member who is out and silent, and never one who went home [`teamOnBoard`].
   * Absent on a record kept before these were.
   */
  signedOnAt?: number | null;
  stoodDownAt?: number | null;
  /** The time they gave to be back, as their latest sign-on said it. Absent: none heard. */
  expectedUntil?: number | null;
}

/** A signal's type, as the board read it: `on-station`, `routine`, `position`, a `distress`, and the rest. */
type Signal = string;

function sealedAll(): Record<string, string> {
  const v = get<Record<string, string>>('wipeable', LAST_KNOWN);
  return v && typeof v === 'object' ? v : {};
}

/**
 * The last sealed text opened, and what it held: the board reads the team on every redraw, and opening
 * costs a key agreement each time. In this page only, and only ever for the text storage still holds.
 */
let opened: { by: string; text: string; records: LastKnown[] } | null = null;
// Opened, every member's last fix sat here after a wipe or a burn took the text, until something next read it.
onWipe(() => (opened = null));

/** Every member's record for a mission, opened with this device's key. None, if this key cannot open them. */
export function lastKnownOf(missionId: string): LastKnown[] {
  const me = loadIdentity();
  const text = sealedAll()[missionId];
  if (!me || !text) {
    opened = null;
    return [];
  }
  if (opened && opened.by === me.pubkey && opened.text === text) return opened.records.map((r) => ({ ...r }));
  try {
    const records = open<LastKnown[]>(me.secretKey, me.pubkey, text);
    if (!Array.isArray(records)) return [];
    opened = { by: me.pubkey, text, records: records.map((r) => ({ ...r })) };
    return records;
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

/**
 * Only the parts of a fix that are a fix: nothing else a sender put beside it is kept. The phone's own
 * error is part of it: this is the fix a helper reads in a `Distress`, and without it there was no ring.
 */
function clean(fix: Position): Position {
  return { lat: fix.lat, lon: fix.lon, precision_m: fix.precision_m, ...accuracyOf(fix) };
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
  // Out or home, by the later of the two, whichever order a relay hands them over in.
  if (type === 'on-station') {
    next.signedOnAt = Math.max(next.signedOnAt ?? said, said);
    // The time they gave, as the board reads it [board.svelte.ts `apply`]: what is left, from the sign-on.
    // A restate's own time counts too, and a restate never moves it later than this record has it.
    const duration = payload.expected_duration;
    const told = payload.expected_until;
    const times = [
      typeof duration === 'number' && Number.isFinite(duration) ? said + duration : null,
      payload.restated === true && typeof told === 'number' && Number.isFinite(told) && told > 0 ? told : null,
      payload.restated === true ? (next.expectedUntil ?? null) : null
    ].filter((t): t is number => t !== null);
    if (times.length > 0) next.expectedUntil = Math.min(...times);
  } else if (type === 'stood-down') {
    next.stoodDownAt = Math.max(next.stoodDownAt ?? said, said);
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
