import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AREA_MAX_SEALED,
  GCM_TAG,
  PACK_CHUNK,
  areaBounds,
  digestHex,
  featuresOf,
  newSealKey,
  openArea,
  openChunk,
  openKey,
  packLayout,
  readArea,
  sealArea,
  sealPack,
  type MissionArea
} from '../src/areas/index.js';

/**
 * The mission area format, `ein-area/0.1`, against shared synthetic vectors: a made-up island in the
 * open ocean between two made-up jurisdictions. Starcom's reader is held to the same file.
 */
const vectors = JSON.parse(readFileSync(new URL('./fixtures/areas/vectors.json', import.meta.url), 'utf8')) as {
  valid: unknown[];
  expired: unknown;
  refused: { why: string; area: unknown }[];
};
const NOW = Date.parse('2026-06-01T00:00:00Z');

describe('reading a mission area', () => {
  it('reads every valid vector', () => {
    for (const v of vectors.valid) {
      const r = readArea(v, NOW);
      expect(r.ok ? 'read' : r.why).toBe('read');
    }
  });

  it('is internal when nothing says otherwise', () => {
    const r = readArea(vectors.valid[0], NOW);
    expect(r.ok && r.area.area.visibility).toBe('internal');
  });

  it('refuses every refused vector, saying why', () => {
    for (const v of vectors.refused) {
      const r = readArea(v.area, NOW);
      expect(r.ok, v.why).toBe(false);
      if (!r.ok) expect(r.why).toContain(v.why);
    }
  });

  it('refuses each role somebody will reach for to put a person on the map, by name', () => {
    for (const role of ['route', 'track', 'last_seen', 'subject', 'objective']) {
      const area = structuredClone(vectors.valid[0]) as { features: unknown[] };
      area.features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [-14, -40.1] }, properties: { role, source: 'synthetic' } });
      const r = readArea(area, NOW);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.why).toContain(`"${role}"`);
    }
  });

  it('keeps nothing it did not check', () => {
    const r = readArea(vectors.valid[0], NOW);
    expect(r.ok).toBe(true);
    const json = JSON.stringify(r.ok && r.area);
    // Every key in the copy is one the reader knows.
    for (const k of json.matchAll(/"([a-z_]+)":/g)) {
      expect(['type', 'area', 'features', 'format', 'id', 'visibility', 'built', 'valid_until', 'label', 'sources', 'credit', 'read', 'geometry', 'coordinates', 'properties', 'role', 'source', 'between', 'names', 'en', 'xa', 'xb', 'modes', 'link', 'code', 'name', 'warn', 'kind', 'why', 'issuer', 'issued', 'expires', 'words']).toContain(k[1]);
    }
  });

  it('says an expired area has expired, and still reads it', () => {
    const r = readArea(vectors.expired, NOW);
    expect(r.ok && r.expired).toBe(true);
  });

  it('gives the bounds of everything it draws, and its features by role', () => {
    const r = readArea(vectors.valid[0], NOW);
    if (!r.ok) throw new Error(r.why);
    expect(areaBounds(r.area)).toEqual([-14.3, -40.4, -13.8, -39.8]);
    expect(featuresOf(r.area, 'crossing').map((f) => f.properties.names?.['en'])).toEqual(['North gate']);
  });
});

describe('sealing an area', () => {
  const area = () => {
    const r = readArea(vectors.valid[0], NOW);
    if (!r.ok) throw new Error(r.why);
    return r.area;
  };

  it('opens with its key, under the name the link gives it', async () => {
    const s = await sealArea(area());
    expect(s.id).toBe(await digestHex(s.sealed));
    const r = await openArea(s.sealed, s.key, { id: s.id, now: NOW });
    expect(r.ok && r.area).toEqual(area());
  });

  it('holds nothing readable: no label, no name, no coordinate', async () => {
    const s = await sealArea(area());
    const text = new TextDecoder('latin1').decode(s.sealed);
    for (const clear of ['Practice island', 'North gate', 'focus', '-13.8', 'ein-area']) expect(text).not.toContain(clear);
  });

  it('will not open with another key, under another name, or damaged', async () => {
    const s = await sealArea(area());
    expect(await openArea(s.sealed, newSealKey(), { now: NOW })).toEqual({ ok: false, why: 'it would not open with this key' });
    expect(await openArea(s.sealed, s.key, { id: '0'.repeat(64), now: NOW })).toEqual({ ok: false, why: 'not the area the link names' });
    const damaged = s.sealed.slice();
    damaged[20] = damaged[20]! ^ 1;
    expect((await openArea(damaged, s.key, { now: NOW })).ok).toBe(false);
  });

  it('refuses to seal what it would refuse to read', async () => {
    await expect(sealArea(vectors.refused[0]!.area)).rejects.toThrow(/not sealed/);
  });

  it('seals a fresh nonce each time, so two seals of one area never match', async () => {
    const key = newSealKey();
    const a = await sealArea(area(), key);
    const b = await sealArea(area(), key);
    expect(a.id).not.toBe(b.id);
  });

  it('stays far under its ceiling for an area of a few dozen features', async () => {
    const s = await sealArea(area() as MissionArea);
    expect(s.sealed.length).toBeLessThan(AREA_MAX_SEALED / 100);
  });
});

describe('a sealed map pack', () => {
  // Two and a half chunks of a made-up file, so the last chunk is short.
  const plain = new Uint8Array(PACK_CHUNK * 2 + PACK_CHUNK / 2).map((_, i) => (i * 31) & 0xff);

  it('lays out its chunks from its sealed size alone', async () => {
    const p = await sealPack(plain);
    const layout = packLayout(p.sealed.length);
    expect(layout.chunks).toBe(3);
    expect(layout.plainBytes).toBe(plain.length);
    expect(layout.sealedRange(2)).toEqual([2 * (PACK_CHUNK + GCM_TAG), p.sealed.length]);
  });

  it('opens each chunk alone, to the same bytes', async () => {
    const p = await sealPack(plain);
    const layout = packLayout(p.sealed.length);
    const key = await openKey(p.key);
    const parts = [];
    for (let i = 0; i < layout.chunks; i++) parts.push(await openChunk(p.sealed.subarray(...layout.sealedRange(i)), key, i, layout.chunks));
    const joined = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of parts) {
      joined.set(x, at);
      at += x.length;
    }
    // Compared as digests: an element-wise deep equal over 2.5 MB takes the test's whole budget.
    expect(await digestHex(joined)).toBe(await digestHex(plain));
  });

  it('will not open a chunk moved, or a pack cut short', async () => {
    const p = await sealPack(plain);
    const layout = packLayout(p.sealed.length);
    const key = await openKey(p.key);
    await expect(openChunk(p.sealed.subarray(...layout.sealedRange(1)), key, 0, layout.chunks)).rejects.toThrow();
    // Cut after two whole chunks: the second is now the "last", and was sealed as one of three.
    await expect(openChunk(p.sealed.subarray(...layout.sealedRange(1)), key, 1, 2)).rejects.toThrow();
  });

  it('holds none of the plain bytes', async () => {
    const p = await sealPack(plain);
    expect(Buffer.from(p.sealed.subarray(0, 64)).equals(Buffer.from(plain.subarray(0, 64)))).toBe(false);
  });
});
