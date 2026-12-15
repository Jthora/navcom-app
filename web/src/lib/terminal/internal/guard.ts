/**
 * The send guard: while this device is inside an internal mission, nothing public leaves it.
 *
 * Every event this app publishes goes through one pool [`pool.ts`], and the pool asks this first. So
 * the guard is not a promise each screen keeps — a card, *out tonight*, an observation, a correction,
 * an added place, a mission claim or report, an invite, a deletion — it is the one door they all go
 * out by, and it is shut to everything but what is sealed to the watch.
 *
 * **An allow-list, not a block-list.** A kind added next year is refused here until somebody decides
 * it is safe for an internal team, rather than leaking until somebody notices it should have been
 * blocked.
 *
 * What goes through, and why:
 *
 * - `Distress` (`20911`), **always, first, whatever else is true** [invariant 2];
 * - signals (`20910`) and the watch's answers (`20912`): sealed to the holders or to one member;
 * - peer presence (`20913`): sealed, under a throwaway key;
 * - the post-quantum key bundle (`10912`): a key and nothing else, without which the sealing above is
 *   classical only;
 * - the watch's state (`10910`), **only without a holder's name**, and never a retirement, which names
 *   who retired the watch and why. Close the mission first, then retire.
 *
 * What it cannot hide, and does not claim to: that this phone talks to these relays, when, from which
 * internet address, and to which watch address (the tags of a sealed signal are in the clear).
 */

import {
  KIND_DISTRESS,
  KIND_KEY_BUNDLE,
  KIND_PEER_PRESENCE,
  KIND_RESPONSE,
  KIND_SIGNAL,
  KIND_WATCH_STATE
} from '@navcom/core/kinds';
// Not `./mission`, and core's kinds by their own path, not its index: every page that publishes loads
// this, the public roster included, and neither may bring core's mission modules with it [active.ts].
import { internalActive } from './active';

/** What may leave a device inside an internal mission. Everything else is refused. */
export const INTERNAL_KINDS: ReadonlySet<number> = new Set([
  KIND_DISTRESS,
  KIND_SIGNAL,
  KIND_RESPONSE,
  KIND_PEER_PRESENCE,
  KIND_KEY_BUNDLE,
  KIND_WATCH_STATE
]);

/** What a refused send says, wherever a screen shows it. */
export const NOT_PUBLIC = 'Not sent. While you are on an internal team, nothing about you is posted publicly.';
export const NAMES_HOLDER = 'Not sent. While an internal mission is open, the watch says somebody holds it, not who.';

let refused = 0;
let lastRefusedAt: number | null = null;

/** How many sends the guard has refused on this page, and when it last did: for the screen to say so. */
export const guardCount = (): { refused: number; lastAt: number | null } => ({ refused, lastAt: lastRefusedAt });

/** Whether a watch state names somebody: a holder, or who retired it. */
function namesSomebody(content: string): boolean {
  try {
    const c = JSON.parse(content) as Record<string, unknown>;
    return (typeof c.holder === 'string' && c.holder.trim() !== '') || c.retired !== undefined;
  } catch {
    // A state nobody can read names nobody, but it is not one this app made: refused, to be safe.
    return true;
  }
}

/**
 * Why this event may not leave, or null if it may. `active` is for tests; the app reads storage, so a
 * leave, a close or a wipe in another tab is true here at once.
 */
export function refusal(event: { kind: number; content: string }, active: boolean = internalActive()): string | null {
  if (event.kind === KIND_DISTRESS) return null;
  if (!active) return null;
  let why: string | null = null;
  if (!INTERNAL_KINDS.has(event.kind)) why = NOT_PUBLIC;
  else if (event.kind === KIND_WATCH_STATE && namesSomebody(event.content)) why = NAMES_HOLDER;
  if (why) {
    refused++;
    lastRefusedAt = Math.floor(Date.now() / 1000);
  }
  return why;
}
