/**
 * The departure rule: nothing leaves near where you signed on [S3 decision memo §1.5; the Locator's L1].
 *
 * The moment somebody signs on is an anchor. Read beside the first cells they send, and the pace they
 * walk at, it put the home on its walking axis to 34 m in one night, whatever the cells were. So until
 * the phone is a distance H from where it signed on, nothing leaves: not the sign-on, not presence, not a
 * position, not the public *out tonight*. On the way back, nothing that carries a position leaves within
 * H of the start. H is drawn each night, never stored, and the start fix is a {@link RawFix} in memory.
 *
 * The operator's own act ends the hold at once: a `Distress`, an Assist, a Query, a check-in. A
 * `Distress` goes first and never waits for anything [invariant 2].
 *
 * Applies to every sharer, coarse and exact (owner ruling D5 = B, 2026-12-22). This class is the rule's
 * geometry only; what is sent when is the terminal's [`session.svelte.ts`].
 */
import { type RawFix } from './fix.js';
import { metresBetween } from './lattice.js';

/** H is drawn uniformly from this range each night, in metres. */
export const HOLD_MIN_M = 100;
export const HOLD_MAX_M = 400;

/** With nothing placed this long after the press, the sign-on goes without a position (memo §1.5 rule 6). */
export const HOLD_UNPLACED_SECONDS = 600;

/**
 * Tonight's H, uniform on [{@link HOLD_MIN_M}, {@link HOLD_MAX_M}], from `crypto.getRandomValues`, or from
 * `random` in a test. With no source of randomness it is the most held, never a guessable value.
 */
export function drawHold(random?: () => number): number {
  let u: number;
  if (random) u = random();
  else {
    const c = (globalThis as { crypto?: { getRandomValues?: <T extends ArrayBufferView>(a: T) => T } }).crypto;
    u = typeof c?.getRandomValues === 'function' ? c.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32 : 1;
  }
  return HOLD_MIN_M + Math.min(1, Math.max(0, u)) * (HOLD_MAX_M - HOLD_MIN_M);
}

/**
 * One night's departure: where it started, and whether the phone is past H of it now.
 *
 * "Past" is the distance from the start fix, less both fixes' 68% accuracies, beyond H: a fix that only
 * might be past is not. An unknown accuracy counts as none.
 */
export class Departure {
  readonly #hold: number;
  #start: RawFix | null = null;
  #past = false;
  #wasPast = false;
  #byAct = false;
  #out = false;

  constructor(hold: number = drawHold()) {
    this.#hold = hold;
  }

  /**
   * A fix. The first one is the start (memo §1.5 rule 1; with none within ten minutes, the disc centres on
   * the first that comes, rule 6). True once, at the fix that first takes the phone past H, unless an act
   * ended the hold before it.
   */
  see(raw: RawFix): boolean {
    if (!this.#start) this.#start = raw;
    const start = this.#start;
    const apart = metresBetween({ lat: start.lat(), lon: start.lon() }, { lat: raw.lat(), lon: raw.lon() });
    this.#past = apart - (start.accuracy() ?? 0) - (raw.accuracy() ?? 0) > this.#hold;
    if (!this.#past) return false;
    this.#wasPast = true;
    if (this.#out) return false;
    this.#out = true;
    return true;
  }

  /** The operator's own act: the hold ends at once. True if it was holding until now. */
  act(): boolean {
    const was = !this.#out;
    this.#byAct = true;
    this.#out = true;
    return was;
  }

  /** Whether the hold has ended, by distance or by an act. */
  get out(): boolean {
    return this.#out;
  }

  /**
   * Whether what carries a position may leave on its own now: past H; or the hold ended by an act and
   * the phone has not yet been past H, so the way back is not armed. Once it has been past H, coming back
   * within it holds positions again.
   */
  get placing(): boolean {
    return this.#past || (this.#byAct && !this.#wasPast);
  }
}
