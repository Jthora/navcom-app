/**
 * Distress on every terminal screen, in the same place [invariant 2; com.md §4; NA-ux P0-1].
 *
 * It was on Status, Sign on, Assist and Practice, and missing from the Map, Query, Peers, the Watch,
 * Setup, Wipe and the directory: from those it took the small `← Status` link, then Distress, then
 * the hold. The Map is where a lost person will be. A tutorial line said *it's on every screen*, and the
 * screens made it untrue.
 *
 * So the terminal's layout draws it as a strip along the foot of the screen, the way the landing
 * page does, on every screen but the two that carry it themselves: Status, at its top, and the
 * Distress screen. The strip is only a way **to** the Distress screen, where sending is still a hold
 * [invariant 3]: it sends nothing by itself.
 *
 * Decided from the address alone, so the strip is in the prerendered page and a script inside it
 * shows it before the bundle arrives [hooks.server.ts REVEAL]. A screen added under `/terminal/` gets
 * it without anybody remembering to add it.
 */

/** The screens that carry Distress themselves: a strip there would be a second copy of it. */
export const CARRIES_ITS_OWN: readonly string[] = ['/terminal/', '/terminal/distress/'];

/** Whether the screen at `pathname` gets Distress in the strip at its foot. */
export function distressFoot(pathname: string): boolean {
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
  if (!path.startsWith('/terminal/')) return false;
  return !CARRIES_ITS_OWN.includes(path);
}
