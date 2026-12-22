/**
 * Where one point is from another, at street scale: how far, which way, and where on a radar.
 *
 * Equirectangular, as `position-once.ts` measures: at a few kilometres the error is centimetres, and
 * this runs for every blip on every frame of a phone that may be six times slower than a laptop.
 */
import { metresApart } from '$lib/console/position-once';

export interface LatLon {
  lat: number;
  lon: number;
}

export { metresApart };

/** East and north of `from`, in metres. */
export function offset(from: LatLon, to: LatLon): { east: number; north: number } {
  const rad = Math.PI / 180;
  const dLon = ((to.lon - from.lon + 540) % 360) - 180;
  return {
    east: dLon * rad * Math.cos(((from.lat + to.lat) / 2) * rad) * 6_371_000,
    north: (to.lat - from.lat) * rad * 6_371_000
  };
}

/** Which way `to` is from `from`, in degrees clockwise from north. */
export function bearing(from: LatLon, to: LatLon): number {
  const { east, north } = offset(from, to);
  return (Math.atan2(east, north) * (180 / Math.PI) + 360) % 360;
}

/**
 * Where `to` is drawn on a radar centred on `from`: x to the right and y down, as SVG draws, at
 * `scale` units to the metre, and held at `edge` from the middle when it is farther, still saying
 * which way.
 *
 * Heading up puts the way the phone faces at the top. A bearing is clockwise from north, so what a
 * person sees is the bearing *less* the heading: dead ahead is up, a quarter turn clockwise of it is
 * right. That turns the world anticlockwise on the screen by the heading, which is the same turn
 * the radar gives its N with SVG's `rotate(-heading)`. North up is a heading of 0.
 */
export function onRadar(from: LatLon, to: LatLon, heading: number | null, scale: number, edge: number): { x: number; y: number } {
  const { east, north } = offset(from, to);
  const a = ((heading ?? 0) * Math.PI) / 180;
  const right = east * Math.cos(a) - north * Math.sin(a);
  const ahead = north * Math.cos(a) + east * Math.sin(a);
  const r = Math.hypot(right, ahead) * scale;
  const s = r > edge ? edge / r : 1;
  return { x: right * scale * s, y: -ahead * scale * s };
}

/**
 * The angle to turn something to next, given the one it was turned to last: `to`, plus or minus whole
 * turns, whichever is nearest `from`. A CSS transition between the two then goes the short way: a
 * heading from 359° to 1° moves an arrow 2°, not a full turn back round. With nothing before, `to`.
 */
export function unwrapTurn(from: number | null, to: number): number {
  if (from === null || !Number.isFinite(from)) return to;
  return from + (((((to - from) % 360) + 540) % 360) - 180);
}

/** One thing turned again and again, each turn carried on from the last [unwrapTurn]; nothing to turn to starts it over. */
export function turning(): (to: number | null) => number | null {
  let last: number | null = null;
  return (to) => (last = to === null ? null : unwrapTurn(last, to));
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** A bearing as a person says it. */
export function compassPoint(degrees: number): string {
  return POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]!;
}

/** The least a tap target may be across, in CSS pixels [WCAG 2.2, 2.5.8 Target Size (Minimum)]. */
export const TARGET_PX = 24;
/** The width a radar is taken to be drawn at before it has been measured: narrower than any phone lays it out. */
export const RADAR_UNMEASURED_PX = 240;

/**
 * The radius of a blip's tap target, in the radar's own units, for a radar drawn `widthPx` across a
 * viewBox `span` units wide: half of 24 CSS px, whatever size it is laid out at. A mark alone is 11 px
 * on a 512 px radar. Before it is measured, as if at its narrowest, so the target is never smaller than
 * it should be (map audit RC41).
 */
export function hitRadius(widthPx: number, span = 200): number {
  const w = Number.isFinite(widthPx) && widthPx > 0 ? widthPx : RADAR_UNMEASURED_PX;
  return (TARGET_PX / 2) * (span / w);
}

const STEPS = [50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000];
/**
 * The radar's rings: three, the last wide enough for the farthest blip with a little air, from
 * steps a person can read at a glance.
 */
export function ringsFor(farthest: number): number[] {
  const need = Math.max(farthest * 1.15, 50);
  const i = STEPS.findIndex((s) => s >= need);
  const last = i === -1 ? STEPS.length - 1 : i;
  return STEPS.slice(Math.max(0, last - 2), last + 1);
}

/** The middle of some points, for a radar with nobody at its centre: a laptop holding the watch. */
export function middle(points: readonly LatLon[]): LatLon | null {
  if (points.length === 0) return null;
  const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lon = points.reduce((s, p) => s + p.lon, 0) / points.length;
  return { lat, lon };
}
