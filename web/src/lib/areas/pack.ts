/**
 * A mission area's street map on the phone: fetched once in the background, kept as ciphertext, and
 * opened a chunk at a time as tiles are drawn [mission-area.spec.md §5].
 *
 * - **Fetched from one address that names nothing**, with no credentials and no referrer. The host
 *   learns that this phone fetched an opaque blob of some size; nothing in the request says where.
 *   No tile server is asked anything once it is here, so a crowd taking the cell network does not
 *   blank the map, and nobody learns where anybody looks.
 * - **Resumed, not restarted.** Each whole chunk is checked (it opens under the pack's key, as chunk
 *   `i` of `n`) and kept as it arrives, so a download cut in a car park resumes from the last whole
 *   chunk, by a range request where the host allows one.
 * - **Never whole in memory.** A tile read opens only the chunks it spans, and the last few opened are
 *   kept for the next read. 30 MB is never read into memory at once, which `saveArea` does for a
 *   borough [`$lib/map/tiles`].
 * - **Unreadable once the area is gone.** The key is in the Wipeable tier with the area; the pack is
 *   deleted on a panic wipe and whenever it is found with no area beside it [`store.ts`].
 *
 * **Where the chunks are kept is one small interface, `PackStore`**: keep a chunk, read one back, count
 * what is kept, delete a mission's pack or every pack. The browser's is the Cache API. The Android shell
 * may register its own (`setPackStore`), in the app's own storage where the system does not evict it;
 * what it holds is the same ciphertext, and the key never leaves the Wipeable tier.
 */
import { openChunk, openKey, packLayout, PACK_CHUNK, type AreaPack, type OpenKey, type PackLayout } from '@navcom/core/areas';
import { cachePackStore, packStore } from './pack-store';

/** Short, and derived from the address alone: names nothing the address does not. */
export async function packName(pack: Pick<AreaPack, 'from' | 'bytes'>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${pack.from}#${pack.bytes}`));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export { cachePackStore, forgetPacks, packStore, setPackStore, type PackStore } from './pack-store';

/** How many chunks are kept, counted from the first: where a download resumes. */
export async function keptChunks(name: string, layout: PackLayout): Promise<number> {
  let i = 0;
  while (i < layout.chunks && (await packStore().has(name, i))) i++;
  return i;
}

export type PackProgress = { done: number; total: number };
export type PackOutcome = 'saved' | 'cut' | 'refused' | 'stopped';

/**
 * Fetches what is not yet kept, chunk by chunk. `stillWanted` is asked before each chunk is kept, so a
 * wipe while it runs keeps nothing more [store.ts].
 */
export async function fetchPack(
  pack: AreaPack,
  opts: { onProgress?: (p: PackProgress) => void; signal?: AbortSignal; stillWanted?: () => boolean } = {}
): Promise<PackOutcome> {
  if (packStore() === cachePackStore && typeof caches === 'undefined') return 'refused';
  const layout = packLayout(pack.bytes);
  const name = await packName(pack);
  const key = await openKey(pack.key);
  let next = await keptChunks(name, layout);
  const total = layout.chunks;
  opts.onProgress?.({ done: next, total });
  if (next === total) return 'saved';

  const from = layout.sealedRange(next)[0];
  let res: Response;
  try {
    res = await fetch(pack.from, {
      headers: from > 0 ? { range: `bytes=${from}-` } : {},
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: opts.signal
    });
  } catch {
    return opts.signal?.aborted ? 'stopped' : 'cut';
  }
  if (!res.ok || !res.body) return 'refused';
  // A host that ignored the range sends the whole file: skip what is already kept.
  let skip = res.status === 206 ? 0 : from;
  const reader = res.body.getReader();
  let buf = new Uint8Array(layout.sealedRange(next)[1] - layout.sealedRange(next)[0]);
  let filled = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      let bytes = value;
      if (skip > 0) {
        const n = Math.min(skip, bytes.length);
        skip -= n;
        bytes = bytes.subarray(n);
      }
      while (bytes.length > 0 && next < total) {
        const n = Math.min(buf.length - filled, bytes.length);
        buf.set(bytes.subarray(0, n), filled);
        filled += n;
        bytes = bytes.subarray(n);
        if (filled === buf.length) {
          // Checked before it is kept: a chunk that does not open as chunk `next` of `total` is not this pack.
          try {
            await openChunk(buf, key, next, total);
          } catch {
            return 'refused';
          }
          if (opts.stillWanted && !opts.stillWanted()) return 'stopped';
          await packStore().save(name, next, buf);
          next++;
          opts.onProgress?.({ done: next, total });
          if (next < total) {
            const [s, e] = layout.sealedRange(next);
            buf = new Uint8Array(e - s);
            filled = 0;
          }
        }
      }
      if (next === total) break;
    }
  } catch {
    return opts.signal?.aborted ? 'stopped' : 'cut';
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return next === total ? 'saved' : 'cut';
}


/**
 * A kept pack, read as PMTiles reads any archive: a range of bytes at a time, each opened from the
 * chunks it spans. The same shape as `SavedSource` in the streets layer, so the engine draws from it
 * unchanged.
 */
export class PackSource {
  private readonly opened = new Map<number, Uint8Array>();
  private constructor(
    private readonly name: string,
    private readonly layout: PackLayout,
    private readonly key: OpenKey,
    /** How many opened chunks to keep for the next read: 4 MB at most. */
    private readonly keep = 4
  ) {}

  /** A source for a pack kept whole, or null while any chunk is missing. */
  static async open(pack: AreaPack): Promise<PackSource | null> {
    const layout = packLayout(pack.bytes);
    const name = await packName(pack);
    if ((await keptChunks(name, layout)) !== layout.chunks) return null;
    return new PackSource(name, layout, await openKey(pack.key));
  }

  getKey(): string {
    return `area-pack:${this.name}`;
  }

  private async chunk(i: number): Promise<Uint8Array> {
    const hit = this.opened.get(i);
    if (hit) {
      this.opened.delete(i);
      this.opened.set(i, hit);
      return hit;
    }
    const kept = await packStore().load(this.name, i);
    if (!kept) throw new Error('the map pack is no longer on this phone');
    const plain = await openChunk(kept, this.key, i, this.layout.chunks);
    this.opened.set(i, plain);
    while (this.opened.size > this.keep) this.opened.delete(this.opened.keys().next().value as number);
    return plain;
  }

  async getBytes(offset: number, length: number): Promise<{ data: ArrayBuffer }> {
    const end = Math.min(offset + length, this.layout.plainBytes);
    const out = new Uint8Array(Math.max(0, end - offset));
    let at = offset;
    while (at < end) {
      const i = Math.floor(at / PACK_CHUNK);
      const plain = await this.chunk(i);
      const from = at - i * PACK_CHUNK;
      const n = Math.min(plain.length - from, end - at);
      out.set(plain.subarray(from, from + n), at - offset);
      at += n;
    }
    return { data: out.buffer };
  }
}
