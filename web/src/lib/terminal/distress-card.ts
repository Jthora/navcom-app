/**
 * Where somebody waiting on the watch is, as their card says it, and how old that is.
 *
 * **Dated by when the fix was taken, never by when the signal arrived** [invariant 7]. The card read
 * a Distress's fix as old as its arrival, and an unanswered Distress is re-signed every 20–80 s, so a
 * phone that lost its fix underground half an hour before read *"40 s ago"* on the card while the map
 * beside it said thirty minutes (safety audit D1, D2). It is dated now as the board dates every fix
 * (`board.svelte.ts`, `fixAt`), so the card and the map agree.
 *
 * And the newer of two: the fix the `Distress` carried, or one their phone has shared since, labelled
 * so the watch knows which it is reading (D3).
 */
import type { BoardEntry, Position } from '@navcom/core';

/** What the card needs of a waiting signal. */
export interface CardSignal {
  operator: string;
  position: Position | null;
  /** When the phone took `position`, as the board dated it; absent on a card from before it was kept. */
  position_at?: number | null;
  /** When the watch received it, and when its sender said they sent it, for one handed over as history. */
  at: number;
  before?: number;
}

export interface CardFix {
  p: Position;
  /** When the phone took it, in this watch's reading. */
  at: number;
  /** `signal`: the fix the signal carried. `since`: a newer one their phone shared after it, or the last one, with none. */
  from: 'signal' | 'since';
}

/** When a fix was taken: its own time where it gives one, never later than `bound`; `bound` otherwise. */
function taken(p: Position, bound: number): number {
  return typeof p.at === 'number' && Number.isFinite(p.at) ? Math.min(p.at, bound) : bound;
}

/** The fix a card shows, or null for none: the newer of the signal's own and the board's for them. */
export function cardFix(w: CardSignal, entry: Pick<BoardEntry, 'position' | 'position_at'> | undefined): CardFix | null {
  const own: CardFix | null = w.position
    ? { p: w.position, at: typeof w.position_at === 'number' ? w.position_at : taken(w.position, w.before ?? w.at), from: 'signal' }
    : null;
  const shared: CardFix | null =
    entry?.position && entry.position_at !== null ? { p: entry.position, at: entry.position_at, from: 'since' } : null;
  if (own && shared) return shared.at > own.at ? shared : own;
  return own ?? shared;
}
