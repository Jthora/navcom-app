/**
 * What a new release's service worker keeps when it takes over a phone, run rather than read.
 *
 * The map readiness audit read, from the source, that activating a new worker deleted every cache but
 * the current two, and with them the streets an operator saved for the night. Read, not reproduced:
 * the live-map journey saves and goes offline within one worker version, so it could not see it. This
 * runs the worker's own `activate` against an in-memory Cache API holding what a phone holds the
 * morning after a deploy, and asks what is left.
 *
 * The worker's own source is run, with one line changed: its `$service-worker` import, which only a
 * service worker build can resolve, points at a stand-in naming release 2's files. SvelteKit refuses
 * any other import into the file at its real path, so the copy sits in a folder of its own; every other
 * import in it resolves as it does in the build. So the handler under test is the one that ships, not
 * a copy of its logic.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync(fileURLToPath(new URL('../service-worker.ts', import.meta.url)), 'utf8');
const SW_IMPORT = /from '\$service-worker';/g;
// Inside the project, where its imports resolve, and in a folder git ignores.
const scratch = fileURLToPath(new URL('../../.svelte-kit/worker-under-test/', import.meta.url));
mkdirSync(scratch, { recursive: true });
const dir = mkdtempSync(scratch);
writeFileSync(
  join(dir, 'stand-in.ts'),
  `export const base = '';
export const build = ['/_app/immutable/entry/start.js', '/_app/immutable/assets/maplibre-gl.abc123.mjs', '/_app/immutable/assets/maplibre-gl-worker.def456.mjs'];
export const files = ['/map/fonts/noto-sans-regular/0-255.pbf', '/tiles/manhattan-20261103.pmtiles'];
export const version = 'release-2';
`
);
writeFileSync(join(dir, 'worker.ts'), SOURCE.replace(SW_IMPORT, "from './stand-in';"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const loadWorker = () => import(/* @vite-ignore */ join(dir, 'worker.ts'));

/** A Cache API in memory: enough of it for install and activate. */
class MemoryCache {
  readonly entries = new Map<string, Response>();
  async match(r: RequestInfo | URL) {
    return this.entries.get(key(r))?.clone();
  }
  async put(r: RequestInfo | URL, res: Response) {
    this.entries.set(key(r), res);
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
const ORIGIN = 'https://navcom.test';
const key = (r: RequestInfo | URL) => new URL(typeof r === 'string' ? r : r instanceof URL ? r.href : r.url, ORIGIN).href;

class MemoryCaches {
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

type Listener = (event: { waitUntil(p: Promise<unknown>): void; respondWith?(r: Promise<Response>): void; request?: Request }) => void;

let memory: MemoryCaches;
let listeners: Map<string, Listener>;

beforeEach(() => {
  vi.resetModules();
  memory = new MemoryCaches();
  listeners = new Map();
  vi.stubGlobal('caches', memory);
  vi.stubGlobal('location', new URL(ORIGIN));
  vi.stubGlobal('self', {
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined, matchAll: async () => [] },
    registration: {}
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Fires one of the worker's events and waits for everything it asked to be waited for. */
async function fire(type: string, extra: Record<string, unknown> = {}): Promise<void> {
  const waits: Promise<unknown>[] = [];
  listeners.get(type)!({ waitUntil: (p) => waits.push(p), ...extra });
  await Promise.all(waits);
}

/** What a phone holds the morning after it saved a borough and opened the map, under release 1. */
async function phoneFromRelease1(): Promise<void> {
  const terminal = await memory.open('navcom-terminal-release-1');
  await terminal.put('/terminal/', new Response('shell'));
  await terminal.put('/_app/immutable/assets/maplibre-gl.abc123.mjs', new Response('engine'));
  await terminal.put('/_app/immutable/assets/maplibre-gl-worker.def456.mjs', new Response('engine worker'));
  const site = await memory.open('navcom-site-release-1');
  await site.put('/map/fonts/noto-sans-regular/0-255.pbf', new Response('glyphs'));
  await site.put('/about/', new Response('about'));
  const streets = await memory.open('navcom-streets');
  await streets.put('/tiles/manhattan-20261103.pmtiles', new Response('saved streets'));
}

describe('a new release taking over a phone', () => {
  it('runs the worker as it ships, with only its $service-worker import stood in for', () => {
    expect(SOURCE.match(SW_IMPORT)).toHaveLength(1);
  });

  it('keeps the streets saved for the night', async () => {
    await phoneFromRelease1();
    await loadWorker();
    await fire('install');
    await fire('activate');
    expect(await memory.keys()).toContain('navcom-streets');
    const kept = await memory.open('navcom-streets');
    expect(await (await kept.match('/tiles/manhattan-20261103.pmtiles'))?.text()).toBe('saved streets');
  });

  it('keeps the engine that draws them, so saved streets still draw with no signal', async () => {
    await phoneFromRelease1();
    await loadWorker();
    await fire('install');
    await fire('activate');
    expect(await (await memory.match('/_app/immutable/assets/maplibre-gl.abc123.mjs'))?.text()).toBe('engine');
    expect(await (await memory.match('/_app/immutable/assets/maplibre-gl-worker.def456.mjs'))?.text()).toBe('engine worker');
  });

  it('keeps the label glyphs, so the saved streets still have names', async () => {
    await phoneFromRelease1();
    await loadWorker();
    await fire('install');
    await fire('activate');
    expect(await (await memory.match('/map/fonts/noto-sans-regular/0-255.pbf'))?.text()).toBe('glyphs');
  });

  it('still drops the old release’s public pages, which is how the public site is invalidated', async () => {
    await phoneFromRelease1();
    await loadWorker();
    await fire('install');
    await fire('activate');
    expect(await memory.keys()).not.toContain('navcom-site-release-1');
    expect(await memory.match('/about/')).toBeUndefined();
  });
});
