/**
 * A team's sealed map pack kept in the installed app's own storage: the `PackStore` the page registers
 * inside the app [`$lib/areas/pack-store.ts` `setPackStore`, `apps/android/.../pack/NavcomPackPlugin.java`].
 *
 * The browser keeps a pack in the Cache API, which the system may evict under storage pressure and a
 * service worker update may clear. The app keeps it in its no-backup folder, which Android never evicts
 * and never backs up, under the Wipeable folder a panic wipe deletes. Chunks cross sealed, as base64; no
 * key reaches the app's Java.
 *
 * A pack begun in the browser's store before this was registered (the page's first moments) is not read
 * from here, and is fetched again; deleting, and asking whether anything is kept, reach both, so a wipe and
 * the sweep leave nothing behind in either.
 */
import { cachePackStore, setPackStore, type PackStore } from '$lib/areas/pack-store';
import { nativePlugin } from './bridge';

export interface PackPlugin {
  save(o: { pack: string; i: number; data: string }): Promise<void>;
  load(o: { pack: string; i: number }): Promise<{ data: string | null }>;
  has(o: { pack: string; i: number }): Promise<{ has: boolean }>;
  delete(o?: { pack?: string }): Promise<void>;
  any(): Promise<{ any: boolean }>;
}

export const packPlugin = (): PackPlugin | null => nativePlugin<PackPlugin>('NavcomPack');

/** Bytes to base64 a slice at a time: one call over a whole megabyte overflows the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function nativePackStore(plugin: PackPlugin, browser: PackStore = cachePackStore): PackStore {
  return {
    save: (pack, i, sealed) => plugin.save({ pack, i, data: toBase64(sealed) }),
    async load(pack, i) {
      const { data } = await plugin.load({ pack, i });
      return data === null || data === undefined ? null : fromBase64(data);
    },
    async has(pack, i) {
      return (await plugin.has({ pack, i })).has;
    },
    async delete(pack) {
      await plugin.delete(pack === undefined ? {} : { pack });
      await browser.delete(pack).catch(() => {});
    },
    async any() {
      if ((await plugin.any()).any) return true;
      return browser.any().catch(() => false);
    }
  };
}

/** Inside the app, packs are kept in the app's own storage from now on. False on the web. */
export function usePackStore(plugin: PackPlugin | null = packPlugin()): boolean {
  if (!plugin) return false;
  setPackStore(nativePackStore(plugin));
  return true;
}
