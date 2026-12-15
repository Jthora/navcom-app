/**
 * How the street map names places, and how a mission area is drawn over it. Against the real style
 * (Protomaps 5.7) and the shipped glyph files, as CLAUDE.md prefers; a synthetic area throughout.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { expression } from '@maplibre/maplibre-gl-style-spec';
import { readArea } from '@navcom/core/areas';
import { LOCAL_FIRST, localFirst } from './labels';
import { areaCollection, areaLayers, crossingLabel, hatch, pointsCollection } from './area-layers';
import { areaVectors } from '$lib/areas/fakes';
import { MAP_ASSETS } from '$lib/areas/store';

/** What a label expression draws for a feature with these properties, as MapLibre evaluates it. */
function drawn(expr: unknown, properties: Record<string, string>, zoom = 14): string {
  const made = expression.createExpression(expr, {
    type: 'formatted',
    'property-type': 'data-driven',
    expression: { interpolated: false, parameters: ['zoom', 'feature'] }
  } as never);
  if (made.result !== 'success') throw new Error(JSON.stringify(made.value));
  const out = made.value.evaluate({ zoom }, { type: 'Point', properties } as never) as { sections?: { text: string }[] } | string;
  return typeof out === 'string' ? out : (out.sections ?? []).map((s) => s.text).join('');
}

describe('place names: local first, English beneath (map decision 29)', () => {
  it('puts the local name on top and the English one under it, where they differ', () => {
    expect(drawn(LOCAL_FIRST, { name: 'Șoseaua Țărmului', 'name:en': 'Shore Road' })).toBe('Șoseaua Țărmului\nShore Road');
    expect(drawn(LOCAL_FIRST, { name: 'Берегова вулиця', 'name:en': 'Shore Street' })).toBe('Берегова вулиця\nShore Street');
  });

  it('says a name once where the two are the same, or there is only one', () => {
    expect(drawn(LOCAL_FIRST, { name: 'Broadway', 'name:en': 'Broadway' })).toBe('Broadway');
    expect(drawn(LOCAL_FIRST, { name: 'Strada Mare' })).toBe('Strada Mare');
    expect(drawn(LOCAL_FIRST, { 'name:en': 'Harbour' })).toBe('Harbour');
  });

  it('rewrites every label of the style that reads a language, and nothing else', () => {
    const before = layers('protomaps', namedFlavor('dark'), { lang: 'en' });
    const after = localFirst(before);
    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i++) {
      const b = before[i]!;
      const a = after[i]!;
      const readsLanguage = b.type === 'symbol' && JSON.stringify((b.layout as Record<string, unknown> | undefined)?.['text-field'] ?? null).includes('name:en');
      if (!readsLanguage) expect(a).toBe(b);
      else expect(JSON.stringify((a.layout as Record<string, unknown>)['text-field'])).not.toContain('"pgf:name"');
    }
    // A region keeps its short code far out, and is named locally first once close enough.
    const region = after.find((l) => l.id === 'places_region')!;
    expect(drawn((region as { layout: Record<string, unknown> }).layout['text-field'], { name: 'Ținutul X', 'name:en': 'X County', ref: 'XA' }, 4)).toBe('XA');
    expect(drawn((region as { layout: Record<string, unknown> }).layout['text-field'], { name: 'Ținutul X', 'name:en': 'X County', ref: 'XA' }, 8)).toBe('Ținutul X\nX County');
  });
});

describe('the glyphs those names are drawn with', () => {
  const FONTS = fileURLToPath(new URL('../../../static/map/fonts/', import.meta.url));

  /** The code points a glyph range file holds, read from its protobuf: stacks (1) of glyphs (3) by id (1). */
  function ids(file: string): Set<number> {
    const b = readFileSync(file);
    const out = new Set<number>();
    const varint = (i: number): [number, number] => {
      let r = 0;
      let shift = 0;
      for (;;) {
        const x = b[i++]!;
        r += (x & 0x7f) * 2 ** shift;
        shift += 7;
        if (x < 0x80) return [r, i];
      }
    };
    const walk = (start: number, end: number, depth: number) => {
      let i = start;
      while (i < end) {
        const [key, j] = varint(i);
        const field = Math.floor(key / 8);
        const type = key % 8;
        i = j;
        if (type === 0) {
          const [v, k] = varint(i);
          if (depth === 2 && field === 1) out.add(v);
          i = k;
        } else if (type === 2) {
          const [n, k] = varint(i);
          if ((depth === 0 && field === 1) || (depth === 1 && field === 3)) walk(k, k + n, depth + 1);
          i = k + n;
        } else if (type === 5) i += 4;
        else if (type === 1) i += 8;
        else throw new Error(`wire type ${type}`);
      }
    };
    walk(0, b.length, 0);
    return out;
  }

  const stacks = readdirSync(FONTS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

  it('draws ș and ț in every font the map names', () => {
    expect(stacks.sort()).toEqual(['noto-sans-italic', 'noto-sans-medium', 'noto-sans-regular']);
    for (const s of stacks) {
      const got = ids(`${FONTS}${s}/512-767.pbf`);
      for (const cp of [0x0218, 0x0219, 0x021a, 0x021b]) expect(got.has(cp), `${s} U+${cp.toString(16)}`).toBe(true);
    }
  });

  it('draws Cyrillic in every font the map names', () => {
    for (const s of stacks) {
      const got = ids(`${FONTS}${s}/1024-1279.pbf`);
      // А to я, and Є, І, Ї, Ґ and their small forms.
      for (let cp = 0x0410; cp <= 0x044f; cp++) expect(got.has(cp), `${s} U+${cp.toString(16)}`).toBe(true);
      for (const cp of [0x0404, 0x0406, 0x0407, 0x0454, 0x0456, 0x0457, 0x0490, 0x0491]) expect(got.has(cp), `${s} U+${cp.toString(16)}`).toBe(true);
    }
  });

  it('has every range a mission area keeps for use without signal', () => {
    const shipped = new Set(stacks.flatMap((s) => readdirSync(`${FONTS}${s}`).map((f) => `/map/fonts/${s}/${f}`)));
    for (const path of MAP_ASSETS.filter((p) => p.startsWith('/map/fonts/'))) expect(shipped.has(path), path).toBe(true);
  });
});

describe('a mission area over the streets', () => {
  const read = readArea(areaVectors().valid[0], Date.parse('2026-06-01T00:00:00Z'));
  if (!read.ok) throw new Error(read.why);
  const area = read.area;

  it('draws every feature, each with its role and one line of text, and nothing it did not check', () => {
    const fc = areaCollection(area);
    expect(fc.features).toHaveLength(area.features.length);
    for (const f of fc.features) expect(Object.keys(f.properties).every((k) => ['role', 'text', 'fid'].includes(k))).toBe(true);
    expect(fc.features.find((f) => f.properties['role'] === 'crossing')!.properties['text']).toBe('Șanțul de nord\nNorth gate');
  });

  it('names a crossing locally first, English beneath', () => {
    expect(crossingLabel({ en: 'North gate', xa: 'Șanțul de nord' })).toBe('Șanțul de nord\nNorth gate');
    expect(crossingLabel({ en: 'Gate' })).toBe('Gate');
    expect(crossingLabel(undefined)).toBe('');
  });

  it('is drawn in ink and grey only, every hue on these screens being a watch state', () => {
    const c = { ink: '#e8e8e8', muted: '#8a8f98', ground: '#0b0e12' };
    const used = JSON.stringify(areaLayers(c, 'Noto Sans Medium')).match(/#[0-9a-f]{6}/gi) ?? [];
    expect(new Set(used)).toEqual(new Set(Object.values(c)));
  });

  it('hatches the area and never draws it as a ring around a point', () => {
    const fills = areaLayers({ ink: '#e8e8e8', muted: '#8a8f98', ground: '#0b0e12' }, 'Noto Sans Medium').filter((l) => l.type === 'fill');
    expect(fills.map((l) => l.id)).toEqual(['area-admin', 'area-focus', 'area-caution']);
    for (const f of fills) expect((f as { paint: Record<string, unknown> }).paint['fill-pattern']).toBe('area-hatch');
    const h = hatch([1, 2, 3, 255]);
    expect(h.data.length).toBe(8 * 8 * 4);
  });

  it('draws a dropped point with its word, and how far it has gone', () => {
    const fc = pointsCollection([{ id: 'p1', at: { lat: -40.1, lon: -13.9, precision_m: 100 }, tag: 'road closed', text: null, seen_at: 1, area: 'area:5e1f0c2a9b7d', sent: null }]);
    expect(fc.features[0]!.properties).toEqual({ id: 'p1', text: 'road closed', sent: false });
  });
});
