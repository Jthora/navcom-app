/**
 * Where you are, while you are out.
 *
 * **Live only, never a track, and never public.** Three rules, and the third is the one
 * that makes the other two survivable:
 *
 *  - It goes to the watch and to paired peers. There is no setting that publishes it and no
 *    combination of settings that adds up to one [`product/visibility.md`](../../../docs/product/visibility.md)
 *  - Nothing keeps a history. Each update replaces the last, and standing down clears it
 *  - It only runs while signed on, so nobody broadcasts from their kitchen
 *
 * The failure mode was chosen rather than avoided: somebody will leave this on. If position
 * can never be public, that mistake shows their home to a few people who already know where
 * they live. If it could be public, the same mistake writes their home address into a
 * permanent, machine-readable record. Same lapse, wildly different consequence.
 *
 * A browser cannot read location in the background, so this updates while the app is open
 * and freezes at the last fix when it is not. That is stated on the screen rather than
 * implied — an operator who thinks they are being followed continuously and is not has been
 * misled about the one thing that would matter.
 */

import type { Position } from '@navcom/core';
import { get, onWipe, set } from './storage';
import { measuredClock } from './measured-clock';

export type Precision = 'off' | 'area' | 'coarse' | 'exact';

/**
 * How far to round a fix before it leaves the phone.
 *
 * Coarse is ~500 metres, which is a neighbourhood rather than a doorway — enough for
 * somebody to come and find you, not enough to say which building you are in.
 */
const METRES: Record<Exclude<Precision, 'off' | 'area'>, number> = {
  coarse: 500,
  exact: 0
};

const FIELD = 'position_precision';

/** Grids for a fix the phone gave only roughly, the smallest that covers it; past the last, whole tens of km. */
export const ROUGH_GRIDS = [2_000, 5_000, 10_000] as const;

/**
 * The grid a fix goes on: the one chosen, unless the phone gave it more roughly than the coarse grid claims
 * (its stated accuracy past 500 m, as Android gives a page a location the person allowed only approximately,
 * or a browser on a cell's location). Then the smallest grid that covers it, and `precision_m` says so:
 * never labelled about 500 m, or exact, for a fix a couple of kilometres wide (the field bench, 2026-12).
 */
export function gridFor(choice: 'coarse' | 'exact', accuracy: number | null | undefined): number {
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= METRES.coarse) return METRES[choice];
  return ROUGH_GRIDS.find((g) => g >= accuracy) ?? Math.ceil(accuracy / 10_000) * 10_000;
}

/** Off by default, and it stays off until somebody chooses otherwise. */
export function precision(): Precision {
  return get<Precision>('accruing', FIELD) ?? 'off';
}

export function setPrecision(p: Precision): void {
  set('accruing', FIELD, p);
}

/**
 * Rounds a fix to a grid.
 *
 * Rounding rather than jittering: jitter changes every reading, so several readings of a
 * stationary person average back to the true point. A grid does not — the same place always
 * lands on the same cell, and the cell is all anyone ever sees.
 */
export function coarsen(lat: number, lon: number, metres: number): Position {
  if (metres <= 0) return { lat, lon, precision_m: 0 };

  const latStep = metres / 111_320;
  const cellLat = Math.round(lat / latStep) * latStep;

  // Longitude degrees shrink toward the poles, so the step has to follow the latitude, or a
  // "500 metre" cell in Anchorage is a fifth the width of one in Miami.
  //
  // Computed from the ROUNDED latitude, not the raw one. Using the raw value gives two
  // points a metre apart very slightly different grids, so they land on different cells --
  // which quietly turns the grid back into jitter, and jitter averages away over several
  // readings of somebody standing still.
  const lonStep = metres / (111_320 * Math.max(Math.cos((cellLat * Math.PI) / 180), 0.01));

  return {
    lat: cellLat,
    lon: Math.round(lon / lonStep) * lonStep,
    precision_m: metres
  };
}

let last = $state<Position | null>(null);
let live = $state(false);
let denied = $state(false);
let unavailable = $state(false);
let watchId: number | null = null;
/** The precision the running watch rounds to: what a fix asked for apart from it is rounded to as well. */
let following: 'coarse' | 'exact' | null = null;
/** Moved on by every stop, so a fix asked for before one is not kept after it. */
let epoch = 0;

/** What waits on the first fix after starting, if anything. */
let firstFix: (() => void) | null = null;

/**
 * How long a fix asked for once may take, for a phone standing still [`refresh`]: long enough for a
 * GPS that is already on to answer, short against the four minutes the still beat waits between sends.
 */
export const REFIX_TIMEOUT_MS = 10_000;
/** How old a fix the phone may answer that with from its own cache: small, so what comes is taken now. */
export const REFIX_MAX_AGE_MS = 5_000;

/** How old a fix the watch may hand back from the phone's own cache, as it is asked [`start`]. */
export const FOLLOW_MAX_AGE_MS = 30_000;

/**
 * How old a fix was when the phone handed it over, in milliseconds, on this phone's own clock (S2 S-2):
 * its `timestamp` against the wall clock now, never less than nothing and never more than the
 * `maximumAge` it was asked with. A fix's `timestamp` may be the satellites' clock rather than this
 * phone's, and a phone whose own clock is minutes off would otherwise read every fix minutes old, or
 * from the future; the browser hands back nothing older than it was asked for, so a difference past
 * that is the two clocks disagreeing, not the fix's age. Nothing at all where it gives no time.
 */
export function ageWhenTaken(timestamp: number, wallMs: number, maximumAgeMs: number): number {
  if (!Number.isFinite(timestamp) || !Number.isFinite(wallMs)) return 0;
  return Math.min(Math.max(0, wallMs - timestamp), maximumAgeMs);
}

/** A fix the phone gave, kept as the latest at the precision chosen: from the watch, or asked for once. */
function took(fix: GeolocationPosition, p: 'coarse' | 'exact', maximumAgeMs: number): Position {
  live = true;
  // A fix came, so whatever stood in its way has passed: the map read *no fix* under a live one,
  // since nothing cleared these but a fresh start (map audit LC3, 2026-12-22).
  denied = false;
  unavailable = false;
  const none = last === null;
  /*
   * With the moment the phone took it, so a fix kept while the phone was locked reaches the watch with
   * its own age rather than the age of whatever it rides on [invariant 7]. On this phone's own clocks:
   * the wall clock now, less how old the fix was when it came, and noted with the monotonic clock as
   * well, so what it signs later says how long ago that was even if the wall clock is set meanwhile
   * [`measured-clock.ts` `moment`; S2 S-2, S-6].
   */
  const wall = Date.now();
  const mono = typeof performance !== 'undefined' ? performance.now() : wall;
  const age = ageWhenTaken(fix.timestamp, wall, maximumAgeMs);
  const at = measuredClock.moment(Math.floor((wall - age) / 1000), mono - age);
  const kept = { ...coarsen(fix.coords.latitude, fix.coords.longitude, gridFor(p, fix.coords.accuracy)), at };
  last = kept;
  if (none && firstFix) {
    const told = firstFix;
    firstFix = null;
    told();
  }
  return kept;
}

export const position = {
  /** The most recent fix, at the precision the operator chose. Never a history. */
  get current(): Position | null {
    return last;
  },
  get live(): boolean {
    return live;
  },
  /** True when the operator wanted it and the phone refused. Different from "off". */
  get denied(): boolean {
    return denied;
  },
  /**
   * True when the operator wanted it, permission was granted, and there is simply no fix
   * yet — poor signal, indoors, or a timeout. Distinct from `denied` since found in
   * robustness audit: both used to set the same flag, and the screen told an operator with
   * a genuine GPS problem to go check a permission that was never the issue — the situation
   * an outdoor operator with a weak fix is most likely to actually hit.
   */
  get unavailable(): boolean {
    return unavailable;
  },

  /**
   * Starts following, if the operator asked for it.
   *
   * Called on sign-on. Does nothing when precision is `off` or `area` — `area` means the
   * district they typed, which needs no satellites.
   */
  start(): void {
    const p = precision();
    if (p === 'off' || p === 'area') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    this.stop();
    denied = false;
    unavailable = false;
    following = p;
    watchId = navigator.geolocation.watchPosition(
      (fix) => void took(fix, p, FOLLOW_MAX_AGE_MS),
      (error) => {
        // Denied, or no fix. Reported as itself rather than as "off", because an operator
        // who chose to share and is not sharing should know which of those is true --
        // and PERMISSION_DENIED is reported separately from POSITION_UNAVAILABLE/TIMEOUT
        // (found in robustness audit: these used to be conflated into one flag).
        live = false;
        if (error.code === error.PERMISSION_DENIED) denied = true;
        else unavailable = true;
      },
      { enableHighAccuracy: p === 'exact', maximumAge: FOLLOW_MAX_AGE_MS, timeout: 60_000 }
    );
  },

  /**
   * Once, when the first fix after starting arrives (2026-11-02). Sign-on cannot wait for one, so its
   * presence went to peers with no position, and a team lead saw where a teammate was a minute late,
   * at the next heartbeat.
   */
  whenFirstFix(then: () => void): void {
    firstFix = then;
  },

  /**
   * A fix taken now, for a phone standing still: kept as the latest, as one from the watch is, and
   * resolved with; or null, and nothing changed, when it is not following, or no fix came in time.
   *
   * A watch is called back only on "a significant change of geographic position" (W3C Geolocation
   * §6.5), so a phone that stops moving may stop calling back, and its last fix grows old while it
   * stands there. Now that a fix goes dated by when it was taken, that phone read as not heard on the
   * watch's map for most of every four minutes, while it sat on a bench being fine (map audit I3-10).
   * Asked with the watch's own accuracy, and never through the watch's failure handling: one slow
   * answer does not say the phone has no fix.
   */
  refresh(): Promise<Position | null> {
    const p = following;
    if (watchId === null || p === null || typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
    const mine = epoch;
    return new Promise((resolve) => {
      let guard: ReturnType<typeof setTimeout> | null = null;
      const end = (fix: Position | null) => {
        if (guard === null) return;
        clearTimeout(guard);
        guard = null;
        resolve(fix);
      };
      // Not every platform keeps to its timeout, and whatever waits on this must not wait for ever.
      guard = setTimeout(() => end(null), REFIX_TIMEOUT_MS + 1_000);
      try {
        navigator.geolocation.getCurrentPosition(
          (fix) => {
            // Stopped, or stopped and started again, while it was out: not this patrol's to keep. Nor one
            // older than the watch gave meanwhile, which stays the latest: both read on this phone's clock.
            const taken = Math.floor((Date.now() - ageWhenTaken(fix.timestamp, Date.now(), REFIX_MAX_AGE_MS)) / 1000);
            const older = typeof last?.at === 'number' && taken < last.at;
            end(mine === epoch && !older ? took(fix, p, REFIX_MAX_AGE_MS) : null);
          },
          () => end(null),
          { enableHighAccuracy: p === 'exact', maximumAge: REFIX_MAX_AGE_MS, timeout: REFIX_TIMEOUT_MS }
        );
      } catch {
        end(null);
      }
    });
  },

  /** Stops, and forgets. Standing down leaves nothing behind. */
  stop(): void {
    epoch++;
    following = null;
    firstFix = null;
    if (watchId !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(watchId);
    }
    watchId = null;
    live = false;
    last = null;
    // And what the phone said last time: a refusal from before a stand-down is not this patrol's.
    denied = false;
    unavailable = false;
  }
};

/*
 * And a wipe or a burn, wherever it ran: the wipe screen stops the patrol in its own tab, and another
 * tab's map went on drawing you where you were, and following [invariant 5; map audit F4].
 */
onWipe(() => position.stop());
