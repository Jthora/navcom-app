// Verbatim copies of the code under audit (relay/integration @ 0e52c0bf, ~/relay-work/wt/program),
// so the spikes run the same arithmetic the phone runs. Line refs beside each.
// Then the proposed replacements, marked PROPOSED.

// web/src/lib/terminal/position.svelte.ts:34-37, 42, 50-53
export const METRES = { coarse: 500, exact: 0 };
export const ROUGH_GRIDS = [2_000, 5_000, 10_000];
export function gridFor(choice, accuracy) {
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= METRES.coarse) return METRES[choice];
  return ROUGH_GRIDS.find((g) => g >= accuracy) ?? Math.ceil(accuracy / 10_000) * 10_000;
}

// web/src/lib/terminal/position.svelte.ts:71-91
export function coarsen(lat, lon, metres) {
  if (metres <= 0) return { lat, lon, precision_m: 0 };
  const latStep = metres / 111_320;
  const cellLat = Math.round(lat / latStep) * latStep;
  const lonStep = metres / (111_320 * Math.max(Math.cos((cellLat * Math.PI) / 180), 0.01));
  return { lat: cellLat, lon: Math.round(lon / lonStep) * lonStep, precision_m: metres };
}

// web/src/lib/console/position-once.ts:42-53
export function metresApart(a, b) {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLon = ((b.lon - a.lon + 540) % 360) - 180;
  const x = dLon * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * R;
}

// web/src/lib/map/geometry.ts:17-36
export function offset(from, to) {
  const rad = Math.PI / 180;
  const dLon = ((to.lon - from.lon + 540) % 360) - 180;
  return {
    east: dLon * rad * Math.cos(((from.lat + to.lat) / 2) * rad) * 6_371_000,
    north: (to.lat - from.lat) * rad * 6_371_000
  };
}
export function bearing(from, to) {
  const { east, north } = offset(from, to);
  return (Math.atan2(east, north) * (180 / Math.PI) + 360) % 360;
}
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compassPoint(degrees) {
  return POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

// web/src/lib/terminal/session.svelte.ts:289, 294, 297-308
export const FIX_MOVED_METRES = 15;
export const FIX_STILL_SECONDS = 240;
export function fixDue(fix, sent, now) {
  if (!sent) return true;
  const moved =
    fix.precision_m === 0 && sent.precision_m === 0
      ? metresApart(sent, fix) >= FIX_MOVED_METRES
      : fix.lat !== sent.lat || fix.lon !== sent.lon || fix.precision_m !== sent.precision_m;
  return moved || now - sent.at >= FIX_STILL_SECONDS;
}

// web/src/lib/terminal/lookup.ts:44-46
export function distance(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 50) * 50} m`;
}

// packages/core/src/validate.ts:76-89
export function isValidPosition(p) {
  return !!p && Number.isFinite(p.lat) && p.lat >= -90 && p.lat <= 90 && Number.isFinite(p.lon) && p.lon >= -180 && p.lon <= 180 && Number.isFinite(p.precision_m) && p.precision_m >= 0;
}

// ---------------------------------------------------------------------------------------------
// PROPOSED
// ---------------------------------------------------------------------------------------------

/** Hysteresis margin as a share of the cell: √2·(0.5 + 0.2) = 0.99, so precision_m stays a true bound. */
export const MARGIN_SHARE = 0.2;

/**
 * PROPOSED snap with spatial hysteresis. `held` is the cell currently reported (or null at the
 * start of a session, which gives exactly today's deterministic snap). Keeps `held` while the raw fix
 * lies inside it grown by `margin` metres on every side; otherwise snaps afresh.
 */
export function snapHeld(lat, lon, metres, held, margin = MARGIN_SHARE * metres) {
  const fresh = coarsenSafe(lat, lon, metres);
  if (!held || held.precision_m !== metres) return fresh;
  if (fresh.lat === held.lat && fresh.lon === held.lon) return held;
  const { east, north } = offset(held, { lat, lon });
  const half = metres / 2 + margin;
  return Math.abs(east) <= half && Math.abs(north) <= half ? held : fresh;
}

/** PROPOSED: today's coarsen, with the output wrapped to [-180, 180) and clamped to [-90, 90]. */
export function coarsenSafe(lat, lon, metres) {
  const c = coarsen(lat, lon, metres);
  if (metres <= 0) return c;
  const wrapped = ((c.lon + 540) % 360) - 180;
  return { lat: Math.max(-90, Math.min(90, c.lat)), lon: wrapped, precision_m: c.precision_m };
}

/**
 * PROPOSED grid choice with hysteresis on accuracy: step up at once when accuracy passes a grid,
 * step down only once accuracy is under 70% of the smaller grid's threshold.
 */
export function gridForHeld(choice, accuracy, heldGrid) {
  const up = gridFor(choice, accuracy);
  if (heldGrid === undefined || heldGrid === null || up >= heldGrid) return up;
  // Wants a finer grid than held: only once comfortably inside it.
  const down = gridFor(choice, typeof accuracy === 'number' ? accuracy / 0.7 : accuracy);
  return Math.max(down, up) < heldGrid ? Math.max(down, up) : heldGrid;
}

/** 68% circular radius → 95% circular radius for a circular Gaussian: √(−2ln0.05)/√(−2ln0.32). */
export const R95_PER_R68 = Math.sqrt(-2 * Math.log(0.05)) / Math.sqrt(-2 * Math.log(0.32));

/** PROPOSED "moved" for exact fixes: past the floor and past what the two fixes' own accuracy explains. */
export function movedSignificant(fix, sent, k = 1.0, floor = 15) {
  const d = metresApart(sent, fix);
  const noise = Math.hypot(fix.acc ?? 0, sent.acc ?? 0);
  return d >= Math.max(floor, k * noise);
}

// ---------------------------------------------------------------------------------------------
// Random helpers
// ---------------------------------------------------------------------------------------------
export function rng(seed) {
  // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
/** One axis of GPS error: first-order Gauss-Markov (AR(1)), stationary s.d. `sigma`, correlation time `tau`. */
export function ar1(r, sigma, tau, dt = 1) {
  const phi = Math.exp(-dt / tau);
  const q = sigma * Math.sqrt(1 - phi * phi);
  let e = sigma * gauss(r);
  return () => (e = phi * e + q * gauss(r));
}
/** Metres east/north → degrees at `lat`, the same constant coarsen uses for latitude. */
export function shift(p, east, north) {
  return { lat: p.lat + north / 111_320, lon: p.lon + east / (111_320 * Math.cos((p.lat * Math.PI) / 180)) };
}
export const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
