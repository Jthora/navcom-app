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

import { COARSE_M, Departure, RawFix, coarseState, forSend, gridFor, type CoarseState, type Position, type SentFix } from '@navcom/core';
import { get, onWipe, set } from './storage';
import { measuredClock } from './measured-clock';

export type Precision = 'off' | 'area' | 'coarse' | 'exact';

const FIELD = 'position_precision';

/** Off by default, and it stays off until somebody chooses otherwise. */
export function precision(): Precision {
  return get<Precision>('accruing', FIELD) ?? 'off';
}

export function setPrecision(p: Precision): void {
  set('accruing', FIELD, p);
}

/**
 * Two forms of where you are, and the line between them is the point [S3 decision memo §2.1; map
 * audit LF6]. `raw` is the fix as the phone gave it, in memory only: your own mark, its ring, distance
 * and the arrow read it, so rounding for others never moves you on your own screen. `sent` is that fix
 * as it may leave, made by core's `forSend` and nothing else: every payload that carries where you are
 * takes it. Both are kept as given, never proxied, so a beat's builders all receive the one object.
 */
let raw = $state.raw<RawFix | null>(null);
let sent = $state.raw<SentFix | null>(null);
/** The last fix could not be rounded, so nothing was sent for it: *couldn't round your position*. */
let refused = $state(false);
/** What the rounding remembers between fixes, in memory only: started again by every start and stop. */
let held: CoarseState = coarseState();
/**
 * Tonight's departure rule, where this start holds [core `Departure`; S3 decision memo §1.5]: nothing that
 * carries where you are leaves until the phone is a hidden distance from where it started, nor within it
 * on the way back. Null where nothing is held: not sharing, or a reload after the sign-on had gone.
 */
let departure: Departure | null = null;
/**
 * The hold as a screen follows it [`holding`, `current`], set beside every change to `departure`.
 * `Departure` is a plain object, so nothing told Status the hold had ended: it went on saying *your
 * watch sees you a short way from here* to somebody the watch was already seeing, and never showed
 * Sharing (e2e departure-hold, watch-map, 2026-12-22).
 */
let hold = $state.raw({ holding: false, placing: true });
function heldNow(): void {
  const holding = departure !== null && !departure.out;
  const placing = departure === null || departure.placing;
  if (hold.holding !== holding || hold.placing !== placing) hold = { holding, placing };
}
/**
 * Whether anything has been placeable since this start. The rounding's first snap waits for it, so the
 * first cell is taken where the hold ends, never at the door (memo §1.2, *Where the first snap happens*).
 */
let placed = false;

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

/** A fix as the phone hands it over: the Geolocation API's, or one read some other way [`offer`]. */
type GivenFix = {
  coords: { latitude: number; longitude: number; accuracy?: number | null; speed?: number | null };
  timestamp?: number;
};

/** When a fix was taken, on this phone's own clocks: its wall second, and its monotonic time then. */
interface Taken {
  at: number;
  mono: number;
}

/**
 * When a fix was taken, read once on this phone's own clocks (S2 S-2): the wall clock now, less how old
 * the fix was when it came, bounded by the `maximumAge` it was asked with; and the monotonic clock less
 * the same, so what it signs later says how long ago that was even if the wall clock is set meanwhile.
 * Never the fix's own `timestamp` as it came, which may be on another clock than anything it is read
 * against here.
 */
function dated(fix: GivenFix, maximumAgeMs: number): Taken {
  const wall = Date.now();
  const mono = typeof performance !== 'undefined' ? performance.now() : wall;
  const age = ageWhenTaken(fix.timestamp ?? Number.NaN, wall, maximumAgeMs);
  return { at: Math.floor((wall - age) / 1000), mono: mono - age };
}

/**
 * A fix the phone gave, kept raw, and rounded once for whatever may send it: from the watch, or asked for
 * once. The raw fix is dated `when`, on this phone's own clock, and the moment noted with the measured
 * clock on both the phone's clocks [`measured-clock.ts` `moment`; S2 S-2, S-6]: the `SentFix` made from
 * it carries that time, and whatever seals it re-dates it onto the clock of the event it goes in.
 */
function took(fix: GivenFix, p: 'coarse' | 'exact', when: Taken): SentFix | null {
  // With the moment the phone took it, so a fix kept while the phone was locked reaches the watch
  // with its own age rather than the age of whatever it rides on [invariant 7]. Dated by `when`, not by
  // the fix's own timestamp: `RawFix.from` takes the time given for a fix that carries none.
  const r = RawFix.from({ coords: fix.coords }, when.at);
  if (!r) return null;
  measuredClock.moment(when.at, when.mono);
  live = true;
  // A fix came, so whatever stood in its way has passed: the map read *no fix* under a live one,
  // since nothing cleared these but a fresh start (map audit LC3, 2026-12-22).
  denied = false;
  unavailable = false;
  raw = r;
  departure?.see(r);
  heldNow();
  const placing = hold.placing;
  if (placing) placed = true;
  sent = placed ? forSend(r, p, held) : null;
  refused = placed && sent === null;
  const out = placing ? sent : null;
  if (out && firstFix) {
    const told = firstFix;
    firstFix = null;
    told();
  }
  return out;
}

export const position = {
  /**
   * The most recent fix as it may leave, at the precision the operator chose: what every payload that
   * carries where they are takes. Never a history, and never the raw fix.
   */
  get current(): SentFix | null {
    return hold.placing ? sent : null;
  },
  /**
   * True from a start that holds until the hold ends, by distance or by the operator's own act: nothing
   * this phone knows of where they are has left it yet. Status says so [invariant 9].
   */
  get holding(): boolean {
    return hold.holding;
  },
  /**
   * Where they are for something they did themselves: a `Distress`, an Assist, a Query, a check-in. It
   * ends the departure hold at once (memo §1.5 rule 5), and is the held cell at the chosen precision,
   * never a fresh snap and never raw, even within the disc on the way back [A25]. Null with no fix.
   */
  forAct(): SentFix | null {
    departure?.act();
    heldNow();
    if (!placed && raw && following) {
      placed = true;
      sent = forSend(raw, following, held);
      refused = sent === null;
    }
    return sent;
  },
  /** The most recent fix as the phone gave it: for this phone's own screens only, and never sent. */
  get raw(): RawFix | null {
    return raw;
  },
  /**
   * Your own mark, from the raw fix: where you are on your own screen, never moved by the rounding
   * others see (LF6). Display only, so it is a plain `Position` no payload accepts.
   */
  get mine(): Position | null {
    const r = raw;
    if (!r) return null;
    const accuracy = r.accuracy();
    // Its ring is the phone's own error, unrounded: 1.62 times it, around where the phone put you.
    return { lat: r.lat(), lon: r.lon(), precision_m: 0, at: r.at(), ...(accuracy !== null ? { accuracy_m: accuracy } : {}) };
  },
  /** The grid what is sent goes on, in metres (0: not rounded), or null with no fix. */
  get rounding(): number | null {
    if (sent) return sent.precision_m;
    return raw && following ? gridFor(following, raw.accuracy()) : null;
  },
  /**
   * Where you are for a spot report, which never goes finer than the base grid (the operator's
   * decision 31): what is sent now where that is already as coarse, and otherwise the raw fix rounded
   * to it, by the same path. Null with no fix, or none that rounds.
   */
  spot(): SentFix | null {
    // Asked for by the person's own press, so it ends the hold as any act does.
    const own = this.forAct();
    if (own && own.precision_m >= COARSE_M) return own;
    return raw ? forSend(raw, 'coarse') : null;
  },
  /** The last fix came, and could not be rounded, so nothing was sent for it. */
  get refused(): boolean {
    return refused;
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
  start(opts: { hold?: boolean } = {}): void {
    const p = precision();
    if (p === 'off' || p === 'area') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    this.stop();
    denied = false;
    unavailable = false;
    following = p;
    // Coarse and exact alike (owner ruling D5 = B). H is drawn here, each start, and never stored.
    departure = opts.hold ? new Departure() : null;
    heldNow();
    watchId = navigator.geolocation.watchPosition(
      (fix) => void took(fix, p, dated(fix, FOLLOW_MAX_AGE_MS)),
      (error) => {
        // Denied, or no fix. Reported as itself rather than as "off", because an operator
        // who chose to share and is not sharing should know which of those is true --
        // and PERMISSION_DENIED is reported separately from POSITION_UNAVAILABLE/TIMEOUT
        // (found in robustness audit: these used to be conflated into one flag).
        live = false;
        if (error.code === error.PERMISSION_DENIED) {
          denied = true;
          // No position will come, so nothing is left to hold: the sign-on goes, without one.
          if (departure && !departure.out) {
            departure = null;
            heldNow();
            const told = firstFix;
            firstFix = null;
            told?.();
          }
        } else unavailable = true;
      },
      { enableHighAccuracy: p === 'exact', maximumAge: FOLLOW_MAX_AGE_MS, timeout: 60_000 }
    );
  },

  /**
   * Once, when the first fix after starting that may leave arrives (2026-11-02): with no hold, the first
   * fix; under the departure rule, the fix that ends it, or the moment it ends because no position can
   * come. Sign-on cannot wait for one, so its presence went to peers with no position, and a team lead
   * saw where a teammate was a minute late, at the next heartbeat.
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
  refresh(): Promise<SentFix | null> {
    const p = following;
    if (watchId === null || p === null || typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
    const mine = epoch;
    return new Promise((resolve) => {
      let guard: ReturnType<typeof setTimeout> | null = null;
      const end = (fix: SentFix | null) => {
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
            // older than the watch gave meanwhile, which stays the latest: both dated on this phone's own
            // clock, by the same reading [`dated`], never this one's timestamp against the other's date.
            const when = dated(fix, REFIX_MAX_AGE_MS);
            const older = raw !== null && when.at < raw.at();
            end(mine === epoch && !older ? took(fix, p, when) : null);
          },
          () => end(null),
          { enableHighAccuracy: p === 'exact', maximumAge: REFIX_MAX_AGE_MS, timeout: REFIX_TIMEOUT_MS }
        );
      } catch {
        end(null);
      }
    });
  },

  /**
   * A fix read some other way, taken as one from the watch: the Android shell's hourly wake
   * [`internal/api.ts`]. Only where the operator shares where they are; it is then rounded by the
   * same path as every other. What may go on its own is returned, so the departure rule holds the
   * screen-off tick as it holds the page [memo §1.3]; with `act`, it was the person's own press.
   */
  offer(fix: { lat: number; lon: number; at?: number }, opts: { act?: boolean } = {}): SentFix | null {
    const p = following ?? precision();
    if (p !== 'coarse' && p !== 'exact') return null;
    const at = typeof fix.at === 'number' && Number.isFinite(fix.at) ? fix.at * 1000 : undefined;
    const given = { coords: { latitude: fix.lat, longitude: fix.lon }, ...(at !== undefined ? { timestamp: at } : {}) };
    /*
     * Dated on this phone's clocks as every fix is [`dated`], with the time the shell gave kept as it gave
     * it, never later than now: what bounds a native fix's age is the native side's to say (S2 S-3), and
     * nothing here knows what it asked with.
     */
    const when = dated(given, Number.POSITIVE_INFINITY);
    if (following) {
      // Taken as a fix from the watch is, so the departure rule sees it; for an act, the act's position.
      const out = took(given, following, when);
      return opts.act ? this.forAct() : out;
    }
    // Nothing followed on this page: rounded for this send alone, and nothing here is changed by it.
    const r = RawFix.from({ coords: given.coords }, when.at);
    if (!r) return null;
    measuredClock.moment(when.at, when.mono);
    return forSend(r, p);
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
    raw = null;
    sent = null;
    refused = false;
    held = coarseState();
    departure = null;
    heldNow();
    placed = false;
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
