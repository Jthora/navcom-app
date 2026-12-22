/**
 * How far this phone's clock is off, read from the site that served it [`measured-clock.ts`].
 *
 * The failures that matter are the quiet ones: a measurement taken from a clock that is this phone's
 * own, kept after the phone's clock was set, or moved further than it proved -- each one would stamp
 * a `Distress` wrong while every screen said it was measured.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEPLOYED_VERSION,
  MAX_TRIP_MS,
  READ_AT_MOST_EVERY_MS,
  READ_TIMEOUT_MS,
  RETRY_AFTER_MS,
  keepMeasured,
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
    // Anything that reads by itself reads here, and never off this machine.
    vi.stubGlobal('fetch', site(0));
    measuredClock.forget();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    measuredClock.forget();
  });

  it('measures a phone 3 minutes slow, and stamps on it', async () => {
    expect(measuredClock.offset()).toBeNull();
    await measuredClock.read(site(180_000) as typeof fetch);
    expect(asked).toEqual(['https://navcom.app/version.json']);
    expect(measuredClock.offset()).toBe(179);
    expect(measuredClock.now()).toBe(Math.floor(wall / 1000) + 179);
  });

  it('stamps on the phone’s own clock while nothing is measured, and asks for the time then, without waiting on it', () => {
    expect(measuredClock.now()).toBe(Math.floor(wall / 1000));
    expect(asked).toEqual(['https://navcom.app/version.json']);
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
  it('gives up a read nobody answers after five seconds, and the next one goes once its wait is over', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let aborted = false;
      // A captive network: the request is taken and never answered, and the abort is ignored.
      const hangs = (async (url: RequestInfo | URL, init?: RequestInit) => {
        asked.push(String(url));
        init?.signal?.addEventListener('abort', () => (aborted = true));
        return new Promise<Response>(() => {});
      }) as typeof fetch;
      let done = false;
      void measuredClock.read(hangs).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
      expect(done, 'gave up before its time').toBe(false);
      // Asked again while it hangs: the same read, not a second request.
      void measuredClock.read(hangs);
      expect(asked).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(done, 'a read that never answers held every read after it').toBe(true);
      expect(aborted, 'the request was left open').toBe(true);
      expect(measuredClock.offset()).toBeNull();

      // Not straight away: no more than every thirty seconds against a site that does not answer.
      await measuredClock.read(site(180_000) as typeof fetch);
      expect(asked).toHaveLength(1);
      mono += RETRY_AFTER_MS;
      wall += RETRY_AFTER_MS;
      await measuredClock.read(site(180_000) as typeof fetch);
      expect(asked).toHaveLength(2);
      expect(measuredClock.offset()).toBe(179);
    } finally {
      vi.useRealTimers();
    }
  });

  it('measures again when the phone sleeps and its clocks move apart, and asking before every stamp cannot make it spin', async () => {
    await measuredClock.read(site(180_000) as typeof fetch);
    expect(measuredClock.offset()).toBe(179);
    // Ten minutes awake, the measurement holding.
    mono += 600_000;
    wall += 600_000;
    expect(measuredClock.current()).toBe(179);
    expect(asked).toHaveLength(1);

    // Asleep for an hour: the wall clock ran on, the monotonic one stopped.
    wall += 3_600_000;
    const fetcher = site(180_000);
    vi.stubGlobal('fetch', fetcher);
    // Every attempt of a Distress asks before it is signed: the first finds nothing holding and starts a
    // read; the rest find it going, and then a measurement.
    const asks = Array.from({ length: 10 }, () => measuredClock.current());
    expect(asks.every((o) => o === null), 'kept a measurement the clock moved under').toBe(true);
    expect(asked, 'did not measure again after the phone slept').toHaveLength(2);
    await vi.waitFor(() => expect(measuredClock.offset()).toBe(179));
    for (let i = 0; i < 10; i++) measuredClock.current();
    expect(asked).toHaveLength(2);
  });

  it('a site that never gives its Date is asked at most every thirty seconds, however often a stamp asks', async () => {
    vi.stubGlobal('fetch', site(180_000, 200, false));
    for (let i = 0; i < 5; i++) {
      measuredClock.now();
      await Promise.resolve();
    }
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    for (let i = 0; i < 5; i++) {
      measuredClock.now();
      mono += 1_000;
      wall += 1_000;
    }
    expect(asked).toHaveLength(1);
    mono += RETRY_AFTER_MS;
    wall += RETRY_AFTER_MS;
    measuredClock.now();
    expect(asked).toHaveLength(2);
    expect(measuredClock.offset()).toBeNull();
  });
});

describe('the terminal keeps it measured', () => {
  let wall = T;
  let mono = 10_000;
  let asked: string[] = [];
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const win = new EventTarget();
  /** A site whose clock is three minutes ahead of this phone's, answering in 200 ms. */
  const site = async (url: RequestInfo | URL): Promise<Response> => {
    asked.push(String(url));
    const date = httpDate(wall + 180_000 + 100);
    wall += 200;
    mono += 200;
    return new Response('{}', { headers: { date } });
  };
  const later = (ms: number) => {
    wall += ms;
    mono += ms;
  };

  beforeEach(() => {
    wall = T;
    mono = 10_000;
    asked = [];
    doc.visibilityState = 'visible';
    vi.spyOn(Date, 'now').mockImplementation(() => wall);
    vi.spyOn(performance, 'now').mockImplementation(() => mono);
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'localhost', origin: 'https://localhost' });
    vi.stubGlobal('fetch', site);
    measuredClock.forget();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    measuredClock.forget();
  });

  it('reads on opening, when shown again after the phone slept, and when the network comes back', async () => {
    const stop = keepMeasured(() => true, { document: doc as never, window: win as never });
    await vi.waitFor(() => expect(measuredClock.offset()).toBe(179));
    expect(asked).toEqual([DEPLOYED_VERSION]);

    // Put down for an hour: the clocks moved apart, and the measurement with them.
    later(600_000);
    wall += 3_600_000;
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(asked, 'read while hidden').toHaveLength(1);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(asked).toHaveLength(2);
    await vi.waitFor(() => expect(measuredClock.offset()).toBe(179));

    // Back online after the five minutes a measurement holds: read again.
    later(5 * 60_000 + 1_000);
    win.dispatchEvent(new Event('online'));
    expect(asked).toHaveLength(3);

    // Stopped with the terminal: nothing more.
    stop();
    later(5 * 60_000 + 1_000);
    win.dispatchEvent(new Event('online'));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(asked).toHaveLength(3);
  });

  it('asks nothing on a device with nobody on it', () => {
    const stop = keepMeasured(() => false, { document: doc as never, window: win as never });
    win.dispatchEvent(new Event('online'));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(asked).toEqual([]);
    stop();
  });

  it('is what the terminal’s layout holds while any of its screens is open', () => {
    const LAYOUT = fileURLToPath(new URL('../../routes/terminal/+layout.svelte', import.meta.url));
    const layout = readFileSync(LAYOUT, 'utf8');
    const mount = /onMount\(\(\) => \{([\s\S]*?)\n  \}\);/.exec(layout)?.[1] ?? '';
    expect(mount, 'the layout’s onMount was not found').not.toBe('');
    expect(mount).toMatch(/const (\w+) = keepMeasured\(someone\);/);
    const stop = /const (\w+) = keepMeasured\(someone\);/.exec(mount)![1]!;
    // Stopped when the layout goes, from the function onMount returns.
    expect(mount.slice(mount.lastIndexOf('return () => {'))).toContain(`${stop}();`);
  });
});

describe('the site lets the Android app read its Date', () => {
  /*
   * A page served from another origin reads only the response headers a browser calls safe, and `Date`
   * is not one: without `Access-Control-Expose-Headers: Date` the app reads `null`, measures nothing,
   * and every stamp is its own clock again, with nothing failing to say so.
   */
  const VERCEL = fileURLToPath(new URL('../../../../vercel.json', import.meta.url));
  type Rule = { source: string; headers: { key: string; value: string }[] };
  const rules = () => (JSON.parse(readFileSync(VERCEL, 'utf8')) as { headers: Rule[] }).headers;

  it('exposes Date on the file the app asks, and on nothing else', () => {
    const path = new URL(DEPLOYED_VERSION).pathname;
    const rule = rules().find((r) => r.source === path);
    expect(rule, `vercel.json has no rule for ${path}`).toBeDefined();
    const exposed = rule!.headers.find((h) => h.key.toLowerCase() === 'access-control-expose-headers');
    expect(exposed?.value.split(',').map((v) => v.trim().toLowerCase())).toContain('date');
    expect(
      rules()
        .filter((r) => r.headers.some((h) => h.key.toLowerCase() === 'access-control-expose-headers'))
        .map((r) => r.source)
    ).toEqual([path]);
  });
});


/*
 * One clock inside an event (S2 S-6): a moment this phone noted -- a check-in pressed, a fix taken -- is
 * sealed as how long before the event it was, by the wall and the monotonic clock both, so a wall clock
 * set back since (automatic time turned on, as the Distress screen asks) does not make it younger.
 */
describe('a moment, sealed on an event’s clock', () => {
  afterEach(() => {
    vi.useRealTimers();
    measuredClock.forget();
  });

  it('is how long ago it was by the wall, with nothing measured', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: T });
    const pressed = measuredClock.moment();
    vi.advanceTimersByTime(300_000);
    const clock = measuredClock.event();
    expect(clock.created_at).toBe(Math.floor(T / 1000) + 300);
    expect(clock.created_at - clock.past(pressed)).toBe(300);
  });

  it('is how long ago it was by the monotonic clock once the wall was set back', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: T });
    const pressed = measuredClock.moment();
    vi.advanceTimersByTime(300_000);
    // Ten minutes back, by a person or the network: the wall now says the press was 300 s ahead.
    vi.setSystemTime(Date.now() - 600_000);
    const clock = measuredClock.event();
    expect(clock.created_at - clock.past(pressed)).toBe(300);
    // One this page never noted has only the wall: never dated after the event.
    expect(clock.past(pressed + 1)).toBe(clock.created_at);
  });

  it('keeps the first noted for a second, and is forgotten on a wipe', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: T });
    const at = measuredClock.moment();
    vi.advanceTimersByTime(400);
    expect(measuredClock.moment(at)).toBe(at);
    vi.advanceTimersByTime(299_600);
    vi.setSystemTime(Date.now() - 600_000);
    expect(measuredClock.event().created_at - measuredClock.event().past(at)).toBe(300);
    measuredClock.forgetMoments();
    expect(measuredClock.event().past(at)).toBe(measuredClock.event().created_at);
  });
});
