/**
 * Ground-truth geometry, written again here on purpose.
 *
 * The scenarios' answers (how far, which way) must not come from the code under test: an answer key
 * computed with the app's own `geometry.ts` would agree with the app when both are wrong. So this is
 * the textbook great-circle formulae, on the mean Earth radius, and nothing imported from `src/`.
 */

export interface Point {
  lat: number;
  lon: number;
}

/** IUGG mean Earth radius, in metres. */
const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Haversine distance, in metres. */
export function distanceM(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle bearing from a to b, in degrees clockwise from true north, 0 to 360. */
export function bearingDeg(a: Point, b: Point): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

const EIGHT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const SIXTEEN = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export const compass8 = (d: number) => EIGHT[Math.round((((d % 360) + 360) % 360) / 45) % 8]!;
export const compass16 = (d: number) => SIXTEEN[Math.round((((d % 360) + 360) % 360) / 22.5) % 16]!;

export interface Leg {
  distance_m: number;
  bearing_deg: number;
  compass8: string;
  compass16: string;
}

export function leg(a: Point, b: Point): Leg {
  const d = bearingDeg(a, b);
  return { distance_m: Math.round(distanceM(a, b)), bearing_deg: Math.round(d * 10) / 10, compass8: compass8(d), compass16: compass16(d) };
}

/** Every ordered pair of named points: `pairs[from][to]`. */
export function pairs(points: Record<string, Point>): Record<string, Record<string, Leg>> {
  const out: Record<string, Record<string, Leg>> = {};
  for (const [a, pa] of Object.entries(points)) {
    out[a] = {};
    for (const [b, pb] of Object.entries(points)) if (a !== b) out[a]![b] = leg(pa, pb);
  }
  return out;
}
