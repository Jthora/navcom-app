/**
 * How far this phone's clock is off, read from the site that served it [`measured-clock.ts`].
 *
 * The failures that matter are the quiet ones: a measurement taken from a clock that is this phone's
 * own, kept after the phone's clock was set, or moved further than it proved -- each one would stamp
 * a `Distress` wrong while every screen said it was measured.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEPLOYED_VERSION,
  MAX_TRIP_MS,
  READ_AT_MOST_EVERY_MS,
  RETRY_AFTER_MS,
  measuredClock,
  offsetOf,
  sampleOf,
  sourceFor
} from './measured-clock';

const T = Date.parse('2026-12-22T19:05:06.000Z');
const httpDate = (ms: number) => new Date(ms).toUTCString();

describe('one read of the site’s clock', () => {
  it('is the Date against the middle of the trip, give or take half the trip and half its second', () => {
    // A phone 90 s slow: it sent at T - 90 s on its own clock, and the trip took 400 ms.
    const s = sampleOf({ sentWall: T - 90_000, sentMono: 1_000, gotWall: T - 89_600, gotMono: 1_400, date: httpDate(T + 200) });
    expect(s).not.toBeNull();
    // The Date says T, having dropped the fraction: the server read its clock somewhere in [T, T + 1 s).
    expect(s!.offsetMs).toBe(T + 500 - (T - 90_000 + 200));
    expect(s!.uncertaintyMs).toBe(700);
    expect(s!.wall).toBe(T - 89_800);
    expect(s!.mono).toBe(1_200);
  });

  it('gives nothing without a Date, with one that cannot be read, or over a slow trip', () => {
    const read = { sentWall: T, sentMono: 0, gotWall: T + 300, gotMono: 300 };
    expect(sampleOf({ ...read, date: null })).toBeNull();
    expect(sampleOf({ ...read, date: 'yesterday-ish' })).toBeNull();
    expect(sampleOf({ ...read, gotMono: MAX_TRIP_MS + 1, date: httpDate(T) })).toBeNull();
    // A clock that ran backwards during the trip is not a trip.
    expect(sampleOf({ ...read, gotMono: -1, date: httpDate(T) })).toBeNull();
  });
});

describe('the offset a read gives', () => {
  const sample = (offsetMs: number, uncertaintyMs = 700) => ({ offsetMs, uncertaintyMs, wall: T, mono: 5_000 });

  it('is the bound nearest zero, in whole seconds: never more than the read proves', () => {
    expect(offsetOf(sample(90_500), T, 5_000)).toBe(89);
    expect(offsetOf(sample(-600_400), T, 5_000)).toBe(-599);
    // Inside its own uncertainty: zero, and never a negative zero a comparison would trip on.
    expect(Object.is(offsetOf(sample(-500), T, 5_000), 0)).toBe(true);
    expect(offsetOf(null, T, 5_000)).toBeNull();
  });

  it('holds while the clock runs on undisturbed, and is dropped once it has been set or the phone slept', () => {
    const s = sample(90_500);
    // Ten minutes on, both clocks agree about it.
    expect(offsetOf(s, T + 600_000, 605_000)).toBe(89);
    // The person turned on automatic time: the wall clock jumped 90 s ahead of the monotonic one.
    // Kept, the old offset would stamp every signal 90 s into the future.
    expect(offsetOf(s, T + 600_000 + 90_000, 605_000)).toBeNull();
    // Set back, or the phone slept (the monotonic clock stops in deep sleep): dropped either way.
    expect(offsetOf(s, T + 600_000 - 5_000, 605_000)).toBeNull();
    expect(offsetOf(s, T + 600_000, 595_000)).toBeNull();
    // Inside two seconds of drift is the same clock.
    expect(offsetOf(s, T + 601_500, 605_000)).toBe(89);
  });
});

describe('where a page reads the time', () => {
  it('from its own site over HTTPS, from navcom.app in the Android shell, and nowhere else', () => {
    expect(sourceFor({ protocol: 'https:', hostname: 'navcom.app', origin: 'https://navcom.app' })).toBe(
      'https://navcom.app/version.json'
    );
    expect(sourceFor({ protocol: 'https:', hostname: 'box.example', origin: 'https://box.example' })).toBe(
      'https://box.example/version.json'
    );
    // The shell's page is the bundle the phone serves itself: its Date, if any, is the phone's own.
    expect(sourceFor({ protocol: 'https:', hostname: 'localhost', origin: 'https://localhost' })).toBe(DEPLOYED_VERSION);
    // Plain HTTP: anything on the path could set the Date. A dev server or a test preview: this machine.
    expect(sourceFor({ protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:4173' })).toBeNull();
    expect(sourceFor({ protocol: 'http:', hostname: 'navcom.app', origin: 'http://navcom.app' })).toBeNull();
    expect(sourceFor({ protocol: 'https:', hostname: '127.0.0.1', origin: 'https://127.0.0.1' })).toBeNull();
    expect(sourceFor({ protocol: 'capacitor:', hostname: 'localhost', origin: 'capacitor://localhost' })).toBeNull();
  });
});

describe('reading it', () => {
  /** The page's clocks, set by each test: wall and monotonic, in ms. */
  let wall = T;
  let mono = 10_000;
  let asked: string[] = [];

  /** A site whose clock is `ahead` ms ahead of this phone's, answering in `tripMs`. */
  const site =
    (ahead: number, tripMs = 200, headers = true) =>
    async (url: RequestInfo | URL): Promise<Response> => {
      asked.push(String(url));
      const date = httpDate(wall + ahead + tripMs / 2);
      wall += tripMs;
      mono += tripMs;
      return new Response('{"commit":"abc1234"}', { headers: headers ? { date } : {} });
    };

  beforeEach(() => {
    wall = T;
    mono = 10_000;
    asked = [];
    vi.spyOn(Date, 'now').mockImplementation(() => wall);
    vi.spyOn(performance, 'now').mockImplementation(() => mono);
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'navcom.app', origin: 'https://navcom.app' });
    measuredClock.forget();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    measuredClock.forget();
  });

  it('measures a phone 3 minutes slow, and stamps on it', async () => {
    expect(measuredClock.offset()).toBeNull();
    expect(measuredClock.now()).toBe(Math.floor(wall / 1000));
    await measuredClock.read(site(180_000) as typeof fetch);
    expect(asked).toEqual(['https://navcom.app/version.json']);
    expect(measuredClock.offset()).toBe(179);
    expect(measuredClock.now()).toBe(Math.floor(wall / 1000) + 179);
  });

  it('leaves a phone 20 s slow on its own clock', async () => {
    await measuredClock.read(site(20_000) as typeof fetch);
    expect(measuredClock.offset()).toBe(19);
    expect(measuredClock.now(), 'a 20 s offset moved the stamp').toBe(Math.floor(wall / 1000));
  });

  it('measures nothing from a site that does not expose its Date, offline, or from a page served over HTTP', async () => {
    await measuredClock.read(site(180_000, 200, false) as typeof fetch);
    expect(measuredClock.offset()).toBeNull();

    measuredClock.forget();
    await measuredClock.read((async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch);
    expect(measuredClock.offset()).toBeNull();

    measuredClock.forget();
    vi.stubGlobal('location', { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:4173' });
    await measuredClock.read(site(180_000) as typeof fetch);
    expect(asked, 'a page on plain HTTP asked anyway').toHaveLength(1);
    expect(measuredClock.offset()).toBeNull();
  });

  it('in the shell, asks navcom.app and not the bundle', async () => {
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'localhost', origin: 'https://localhost' });
    await measuredClock.read(site(180_000) as typeof fetch);
    expect(asked).toEqual([DEPLOYED_VERSION]);
    expect(measuredClock.offset()).toBe(179);
  });

  it('asks at most every five minutes while a measurement holds, and every thirty seconds while none does', async () => {
    const fetcher = site(180_000) as typeof fetch;
    await measuredClock.read(fetcher);
    mono += READ_AT_MOST_EVERY_MS - 1_000;
    wall += READ_AT_MOST_EVERY_MS - 1_000;
    await measuredClock.read(fetcher);
    expect(asked).toHaveLength(1);
    mono += 2_000;
    wall += 2_000;
    await measuredClock.read(fetcher);
    expect(asked).toHaveLength(2);

    // The clock was set: the measurement is dropped, and asked for again without waiting five minutes,
    // but not more than every thirty seconds.
    wall += 180_000;
    expect(measuredClock.offset()).toBeNull();
    mono += RETRY_AFTER_MS;
    wall += RETRY_AFTER_MS;
    await measuredClock.read(site(0) as typeof fetch);
    expect(asked).toHaveLength(3);
    expect(measuredClock.offset()).toBe(0);
  });

  it('keeps a version read the Watch screen made, only from where this page reads the time', () => {
    const response = new Response('{}', { headers: { date: httpDate(T + 180_000 + 100) } });
    measuredClock.noted('https://localhost/version.json', { sentWall: T, sentMono: 10_000, gotWall: T + 200, gotMono: 10_200 }, response);
    expect(measuredClock.offset(), 'kept a Date from somewhere else').toBeNull();
    measuredClock.noted('https://navcom.app/version.json', { sentWall: T, sentMono: 10_000, gotWall: T + 200, gotMono: 10_200 }, response);
    expect(measuredClock.offset()).toBe(179);
  });
});
