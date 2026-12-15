/**
 * A mission area on the phone: it arrives sealed, is kept in the Wipeable tier, its map pack is fetched
 * in the background and opened a chunk at a time, and a panic wipe leaves nothing readable. Synthetic
 * throughout: a made-up island in the open ocean [areaVectors].
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PACK_CHUNK, packLayout, sealArea, sealPack, type MissionArea } from '@navcom/core/areas';
import { MemoryCaches, areaVectors, memoryStorage } from './fakes';
import { checkedTicket, ticketFromParams } from './ticket';
import { AREA_PACK_CACHE } from '$lib/map/caches';

const NOW = Date.parse('2026-06-01T00:00:00Z');
const HOST = 'https://blobs.example.net/8c1d3e';

let memory: MemoryCaches;
let local: ReturnType<typeof memoryStorage>;
let asked: { url: string; init?: RequestInit }[];

beforeEach(() => {
  vi.resetModules();
  memory = new MemoryCaches();
  local = memoryStorage();
  asked = [];
  vi.stubGlobal('caches', memory);
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

/** The synthetic area, with a pack of `plain` behind HOST. */
async function sealed(plain?: Uint8Array) {
  const area = structuredClone(areaVectors().valid[0]) as MissionArea;
  let pack: Awaited<ReturnType<typeof sealPack>> | null = null;
  if (plain) {
    pack = await sealPack(plain);
    area.area.pack = { from: `${HOST}/p`, key: pack.key, bytes: pack.sealed.length, bbox: [-14.4, -40.5, -13.7, -39.7], maxzoom: 14, built: '2026-01-02', credit: '© OpenStreetMap contributors, ODbL · Protomaps' };
  }
  const s = await sealArea(area);
  return { area: s, pack };
}

/**
 * A host serving `files` by path, honouring a single open range, and cutting a body after `cutAfter`
 * bytes when asked: a car park's signal.
 */
function serve(files: Record<string, Uint8Array>, opts: { cutAfter?: number; ignoreRange?: boolean } = {}) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    asked.push({ url, init });
    const path = new URL(url, 'https://navcom.test').pathname;
    if (!url.startsWith(HOST)) return new Response('', { status: 200 });
    const body = files[path.replace(new URL(HOST).pathname, '')];
    if (!body) return new Response('', { status: 404 });
    const range = (init?.headers as Record<string, string> | undefined)?.['range'];
    const from = range && !opts.ignoreRange ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const part = body.subarray(from);
    const cut = opts.cutAfter;
    // Pulled a piece at a time, so what arrived before the cut is read before the error, as on a wire.
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent >= part.length) return c.close();
        const n = Math.min(64 * 1024, part.length - sent);
        if (cut !== undefined && sent >= cut) return c.error(new TypeError('network'));
        const end = cut !== undefined ? Math.min(sent + n, cut) : sent + n;
        c.enqueue(part.slice(sent, end));
        sent = end;
      }
    });
    return new Response(stream, { status: from > 0 ? 206 : 200 });
  });
}

describe('the ticket a join hands over', () => {
  it('reads the three fields the link carries, and nothing short of them', () => {
    const id = 'ab'.repeat(32);
    const key = 'A'.repeat(43);
    expect(ticketFromParams(new URLSearchParams({ a: id, ak: key, au: 'https://blobs.example.net/x' }))).toEqual({ id, key, from: 'https://blobs.example.net/x' });
    expect(ticketFromParams(new URLSearchParams({ a: id }))).toBeNull();
    expect(checkedTicket({ id, key, from: 'http://blobs.example.net/x' })).toBeNull();
    expect(checkedTicket({ id: 'area:1234', key })).toBeNull();
  });
});

describe('an area arriving', () => {
  it('is opened, kept in the Wipeable tier, and drawn from there', async () => {
    const { area } = await sealed();
    const store = await import('./store');
    const got = await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    expect(got.ok).toBe(true);
    expect([...local.store.keys()]).toContain('navcom.wipeable.area');
    expect(store.keptArea(NOW)?.area.area.label).toBe('Practice island');
  });

  it('is fetched from the ticket’s address alone, with no credentials and no referrer', async () => {
    const { area } = await sealed();
    serve({ '/a': area.sealed });
    const store = await import('./store');
    const got = await store.arrive({ id: area.id, key: area.key, from: `${HOST}/a` }, undefined, NOW);
    expect(got.ok).toBe(true);
    expect(asked.map((a) => a.url)).toEqual([`${HOST}/a`]);
    expect(asked[0]!.init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('is refused, and nothing kept, when it is not the area the link names', async () => {
    const { area } = await sealed();
    const store = await import('./store');
    const got = await store.arrive({ id: 'cd'.repeat(32), key: area.key }, area.sealed, NOW);
    expect(got).toEqual({ ok: false, why: 'not the area the link names' });
    expect(local.store.has('navcom.wipeable.area')).toBe(false);
  });

  it('is gone after a panic wipe', async () => {
    const { area } = await sealed();
    const store = await import('./store');
    const { panicWipe } = await import('$lib/terminal/storage');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    panicWipe();
    expect(store.keptArea(NOW)).toBeNull();
    expect([...local.store.keys()].filter((k) => k.startsWith('navcom.wipeable'))).toEqual([]);
  });
});

describe('the area’s map pack', () => {
  // Two and a half chunks of a made-up archive.
  const plain = new Uint8Array(PACK_CHUNK * 2 + PACK_CHUNK / 2).map((_, i) => (i * 7 + 3) & 0xff);

  it('is fetched in the background, checked chunk by chunk, and read back a range at a time', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    expect(await store.fetchAreaPack()).toBe('saved');
    const source = await store.areaPackSource();
    expect(source).not.toBeNull();
    // A read across the first chunk's end.
    const at = PACK_CHUNK - 100;
    const got = new Uint8Array((await source!.getBytes(at, 300)).data);
    expect(Buffer.from(got).equals(Buffer.from(plain.subarray(at, at + 300)))).toBe(true);
  });

  it('is kept as ciphertext: no chunk on the phone holds the plain bytes', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    await store.fetchAreaPack();
    const kept = await memory.open(AREA_PACK_CACHE);
    const first = new Uint8Array(await (await kept.match((await kept.keys())[0]!))!.arrayBuffer());
    expect(Buffer.from(first.subarray(0, 256)).equals(Buffer.from(plain.subarray(0, 256)))).toBe(false);
  });

  it('resumes a cut download from the last whole chunk, by a range', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed }, { cutAfter: PACK_CHUNK + PACK_CHUNK / 2 });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    expect(await store.fetchAreaPack()).toBe('cut');
    expect(await store.areaPackSource()).toBeNull();
    serve({ '/p': pack!.sealed });
    expect(await store.fetchAreaPack()).toBe('saved');
    const ranged = asked.filter((a) => (a.init?.headers as Record<string, string>)?.['range']);
    expect((ranged.at(-1)!.init!.headers as Record<string, string>)['range']).toBe(`bytes=${packLayout(pack!.sealed.length).sealedRange(1)[0]}-`);
  });

  it('resumes from a host that ignores ranges, skipping what it already has', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed }, { cutAfter: PACK_CHUNK + PACK_CHUNK / 2 });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    await store.fetchAreaPack();
    serve({ '/p': pack!.sealed }, { ignoreRange: true });
    expect(await store.fetchAreaPack()).toBe('saved');
  });

  it('refuses a file that is not this pack', async () => {
    const { area, pack } = await sealed(plain);
    const other = await sealPack(plain);
    expect(other.sealed.length).toBe(pack!.sealed.length);
    serve({ '/p': other.sealed });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    expect(await store.fetchAreaPack()).toBe('refused');
    expect(await store.areaPackSource()).toBeNull();
  });

  it('asks nothing that carries the area’s key, its id, its name or its box', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/a': area.sealed, '/p': pack!.sealed });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key, from: `${HOST}/a` }, undefined, NOW);
    await store.fetchAreaPack();
    const sent = JSON.stringify(asked);
    for (const secret of [area.key, area.id, pack!.key, 'Practice island', '-14.4', '-40.5', 'area:5e1f0c2a9b7d']) expect(sent).not.toContain(secret);
    // Only the two addresses the area names, and what the map draws with, from navcom.app itself.
    for (const a of asked) expect(a.url.startsWith(HOST) || a.url.startsWith('/')).toBe(true);
  });

  it('is deleted when the phone is wiped, and swept if found with no area beside it', async () => {
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed });
    vi.stubGlobal('window', {});
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    await store.fetchAreaPack();
    expect(await memory.has(AREA_PACK_CACHE)).toBe(true);
    const { panicWipe } = await import('$lib/terminal/storage');
    panicWipe();
    await vi.waitFor(async () => expect(await memory.has(AREA_PACK_CACHE)).toBe(false));

    // A wipe in a tab that never loaded this module: the pack is found alone, and goes.
    await memory.open(AREA_PACK_CACHE);
    await store.sweep();
    expect(await memory.has(AREA_PACK_CACHE)).toBe(false);
  });
});

describe('where the pack is kept', () => {
  it('is one small interface, so the Android shell can keep it in the app’s own storage', async () => {
    const plain = new Uint8Array(PACK_CHUNK + 1000).map((_, i) => i & 0xff);
    const { area, pack } = await sealed(plain);
    serve({ '/p': pack!.sealed });
    const kept = new Map<string, Uint8Array>();
    const { setPackStore } = await import('./pack');
    setPackStore({
      save: async (p, i, b) => void kept.set(`${p}/${i}`, b.slice()),
      load: async (p, i) => kept.get(`${p}/${i}`) ?? null,
      has: async (p, i) => kept.has(`${p}/${i}`),
      delete: async (p) => {
        for (const k of [...kept.keys()]) if (p === undefined || k.startsWith(`${p}/`)) kept.delete(k);
      },
      any: async () => kept.size > 0
    });
    const store = await import('./store');
    await store.arrive({ id: area.id, key: area.key }, area.sealed, NOW);
    expect(await store.fetchAreaPack()).toBe('saved');
    expect(kept.size).toBe(2);
    expect(await memory.has(AREA_PACK_CACHE)).toBe(false);
    expect((await store.areaPackSource())?.getKey()).toMatch(/^area-pack:/);
    await store.forgetArea();
    expect(kept.size).toBe(0);
  });
});
