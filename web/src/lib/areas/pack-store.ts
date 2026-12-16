/**
 * Where a mission's map pack is kept, and how it is deleted: the half of [`pack.ts`] that a panic wipe
 * needs, apart from the half that fetches and opens a pack. Imports nothing of core, so the wipe
 * screen deletes the pack without loading the area's code [budget.mjs MAP_LINES, `team-area`].
 *
 * `pack.ts` re-exports all of it, so `setPackStore` from `$lib/areas/pack` (the Android shell's slot)
 * is unchanged.
 */
import { AREA_PACK_CACHE } from '$lib/map/caches';

/**
 * Where a mission's pack is kept, a sealed chunk at a time. `pack` is the mission's pack name
 * [`packName`]: one pack per mission, named by nothing but its address.
 */
export interface PackStore {
  /** Keeps chunk `i`, sealed, as it arrived. */
  save(pack: string, i: number, sealed: Uint8Array): Promise<void>;
  /** Chunk `i`, sealed, or null when it is not kept. */
  load(pack: string, i: number): Promise<Uint8Array | null>;
  /** Whether chunk `i` is kept, without reading it. */
  has(pack: string, i: number): Promise<boolean>;
  /** Deletes one mission's pack, or every pack when `pack` is omitted. */
  delete(pack?: string): Promise<void>;
  /** Whether any pack at all is kept: what the sweep asks. */
  any(): Promise<boolean>;
}

const entry = (name: string, i: number) => `/area-pack/${name}/${i}`;

/** The browser's: the Cache API, under a cache a new release leaves alone [`$lib/map/caches`]. */
export const cachePackStore: PackStore = {
  async save(pack, i, sealed) {
    const cache = await caches.open(AREA_PACK_CACHE);
    await cache.put(entry(pack, i), new Response(sealed as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/octet-stream' } }));
  },
  async load(pack, i) {
    if (typeof caches === 'undefined') return null;
    const hit = await (await caches.open(AREA_PACK_CACHE)).match(entry(pack, i));
    return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
  },
  async has(pack, i) {
    if (typeof caches === 'undefined' || !(await caches.has(AREA_PACK_CACHE))) return false;
    return (await (await caches.open(AREA_PACK_CACHE)).match(entry(pack, i))) !== undefined;
  },
  async delete(pack) {
    if (typeof caches === 'undefined') return;
    if (pack === undefined) {
      await caches.delete(AREA_PACK_CACHE);
      return;
    }
    const cache = await caches.open(AREA_PACK_CACHE);
    for (const r of await cache.keys()) if (new URL(r.url).pathname.startsWith(`/area-pack/${pack}/`)) await cache.delete(r);
  },
  async any() {
    return typeof caches !== 'undefined' && (await caches.has(AREA_PACK_CACHE));
  }
};

let store: PackStore = cachePackStore;
/** The store packs are kept in from now on. The Android shell calls this before anything is fetched. */
export function setPackStore(s: PackStore): void {
  store = s;
}
export const packStore = (): PackStore => store;

/** Removes every pack this phone holds. */
export async function forgetPacks(): Promise<void> {
  await store.delete();
}
