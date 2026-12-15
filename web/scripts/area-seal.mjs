#!/usr/bin/env node
/**
 * Seals a mission area and its map pack for a join [docs/spec/mission-area.spec.md].
 *
 * For the machine that builds a team's area, never for the site: nothing it writes is ever served by
 * navcom.app or committed (`src/lib/areas/public-guard.test.ts` fails a build that holds one). It takes
 * an area as GeoJSON and, if there is one, a PMTiles extract cut for the area, and writes:
 *
 * - `<digest>.pack`: the extract sealed in 1 MiB chunks under a fresh key, refused past the budget
 *   (30 MB by default: about 5 minutes at the device floor's 0.8 Mbps);
 * - `<digest>.area`: the area, sealed, with the pack's address, key, box and zoom inside it;
 * - `ticket.json` (mode 0600): what the join link carries, `a`, `ak` and `au`. The only file here a
 *   person can read anything from; it goes into the join, and nowhere else.
 *
 * Both sealed files are named by their own digest, so an address names nothing. Upload each to the
 * address given for it; nothing here fetches or sends anything.
 *
 *   node scripts/area-seal.mjs --area area.geojson [--pack extract.pmtiles --pack-url https://host/<random>]
 *       --area-url https://host/<random> --out DIR [--budget 30000000] [--built YYYY-MM-DD]
 *
 * The extract itself is cut with the pmtiles tool from a Protomaps build (OpenStreetMap data, ODbL):
 *   pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles extract.pmtiles --bbox=W,S,E,N --maxzoom=14
 * with `--dry-run` first to see its size. That one request tells the build's host the box asked for;
 * a wide, case-neutral box says less than a tight one.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readArea, sealArea, sealPack } from '@navcom/core/areas';

export const PACK_BUDGET = 30_000_000;

/**
 * West, south, east, north and the zooms a PMTiles v3 archive's header says it holds.
 * @param {Uint8Array} bytes
 */
export function pmtilesHeader(bytes) {
  if (bytes.length < 127 || new TextDecoder().decode(bytes.subarray(0, 7)) !== 'PMTiles' || bytes[7] !== 3) {
    throw new Error('not a PMTiles v3 archive');
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const e7 = (at) => v.getInt32(at, true) / 1e7;
  return { minzoom: bytes[100], maxzoom: bytes[101], bbox: [e7(102), e7(106), e7(110), e7(114)] };
}

/**
 * @param {{ area: unknown, pack?: Uint8Array, packUrl?: string, budget?: number, built?: string, credit?: string }} input
 */
export async function sealForJoin(input) {
  const area = structuredClone(input.area);
  let sealedPack = null;
  if (input.pack) {
    if (!input.packUrl) throw new Error('a pack needs the address it will be fetched from');
    const header = pmtilesHeader(input.pack);
    sealedPack = await sealPack(input.pack);
    const budget = input.budget ?? PACK_BUDGET;
    if (sealedPack.sealed.length > budget) {
      throw new Error(`the pack is ${sealedPack.sealed.length} B sealed, over the ${budget} B budget: cut it at a lower zoom or a smaller box`);
    }
    area.area.pack = {
      from: input.packUrl,
      key: sealedPack.key,
      bytes: sealedPack.sealed.length,
      bbox: header.bbox,
      maxzoom: header.maxzoom,
      built: input.built ?? new Date().toISOString().slice(0, 10),
      credit: input.credit ?? '© OpenStreetMap contributors, ODbL · Protomaps'
    };
  }
  const read = readArea(area);
  if (!read.ok) throw new Error(`not an area: ${read.why}`);
  const sealedArea = await sealArea(read.area);
  return { area: sealedArea, pack: sealedPack };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const areaPath = arg('area');
  const out = arg('out');
  const areaUrl = arg('area-url');
  if (!areaPath || !out || !areaUrl) {
    console.error('usage: area-seal.mjs --area area.geojson --area-url https://… --out DIR [--pack x.pmtiles --pack-url https://…] [--budget N] [--built YYYY-MM-DD]');
    process.exit(2);
  }
  const packPath = arg('pack');
  const { area, pack } = await sealForJoin({
    area: JSON.parse(readFileSync(areaPath, 'utf8')),
    pack: packPath ? new Uint8Array(readFileSync(packPath)) : undefined,
    packUrl: arg('pack-url'),
    budget: arg('budget') ? Number(arg('budget')) : undefined,
    built: arg('built')
  });
  mkdirSync(out, { recursive: true, mode: 0o700 });
  if (pack) writeFileSync(join(out, `${pack.sha256}.pack`), pack.sealed, { mode: 0o600 });
  writeFileSync(join(out, `${area.id}.area`), area.sealed, { mode: 0o600 });
  const ticket = join(out, 'ticket.json');
  writeFileSync(ticket, JSON.stringify({ a: area.id, ak: area.key, au: areaUrl }, null, 2) + '\n', { mode: 0o600 });
  chmodSync(ticket, 0o600);
  // Sizes and names only: never a key on a screen or in a log.
  console.log(`area  ${area.id}.area  ${area.sealed.length} B  → upload to the --area-url`);
  if (pack) console.log(`pack  ${pack.sha256}.pack  ${pack.sealed.length} B  → upload to the --pack-url`);
  console.log(`ticket ${ticket} (0600): the join's a, ak and au`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
