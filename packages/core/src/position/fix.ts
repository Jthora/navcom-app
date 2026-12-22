/**
 * Where you are, in the two forms it may take on a phone: as the phone gave it, and as it may leave.
 *
 * **Raw stays local; only `forSend` makes what is sent** [S3 decision memo §2.1; map audit LF6]. Your
 * own mark, its ring, distance and the arrow read the {@link RawFix}. Every payload that carries an
 * operator's own position takes a {@link SentFix}, and the only maker of one is {@link forSend}, which
 * rounds to what they chose and checks its own output before it brands it.
 *
 * Scoped to operator positions. `sendSignal`, the watchtower CLI (`--precision`, default 1000) and a
 * dropped point sent as a spot report (a place, not a position) never meet any of this.
 */
import { accuracyOf, type Position } from '../events/signal.js';
import {
  COARSE_M,
  METRES_PER_DEGREE,
  POLEWARD_LIMIT_DEG,
  axisMetres,
  columnHalfWidth,
  columnLon,
  onLattice,
  rowOf,
  rowStep,
  snap,
  wrapLon
} from './lattice.js';

/**
 * A fix as the phone gave it: memory only, and it cannot be written down or sent.
 *
 * Its coordinates live in private fields, read through methods, so it has no `lat` or `lon` a payload
 * could take. `JSON.stringify` throws, which fails every localStorage write and every hand-built
 * payload loudly; `structuredClone` copies no private field, which covers IndexedDB and `postMessage`.
 */
export class RawFix {
  readonly #lat: number;
  readonly #lon: number;
  readonly #accuracy: number | null;
  readonly #speed: number | null;
  readonly #at: number;

  /** Throws on a point that is not on the Earth: a raw fix is only ever one the phone could give. */
  constructor(lat: number, lon: number, accuracy: number | null | undefined, speed: number | null | undefined, at: number) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(at)) {
      throw new RangeError('not a fix');
    }
    this.#lat = lat;
    this.#lon = lon;
    // Missing, zero or not a number is *unknown*, never 0 [memo §2.2; 02 E1].
    this.#accuracy = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null;
    this.#speed = typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed : null;
    this.#at = at;
  }

  /**
   * A fix from the Geolocation API's shape, or null for one that is not on the Earth. `at` is when the
   * phone took it, in unix seconds, where it says; otherwise `now`.
   */
  static from(
    fix: { coords: { latitude: number; longitude: number; accuracy?: number | null; speed?: number | null }; timestamp?: number },
    now: number = Math.floor(Date.now() / 1000)
  ): RawFix | null {
    const at = typeof fix.timestamp === 'number' && Number.isFinite(fix.timestamp) ? Math.floor(fix.timestamp / 1000) : now;
    try {
      return new RawFix(fix.coords.latitude, fix.coords.longitude, fix.coords.accuracy, fix.coords.speed, at);
    } catch {
      return null;
    }
  }

  lat(): number {
    return this.#lat;
  }
  lon(): number {
    return this.#lon;
  }
  /** The platform's 68% radius in metres, or null: unknown. */
  accuracy(): number | null {
    return this.#accuracy;
  }
  /** Metres a second, where the platform gave one. Never on the wire. */
  speed(): number | null {
    return this.#speed;
  }
  /** When the phone took it, in unix seconds. */
  at(): number {
    return this.#at;
  }

  toJSON(): never {
    throw new Error('A raw fix stays on this phone: round it with forSend.');
  }
}

declare const SENT: unique symbol;

/**
 * A position that may leave this phone as an operator's own: rounded to what they chose, on its
 * lattice, and branded so only {@link forSend} makes one. A payload builder that takes this cannot be
 * handed a raw fix, or a position somebody rounded by hand.
 */
export type SentFix = Position & { readonly [SENT]: true };

/** Grids for a fix the phone gave only roughly, the smallest that covers it; past the last, whole tens of km. */
export const ROUGH_GRIDS = [2_000, 5_000, 10_000] as const;

/**
 * The grid a fix goes on: the one chosen, unless the phone gave it more roughly than the coarse grid
 * claims (its stated accuracy past 500 m, as Android gives a page a location the person allowed only
 * approximately, or a browser on a cell's location). Then the smallest grid that covers it, and
 * `precision_m` says so: never labelled about 500 m, or exact, for a fix a couple of kilometres wide.
 */
export function gridFor(choice: 'coarse' | 'exact', accuracy: number | null | undefined): number {
  const chosen = choice === 'coarse' ? COARSE_M : 0;
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= COARSE_M) return chosen;
  return ROUGH_GRIDS.find((g) => g >= accuracy) ?? Math.ceil(accuracy / 10_000) * 10_000;
}

/**
 * Whether a position may leave as an operator's own: finite, on the Earth, on its lattice to 1e-9°,
 * and inside the latitude its grid's bound holds to. Exact positions need only the first two.
 */
export function isSendablePosition(p: { lat: number; lon: number; precision_m: number }): boolean {
  if (!onLattice(p.lat, p.lon, p.precision_m)) return false;
  return p.precision_m === 0 || Math.abs(p.lat) <= POLEWARD_LIMIT_DEG;
}

/** The values an exact fix's `accuracy_m` is rounded up to: never finer than the platform said. */
export const ACCURACY_BUCKETS = [10, 25, 50, 100, 250, 500] as const;

/** How long the worst accuracy is remembered for, in seconds: it sets the base grid's `accuracy_m` and the grid level. */
export const WORST_WINDOW_SECONDS = 300;

/** The base grid's `accuracy_m` is this while the worst over the window is no worse, and {@link COARSE_M} past it. */
export const BASE_ACCURACY_LINE_M = 100;

/** A 68% radius to a 95% one, for a circular Gaussian: 2.448 / 1.510 [memo §2.3; research finding 8]. */
export const R95_PER_R68 = 1.62;

/**
 * How far past a held cell's edge, on either axis, a fix must be before the cell changes: the stopgap's
 * fixed, public margin [S3 decision memo §1.3; 02 §2.3]. It stops a phone at an edge flipping between
 * two cells 10 to 22 times an hour, and it ships only with the departure rule.
 */
export const MARGIN_M = 100;

/**
 * The most a sent point may be from the fix, in lattice metres: 5 m inside *within 500 m*, so the label
 * is a worst case, not a percentile [memo §1.1].
 */
export const BOUND_M = 495;

/*
 * The bound, by construction: a per-axis error of at most c/2 + M (a keyed scheme adds B), so at most
 * √2 of that across both. Asserted on the constants when this loads, so no change to them can ship one
 * that breaks the promise [memo A1].
 */
if (Math.SQRT2 * (COARSE_M / 2 + MARGIN_M) > BOUND_M) throw new Error('the coarse grid and its margin break within 500 m');

/**
 * What one sharer's rounding remembers between fixes, in memory only: the cell it holds, and the
 * phone's accuracy over the last {@link WORST_WINDOW_SECONDS}. Started fresh by every start, stop, wipe
 * and reload, and the held cell by a change of grid.
 */
export interface CoarseState {
  held: { metres: number; lat: number; lon: number } | null;
  recent: { at: number; accuracy: number | null }[];
}

export function coarseState(): CoarseState {
  return { held: null, recent: [] };
}

/**
 * The cell a fix is held in, per axis [memo §1.2, with B = 0 for the public grid]: with none held, the
 * plain snap. Otherwise the row first: it changes only once the fix is {@link MARGIN_M} past the held
 * row's edge, to the row containing the fix. Then the column, judged within the row just held: in a
 * new row, the column nearest the one held (rows' columns do not line up on a sphere), changing only
 * once the fix is the margin past its edge. Each axis switches on its own, and a diagonal crossing
 * switches both in one update. After every update |north| and |east| are each at most c/2 + M.
 */
function holdCell(raw: RawFix, metres: number, held: CoarseState['held']): { lat: number; lon: number } {
  if (!held || held.metres !== metres) return snap(raw.lat(), raw.lon(), metres);
  const half = rowStep(metres) / 2;
  const marginLat = MARGIN_M / METRES_PER_DEGREE;
  const dy = raw.lat() - held.lat;
  const lat = dy >= half + marginLat || dy < -(half + marginLat) ? rowOf(raw.lat(), metres) * rowStep(metres) : held.lat;
  const kept = lat === held.lat ? held.lon : columnLon(held.lon, metres, lat);
  const reach = columnHalfWidth(kept, metres, lat) + MARGIN_M / (METRES_PER_DEGREE * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const dx = wrapLon(raw.lon() - kept);
  return { lat, lon: dx >= reach || dx < -reach ? columnLon(raw.lon(), metres, lat) : kept };
}

/** The worst 68% accuracy over the window, this fix's included; null where any of it was unknown. */
function worstRecent(state: CoarseState | null | undefined, raw: RawFix): number | null {
  if (!state) return raw.accuracy();
  state.recent = state.recent.filter((r) => r.at > raw.at() - WORST_WINDOW_SECONDS && r.at <= raw.at());
  state.recent.push({ at: raw.at(), accuracy: raw.accuracy() });
  let worst = 0;
  for (const r of state.recent) {
    if (r.accuracy === null) return null;
    worst = Math.max(worst, r.accuracy);
  }
  return worst;
}

/** An exact fix's accuracy as it may leave: rounded up to a bucket, or none where the phone gave none. */
function bucketUp(accuracy: number | null): { accuracy_m?: number } {
  if (accuracy === null) return {};
  return { accuracy_m: ACCURACY_BUCKETS.find((b) => b >= accuracy) ?? ACCURACY_BUCKETS[ACCURACY_BUCKETS.length - 1] };
}

/**
 * How far from where a position is drawn the person may be, at 95%, in metres; null where nothing says
 * (an exact fix with no `accuracy_m`). One ring per drawn position, and this is its radius [memo §2.3]:
 * - exact: 1.62 × `accuracy_m`;
 * - the base grid: `precision_m` + 1.62 × `accuracy_m`, or `precision_m` alone where the writer gave
 *   none (an older one: the phone's own error not given);
 * - a rough grid: 2.62 × `precision_m`, since its accuracy is no greater than the grid.
 */
export function r95(p: { precision_m: number; accuracy_m?: unknown }): number | null {
  const a = accuracyOf(p).accuracy_m;
  if (!(p.precision_m > 0)) return a !== undefined ? R95_PER_R68 * a : null;
  if (p.precision_m > COARSE_M) return (1 + R95_PER_R68) * p.precision_m;
  return a !== undefined ? p.precision_m + R95_PER_R68 * a : p.precision_m;
}

/** Times `forSend` refused its own output. Counted, never logged with a coordinate. */
let breaches = 0;
export function forSendBreaches(): number {
  return breaches;
}

/**
 * The one way an operator's own position becomes something that may leave this phone, or null when it
 * cannot be rounded: then nothing is sent, and the phone says *couldn't round your position; nothing
 * was sent*. A `Distress` sends its area instead (invariant 2).
 *
 * `state` is the sharer's own, kept between fixes: the held cell and the accuracy window. Without one
 * (a spot report, a fix read some other way) it is a plain snap, and only this fix's accuracy counts.
 *
 * `at` is the fix's own time, never the moment it was rounded [07 F9]. `accuracy_m` is set per grid
 * [memo §2.2]: it is for the ring alone, and nothing that decides a send reads it.
 */
export function forSend(raw: RawFix, choice: 'coarse' | 'exact', state?: CoarseState | null): SentFix | null {
  const worst = worstRecent(state, raw);
  const metres = choice === 'coarse' ? gridFor('coarse', worst) : gridFor('exact', raw.accuracy());
  if (metres === 0) {
    return { lat: raw.lat(), lon: raw.lon(), precision_m: 0, at: raw.at(), ...bucketUp(raw.accuracy()) } as SentFix;
  }
  if (Math.abs(raw.lat()) > POLEWARD_LIMIT_DEG) return null;
  const cell = holdCell(raw, metres, state?.held ?? null);
  const out = {
    lat: cell.lat,
    lon: cell.lon,
    precision_m: metres,
    at: raw.at(),
    // The base grid always says, so saying says nothing; a rough grid never does.
    ...(metres === COARSE_M ? { accuracy_m: worst !== null && worst <= BASE_ACCURACY_LINE_M ? BASE_ACCURACY_LINE_M : COARSE_M } : {})
  };
  // The guard: on its lattice, and inside the bound. A property test proves this unreachable; were it
  // reached, nothing is sent, and it is counted, never logged with a coordinate.
  const off = axisMetres(out, { lat: raw.lat(), lon: raw.lon() }, out.lat);
  const most = metres / 2 + MARGIN_M + 1e-6;
  if (!isSendablePosition(out) || off.north > most || off.east > most) {
    breaches++;
    return null;
  }
  if (state) state.held = { metres, lat: out.lat, lon: out.lon };
  return out as SentFix;
}
