/**
 * Everything a private team's area loads, as one entry: its store, the points a member drops, the
 * warnings reader, the panel the live map shows, and core's area reader with them.
 *
 * Loaded by `import()` only, from the live map and from the team's own code
 * [`terminal/internal/team-area.ts`], so a phone on no team never loads any of it, and the budget
 * charges it to a line of its own rather than to Deferred [`scripts/lib/budget.mjs` MAP_LINES,
 * `team-area`]. The wipe screen deletes a pack through `pack-store.ts`, without loading this.
 */
export * as store from './store';
export * as points from './points';
export * as warnings from './warnings';
export { areaBounds } from '@navcom/core/areas';
export { default as AreaPanel } from '$lib/components/map/AreaPanel.svelte';
