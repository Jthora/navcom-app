/**
 * Stand-ins for the browser's storage, for the area tests only: a Cache API and a localStorage in
 * memory, and the synthetic area every reader of the format is held to (a made-up island in the open
 * ocean; no real place). Imported by tests and by nothing that ships.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://navcom.test';
const key = (r: RequestInfo | URL) => new URL(typeof r === 'string' ? r : r instanceof URL ? r.href : r.url, ORIGIN).href;

export class MemoryCache {
  readonly entries = new Map<string, Response>();
  async match(r: RequestInfo | URL) {
    return this.entries.get(key(r))?.clone();
  }
  async put(r: RequestInfo | URL, res: Response) {
    // Read whole now, as a real cache does: a stream kept here would be read once.
    this.entries.set(key(r), new Response(await res.arrayBuffer(), { headers: res.headers }));
  }
  async add(r: RequestInfo | URL) {
    this.entries.set(key(r), new Response('shell'));
  }
  async keys() {
    return [...this.entries.keys()].map((u) => new Request(u));
  }
  async delete(r: RequestInfo | URL) {
    return this.entries.delete(key(r));
  }
}

export class MemoryCaches {
  readonly stores = new Map<string, MemoryCache>();
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new MemoryCache());
    return this.stores.get(name)!;
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
  async has(name: string) {
    return this.stores.has(name);
  }
  async match(r: RequestInfo | URL) {
    for (const c of this.stores.values()) {
      const hit = await c.match(r);
      if (hit) return hit;
    }
    return undefined;
  }
}

export function memoryStorage(): Storage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
}

/** The shared synthetic vectors, from core's tests. */
export function areaVectors(): { valid: unknown[]; expired: unknown; refused: { why: string; area: unknown }[] } {
  return JSON.parse(readFileSync(fileURLToPath(new URL('../../../../packages/core/test/fixtures/areas/vectors.json', import.meta.url)), 'utf8'));
}
