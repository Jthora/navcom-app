/**
 * Raise: what a holder presses when a team member is past their time and asking did not bring an
 * answer (the operator's decision, 15 Dec: marked late, then Ask, then a person presses Raise).
 *
 * **A person's act, and only that** [invariant 3]. Nothing here runs on a timer, nothing calls it but
 * a tap, and nothing is sent by it: it prepares words for the holder to send to on-call themselves
 * (by text or Signal), and a hand-off sealed to the mission's liaison for the police [core `handoff`].
 * It never borrows the `Distress` channel [invariant 2]. Mecha Jono hears nothing (decision 8 a).
 *
 * The words say what the watch knew and how old it is, never more: the last check-in, the last fix
 * with its age and how precise it is, and whether it is stale.
 */

import { makeHandOff, type SecretKey } from '@navcom/core';
import { ago } from '../heard-copy';
import { fixState, type LastKnown } from './last-known';
import type { HeldMission } from './mission';

const clock = (s: number) => new Date(s * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

/** The message for on-call, ready to send by hand. In plain words, with every age stated. */
export function raiseText(m: HeldMission, r: LastKnown, by: string, now: number): string {
  const lines = [`Raised by ${by} at ${clock(now)}: ${r.callsign} has not answered since their last check-in.`];
  lines.push(r.checkedInAt === null ? 'Last check-in: none since joining.' : `Last check-in: ${clock(r.checkedInAt)} (${ago(now - r.checkedInAt)} ago).`);
  const state = fixState(r, now, m.cadence * 60);
  if (!r.fix || r.fixAt === null) lines.push('Last position: unknown. They did not share one.');
  else {
    const where = `${r.fix.lat.toFixed(r.fix.precision_m > 0 ? 3 : 5)}, ${r.fix.lon.toFixed(r.fix.precision_m > 0 ? 3 : 5)}`;
    const within = r.fix.precision_m > 0 ? `within about ${Math.round(r.fix.precision_m)} m` : 'exact';
    lines.push(`Last position: ${where}, ${within}, taken ${clock(r.fixAt)} (${ago(now - r.fixAt)} ago)${state === 'stale' ? ' — STALE, call first' : ''}.`);
  }
  if (r.stoppedSharingAt !== null) lines.push(`They stopped sharing their position at ${clock(r.stoppedSharingAt)}.`);
  return lines.join('\n');
}

/** The hand-off for the liaison, sealed to their key, or null where the mission names no liaison key. */
export function raiseHandOff(m: HeldMission, r: LastKnown, holder: SecretKey, by: string, now: number): string | null {
  if (!m.liaison?.pubkey) return null;
  return makeHandOff(holder, m.liaison.pubkey, {
    watch: m.watch,
    mission: m.id,
    member: { pubkey: r.member, callsign: r.callsign },
    checkedInAt: r.checkedInAt,
    fix: r.fix,
    fixAt: r.fixAt,
    stoppedSharingAt: r.stoppedSharingAt,
    by,
    madeAt: now
  });
}
