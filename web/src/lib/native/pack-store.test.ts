/** A team's sealed map pack in the app's own storage: whole chunks back, and deletes that reach both stores. */
import { afterEach, describe, expect, it } from 'vitest';
import { cachePackStore, packStore, setPackStore, type PackStore } from '$lib/areas/pack-store';
import { fromBase64, nativePackStore, toBase64, usePackStore, type PackPlugin } from './pack-store';

/** A stand-in for the app's NavcomPack plugin: what it keeps, as it keeps it. */
function fakePlugin() {
  const kept = new Map<string, string>();
  const key = (pack: string, i: number) => `${pack}/${i}`;
  const plugin: PackPlugin = {
    save: async ({ pack, i, data }) => void kept.set(key(pack, i), data),
    load: async ({ pack, i }) => ({ data: kept.get(key(pack, i)) ?? null }),
    has: async ({ pack, i }) => ({ has: kept.has(key(pack, i)) }),
    delete: async (o) => {
      for (const k of [...kept.keys()]) if (!o?.pack || k.startsWith(`${o.pack}/`)) kept.delete(k);
    },
    any: async () => ({ any: kept.size > 0 })
  };
  return { plugin, kept };
}

/** A stand-in for the browser's store, recording what it was asked to delete. */
function fakeBrowser(any = false) {
  const deleted: (string | undefined)[] = [];
  const store: PackStore = {
    save: async () => {},
    load: async () => null,
    has: async () => false,
    delete: async (pack) => void deleted.push(pack),
    any: async () => any
  };
  return { store, deleted };
}

const NAME = '0123456789abcdef01234567';

afterEach(() => setPackStore(cachePackStore));

describe("a pack in the app's own storage", () => {
  it('gives back a whole megabyte chunk exactly as it was kept', async () => {
    const { plugin } = fakePlugin();
    const store = nativePackStore(plugin, fakeBrowser().store);
    const chunk = new Uint8Array(1 << 20).map((_, i) => (i * 31 + 7) & 0xff);
    await store.save(NAME, 0, chunk);
    expect(await store.has(NAME, 0)).toBe(true);
    expect(await store.has(NAME, 1)).toBe(false);
    expect(await store.load(NAME, 0)).toEqual(chunk);
    expect(await store.load(NAME, 1)).toBeNull();
  });

  it('base64 both ways, for every byte', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(fromBase64(toBase64(all))).toEqual(all);
  });

  it("deleting reaches the browser's store too, so nothing is left in either", async () => {
    const { plugin, kept } = fakePlugin();
    const browser = fakeBrowser();
    const store = nativePackStore(plugin, browser.store);
    await store.save(NAME, 0, new Uint8Array([1]));
    await store.delete(NAME);
    expect(kept.size).toBe(0);
    expect(browser.deleted).toEqual([NAME]);
    await store.delete();
    expect(browser.deleted).toEqual([NAME, undefined]);
  });

  it('anything kept in either store counts, so the sweep finds it', async () => {
    expect(await nativePackStore(fakePlugin().plugin, fakeBrowser(false).store).any()).toBe(false);
    expect(await nativePackStore(fakePlugin().plugin, fakeBrowser(true).store).any()).toBe(true);
  });

  it('is registered inside the app, and on the web the browser keeps it', () => {
    expect(usePackStore(null)).toBe(false);
    expect(packStore()).toBe(cachePackStore);
    expect(usePackStore(fakePlugin().plugin)).toBe(true);
    expect(packStore()).not.toBe(cachePackStore);
  });
});
