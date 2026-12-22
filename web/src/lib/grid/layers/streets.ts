/**
 * The live map's streets, drawn by MapLibre from our own extract of OpenStreetMap, with the same blips
 * as the radar over them (the owner's map decisions, 2026-11-03).
 *
 * Loaded by `import()` from the map screen, and from nowhere else: nobody pays for a map engine who
 * does not open the map [budget.mjs MAP_LINES]. Reads the extract from the phone where it was saved for
 * the night, or else from navcom.app a range at a time; never from anybody else. Labels are drawn with
 * fonts and sprites served from navcom.app too, so drawing the map asks no third party anything.
 */
import type { GeoJSONSource, LayerSpecification, SourceSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
/*
 * The engine and its worker, by URL rather than bundled: files of their own, under their own names, so
 * the service worker can leave them out of every install and keep them once somebody opens the map
 * [service-worker.ts isMapEngine]. The budget counts them as this line's code [closure.mjs].
 */
import engineUrl from 'maplibre-gl/dist/maplibre-gl.mjs?url';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { trailLine, type Blip } from '$lib/map/blips';
import type { StreetArea } from '$lib/map/tiles';
import { localFirst } from '$lib/map/labels';
import { AREA_SOURCE, HATCH, POINTS_SOURCE, areaCollection, areaLayers, hatch, pointsCollection } from '$lib/map/area-layers';
import type { MissionArea } from '@navcom/core/areas';
import type { DroppedPoint } from '$lib/areas/points';
import { strayed, type Frame, type Size } from '$lib/map/framing';

/** A saved extract read straight from the phone: a slice of the file, never the network. */
class SavedSource implements Source {
  constructor(
    private readonly blob: Blob,
    private readonly key: string
  ) {}
  getKey(): string {
    return this.key;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.blob.slice(offset, offset + length).arrayBuffer() };
  }
}

/**
 * A mission area's sealed street map, opened on the phone a chunk at a time [`$lib/areas/pack`]: read
 * as one more archive, for the tiles inside its box.
 */
export interface PackArchive {
  id: string;
  bbox: readonly [number, number, number, number];
  maxzoom: number;
  source: Source;
}

export interface Streets {
  draw(blips: Blip[], fresh: (b: Blip) => 'fresh' | 'aging' | 'stale', selected: string | null, from: Blip | null): void;
  centre(at: { lat: number; lon: number }): void;
  /**
   * Keeps somebody in the middle as they move: the camera moves only once they have moved by more than
   * a few pixels on the screen, rather than every time the board ticks (audit LC9).
   */
  follow(at: { lat: number; lon: number }): void;
  /** The box the streets are drawn in, for working out a camera [`$lib/map/framing`]. */
  size(): Size;
  /** Puts the camera where a frame says, at once. */
  view(frame: Pick<Frame, 'center' | 'zoom'>): void;
  /** Whether a point is on the screen, clear of its edges. */
  shows(at: { lat: number; lon: number }): boolean;
  /** The mission area and this member's points over the streets, or nothing. Drawn only here, never sent. */
  area(area: MissionArea | null, points: readonly DroppedPoint[]): void;
  /** Frames a box: west, south, east, north. */
  frame(bbox: readonly [number, number, number, number]): void;
  /** The middle of the map, and how finely the zoom shows it: where a dropped point goes. */
  middle(): { lat: number; lon: number; precision_m: number };
  /** An area just saved: its tiles come from the phone from now on, with no reload. */
  saved(area: StreetArea, blob: Blob): void;
  destroy(): void;
}

/** A tile's edges in degrees: west, south, east, north. */
function tileEdges(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return [(x / n) * 360 - 180, lat(y + 1), ((x + 1) / n) * 360 - 180, lat(y)];
}

/**
 * Every area's archive, read as one street map.
 *
 * One vector source for all of them, so a map that pans from Manhattan into Brooklyn keeps drawing:
 * a source per area would put every style layer on the map once per area, which a phone pays for on
 * every frame. Each tile goes to the area its middle is deepest inside, or failing that to any area
 * it touches; all of them are cut from the same build, so wherever two overlap they hold the same tile.
 */
const archives = new Map<string, { area: { bbox: readonly [number, number, number, number] }; tiles: PMTiles }>();

function archiveFor(z: number, x: number, y: number): PMTiles | null {
  const [w, s, e, n] = tileEdges(z, x, y);
  const lon = (w + e) / 2;
  const lat = (s + n) / 2;
  let best: PMTiles | null = null;
  let depth = -Infinity;
  for (const { area, tiles } of archives.values()) {
    const [aw, as, ae, an] = area.bbox;
    const d = Math.min(lon - aw, ae - lon, lat - as, an - lat);
    if (d >= 0 && d > depth) {
      best = tiles;
      depth = d;
    }
  }
  if (best) return best;
  for (const { area, tiles } of archives.values()) {
    const [aw, as, ae, an] = area.bbox;
    if (w < ae && e > aw && s < an && n > as) return tiles;
  }
  return null;
}

function useArchive(area: StreetArea, blob: Blob | null) {
  archives.set(area.id, { area, tiles: new PMTiles(blob ? new SavedSource(blob, area.url) : area.url) });
}

/** A mission area's pack, read from the phone only: it has no address on navcom.app to fall back to. */
function usePack(pack: PackArchive) {
  archives.set(`pack:${pack.id}`, { area: { bbox: pack.bbox }, tiles: new PMTiles(pack.source) });
}

const EMPTY_TILE = new ArrayBuffer(0);

const empty = { type: 'FeatureCollection' as const, features: [] };

/** A precision as a ring of points: what a fix shared roughly covers, drawn to scale at every zoom. */
function ring(b: Blip): [number, number][] {
  const out: [number, number][] = [];
  const dLat = b.precision_m / 111_320;
  const dLon = dLat / Math.cos((b.lat * Math.PI) / 180);
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * 2 * Math.PI;
    out.push([b.lon + dLon * Math.cos(a), b.lat + dLat * Math.sin(a)]);
  }
  return out;
}

/** The terminal's own colours, read where it draws, so a watch state is the same hue on every screen. */
function token(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

let registered = false;
type Engine = typeof import('maplibre-gl');
let engine: Engine | null = null;

async function load(): Promise<Engine> {
  if (!engine) {
    const loaded = (await import(/* @vite-ignore */ engineUrl)) as Engine;
    loaded.setWorkerUrl(new URL(workerUrl, location.href).href);
    engine = loaded;
  }
  return engine;
}

/**
 * Fetches the engine and its worker, so the service worker keeps both [service-worker.ts isMapEngine].
 *
 * Called when an area is saved: saved streets are for a night with no signal, and an engine the phone
 * never kept would leave the saved streets with nothing to draw them, if the map was first opened only
 * once the signal had gone. True when both arrived.
 */
export async function preload(): Promise<boolean> {
  try {
    const got = await Promise.all([fetch(engineUrl), fetch(new URL(workerUrl, location.href).href)]);
    return got.every((r) => r.ok);
  } catch {
    return false;
  }
}

/**
 * Where the streets come from: our extracts, each saved or read from navcom.app, with a mission area's
 * pack where there is one; or OpenFreeMap, only when chosen.
 */
export type StreetSource =
  | { kind: 'ours'; areas: readonly StreetArea[]; saved: ReadonlyMap<string, Blob>; packs?: readonly PackArchive[] }
  | { kind: 'openfreemap'; style: string };

export async function mountStreets(
  container: HTMLElement,
  options: {
    source: StreetSource;
    centre: { lat: number; lon: number };
    /** The camera to open on, for the box as it is laid out; without one, `centre` at zoom 15. */
    opening?: (size: Size) => Pick<Frame, 'center' | 'zoom'> | null;
    onselect: (id: string) => void;
    /** A tap on the streets that is not on a blip. */
    ondeselect?: () => void;
    /** The person dragged or zoomed the map themselves: whatever was following them stops. */
    ongesture?: () => void;
  }
): Promise<Streets> {
  const gl = await load();
  const ours = options.source.kind === 'ours' ? options.source : null;
  if (ours) {
    for (const area of ours.areas) useArchive(area, ours.saved.get(area.id) ?? null);
    for (const pack of ours.packs ?? []) usePack(pack);
    if (!registered) {
      registered = true;
      gl.addProtocol('navcom-streets', async (params, abort) => {
        const [z, x, y] = params.url.replace('navcom-streets://', '').split('/').map(Number) as [number, number, number];
        const tiles = archiveFor(z, x, y);
        if (!tiles) return { data: EMPTY_TILE };
        const got = await tiles.getZxy(z, x, y, abort.signal);
        return { data: got?.data ?? EMPTY_TILE };
      });
    }
  }
  /** West, south, east, north of every area together, so nothing is asked for past them. */
  const bounds = ours
    ? ([...ours.areas.map((a) => a.bbox), ...(ours.packs ?? []).map((p) => p.bbox)].reduce(
        (b, a) => [Math.min(b[0], a[0]), Math.min(b[1], a[1]), Math.max(b[2], a[2]), Math.max(b[3], a[3])],
        [180, 90, -180, -90]
      ) as [number, number, number, number])
    : undefined;
  /** A pack cut at a lower zoom is drawn larger past it rather than blank. */
  const maxzoom = Math.min(15, ...(ours?.packs ?? []).map((p) => p.maxzoom));

  const station = token('--t-station', '#7fbf7f');
  const oncall = token('--t-oncall', '#e0a030');
  const alarm = token('--t-alarm', '#e04030');
  const ink = token('--t-ink', '#e8e8e8');
  const ground = token('--t-ground', '#0b0e12');
  const muted = token('--t-muted', '#8a8f98');
  /*
   * Neutral, as every surface here is drawn: every hue on these screens is a watch state [map.md], and
   * the dark flavor's places of interest were blue, green and orange, so a park beside somebody's blip
   * read as *out*. Their names stay, in grey, for finding your way; their icons are the grayscale set.
   */
  const dark = namedFlavor('dark');
  const flavor = {
    ...dark,
    background: ground,
    earth: ground,
    pois: { blue: muted, green: muted, lapis: muted, pink: muted, red: muted, slategray: muted, tangerine: muted, turquoise: muted }
  };
  /** The blips, the same over either streets. OpenFreeMap's fonts name Noto Sans Regular, ours Medium too. */
  const blipLayers = (font: string): LayerSpecification[] => [
      // The last ten minutes, on the watch only: a thin line in ink, under everything else drawn here.
      { id: 'trail', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': 2, 'line-opacity': 0.45 } },
      { id: 'spread', type: 'fill', source: 'spread', paint: { 'fill-color': station, 'fill-opacity': 0.1, 'fill-outline-color': station } },
      { id: 'go', type: 'line', source: 'go', paint: { 'line-color': ink, 'line-width': 2, 'line-dasharray': [2, 1.5] } },
      {
        id: 'alarm',
        type: 'circle',
        source: 'blips',
        filter: ['==', ['get', 'asking'], 'distress'],
        paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': alarm, 'circle-stroke-width': 2.5 }
      },
      {
        id: 'blip',
        type: 'circle',
        source: 'blips',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'kind'], 'self'], 6, 8],
          'circle-color': [
            'case',
            ['==', ['get', 'fresh'], 'stale'], ground,
            ['==', ['get', 'kind'], 'place'], ground,
            ['==', ['get', 'kind'], 'self'], ink,
            ['==', ['get', 'state'], 'distress'], alarm,
            ['==', ['get', 'state'], 'overdue'], oncall,
            station
          ],
          'circle-stroke-color': ['case', ['get', 'selected'], ink, ['==', ['get', 'kind'], 'place'], ink, ground],
          'circle-stroke-width': ['case', ['get', 'selected'], 3, ['==', ['get', 'kind'], 'place'], 2.5, 1.5],
          'circle-opacity': ['case', ['==', ['get', 'fresh'], 'aging'], 0.7, 1]
        }
      },
      {
        id: 'blip-label',
        type: 'symbol',
        source: 'blips',
        layout: { 'text-field': ['get', 'text'], 'text-font': [font], 'text-size': 13, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-allow-overlap': true },
        paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.5 }
      }
    ];
  const blipSources: Record<string, SourceSpecification> = {
    [AREA_SOURCE]: { type: 'geojson', data: empty },
    [POINTS_SOURCE]: { type: 'geojson', data: empty },
    trails: { type: 'geojson', data: empty },
    spread: { type: 'geojson', data: empty },
    go: { type: 'geojson', data: empty },
    blips: { type: 'geojson', data: empty }
  };

  const box = (): Size => ({ width: container.clientWidth, height: container.clientHeight });
  // Opened where it is going to be looked at, so the first tiles asked for are the ones that are drawn.
  const opening = options.opening?.(box()) ?? null;
  const map = new gl.Map({
    container,
    center: opening ? [opening.center.lon, opening.center.lat] : [options.centre.lon, options.centre.lat],
    zoom: opening?.zoom ?? 15,
    maxZoom: 19,
    attributionControl: { compact: true },
    // Labels' fonts, from navcom.app, under names without spaces.
    transformRequest: (url: string) =>
      ours && url.includes('/map/fonts/')
        ? { url: url.replace(/\/map\/fonts\/([^/]+)\//, (_: string, stack: string) => `/map/fonts/${decodeURIComponent(stack).toLowerCase().replace(/\s+/g, '-')}/`) }
        : { url },
    style: ours
      ? {
          version: 8,
          glyphs: `${location.origin}/map/fonts/{fontstack}/{range}.pbf`,
          sprite: `${location.origin}/map/sprites/v4/grayscale`,
          sources: {
            protomaps: {
              type: 'vector',
              tiles: ['navcom-streets://{z}/{x}/{y}'],
              minzoom: 0,
              maxzoom,
              bounds,
              attribution: '© OpenStreetMap contributors · Protomaps'
            },
            ...blipSources
          },
          // Local names first, English beneath (map decision 29) [$lib/map/labels].
          layers: [...localFirst(layers('protomaps', flavor, { lang: 'en' })), ...areaLayers({ ink, muted, ground }, 'Noto Sans Medium'), ...blipLayers('Noto Sans Medium')]
        }
      : (options.source as { style: string }).style
  });
  if (!ours) {
    // OpenFreeMap's own style, with the blips laid over it once it has loaded.
    map.once('style.load', () => {
      for (const [id, source] of Object.entries(blipSources)) map.addSource(id, source);
      for (const layer of [...areaLayers({ ink, muted, ground }, 'Noto Sans Regular'), ...blipLayers('Noto Sans Regular')]) map.addLayer(layer);
    });
  }
  // The hatching an area is drawn with, made here rather than fetched: ink at a quarter, on nothing.
  const hatchColour = (): [number, number, number, number] => {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(ink);
    return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16), 255] : [232, 232, 232, 255];
  };
  map.on('styleimagemissing', (e: { id: string }) => {
    if (e.id === HATCH && !map.hasImage(HATCH)) map.addImage(HATCH, hatch(hatchColour()));
  });
  map.addControl(new gl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right');
  map.on('click', 'blip', (e) => {
    const id = e.features?.[0]?.properties?.['id'];
    if (typeof id === 'string') options.onselect(id);
  });
  // Anywhere else on the streets lets the chosen blip go.
  map.on('click', (e) => {
    if (map.getLayer('blip') && map.queryRenderedFeatures(e.point, { layers: ['blip'] }).length > 0) return;
    options.ondeselect?.();
  });
  /*
   * A drag is only ever a hand; a zoom is one when it carries the event that caused it. The camera's own
   * moves — following, framing — carry none, so they do not count as the person taking over.
   */
  map.on('dragstart', () => options.ongesture?.());
  map.on('zoomstart', (e) => {
    if (e.originalEvent) options.ongesture?.();
  });
  map.on('mouseenter', 'blip', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'blip', () => (map.getCanvas().style.cursor = ''));
  await new Promise<void>((done) => (map.loaded() ? done() : map.once('load', () => done())));
  // Measured once, MapLibre drew into the box as it was before the screen finished laying out.
  map.resize();
  const sized = new ResizeObserver(() => map.resize());
  sized.observe(container);

  return {
    draw(blips, fresh, selected, from) {
      const teams = (t: string | null) => (t ? ` ${t.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase()}` : '');
      (map.getSource('blips') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: blips.map((b) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
          properties: { id: b.id, kind: b.kind, state: b.state ?? '', asking: b.asking ?? '', fresh: fresh(b), selected: b.id === selected, text: `${b.label}${teams(b.team)}` }
        }))
      });
      (map.getSource('trails') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: blips
          .filter((b) => b.trail && b.trail.length > 0)
          .map((b) => ({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: trailLine(b).map((p) => [p.lon, p.lat]) },
            properties: { id: b.id }
          }))
      });
      (map.getSource('spread') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: blips.filter((b) => b.precision_m > 0).map((b) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring(b)] }, properties: {} }))
      });
      const to = selected ? blips.find((b) => b.id === selected) : null;
      (map.getSource('go') as GeoJSONSource | undefined)?.setData(
        from && to && to.id !== from.id
          ? { type: 'Feature', geometry: { type: 'LineString', coordinates: [[from.lon, from.lat], [to.lon, to.lat]] }, properties: {} }
          : empty
      );
    },
    centre(at) {
      map.easeTo({ center: [at.lon, at.lat], duration: 400 });
    },
    follow(at) {
      const { width, height } = box();
      const p = map.project([at.lon, at.lat]);
      if (strayed(p, { x: width / 2, y: height / 2 })) map.easeTo({ center: [at.lon, at.lat], duration: 400 });
    },
    size: box,
    view(frame) {
      map.jumpTo({ center: [frame.center.lon, frame.center.lat], zoom: frame.zoom });
    },
    shows(at) {
      const { width, height } = box();
      const p = map.project([at.lon, at.lat]);
      const m = 16;
      return p.x >= m && p.x <= width - m && p.y >= m && p.y <= height - m;
    },
    area(area, points) {
      (map.getSource(AREA_SOURCE) as GeoJSONSource | undefined)?.setData(areaCollection(area) as never);
      (map.getSource(POINTS_SOURCE) as GeoJSONSource | undefined)?.setData(pointsCollection(points) as never);
    },
    frame(bbox) {
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 24, duration: 0 });
    },
    middle() {
      const c = map.getCenter();
      // Metres a pixel covers at the middle, at this zoom; a point is placed to about a fingertip's width.
      const perPixel = (40_075_016.686 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      return { lat: c.lat, lon: c.lng, precision_m: perPixel * 24 };
    },
    saved(area, blob) {
      if (ours) useArchive(area, blob);
    },
    destroy() {
      sized.disconnect();
      map.remove();
    }
  };
}
