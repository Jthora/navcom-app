/**
 * The public lattice a shared position is rounded to, and nothing else: no state, no secret, no
 * randomness. The root console imports this alone, through `@navcom/core/position`, for a one-shot fix
 * it never sends [S3 decision memo §1.2, §6.4].
 *
 * **The lattice metric.** A degree of latitude is {@link METRES_PER_DEGREE} metres, and a degree of
 * longitude that times the cosine of the row's own latitude. Every bound below is stated in it; on
 * WGS84 a true length is at most 1.0034 times the lattice length, so 495 m here is at most 497 m true
 * for |lat| ≤ 85° (memo §1.1).
 */

/** Metres in a degree of latitude, as the lattice reads it. The one copy of this number [memo A9]. */
export const METRES_PER_DEGREE = 111_320;

/** The base grid a coarse sharer's position is rounded to, and what *about 500 m* promises. */
export const COARSE_M = 500;

/** Past this latitude the base grid refuses: the bound in true metres holds only to here (memo §1.1). */
export const POLEWARD_LIMIT_DEG = 85;

const RAD = Math.PI / 180;

/** A longitude in [-180, 180). */
export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** The height of a row of a grid, in degrees. */
export function rowStep(metres: number): number {
  return metres / METRES_PER_DEGREE;
}

/**
 * The width of a column, in degrees, in the row whose centre is at `rowLat`.
 *
 * From the row's own latitude, never the raw point's: two points a metre apart would otherwise get
 * slightly different grids and land on different cells, which turns the grid back into jitter, and
 * jitter averages away over several readings of somebody standing still.
 */
export function colStep(metres: number, rowLat: number): number {
  return metres / (METRES_PER_DEGREE * Math.max(Math.cos(rowLat * RAD), 0.01));
}

/** The row index of the row containing `lat`, never one whose centre is past a pole. */
export function rowOf(lat: number, metres: number): number {
  const step = rowStep(metres);
  const most = Math.floor(90 / step);
  return Math.max(-most, Math.min(most, Math.round(lat / step)));
}

/**
 * The columns of a row that lie wholly inside [-180, 180]: |i| ≤ this, centred on i × the step. What is
 * left at the antimeridian is the seam [`seamOf`].
 */
export function lastColumn(metres: number, rowLat: number): number {
  return Math.floor(180 / colStep(metres, rowLat) - 0.5);
}

/**
 * The seam at the antimeridian, where the columns centred on 0 run out: the width left, in degrees, is
 * under two steps. Up to one step it is one column whose point is 180; past that, two, one each side,
 * so no cell is ever wider than a step and the bound holds there as everywhere [memo §1.1, §1.2].
 */
function seamOf(metres: number, rowLat: number): { edge: number; half: number; east: number; west: number } {
  const step = colStep(metres, rowLat);
  const edge = (lastColumn(metres, rowLat) + 0.5) * step;
  const width = 2 * (180 - edge);
  return width <= step
    ? { edge, half: width / 2, east: 180, west: 180 }
    : { edge, half: width / 4, east: 180 - width / 4, west: -180 + width / 4 };
}

/** The longitude of the column containing `lon` in the row at `rowLat`: a column's point, or a seam's. */
export function columnLon(lon: number, metres: number, rowLat: number): number {
  const step = colStep(metres, rowLat);
  const x = wrapLon(lon);
  const i = Math.round(x / step);
  if (Math.abs(i) <= lastColumn(metres, rowLat)) return i * step;
  const seam = seamOf(metres, rowLat);
  return x >= 0 ? seam.east : seam.west;
}

/** How far the column whose point is `cellLon` reaches either side of it, in degrees of longitude. */
export function columnHalfWidth(cellLon: number, metres: number, rowLat: number): number {
  const seam = seamOf(metres, rowLat);
  return Math.abs(cellLon) > seam.edge ? seam.half : colStep(metres, rowLat) / 2;
}

/**
 * Rounds a point to a grid, plainly: the lattice point of the cell it is in, wrapped at the
 * antimeridian and never past a pole. No hysteresis and nothing held.
 *
 * Rounding rather than jittering: jitter changes every reading, so several readings of a stationary
 * person average back to the true point. A grid does not.
 */
export function snap(lat: number, lon: number, metres: number): { lat: number; lon: number } {
  if (metres <= 0) return { lat, lon };
  const cellLat = rowOf(lat, metres) * rowStep(metres);
  return { lat: cellLat, lon: columnLon(lon, metres, cellLat) };
}

/** Whether a point is a lattice point of its grid, to 1e-9°. Exact positions (0) always are. */
export function onLattice(lat: number, lon: number, metres: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(metres) || metres < 0) return false;
  if (metres === 0) return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const step = rowStep(metres);
  const j = Math.round(lat / step);
  if (Math.abs(lat - j * step) > 1e-9 || Math.abs(j * step) > 90 + 1e-9) return false;
  const cs = colStep(metres, j * step);
  const i = Math.round(lon / cs);
  if (Math.abs(i) <= lastColumn(metres, j * step)) return Math.abs(lon - i * cs) <= 1e-9;
  const seam = seamOf(metres, j * step);
  return Math.abs(lon - seam.east) <= 1e-9 || Math.abs(lon - seam.west) <= 1e-9;
}

/**
 * How far apart two points are on each axis, in lattice metres measured at `rowLat`: |north| and
 * |east|, the antimeridian taken the short way.
 */
export function axisMetres(a: { lat: number; lon: number }, b: { lat: number; lon: number }, rowLat: number): { north: number; east: number } {
  return {
    north: Math.abs(a.lat - b.lat) * METRES_PER_DEGREE,
    east: Math.abs(wrapLon(a.lon - b.lon)) * METRES_PER_DEGREE * Math.max(Math.cos(rowLat * RAD), 0.01)
  };
}

/** Metres between two points, flat around them: ample at the few hundred metres this is asked about. */
export function metresBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const { north, east } = axisMetres(a, b, (a.lat + b.lat) / 2);
  return Math.hypot(north, east);
}
