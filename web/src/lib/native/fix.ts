/**
 * A fix from the app, made into what the watch is sent: rounded as the person chose at sign-on, and
 * carrying the moment the phone took it. Pure, so the rules are tested on their own [`fix.test.ts`].
 *
 * - **Rounded here, on the phone.** The raw fix never leaves it: about 500 m unless the person chose
 *   exact, on the same grid the page uses for every other fix [`position.svelte.ts` `coarsen`].
 * - **Never rounded finer than Android gave it.** Where the person allowed only an approximate location,
 *   Android's own fix is already a couple of kilometres wide; drawn as a 500 m square it would claim a
 *   precision nobody has [CLAUDE.md, the map]. It goes on a coarser grid, and says so in `precision_m`.
 * - **Its own time.** A fix kept from earlier, or one the page could only send later, says when it was
 *   taken, as the position's own `at`, which the board and panel read [invariant 7: volatile data shows
 *   its age]. The signal carrying it is signed when it is sent [`send-fix.ts`].
 */
import type { Position } from '@navcom/core';
import { coarsen, type Precision } from '$lib/terminal/position.svelte';
import type { NativeFix } from './sharing';

/** The grid for each choice, as the page rounds every other fix. */
const METRES: Record<'coarse' | 'exact', number> = { coarse: 500, exact: 0 };
/** Grids for a location Android gave only approximately: the smallest that covers its stated accuracy. */
export const APPROXIMATE_GRIDS = [2_000, 5_000, 10_000] as const;

/** The grid this fix is rounded to. */
export function gridFor(precision: 'coarse' | 'exact', fix: Pick<NativeFix, 'accuracy_m' | 'approximate'>): number {
  if (!fix.approximate) return METRES[precision];
  const need = Math.max(METRES[precision], fix.accuracy_m || 0);
  return APPROXIMATE_GRIDS.find((g) => g >= need) ?? APPROXIMATE_GRIDS[APPROXIMATE_GRIDS.length - 1];
}

/** A position with the moment it was taken. `at` is additive on the wire: a reader that does not know it ignores it. */
export type TimedPosition = Position & { at: number };

/**
 * What to send for a fix, or null when the person chose not to share where they are: `off` sends
 * nothing, and `area` is the district they typed, which needs no satellites.
 */
export function positionFromFix(
  fix: NativeFix,
  precision: Precision,
  now: number
): { position: TimedPosition; createdAt: number } | null {
  if (precision !== 'coarse' && precision !== 'exact') return null;
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) return null;
  const at = Math.min(Math.floor(fix.at), now);
  const position = Object.assign(coarsen(fix.lat, fix.lon, gridFor(precision, fix)), { at });
  return { position, createdAt: at };
}
