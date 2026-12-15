/**
 * The tool that seals a team's area and map pack for a join [scripts/area-seal.mjs]: what it seals opens
 * on a phone as the same area, with the pack's box and zoom read from the archive's own header, and a
 * pack over the budget is refused. A synthetic archive: a valid PMTiles v3 header over made-up bytes.
 */
import { describe, expect, it } from 'vitest';
import { openArea } from '@navcom/core/areas';
import { areaFromLayers, pmtilesHeader, sealForJoin } from '../../../scripts/area-seal.mjs';
import { readArea } from '@navcom/core/areas';
import { areaVectors } from './fakes';

/** A PMTiles v3 header for a made-up box, then `body` bytes. */
function archive(body: number): Uint8Array {
  const b = new Uint8Array(127 + body);
  b.set(new TextEncoder().encode('PMTiles'), 0);
  b[7] = 3;
  b[100] = 0;
  b[101] = 14;
  const v = new DataView(b.buffer);
  [-14.4, -40.5, -13.7, -39.7].forEach((d, i) => v.setInt32(102 + i * 4, Math.round(d * 1e7), true));
  for (let i = 127; i < b.length; i++) b[i] = i & 0xff;
  return b;
}

describe('sealing an area for a join', () => {
  it('reads the box and zoom from the archive itself', () => {
    expect(pmtilesHeader(archive(10))).toEqual({ minzoom: 0, maxzoom: 14, bbox: [-14.4, -40.5, -13.7, -39.7] });
    expect(() => pmtilesHeader(new Uint8Array(200))).toThrow(/not a PMTiles/);
  });

  it('seals an area that opens on a phone with its pack inside it', async () => {
    const { area, pack } = await sealForJoin({ area: areaVectors().valid[0], pack: archive(5000), packUrl: 'https://blobs.example.net/9f2c', built: '2026-01-02' });
    const read = await openArea(area.sealed, area.key, { id: area.id, now: Date.parse('2026-06-01T00:00:00Z') });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.area.area.pack).toMatchObject({ from: 'https://blobs.example.net/9f2c', bytes: pack!.sealed.length, bbox: [-14.4, -40.5, -13.7, -39.7], maxzoom: 14, built: '2026-01-02' });
    expect(read.area.area.pack!.key).toBe(pack!.key);
    expect(read.area.area.pack!.key).not.toBe(area.key);
  });

  it('refuses a pack over the budget, saying what to do', async () => {
    await expect(sealForJoin({ area: areaVectors().valid[0], pack: archive(5000), packUrl: 'https://blobs.example.net/9f2c', budget: 4000 })).rejects.toThrow(/over the 4000 B budget: cut it at a lower zoom/);
  });

  it('refuses an area the reader would refuse', async () => {
    await expect(sealForJoin({ area: areaVectors().refused[0]!.area })).rejects.toThrow(/not an area/);
  });
});

describe('an area merged from layer files', () => {
  // The shape the area dataset is built in: one file per layer, metadata in `area_layer`. Made-up values.
  const meta = { format: 'area-layer/0.1', attribution: 'Drawn for the tests; no real place', built: '2026-01-02T00:00:00Z', sources: [{ id: 'synthetic', read: ['2026-01-02T00:00:00Z'] }] };
  const square = [[[-14.3, -40.4], [-13.9, -40.4], [-13.9, -39.8], [-14.3, -39.8], [-14.3, -40.4]]];
  const layers = [
    { type: 'FeatureCollection', area_layer: meta, features: [
      { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [square] }, properties: { role: 'admin', code: 'XA-01', level: 'county', label: ['West', 'West'], name_local: 'Vestul', name_en: 'West county', names: { xa: 'Vestul' }, osm: 'relation/1', source: 'synthetic', read: '2026-01-02' } },
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[-13.95, -40.25], [-13.9, -40.1]]] }, properties: { role: 'border', between: ['XA', 'XB'], kind: 'land', length_km: 17.2, osm_ways: 3, source: 'synthetic', read: '2026-01-02' } }
    ] },
    { type: 'FeatureCollection', area_layer: meta, features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-13.9012, -40.1003] }, properties: { role: 'crossing', between: ['XA', 'XB'], modes_osm: ['road', 'tram'], name_local: 'Poarta', name_en: 'North gate', names: { xa: 'Poarta', xb: 'Ворота', xb_latn: 'Vorota', sides: { xa: 'Poarta' } }, key: 'north-gate', osm: 'node/2', source: 'synthetic', read: '2026-01-02' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-14.0, -40.0] }, properties: { role: 'settlement', name_local: 'Town', population: 1000, source: 'synthetic' } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-14, -40], [-13.9, -40]] }, properties: { role: 'ferry_route', source: 'synthetic' } }
    ] }
  ];

  it('carries what the format holds, reads as an area, and counts what it left out', () => {
    const { area, leftOut } = areaFromLayers(layers, { label: 'Practice island' });
    const read = readArea(area, Date.parse('2026-06-01T00:00:00Z'));
    expect(read.ok ? 'read' : read.why).toBe('read');
    expect(leftOut).toEqual({ settlement: 1, ferry_route: 1 });
    expect(area.features.map((f: { properties: { role: string } }) => f.properties.role)).toEqual(['admin', 'border', 'crossing']);
    expect(area.features[0].properties).toEqual({ role: 'admin', source: 'synthetic', read: '2026-01-02', code: 'XA-01', name: 'Vestul · West county' });
    expect(area.features[2].properties).toEqual({ role: 'crossing', source: 'synthetic', read: '2026-01-02', names: { xa: 'Poarta', xb: 'Ворота', en: 'North gate' }, between: ['xa', 'xb'], modes: ['road'] });
    expect(area.area.sources).toEqual([{ id: 'synthetic', credit: 'Drawn for the tests; no real place', read: '2026-01-02' }]);
  });

  it('names nothing in its ids', () => {
    const { area } = areaFromLayers(layers);
    expect(area.area.id).toMatch(/^area:[0-9a-f]{16}$/);
    expect(area.features.map((f: { id: string }) => f.id)).toEqual(['a1', 'b2', 'c3']);
  });
});
