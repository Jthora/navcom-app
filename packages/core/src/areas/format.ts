/**
 * A mission area: where a mission happens, drawn as geography and nothing else.
 *
 * One RFC 7946 GeoJSON FeatureCollection with one foreign member, `area` (RFC 7946 §6.1 allows it),
 * so any GeoJSON reader draws it and Starcom's globe reads the same object. The shape was proposed in
 * the map readiness audit and adopted by Starcom's: `ein-area/0.1`.
 *
 * **Internal unless an explicit act says otherwise.** `visibility` absent reads `internal`, and an
 * internal area exists only on members' phones and as ciphertext elsewhere [`seal.ts`]. A feature can
 * never be more public than its area.
 *
 * **Geography, never a person** [invariant 1]. The roles are a closed list and this reader refuses any
 * other, by name for the ones somebody will reach for (`route`, `track`, `last_seen`, `subject`,
 * `objective`). Each role's properties are a closed list too, so no property can name or locate
 * anybody. A `place` is a public-record facility of a closed kind, never somewhere a person sleeps.
 * The `focus` is an area and never a pin: vertices at two decimals (about 1 km), at least 25 km², and
 * no centre anywhere.
 *
 * **Every feature shows where it came from and when** [invariant 7]: a declared source with the day it
 * was read. An area past `valid_until` still reads, and says it has expired.
 */

export const AREA_FORMAT = 'ein-area/0.1';

export const AREA_ROLES = ['focus', 'border', 'crossing', 'admin', 'place', 'caution', 'hazard'] as const;
export type AreaRole = (typeof AREA_ROLES)[number];

/** Roles somebody will reach for, refused by name so the refusal says why. */
export const REFUSED_ROLES = ['route', 'track', 'last_seen', 'subject', 'objective', 'target', 'person', 'sighting'] as const;

/** Public-record facilities only. Never accommodation, never a camp, never anybody's address. */
export const PLACE_KINDS = ['hospital', 'police', 'consulate', 'aid_point', 'fuel'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const CROSSING_MODES = ['road', 'rail', 'foot', 'bike', 'ferry'] as const;
export type CrossingMode = (typeof CROSSING_MODES)[number];

export type Visibility = 'internal' | 'public';

/** Smallest focus, in square kilometres: an area somebody could be anywhere in, not a block. */
export const FOCUS_MIN_KM2 = 25;
/** A focus vertex is kept to this many decimals of a degree: about 1.1 km of latitude. */
export const FOCUS_DECIMALS = 2;
/** Generous for a border band's outlines and crossings, and far below anything a phone chokes on. */
export const AREA_MAX_FEATURES = 2_000;
export const AREA_MAX_POSITIONS = 200_000;

type Position = [number, number];
type Ring = Position[];

export type AreaGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'MultiLineString'; coordinates: Position[][] }
  | { type: 'Polygon'; coordinates: Ring[] }
  | { type: 'MultiPolygon'; coordinates: Ring[][] };

export interface AreaSource {
  id: string;
  /** Who to credit, in their words: `© OpenStreetMap contributors, ODbL`. */
  credit: string;
  /** The day it was read, `YYYY-MM-DD`. */
  read: string;
  link?: string;
}

/**
 * The area's street map for use without signal: a sealed archive, fetched once from an address that
 * names nothing, decrypted only on the phone [`seal.ts` packs]. Carried inside the sealed area, so the
 * join link stays short and its key never sits beside the area's in a chat.
 */
export interface AreaPack {
  /** https only; an opaque address. */
  from: string;
  /** base64url, 32 bytes: the pack's own key, never the area's. */
  key: string;
  /** The sealed file's size, so a cut download is not mistaken for a map. */
  bytes: number;
  /** West, south, east, north of the tiles it holds. */
  bbox: [number, number, number, number];
  maxzoom: number;
  /** The day the tiles were cut, `YYYY-MM-DD`. */
  built: string;
  credit: string;
}

export interface AreaHeader {
  format: typeof AREA_FORMAT;
  /** `area:` and random hex. Names nothing. */
  id: string;
  visibility: Visibility;
  built: string;
  valid_until?: string;
  /** When the mission's time preset runs, in UTC dates [Starcom's mission area step]. */
  window?: { from: string; until?: string | null };
  sources: AreaSource[];
  /** Only inside a sealed, internal area. What the members call it; never in an id, a file name or a request. */
  label?: string;
  /** Selectors a reader evaluates over what it already holds. Never sent anywhere. Starcom's; kept as read. */
  scope?: Record<string, string[]>;
  /** The Zones and Sectors the focus touches, as context [ZSP 2.0]. Kept as read. */
  zsp?: Record<string, string[]>;
  pack?: AreaPack;
}

interface Common {
  role: AreaRole;
  source: string;
  read?: string;
}
export type AreaProperties =
  | (Common & { role: 'focus' })
  | (Common & { role: 'border'; between?: [string, string] })
  | (Common & { role: 'crossing'; names?: Record<string, string>; between?: [string, string]; modes?: CrossingMode[]; link?: string })
  | (Common & { role: 'admin'; code?: string; name?: string; warn?: string[] })
  | (Common & { role: 'place'; kind: PlaceKind; name?: string; link?: string })
  | (Common & { role: 'caution'; why?: string; link?: string })
  | (Common & { role: 'hazard'; issuer?: string; issued?: string; expires?: string; words?: string; link?: string });

export interface AreaFeature {
  type: 'Feature';
  /** Optional, so a spot report can snap to it. Short, lower-case, names nothing. */
  id?: string;
  geometry: AreaGeometry;
  properties: AreaProperties;
}

export interface MissionArea {
  type: 'FeatureCollection';
  area: AreaHeader;
  features: AreaFeature[];
}

export type AreaRead = { ok: true; area: MissionArea; expired: boolean } | { ok: false; why: string };

/** Which geometries each role may have. A focus is never a point; a crossing is never an outline. */
const GEOMETRIES: Record<AreaRole, readonly AreaGeometry['type'][]> = {
  focus: ['Polygon', 'MultiPolygon'],
  border: ['LineString', 'MultiLineString'],
  crossing: ['Point'],
  admin: ['Polygon', 'MultiPolygon'],
  place: ['Point'],
  caution: ['Polygon', 'MultiPolygon'],
  hazard: ['Polygon', 'MultiPolygon', 'Point']
};

/** Each role's properties, closed. Anything else is refused, which is what keeps people out. */
const PROPERTIES: Record<AreaRole, readonly string[]> = {
  focus: [],
  border: ['between'],
  crossing: ['names', 'between', 'modes', 'link'],
  admin: ['code', 'name', 'warn'],
  place: ['kind', 'name', 'link'],
  caution: ['why', 'link'],
  hazard: ['issuer', 'issued', 'expires', 'words', 'link']
};
const COMMON = ['role', 'source', 'read'];

const HEADER_KEYS = ['format', 'id', 'visibility', 'built', 'valid_until', 'window', 'sources', 'label', 'scope', 'zsp', 'pack'];
const PACK_KEYS = ['from', 'key', 'bytes', 'bbox', 'maxzoom', 'built', 'credit'];
const TOP_KEYS = ['type', 'area', 'features', 'bbox'];

const AREA_ID = /^area:[0-9a-f]{8,64}$/;
const SOURCE_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const FEATURE_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,23}$/;
const LANG = /^[a-z]{2,3}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function onlyKeys(x: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const k of Object.keys(x)) if (!allowed.includes(k)) refuse(`${where}: "${k}" is not something an area may carry`);
}

function text(x: unknown, max: number, where: string): string {
  if (typeof x !== 'string' || x.trim() === '' || [...x].length > max) refuse(`${where}: text of 1 to ${max} characters`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x as string)) refuse(`${where}: control characters`);
  return x as string;
}

function stamp(x: unknown, where: string): string {
  if (typeof x !== 'string' || !STAMP.test(x) || Number.isNaN(Date.parse(x))) refuse(`${where}: a date, ISO 8601`);
  return x as string;
}

function day(x: unknown, where: string): string {
  if (typeof x !== 'string' || !DAY.test(x) || Number.isNaN(Date.parse(x))) refuse(`${where}: a day, YYYY-MM-DD`);
  return x as string;
}

/** https only, and nothing that could carry a login. */
export function isHttpsLink(x: unknown): x is string {
  if (typeof x !== 'string' || x.length > 512) return false;
  try {
    const u = new URL(x);
    return u.protocol === 'https:' && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}

function link(x: unknown, where: string): string {
  if (!isHttpsLink(x)) refuse(`${where}: links are https only`);
  return x as string;
}

function strings(x: unknown, max: number, re: RegExp, where: string): string[] {
  if (!Array.isArray(x) || x.length > max || !x.every((s) => typeof s === 'string' && re.test(s))) refuse(`${where}: a short list of codes`);
  return x as string[];
}

let positions = 0;
function position(x: unknown, where: string): Position {
  if (!Array.isArray(x) || x.length < 2 || x.length > 3) refuse(`${where}: a position is [lon, lat]`);
  const [lon, lat] = x as unknown[];
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) refuse(`${where}: a position is two numbers`);
  if ((lon as number) < -180 || (lon as number) > 180 || (lat as number) < -90 || (lat as number) > 90) refuse(`${where}: a position off the Earth`);
  if (++positions > AREA_MAX_POSITIONS) refuse(`more than ${AREA_MAX_POSITIONS} positions`);
  return [lon as number, lat as number];
}

function line(x: unknown, min: number, where: string): Position[] {
  if (!Array.isArray(x) || x.length < min) refuse(`${where}: at least ${min} positions`);
  return (x as unknown[]).map((p) => position(p, where));
}

function ring(x: unknown, where: string): Ring {
  const r = line(x, 4, where);
  const a = r[0]!;
  const b = r[r.length - 1]!;
  if (a[0] !== b[0] || a[1] !== b[1]) refuse(`${where}: a ring ends where it starts`);
  return r;
}

function geometry(x: unknown, where: string): AreaGeometry {
  if (!isObject(x)) refuse(`${where}: no geometry`);
  const g = x as Record<string, unknown>;
  onlyKeys(g, ['type', 'coordinates', 'bbox'], `${where} geometry`);
  const c = g['coordinates'];
  switch (g['type']) {
    case 'Point':
      return { type: 'Point', coordinates: position(c, where) };
    case 'LineString':
      return { type: 'LineString', coordinates: line(c, 2, where) };
    case 'MultiLineString':
      if (!Array.isArray(c) || c.length === 0) refuse(`${where}: no lines`);
      return { type: 'MultiLineString', coordinates: (c as unknown[]).map((l) => line(l, 2, where)) };
    case 'Polygon':
      if (!Array.isArray(c) || c.length === 0) refuse(`${where}: no rings`);
      return { type: 'Polygon', coordinates: (c as unknown[]).map((r) => ring(r, where)) };
    case 'MultiPolygon':
      if (!Array.isArray(c) || c.length === 0) refuse(`${where}: no polygons`);
      return {
        type: 'MultiPolygon',
        coordinates: (c as unknown[]).map((p) => {
          if (!Array.isArray(p) || p.length === 0) refuse(`${where}: no rings`);
          return (p as unknown[]).map((r) => ring(r, where));
        })
      };
    default:
      return refuse(`${where}: geometry ${String(g['type'])} is not one an area draws`);
  }
}

const RADIUS_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

/** A ring's area on the sphere, in km², whichever way it winds. */
export function ringKm2(r: readonly Position[]): number {
  let sum = 0;
  const n = r.length - 1;
  for (let i = 0; i < n; i++) {
    const [lon1, lat1] = r[i]!;
    const [lon2, lat2] = r[i + 1]!;
    sum += rad(lon2 - lon1) * (2 + Math.sin(rad(lat1)) + Math.sin(rad(lat2)));
  }
  return Math.abs((sum * RADIUS_KM * RADIUS_KM) / 2);
}

/** A polygon's or multipolygon's area in km²: outer rings less their holes. */
export function polygonKm2(g: AreaGeometry): number {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.reduce((sum, rings) => sum + rings.reduce((s, r, i) => (i === 0 ? s + ringKm2(r) : s - ringKm2(r)), 0), 0);
}

function everyPosition(g: AreaGeometry): Position[] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'LineString':
      return g.coordinates;
    case 'MultiLineString':
      return g.coordinates.flat();
    case 'Polygon':
      return g.coordinates.flat();
    case 'MultiPolygon':
      return g.coordinates.flat(2);
  }
}

const atDecimals = (v: number, d: number) => Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) < 1e-6;

function pair(x: unknown, where: string): [string, string] {
  const s = strings(x, 2, CODE, where);
  if (s.length !== 2) refuse(`${where}: two jurisdictions`);
  return [s[0]!, s[1]!];
}

function properties(x: unknown, g: AreaGeometry, sources: Set<string>, areaVisibility: Visibility, where: string): AreaProperties {
  if (!isObject(x)) refuse(`${where}: no properties`);
  const p = x as Record<string, unknown>;
  const role = p['role'];
  if ((REFUSED_ROLES as readonly unknown[]).includes(role)) refuse(`${where}: the role "${String(role)}" would put a person on the map`);
  if (!(AREA_ROLES as readonly unknown[]).includes(role)) refuse(`${where}: "${String(role)}" is not an area role`);
  const r = role as AreaRole;
  if ('visibility' in p) {
    if (p['visibility'] !== areaVisibility && p['visibility'] !== 'internal') refuse(`${where}: a feature is never more public than its area`);
  }
  onlyKeys(p, [...COMMON, ...PROPERTIES[r], 'visibility'], `${where} (${r})`);
  if (!GEOMETRIES[r].includes(g.type)) refuse(`${where}: a ${r} is never a ${g.type}`);
  const source = p['source'];
  if (typeof source !== 'string' || !sources.has(source)) refuse(`${where}: every feature names a declared source`);
  const out: Record<string, unknown> = { role: r, source };
  if (p['read'] !== undefined) out['read'] = day(p['read'], `${where} read`);

  switch (r) {
    case 'focus': {
      for (const [lon, lat] of everyPosition(g)) {
        if (!atDecimals(lon, FOCUS_DECIMALS) || !atDecimals(lat, FOCUS_DECIMALS)) {
          refuse(`${where}: a focus is kept to ${FOCUS_DECIMALS} decimals, so it is never a pin`);
        }
      }
      const km2 = polygonKm2(g);
      if (km2 < FOCUS_MIN_KM2) refuse(`${where}: a focus covers at least ${FOCUS_MIN_KM2} km² (this is ${km2.toFixed(1)})`);
      break;
    }
    case 'border':
      if (p['between'] !== undefined) out['between'] = pair(p['between'], `${where} between`);
      break;
    case 'crossing': {
      if (p['names'] !== undefined) {
        if (!isObject(p['names'])) refuse(`${where}: names by language`);
        const names: Record<string, string> = {};
        for (const [lang, name] of Object.entries(p['names'] as Record<string, unknown>)) {
          if (!LANG.test(lang)) refuse(`${where}: "${lang}" is not a language code`);
          names[lang] = text(name, 120, `${where} name`);
        }
        out['names'] = names;
      }
      if (p['between'] !== undefined) out['between'] = pair(p['between'], `${where} between`);
      if (p['modes'] !== undefined) {
        const modes = p['modes'];
        if (!Array.isArray(modes) || !modes.every((m) => (CROSSING_MODES as readonly unknown[]).includes(m))) refuse(`${where}: modes are ${CROSSING_MODES.join(', ')}`);
        out['modes'] = [...new Set(modes as CrossingMode[])];
      }
      if (p['link'] !== undefined) out['link'] = link(p['link'], where);
      break;
    }
    case 'admin':
      if (p['code'] !== undefined) {
        if (typeof p['code'] !== 'string' || !CODE.test(p['code'])) refuse(`${where}: a code`);
        out['code'] = p['code'];
      }
      if (p['name'] !== undefined) out['name'] = text(p['name'], 120, `${where} name`);
      if (p['warn'] !== undefined) out['warn'] = strings(p['warn'], 16, CODE, `${where} warn`);
      break;
    case 'place':
      if (!(PLACE_KINDS as readonly unknown[]).includes(p['kind'])) refuse(`${where}: a place is a ${PLACE_KINDS.join(', ')}`);
      out['kind'] = p['kind'];
      if (p['name'] !== undefined) out['name'] = text(p['name'], 120, `${where} name`);
      if (p['link'] !== undefined) out['link'] = link(p['link'], where);
      break;
    case 'caution':
      if (p['why'] !== undefined) out['why'] = text(p['why'], 280, `${where} why`);
      if (p['link'] !== undefined) out['link'] = link(p['link'], where);
      break;
    case 'hazard':
      if (p['issuer'] !== undefined) out['issuer'] = text(p['issuer'], 120, `${where} issuer`);
      if (p['issued'] !== undefined) out['issued'] = stamp(p['issued'], `${where} issued`);
      if (p['expires'] !== undefined) out['expires'] = stamp(p['expires'], `${where} expires`);
      if (p['words'] !== undefined) out['words'] = text(p['words'], 1_000, `${where} words`);
      if (p['link'] !== undefined) out['link'] = link(p['link'], where);
      break;
  }
  return out as unknown as AreaProperties;
}

function selectors(x: unknown, where: string): Record<string, string[]> {
  if (!isObject(x)) refuse(`${where}: lists by name`);
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (!/^[a-z_]{1,24}$/.test(k)) refuse(`${where}: "${k}"`);
    if (!Array.isArray(v) || v.length > 64 || !v.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 128)) refuse(`${where}.${k}: a short list`);
    out[k] = v as string[];
  }
  return out;
}

function bbox(x: unknown, where: string): [number, number, number, number] {
  if (!Array.isArray(x) || x.length !== 4 || !x.every((n) => typeof n === 'number' && Number.isFinite(n))) refuse(`${where}: west, south, east, north`);
  const [w, s, e, n] = x as number[];
  if (w! < -180 || e! > 180 || s! < -90 || n! > 90 || w! >= e! || s! >= n!) refuse(`${where}: west, south, east, north`);
  return [w!, s!, e!, n!];
}

function pack(x: unknown): AreaPack {
  if (!isObject(x)) refuse('pack: a sealed map');
  const p = x as Record<string, unknown>;
  onlyKeys(p, PACK_KEYS, 'pack');
  const bytes = p['bytes'];
  const maxzoom = p['maxzoom'];
  if (typeof p['key'] !== 'string' || !KEY.test(p['key'])) refuse('pack: a 32-byte key');
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0 || bytes > 256 * 1024 * 1024) refuse('pack: its size in bytes');
  if (typeof maxzoom !== 'number' || !Number.isInteger(maxzoom) || maxzoom < 0 || maxzoom > 16) refuse('pack: a zoom of 0 to 16');
  return {
    from: link(p['from'], 'pack'),
    key: p['key'] as string,
    bytes: bytes as number,
    bbox: bbox(p['bbox'], 'pack bbox'),
    maxzoom: maxzoom as number,
    built: day(p['built'], 'pack built'),
    credit: text(p['credit'], 200, 'pack credit')
  };
}

function header(x: unknown): AreaHeader {
  if (!isObject(x)) refuse('no "area" member: this is not a mission area');
  const h = x as Record<string, unknown>;
  onlyKeys(h, HEADER_KEYS, 'area');
  if (h['format'] !== AREA_FORMAT) refuse(`format: ${AREA_FORMAT} only`);
  if (typeof h['id'] !== 'string' || !AREA_ID.test(h['id'])) refuse('id: "area:" and random hex, naming nothing');
  const given = h['visibility'] ?? 'internal';
  if (given !== 'internal' && given !== 'public') refuse('visibility: internal or public');
  const v = given as Visibility;
  if (!Array.isArray(h['sources']) || h['sources'].length === 0 || h['sources'].length > 32) refuse('sources: who every feature came from');
  const seen = new Set<string>();
  const sources = (h['sources'] as unknown[]).map((s, i) => {
    if (!isObject(s)) refuse(`source ${i}: an object`);
    const o = s as Record<string, unknown>;
    onlyKeys(o, ['id', 'credit', 'read', 'link'], `source ${i}`);
    if (typeof o['id'] !== 'string' || !SOURCE_ID.test(o['id']) || seen.has(o['id'])) refuse(`source ${i}: a short, unique id`);
    seen.add(o['id'] as string);
    const out: AreaSource = { id: o['id'] as string, credit: text(o['credit'], 200, `source ${i} credit`), read: day(o['read'], `source ${i} read`) };
    if (o['link'] !== undefined) out.link = link(o['link'], `source ${i}`);
    return out;
  });
  const out: AreaHeader = { format: AREA_FORMAT, id: h['id'] as string, visibility: v, built: stamp(h['built'], 'built'), sources };
  if (h['valid_until'] !== undefined) out.valid_until = stamp(h['valid_until'], 'valid_until');
  if (h['window'] !== undefined) {
    if (!isObject(h['window'])) refuse('window: from and until');
    const w = h['window'] as Record<string, unknown>;
    onlyKeys(w, ['from', 'until'], 'window');
    out.window = { from: stamp(w['from'], 'window from'), until: w['until'] === undefined || w['until'] === null ? null : stamp(w['until'], 'window until') };
  }
  if (h['label'] !== undefined) {
    if (v !== 'internal') refuse('label: only an internal area carries a label');
    out.label = text(h['label'], 80, 'label');
  }
  if (h['scope'] !== undefined) out.scope = selectors(h['scope'], 'scope');
  if (h['zsp'] !== undefined) out.zsp = selectors(h['zsp'], 'zsp');
  if (h['pack'] !== undefined) {
    if (v !== 'internal') refuse('pack: a public area carries no key');
    out.pack = pack(h['pack']);
  }
  return out;
}

/**
 * Reads a mission area, or says the first reason it is not one.
 *
 * Returns a copy built from what was checked, so nothing the reader did not look at is ever drawn:
 * a key this file does not know is a refusal, not a pass-through.
 */
export function readArea(input: unknown, now = Date.now()): AreaRead {
  positions = 0;
  try {
    if (!isObject(input)) refuse('not a GeoJSON object');
    const top = input as Record<string, unknown>;
    if (top['type'] !== 'FeatureCollection') refuse('a mission area is one FeatureCollection');
    onlyKeys(top, TOP_KEYS, 'the collection');
    const head = header(top['area']);
    const features = top['features'];
    if (!Array.isArray(features)) refuse('features: a list');
    if ((features as unknown[]).length > AREA_MAX_FEATURES) refuse(`more than ${AREA_MAX_FEATURES} features`);
    const sources = new Set(head.sources.map((s) => s.id));
    const ids = new Set<string>();
    const out: AreaFeature[] = (features as unknown[]).map((f, i) => {
      const where = `feature ${i}`;
      if (!isObject(f)) refuse(`${where}: a Feature`);
      const o = f as Record<string, unknown>;
      onlyKeys(o, ['type', 'id', 'geometry', 'properties', 'bbox'], where);
      if (o['type'] !== 'Feature') refuse(`${where}: a Feature`);
      const g = geometry(o['geometry'], where);
      const feature: AreaFeature = { type: 'Feature', geometry: g, properties: properties(o['properties'], g, sources, head.visibility, where) };
      if (o['id'] !== undefined) {
        if (typeof o['id'] !== 'string' || !FEATURE_ID.test(o['id']) || ids.has(o['id'])) refuse(`${where}: a short, unique id`);
        ids.add(o['id'] as string);
        feature.id = o['id'] as string;
      }
      return feature;
    });
    const expired = head.valid_until !== undefined && Date.parse(head.valid_until) < now;
    return { ok: true, area: { type: 'FeatureCollection', area: head, features: out }, expired };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, why: e.message };
    throw e;
  }
}

/** West, south, east, north of everything an area draws, or null for an area with no features. */
export function areaBounds(area: MissionArea): [number, number, number, number] | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const f of area.features) {
    for (const [lon, lat] of everyPosition(f.geometry)) {
      if (lon < w) w = lon;
      if (lon > e) e = lon;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    }
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/** The features of one role, typed by it. */
export function featuresOf<R extends AreaRole>(area: MissionArea, role: R): (AreaFeature & { properties: Extract<AreaProperties, { role: R }> })[] {
  return area.features.filter((f) => f.properties.role === role) as (AreaFeature & { properties: Extract<AreaProperties, { role: R }> })[];
}
