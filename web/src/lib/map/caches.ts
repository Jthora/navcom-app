/**
 * The caches a new release must leave where they are, named once for the service worker and the
 * screens that fill them.
 *
 * Every other cache carries the build version in its name, and activating a new worker drops the old
 * ones whole: that is how the public site is invalidated. These three are kept across releases,
 * because each holds something an operator chose to carry for a night with no signal, and losing it to
 * an unrelated push to `main` is a failure nobody would see until the signal had gone:
 *
 * - `navcom-streets`: the street extracts saved for the night [`tiles.ts`];
 * - `navcom-map`: the map engine and its worker, and the label glyphs and sprites, without which saved
 *   streets have nothing to draw them or no names. Pruned at each release to what that release names,
 *   so an old engine does not sit on a phone after an upgrade;
 * - `navcom-area-pack`: a mission area's sealed street map. Ciphertext, whose key is in the Wipeable
 *   tier; deleted on a panic wipe [`$lib/areas/store`].
 *
 * A burn still takes all of them, with every other cache [`storage.ts` `burnCaches`].
 */
export const STREETS_CACHE = 'navcom-streets';
export const MAP_CACHE = 'navcom-map';
export const AREA_PACK_CACHE = 'navcom-area-pack';

export const KEPT_ACROSS_RELEASES: readonly string[] = [STREETS_CACHE, MAP_CACHE, AREA_PACK_CACHE];

/** The map's engine and its worker, under the content-hashed names Vite emits them with. */
export const isMapEngine = (path: string): boolean => /\/_app\/immutable\/assets\/maplibre-gl(-worker)?\.[^/]+\.mjs$/.test(path);

/** What the engine draws labels and icons with: `/map/fonts/…` and `/map/sprites/…`, never the notice. */
export const isMapAsset = (path: string, base = ''): boolean =>
  isMapEngine(path) || path.startsWith(`${base}/map/fonts/`) || path.startsWith(`${base}/map/sprites/`);
