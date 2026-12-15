/**
 * The tool that seals a team's area and map pack for a join [scripts/area-seal.mjs]: what it seals opens
 * on a phone as the same area, with the pack's box and zoom read from the archive's own header, and a
 * pack over the budget is refused. A synthetic archive: a valid PMTiles v3 header over made-up bytes.
 */
import { describe, expect, it } from 'vitest';
import { openArea } from '@navcom/core/areas';
import { pmtilesHeader, sealForJoin } from '../../../scripts/area-seal.mjs';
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
    expect(read.area.area.pack).toMatchObject({ from: 'https://blobs.example.net/9f2c', bytes: pack.sealed.length, bbox: [-14.4, -40.5, -13.7, -39.7], maxzoom: 14, built: '2026-01-02' });
    expect(read.area.area.pack!.key).toBe(pack.key);
    expect(read.area.area.pack!.key).not.toBe(area.key);
  });

  it('refuses a pack over the budget, saying what to do', async () => {
    await expect(sealForJoin({ area: areaVectors().valid[0], pack: archive(5000), packUrl: 'https://blobs.example.net/9f2c', budget: 4000 })).rejects.toThrow(/over the 4000 B budget: cut it at a lower zoom/);
  });

  it('refuses an area the reader would refuse', async () => {
    await expect(sealForJoin({ area: areaVectors().refused[0]!.area })).rejects.toThrow(/not an area/);
  });
});
