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
 * or, from layer files in the `area-layer/0.1` shape the area dataset is built in (one file per layer,
 * its metadata in an `area_layer` member), merged into one area:
 *
 *   node scripts/area-seal.mjs --layers outline.geojson crossings.geojson … [--label "…"] [--valid-until ISO] …
 *
 * Only what the area format holds is carried: admin units, border lines and crossings, each with its
 * names, codes, source and read date. Anything else a layer holds (towns, ferry lines, OSM ids,
 * populations) is left out and counted on the screen, never guessed into a role.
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
  const e7 = (/** @type {number} */ at) => v.getInt32(at, true) / 1e7;
  return { minzoom: bytes[100], maxzoom: bytes[101], bbox: [e7(102), e7(106), e7(110), e7(114)] };
}

/**
 * @param {{ area: any, pack?: Uint8Array, packUrl?: string, budget?: number, built?: string, credit?: string }} input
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

const LANG = /^[a-z]{2,3}$/;
const MODES = ['road', 'rail', 'foot', 'bike', 'ferry'];
const day = (/** @type {unknown} */ x) => (typeof x === 'string' ? x.slice(0, 10) : Array.isArray(x) && typeof x[0] === 'string' ? x[0].slice(0, 10) : undefined);
const hex = (/** @type {number} */ n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Names by language, the local one first: only two- or three-letter codes with text, and English from `name_en`.
 * @param {any} p
 */
function namesOf(p) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [lang, name] of Object.entries(p.names ?? {})) if (LANG.test(lang) && typeof name === 'string' && name.trim()) out[lang] = name;
  if (typeof p.name_en === 'string' && p.name_en.trim() && !out.en) out.en = p.name_en;
  return out;
}
/**
 * The local name, with the English one after it where it differs.
 * @param {any} p
 */
function nameOf(p) {
  const local = typeof p.name_local === 'string' && p.name_local.trim() ? p.name_local : undefined;
  const en = typeof p.name_en === 'string' && p.name_en.trim() ? p.name_en : undefined;
  return local && en && local !== en ? `${local} · ${en}` : (local ?? en);
}
const codes = (/** @type {unknown} */ x) => (Array.isArray(x) && x.length === 2 && x.every((c) => typeof c === 'string') ? x.map((c) => c.toLowerCase()) : undefined);

/**
 * One area from layer files: their admin units, border lines and crossings, in the area format's own
 * properties; sources merged by id. Returns the area and how many features of each role were left out.
 * @param {any[]} layers
 * @param {{ label?: string, validUntil?: string }} [opts]
 */
export function areaFromLayers(layers, opts = {}) {
  /** @type {Map<string, { id: string, credit: string, read: string }>} */
  const sources = new Map();
  /** @type {any[]} */
  const features = [];
  /** @type {Record<string, number>} */
  const leftOut = {};
  let n = 0;
  for (const layer of layers) {
    const meta = layer?.area_layer ?? {};
    for (const s of meta.sources ?? []) {
      if (typeof s?.id === 'string' && !sources.has(s.id)) sources.set(s.id, { id: s.id, credit: String(meta.attribution ?? s.credit ?? s.id).slice(0, 200), read: day(s.read) ?? day(meta.built) ?? new Date().toISOString().slice(0, 10) });
    }
    for (const f of layer?.features ?? []) {
      const p = f?.properties ?? {};
      const base = { role: p.role, source: p.source, ...(typeof p.read === 'string' ? { read: p.read.slice(0, 10) } : {}) };
      let props = null;
      if (p.role === 'admin') {
        const name = nameOf(p);
        props = { ...base, ...(typeof p.code === 'string' ? { code: p.code } : {}), ...(name ? { name: name.slice(0, 120) } : {}) };
      } else if (p.role === 'border') {
        const between = codes(p.between);
        props = { ...base, ...(between ? { between } : {}) };
      } else if (p.role === 'crossing') {
        const between = codes(p.between);
        const modes = Array.isArray(p.modes_osm) ? p.modes_osm.filter((/** @type {string} */ m) => MODES.includes(m)) : [];
        props = { ...base, names: namesOf(p), ...(between ? { between } : {}), ...(modes.length ? { modes } : {}) };
      }
      if (!props) {
        leftOut[String(p.role)] = (leftOut[String(p.role)] ?? 0) + 1;
        continue;
      }
      features.push({ type: 'Feature', id: `${p.role[0]}${++n}`, geometry: f.geometry, properties: props });
    }
  }
  const area = {
    type: 'FeatureCollection',
    area: {
      format: 'ein-area/0.1',
      id: `area:${hex(8)}`,
      visibility: 'internal',
      built: new Date().toISOString(),
      ...(opts.validUntil ? { valid_until: opts.validUntil } : {}),
      ...(opts.label ? { label: opts.label } : {}),
      sources: [...sources.values()]
    },
    features
  };
  return { area, leftOut };
}

/** @param {string} name */
function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const areaPath = arg('area');
  const layersAt = process.argv.indexOf('--layers');
  const layerPaths = layersAt > 0 ? process.argv.slice(layersAt + 1).filter((_, i, all) => !all.slice(0, i + 1).some((a) => a.startsWith('--'))) : [];
  const out = arg('out');
  const areaUrl = arg('area-url');
  if ((!areaPath && layerPaths.length === 0) || !out || !areaUrl) {
    console.error('usage: area-seal.mjs (--area area.geojson | --layers a.geojson b.geojson …) --area-url https://… --out DIR [--pack x.pmtiles --pack-url https://…] [--budget N] [--built YYYY-MM-DD] [--label …] [--valid-until ISO]');
    process.exit(2);
  }
  let source;
  if (areaPath) source = JSON.parse(readFileSync(areaPath, 'utf8'));
  else {
    const merged = areaFromLayers(layerPaths.map((p) => JSON.parse(readFileSync(p, 'utf8'))), { label: arg('label'), validUntil: arg('valid-until') });
    source = merged.area;
    for (const [role, count] of Object.entries(merged.leftOut)) console.log(`left out: ${count} ${role} (not something the area format holds)`);
  }
  const packPath = arg('pack');
  const { area, pack } = await sealForJoin({
    area: source,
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
