/**
 * A hand-off: one member's last check-in, signed by the holder who made it and sealed to an internal
 * mission's single liaison, for the liaison to give to the police if that member goes missing.
 *
 * **Made only by a holder's tap, and carried only by a person.** It is never sent to a relay: the
 * holder copies it or shows it as a code, and the liaison opens it on their own phone. Nothing here
 * decides that anybody is missing [invariant 3]; a holder does, and this is what they hand over.
 *
 * What it holds is what the watch knew and when: the member's name as they chose it, their key, when
 * they last checked in, and the last fix with its own age and precision. Nothing about anybody else
 * [invariants 1 and 6]. Its `visibility` is `liaison`, and no other value exists for it.
 *
 * ## The format
 *
 * `navcom-handoff:1:<holder key>:<sealed>`, where `<sealed>` is core `seal()` from the holder's key to
 * the liaison's key over a signed, never-published event of kind {@link KIND_HANDOFF}: `pubkey` the
 * holder, `content` the JSON of {@link HandOff}. The liaison checks the signature after opening it.
 */

import { finalizeEvent, verifyEvent } from 'nostr-tools/pure';
import { open, seal } from '../crypto/envelope.js';
import { isPubkey, type SecretKey } from '../crypto/keys.js';
import { isValidPosition } from '../validate.js';
import { KIND_HANDOFF } from './kinds.js';
import type { Position } from './signal.js';

export interface HandOff {
  v: 1;
  visibility: 'liaison';
  /** The watch the member checked in to, and the mission's random id. Never its label. */
  watch: string;
  mission: string;
  member: { pubkey: string; callsign: string };
  /** Unix seconds, or null: never checked in since joining. */
  checkedInAt: number | null;
  /** The last fix the watch had, with when it was taken, or null: never shared. */
  fix: Position | null;
  fixAt: number | null;
  /** When they stopped sharing, where they did. */
  stoppedSharingAt: number | null;
  /** Who made the hand-off, by the name they hold the watch under, and when. */
  by: string;
  madeAt: number;
}

export class HandOffError extends Error {}

const PREFIX = 'navcom-handoff:1:';

/** Seals a hand-off to the liaison. The holder's own key signs it, so the liaison knows whose word it is. */
export function makeHandOff(holder: SecretKey, liaison: string, h: Omit<HandOff, 'v' | 'visibility'>): string {
  if (!isPubkey(liaison)) throw new HandOffError('The liaison’s key is 64 hexadecimal characters.');
  const body: HandOff = { v: 1, visibility: 'liaison', ...h };
  const signed = finalizeEvent({ kind: KIND_HANDOFF, created_at: h.madeAt, tags: [], content: JSON.stringify(body) }, holder);
  return `${PREFIX}${signed.pubkey}:${seal(holder, liaison, signed)}`;
}

/** Whether this text is a hand-off at all. */
export const looksLikeHandOff = (text: string): boolean => text.trim().startsWith(PREFIX);

/**
 * Opens a hand-off with the liaison's own key, and checks whose signature it carries. Throws in plain
 * words if this key cannot open it or it was changed.
 */
export function openHandOff(text: string, liaisonSecret: SecretKey): { handOff: HandOff; holder: string } {
  const t = text.trim();
  if (!t.startsWith(PREFIX)) throw new HandOffError('That is not a hand-off.');
  const rest = t.slice(PREFIX.length);
  const colon = rest.indexOf(':');
  const holder = rest.slice(0, colon);
  if (colon < 0 || !isPubkey(holder)) throw new HandOffError('That hand-off is damaged.');
  let event: { kind: number; pubkey: string; content: string; id: string; sig: string; created_at: number; tags: string[][] };
  try {
    event = open(liaisonSecret, holder, rest.slice(colon + 1));
  } catch {
    throw new HandOffError('This phone’s key cannot open that hand-off: it was made for somebody else.');
  }
  if (event.kind !== KIND_HANDOFF || event.pubkey !== holder || !verifyEvent(event as Parameters<typeof verifyEvent>[0])) {
    throw new HandOffError('That hand-off was changed after it was made, or is not signed by who it says.');
  }
  const h = JSON.parse(event.content) as HandOff;
  if (h.visibility !== 'liaison' || (h.fix !== null && !isValidPosition(h.fix))) throw new HandOffError('That hand-off is damaged.');
  return { handOff: h, holder };
}
