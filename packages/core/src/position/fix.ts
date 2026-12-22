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
import type { Position } from '../events/signal.js';
import { COARSE_M, POLEWARD_LIMIT_DEG, onLattice, snap } from './lattice.js';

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
 * `at` is the fix's own time, never the moment it was rounded [07 F9].
 */
export function forSend(raw: RawFix, choice: 'coarse' | 'exact'): SentFix | null {
  const metres = gridFor(choice, raw.accuracy());
  if (metres === 0) {
    return { lat: raw.lat(), lon: raw.lon(), precision_m: 0, at: raw.at() } as SentFix;
  }
  if (Math.abs(raw.lat()) > POLEWARD_LIMIT_DEG) return null;
  const cell = snap(raw.lat(), raw.lon(), metres);
  const out = { lat: cell.lat, lon: cell.lon, precision_m: metres, at: raw.at() };
  if (!isSendablePosition(out)) {
    breaches++;
    return null;
  }
  return out as SentFix;
}
