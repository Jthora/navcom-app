/**
 * How far this phone's clock is off, read from the site that served it.
 *
 * ## Why it is needed
 *
 * Every relay in the commons runs strfry, which refuses an ephemeral event stamped more than 60 s
 * behind its own clock. A `Distress` is ephemeral, and so is the acknowledgement a person on call
 * sends. A phone a minute slow -- automatic time off, a cheap handset that has not synced since it
 * was last charged -- had every `Distress` it sent refused by every relay, on every attempt, each
 * re-signed on the same wrong clock, and the screen said only that no relay took it.
 *
 * ## Where the time comes from, and why nowhere else
 *
 * `clock.ts` explains why a phone cannot see a clock running ahead from what it receives. This asks
 * nobody new: the site this page came from already answers `/version.json` (`update.svelte.ts`),
 * and every HTTP answer carries a `Date`. Whoever serves this page's code is already trusted with
 * everything it does, so its clock is trusted no further than its code is.
 *
 * - **Only over HTTPS**, so nothing on the path can set the `Date`: a captive portal answering plain
 *   HTTP would otherwise put its own clock into every stamp
 * - **Never from a page this device serves itself.** In the Android shell the page comes from the
 *   bundle on the phone (`https://localhost`), whose answers carry the phone's own clock if any,
 *   which would measure nothing and call it measured. There it asks `navcom.app` instead, and can
 *   read the `Date` only because `vercel.json` exposes it to other origins
 *   (`Access-Control-Expose-Headers: Date`). **That is a request the shell makes by itself and would
 *   not make otherwise**: its pages, its map and its directory are all in the bundle. It carries the
 *   phone's address, the time and `Origin: https://localhost`, and goes when the terminal opens or is
 *   shown again, when the network comes back, when a `Distress` starts, and before a stamp while no
 *   reading holds; `docs/product/what-leaves.md` says so to the person carrying it. Until the
 *   `vercel.json` that exposes the `Date` is deployed, the shell reads no `Date` there and measures
 *   nothing, and signs on its own clock as before. A local development server or a test preview on
 *   `http://localhost` measures nothing, so a test that sets the page's clock keeps it
 * - **The `Date` only, never `Age`**: Vercel stamps `Date` as it answers and sends `Age` for how long
 *   the file sat in its cache (`age: 1247` beside a current `date`, read 2026-12-22), so adding them
 *   would be twenty minutes wrong
 *
 * ## How exact, and how it is used
 *
 * `Date` has whole seconds, cut down. The server read its clock somewhere inside the round trip, so
 * the offset is `Date + 0.5 s` against the middle of the trip, give or take half the trip and half a
 * second. A trip over five seconds is not used. What the rest of the app is handed is the bound of
 * that range nearest zero, so a stamp is never moved further than the measurement proves
 * ({@link offset}); core leaves a stamp alone under 30 s (`CLOCK_APPLY_FROM_SECONDS`).
 *
 * **A measurement holds only while this phone's clock has not moved under it.** Wall time and
 * monotonic time are kept from the moment of the read; once the two have drifted apart by more than
 * two seconds, the clock was set -- by a person, or by the network -- or the phone slept, and the
 * offset is dropped rather than trusted. The likeliest reason for a clock to be set is that the
 * Distress screen told somebody to turn on automatic time, and an offset kept past that would push
 * every stamp the same distance into the future. Dropped, it is read again as soon as something is
 * about to be signed ({@link measuredClock.current}): a phone that slept in a pocket mid-`Distress`
 * wakes with no measurement, and the attempt after the next is stamped on a new one.
 *
 * Nothing here is stored: a measurement is about this phone now, and a reload measures again.
 */
import { eventClock, stampNow, stampOffset, type EventClock, type Moment } from '@navcom/core';
import { onWipe } from './storage';

/** A read whose round trip took longer than this says too little about when the server answered. */
export const MAX_TRIP_MS = 5_000;
/** How far wall time may drift from monotonic time before the clock counts as having moved. */
export const MOVED_AFTER_MS = 2_000;
/** While a measurement holds, the least time between two reads. */
export const READ_AT_MOST_EVERY_MS = 5 * 60_000;
/** While none holds, the least time between two reads: never a loop against a site that will not answer. */
export const RETRY_AFTER_MS = 30_000;
/**
 * How long a read may go unanswered before it is given up. A captive portal or a dead route can hold
 * a request open for minutes, and a read still going is the answer every later read was given: none
 * went while it hung, so nothing was ever measured again. Past {@link MAX_TRIP_MS} the answer would
 * not be used anyway.
 */
export const READ_TIMEOUT_MS = MAX_TRIP_MS;
/** Where the shell reads the time: the deployed site, which exposes its `Date` to other origins. */
export const DEPLOYED_VERSION = 'https://navcom.app/version.json';

/** One read of the site's clock, against this phone's. */
export interface ClockSample {
  /** The site's clock minus this phone's, in milliseconds, at the middle of the round trip. */
  offsetMs: number;
  /** How far either way the truth may be: half the round trip and half the `Date`'s second. */
  uncertaintyMs: number;
  /** This phone's wall time at the middle of the trip. */
  wall: number;
  /** Its monotonic time at the same moment. */
  mono: number;
}

/** What one read saw: when it went and came back, on both clocks, and the `Date` it carried. */
export interface ClockRead {
  sentWall: number;
  sentMono: number;
  gotWall: number;
  gotMono: number;
  date: string | null;
}

/** The sample a read gives, or null where it gives none: no `Date`, one that cannot be read, or a slow trip. */
export function sampleOf(read: ClockRead): ClockSample | null {
  if (!read.date) return null;
  const server = Date.parse(read.date);
  if (!Number.isFinite(server)) return null;
  // Monotonic, so a clock set during the read cannot shorten or lengthen the trip.
  const trip = read.gotMono - read.sentMono;
  if (!Number.isFinite(trip) || trip < 0 || trip > MAX_TRIP_MS) return null;
  const wall = read.sentWall + trip / 2;
  return { offsetMs: server + 500 - wall, uncertaintyMs: trip / 2 + 500, wall, mono: read.sentMono + trip / 2 };
}

/**
 * The offset a sample gives now, in whole seconds to add to this phone's clock (positive: the phone
 * is behind): the bound of its range nearest zero. Null where there is no sample, or the clock has
 * moved since it was taken.
 */
export function offsetOf(sample: ClockSample | null, wall: number, mono: number): number | null {
  if (!sample) return null;
  if (Math.abs(wall - sample.wall - (mono - sample.mono)) > MOVED_AFTER_MS) return null;
  const seconds = Math.floor(Math.max(0, Math.abs(sample.offsetMs) - sample.uncertaintyMs) / 1000);
  return seconds === 0 ? 0 : Math.sign(sample.offsetMs) * seconds;
}

/** Where this page reads the time, by where it was served from; null where it reads none. */
export function sourceFor(where: { protocol: string; hostname: string; origin: string }): string | null {
  if (where.protocol !== 'https:') return null;
  // The Android shell's own origin: the page is the bundle, served by the phone to itself.
  if (where.hostname === 'localhost') return DEPLOYED_VERSION;
  if (/^(127(\.\d{1,3}){3}|\[::1\])$/.test(where.hostname)) return null;
  return `${where.origin}/version.json`;
}

const wallNow = () => Date.now();
const monoNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const here = (): string | null => (typeof location === 'undefined' ? null : sourceFor(location));

let sample: ClockSample | null = null;

/**
 * How many moments this page keeps: the presses and fixes a payload may still carry. A moment past them
 * is read by the wall clock alone, as one noted before a reload is.
 */
export const MOMENTS_KEPT = 64;
/**
 * Moments this page noted, by the wall second a payload carries for each: when a check-in was pressed,
 * when a fix was taken. In memory only, and gone with a reload, a wipe or a burn.
 */
const moments = new Map<number, Moment>();
/** When a read last went, on the monotonic clock, so a clock being set does not decide the next. */
let lastRead = -Infinity;
let reading: Promise<void> | null = null;

/**
 * The offset now, in whole seconds, or null. A measurement the clock has moved under -- set, or the
 * phone slept -- is dropped here, never taken up again if the two clocks happen to drift back.
 */
function offset(): number | null {
  const o = offsetOf(sample, wallNow(), monoNow());
  if (o === null) sample = null;
  return o;
}

/** Keeps what a response to `url` says, if `url` is where this page reads the time. Never throws. */
function note(url: string, read: Omit<ClockRead, 'date'>, response: Response): void {
  if (url !== here()) return;
  let date: string | null;
  try {
    date = response.headers.get('date');
  } catch {
    return;
  }
  const got = sampleOf({ ...read, date });
  if (got) sample = got;
}

export const measuredClock = {
  /**
   * How far this phone's clock is off, in whole seconds to add to it (positive: behind), or null
   * where it has not been measured, or has moved since.
   */
  offset,

  /**
   * The offset, for something about to be signed: {@link offset}, and where none holds -- never
   * measured, or dropped because the clock moved under it, as it does when the phone sleeps -- a read
   * started, so the next stamp has one. Not waited on: what is signed now goes on what is known now.
   * The read decides how often is too often, so a caller asking before every attempt of a `Distress`
   * cannot make it spin: one at a time, and no more than every thirty seconds while none holds.
   */
  current(): number | null {
    const o = offset();
    if (o === null) void measuredClock.read();
    return o;
  },

  /** Now, as a stamp for a signal a relay may refuse for its time: core's `stampNow` on {@link current}. */
  now(): number {
    return stampNow(measuredClock.current());
  },

  /**
   * Notes a moment -- now, or one this phone already holds on both its clocks, such as when a fix was
   * taken -- so a time inside an event can say how long ago it was by the monotonic clock as well as the
   * wall (S2 S-6). Gives back the wall second a payload carries for it. The first noted for a second is
   * kept: an earlier moment can only read older.
   */
  moment(at?: number, mono?: number): number {
    const t = at ?? Math.floor(wallNow() / 1000);
    if (!moments.has(t)) {
      moments.set(t, { at: t, mono: mono ?? monoNow(), measured: offset() });
      if (moments.size > MOMENTS_KEPT) moments.delete(moments.keys().next().value as number);
    }
    return t;
  },

  /**
   * One read of the clock for one event (S2 S-6): its `created_at` -- now as {@link now} stamps it, or
   * moved by `stamped` where a caller already chose the stamp, as a `Distress` attempt does -- and every
   * time it carries on the same clock. Read once per event, so a stamp and the times beside it never
   * come from two measurements.
   */
  event(stamped?: number): EventClock {
    const measured = measuredClock.current();
    return eventClock({
      offset: stamped ?? stampOffset(measured),
      measured,
      wallMs: wallNow(),
      monoMs: monoNow(),
      moment: (at) => moments.get(at)
    });
  },

  /**
   * A moment on this phone's own clock, in unix seconds, as a stamp: moved as {@link now} moves now.
   * For a time this phone keeps on its own clock beside the stamp it signed with -- when the watch
   * told everybody something -- so the screen beside it still reads it against this phone's clock.
   */
  stamp(at: number): number {
    return at + stampOffset(measuredClock.current());
  },

  /**
   * Reads the site's clock, unless a read is going, one was made less than five minutes ago and
   * still holds, or one was tried less than thirty seconds ago. Never throws: offline, refused, or a
   * site that does not expose its `Date`, and nothing is measured. A read unanswered after
   * {@link READ_TIMEOUT_MS} is given up -- aborted, and raced, so a request that ignores the abort
   * holds nothing either -- and the next read is free to go once the wait above allows it.
   */
  read(fetcher: typeof fetch = fetch): Promise<void> {
    if (reading) return reading;
    const url = here();
    if (url === null) return Promise.resolve();
    const since = monoNow() - lastRead;
    if (since < (offset() === null ? RETRY_AFTER_MS : READ_AT_MOST_EVERY_MS)) return Promise.resolve();
    lastRead = monoNow();
    reading = (async () => {
      const sentWall = wallNow();
      const sentMono = monoNow();
      const stop = typeof AbortController === 'undefined' ? null : new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await Promise.race([
          fetcher(url, { cache: 'no-store', credentials: 'omit', ...(stop ? { signal: stop.signal } : {}) }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              stop?.abort();
              reject(new Error('the site did not answer in time'));
            }, READ_TIMEOUT_MS);
          })
        ]);
        note(url, { sentWall, sentMono, gotWall: wallNow(), gotMono: monoNow() }, response);
      } catch {
        // Nothing measured, and nothing guessed.
      } finally {
        clearTimeout(timer);
        reading = null;
      }
    })();
    return reading;
  },

  /**
   * A response to `/version.json` fetched some other way -- the Watch screen asking what is deployed
   * -- kept as a read if it came from where this page reads the time, so it costs no second request.
   */
  noted(url: string, read: Omit<ClockRead, 'date'>, response: Response): void {
    note(url, read, response);
    if (url === here()) lastRead = read.sentMono;
  },

  /** Forgets the measurement. For tests, and for nothing else. */
  forget(): void {
    sample = null;
    lastRead = -Infinity;
    reading = null;
    moments.clear();
  },

  /** Forgets every moment noted: a wipe or a burn ends what tonight's presses and fixes were. */
  forgetMoments(): void {
    moments.clear();
  }
};

/**
 * Reads the time now, when the page is shown again and when the network comes back, while `someone()`
 * -- a device with an operator on it, so somebody reading the directory asks nothing. Again when shown,
 * since a phone that slept may have had its clock set, and its measurement dropped for it. The read
 * itself decides how often is too often. Gives back what stops it; the terminal's layout holds it for
 * as long as any terminal screen is open.
 */
export function keepMeasured(
  someone: () => boolean,
  on: { document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>; window: Pick<Window, 'addEventListener' | 'removeEventListener'> } = {
    document,
    window
  }
): () => void {
  const check = () => {
    if (someone()) void measuredClock.read();
  };
  const shown = () => {
    if (on.document.visibilityState === 'visible') check();
  };
  check();
  on.document.addEventListener('visibilitychange', shown);
  on.window.addEventListener('online', check);
  return () => {
    on.document.removeEventListener('visibilitychange', shown);
    on.window.removeEventListener('online', check);
  };
}

/* A wipe or a burn, wherever it ran: when tonight's check-ins were pressed is tonight's [invariant 5]. */
onWipe(() => measuredClock.forgetMoments());

/** Both clocks now, for a caller timing a read of its own. */
export function clocksNow(): { wall: number; mono: number } {
  return { wall: wallNow(), mono: monoNow() };
}
