/**
 * Where the street map opens, and what "Show everyone" shows: a camera worked out from the blips and
 * the size of the box they are drawn in, before anything is drawn.
 *
 * It opened at zoom 15 on the mean of everybody, so on a seeded board the Distress was off the screen
 * with nothing saying which way (audit M7). Now it opens on all of them; and where all of them cannot
 * be shown at a zoom a street can be read at, on the Distress and as many of the nearest as fit — so
 * a Distress is never opened off screen, however far everybody else is.
 *
 * Pure: Web Mercator at MapLibre's 512-pixel tiles, so a camera worked out here is the camera MapLibre
 * draws, and it can be checked without one.
 */
import { metresApart, type LatLon } from './geometry';

export interface FramePoint extends LatLon {
  /** On the screen whatever the zoom costs: a Distress, or on a phone the person holding it. */
  must?: boolean;
}

export interface Frame {
  center: LatLon;
  zoom: number;
  /** How many of the points are in it, and of how many: fewer only where all could not be read at once. */
  shown: number;
  of: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Below this a street map is a city map: no street is named and nobody can be told apart from a block. */
export const USABLE_ZOOM = 13;
/** Closer than the map ever opened before, for one blip or a few on one corner. */
export const FIT_MAX_ZOOM = 15;
/** Clear of the zoom buttons and of a callsign drawn under its blip. */
export const FIT_PADDING = 48;
/** A followed blip that moved less than this on the screen is not chased: the camera holds still. */
export const FOLLOW_SLACK_PX = 6;

const TILE = 512;
const RAD = Math.PI / 180;
const MAX_LAT = 85.051129;

const mercX = (lon: number) => (lon + 180) / 360;
function mercY(lat: number): number {
  const s = Math.sin(Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}
const unmercY = (y: number) => (360 / Math.PI) * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - 90;

/** The room inside the padding; never nothing, so a box not laid out yet gives a zoom rather than NaN. */
function room(size: Size, padding: number): { w: number; h: number } {
  return { w: Math.max(1, size.width - 2 * padding, size.width / 2), h: Math.max(1, size.height - 2 * padding, size.height / 2) };
}

/** The camera that holds every one of `points` inside the padding, no closer than `maxZoom`. */
export function fit(points: readonly LatLon[], size: Size, padding = FIT_PADDING, maxZoom = FIT_MAX_ZOOM): { center: LatLon; zoom: number } {
  const xs = points.map((p) => mercX(p.lon));
  const ys = points.map((p) => mercY(p.lat));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const { w, h } = room(size, padding);
  const zx = x1 > x0 ? Math.log2(w / ((x1 - x0) * TILE)) : Infinity;
  const zy = y1 > y0 ? Math.log2(h / ((y1 - y0) * TILE)) : Infinity;
  return { center: { lat: unmercY((y0 + y1) / 2), lon: ((x0 + x1) / 2) * 360 - 180 }, zoom: Math.min(zx, zy, maxZoom) };
}

/** Whether `p` is on screen, inside `margin` of its edges, with the camera at `frame`. */
export function inView(frame: { center: LatLon; zoom: number }, size: Size, p: LatLon, margin = 0): boolean {
  const scale = TILE * 2 ** frame.zoom;
  const x = (mercX(p.lon) - mercX(frame.center.lon)) * scale + size.width / 2;
  const y = (mercY(p.lat) - mercY(frame.center.lat)) * scale + size.height / 2;
  return x >= margin && x <= size.width - margin && y >= margin && y <= size.height - margin;
}

/**
 * The camera for these points.
 *
 * Everybody, where everybody fits at a zoom a street can be read at, or where `everyone` is asked for.
 * Otherwise every point that must be seen — all of them, at whatever zoom that takes — and then the
 * others nearest to them, one at a time, for as long as the zoom stays readable. With nothing that
 * must be seen, everybody, however far out that is: a board with no Distress has nobody to favour.
 */
export function frameBlips(
  points: readonly FramePoint[],
  size: Size,
  opts: { everyone?: boolean; padding?: number; usable?: number; maxZoom?: number } = {}
): Frame | null {
  if (points.length === 0) return null;
  const padding = opts.padding ?? FIT_PADDING;
  const usable = opts.usable ?? USABLE_ZOOM;
  const maxZoom = opts.maxZoom ?? FIT_MAX_ZOOM;
  const all = fit(points, size, padding, maxZoom);
  const must = points.filter((p) => p.must);
  if (opts.everyone || all.zoom >= usable || must.length === 0) return { ...all, shown: points.length, of: points.length };

  const nearest = (p: LatLon) => Math.min(...must.map((m) => metresApart(m, p)));
  const rest = points.filter((p) => !p.must).sort((a, b) => nearest(a) - nearest(b));
  const chosen: LatLon[] = [...must];
  let camera = fit(chosen, size, padding, maxZoom);
  for (const p of rest) {
    const wider = fit([...chosen, p], size, padding, maxZoom);
    // The nearest that does not fit ends it: one further off in another direction is not "nearest".
    if (wider.zoom < usable) break;
    chosen.push(p);
    camera = wider;
  }
  return { ...camera, shown: chosen.length, of: points.length };
}

/** Whether a followed blip, at `at` on the screen, is far enough from the middle to move the camera for. */
export function strayed(at: { x: number; y: number }, middle: { x: number; y: number }, slack = FOLLOW_SLACK_PX): boolean {
  return Math.hypot(at.x - middle.x, at.y - middle.y) > slack;
}
