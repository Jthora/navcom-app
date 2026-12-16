/**
 * Sharing with the watch while the screen is off, in the installed app: what the page does with a fix the
 * app hands it, with the notification's Check in, and with a wipe. A stand-in for the app's plugin and one
 * stand-in relay; synthetic keys and places.
 *
 * The rules under test: a background fix goes as one `position` to the watch's own relays, rounded as the
 * person chose and carrying its own time, and is never a check-in; nothing goes while not signed on; the
 * notification's Check in is a check-in, because a person pressed it; a wipe and a burn reach the app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { KIND_SIGNAL, newSecretKey, openFromGroup, publicKeyOf, type Position } from '@navcom/core';
import type { SharingPlugin, SharingStatus, Tick } from './sharing';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
const HOLDER = newSecretKey();
const HOLDER_PUB = publicKeyOf(HOLDER);
const WATCH_PUB = publicKeyOf(newSecretKey());
const RELAYS = ['wss://relay-one.example', 'wss://relay-two.example'];

let config: { pubkey: string; relays: string[]; holders: string[] } | null = null;
let chosen: 'off' | 'area' | 'coarse' | 'exact' = 'coarse';

vi.mock('$lib/terminal/identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('$lib/terminal/config', () => ({ loadConfig: () => config, storedWatch: () => config, offeredWatch: () => null, retiredWatch: () => null }));
vi.mock('$lib/terminal/pq.svelte', () => ({ kemKeys: () => ({}) }));
vi.mock('$lib/terminal/position.svelte', async (original) => ({
  ...(await original<typeof import('$lib/terminal/position.svelte')>()),
  // The page's own fix beat stays quiet: these tests are about the app's fixes.
  position: { current: null, live: false, denied: false, unavailable: false, start: () => {}, stop: () => {}, whenFirstFix: () => {} },
  precision: () => chosen,
  setPrecision: () => {}
}));

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
const published: { urls: string[]; event: Event }[] = [];
let refuse = false;
const bus = {
  subscribeMany: (_u: string[], _f: Filter, h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  subscribeMap: (_r: unknown[], h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  publish: (urls: string[], event: Event) => {
    if (refuse) return urls.map(() => Promise.reject(new Error('no signal')));
    published.push({ urls, event });
    return urls.map(() => Promise.resolve('ok'));
  },
  close: () => {}
};
vi.mock('$lib/terminal/pool', () => ({ pool: () => bus }));

/** The signals of one type this phone sent the watch, opened as a holder reads them. */
const sent = (type: string) =>
  [...new Map(published.map(({ event }) => [event.id, event])).values()]
    .filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === type))
    .map((e) => ({ event: e, payload: openFromGroup<{ position?: Position & { at?: number } }>(HOLDER, MY, e.content) }));

/** A stand-in for the app's NavcomSharing plugin, recording what the page asked of it. */
function fakePlugin(over: Partial<SharingStatus> = {}) {
  const calls: { name: string; arg?: unknown }[] = [];
  const listeners = new Map<string, (x: unknown) => void>();
  let pending: Tick | null = null;
  const st: SharingStatus = {
    available: true,
    running: true,
    cadenceMin: 60,
    precision: 'coarse',
    nextDueAt: null,
    nextTickAt: null,
    lastOutcome: null,
    lastOutcomeAt: null,
    lastSentAt: null,
    stoppedAt: null,
    stoppedBy: null,
    location: 'precise',
    notifications: 'granted',
    exactAlarms: true,
    batteryUnrestricted: false,
    maker: 'example',
    minMinutes: 15,
    testMinutes: 0,
    ...over
  };
  const plugin: SharingPlugin = {
    status: async () => (calls.push({ name: 'status' }), { ...st }),
    start: async (o) => (calls.push({ name: 'start', arg: o }), (st.running = true), { ...st }),
    stop: async (o) => (calls.push({ name: 'stop', arg: o }), (st.running = false), { ...st }),
    setNextDue: async (o) => void calls.push({ name: 'setNextDue', arg: o }),
    tickDone: async (o) => void calls.push({ name: 'tickDone', arg: o }),
    takePending: async () => {
      const t = pending;
      pending = null;
      return { tick: t };
    },
    askUnrestrictedBattery: async () => ({ ...st }),
    openAppSettings: async () => {},
    addListener: ((e: string, cb: (x: unknown) => void) => {
      listeners.set(e, cb);
      return { remove: () => void listeners.delete(e) };
    }) as SharingPlugin['addListener']
  };
  return {
    plugin,
    calls,
    named: (name: string) => calls.filter((c) => c.name === name).map((c) => c.arg),
    emit: (e: string, x: unknown) => listeners.get(e)?.(x),
    hold: (t: Tick) => void (pending = t)
  };
}

/** A fix as the app hands it, somewhere made up. */
const tick = (over: Partial<NonNullable<Tick['fix']>> = {}, id = '7'): Tick => ({
  tickId: id,
  at: 1_800_000_000,
  fix: { lat: 10.123456, lon: 20.654321, accuracy_m: 15, at: 1_799_999_950, kept: false, approximate: false, ...over }
});

let session: typeof import('$lib/terminal/session.svelte');
let native: typeof import('./native-sharing.svelte');
let storage: typeof import('$lib/terminal/storage');
const g = globalThis as Record<string, unknown>;

beforeEach(async () => {
  const store = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
  published.length = 0;
  refuse = false;
  chosen = 'coarse';
  config = { pubkey: WATCH_PUB, relays: RELAYS, holders: [HOLDER_PUB] };
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000 * 1000);
  vi.resetModules();
  session = await import('$lib/terminal/session.svelte');
  native = await import('./native-sharing.svelte');
  storage = await import('$lib/terminal/storage');
});

afterEach(() => {
  native.nativeSharing.reset();
  session.operator.forget();
  delete g.window;
  vi.useRealTimers();
});

describe('a background fix from the app', () => {
  it('goes to the watch as one position, rounded to about 500 m, with the moment it was taken', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    const f = fakePlugin();
    expect(await native.onTick(tick(), f.plugin)).toBe('sent');

    const positions = sent('position');
    expect(positions).toHaveLength(1);
    const { event, payload } = positions[0];
    expect(payload.position).toMatchObject({ precision_m: 500, at: 1_799_999_950 });
    expect(payload.position!.lat).not.toBe(10.123456);
    // Fresh: through the internal mission's hook for the hourly tick, sent now, carrying when it was taken.
    expect(event.created_at).toBe(1_800_000_000);
    expect(f.named('tickDone')).toEqual([{ tickId: '7', sent: true }]);
  });

  it('one that is not fresh goes signed when it is sent, carrying when the phone took it, so the board shows its age', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    await native.onTick(tick({ kept: true, at: 1_799_996_400 }), fakePlugin().plugin);
    const { event, payload } = sent('position')[0];
    // Stamped an hour back, relays with strfry's time rules refuse it (ephemeral, over a minute old).
    expect(event.created_at).toBe(1_800_000_000);
    expect(payload.position).toMatchObject({ precision_m: 500, at: 1_799_996_400 });
  });

  it('one Android gave only approximately is never claimed finer than it is', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    await native.onTick(tick({ approximate: true, accuracy_m: 1_800 }), fakePlugin().plugin);
    expect(sent('position')[0].payload.position).toMatchObject({ precision_m: 2_000 });
  });

  it('is never a check-in: no routine signal, whatever it carries', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    const f = fakePlugin();
    await native.onTick(tick({ kept: true, at: 1_799_990_000 }), f.plugin);
    expect(sent('routine')).toHaveLength(0);
    expect(published.every(({ event }) => event.kind === KIND_SIGNAL)).toBe(true);
  });

  it("goes only to the watch's own relays, and is readable only by its holders", async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    await native.onTick(tick(), fakePlugin().plugin);
    for (const { urls } of published) for (const u of urls) expect(RELAYS).toContain(u);
    const { event } = sent('position')[0];
    expect(event.content).not.toContain('10.1');
    expect(() => openFromGroup(newSecretKey(), MY, event.content)).toThrow();
  });

  it('exact only where the person chose exact', async () => {
    chosen = 'exact';
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    await native.onTick(tick(), fakePlugin().plugin);
    expect(sent('position')[0].payload.position).toMatchObject({ lat: 10.123456, lon: 20.654321, precision_m: 0 });
  });

  it('sends nothing once they stop sharing where they are, and the app stops too', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    chosen = 'off';
    published.length = 0;
    const f = fakePlugin();
    expect(await native.onTick(tick(), f.plugin)).toBe('not-shared');
    expect(published).toHaveLength(0);
    expect(f.named('stop')).toEqual([{ why: 'member' }]);
  });

  it("sends nothing once the team's work is over, and the app stops", async () => {
    await session.operator.signOn('Downtown', 8, 60);
    joinTeam(60, 1_800_000_000 - 1);
    published.length = 0;
    const f = fakePlugin();
    await native.onTick(tick(), f.plugin);
    expect(published).toHaveLength(0);
    expect(f.named('stop')).toEqual([{ why: 'stood-down' }]);
  });

  it('sends nothing while not signed on, and ends the sharing', async () => {
    const f = fakePlugin();
    expect(await native.onTick(tick(), f.plugin)).toBe('not-signed-on');
    expect(published).toHaveLength(0);
    expect(f.named('stop')).toEqual([{ why: 'stood-down' }]);
  });

  it('one that could not go is tried again, signed each time it is sent, with its own time inside, until it goes', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    const f = fakePlugin();
    refuse = true;
    expect(await native.onTick(tick(), f.plugin)).toBe('failed');
    expect(f.named('tickDone')).toEqual([{ tickId: '7', sent: false }]);
    refuse = false;
    await vi.advanceTimersByTimeAsync(native.RETRY_EVERY_MS);
    const positions = sent('position');
    expect(positions).toHaveLength(1);
    expect(positions[0].event.created_at).toBe(1_800_000_000 + native.RETRY_EVERY_MS / 1000);
    expect(positions[0].payload.position).toMatchObject({ at: 1_799_999_950 });
    expect(f.named('tickDone').at(-1)).toEqual({ tickId: '7', sent: true });
    // Gone: no second try.
    await vi.advanceTimersByTimeAsync(native.RETRY_EVERY_MS * 2);
    expect(sent('position')).toHaveLength(1);
  });
});

describe("the notification's Check in", () => {
  it('is a check-in, through the hook kept for that tap, and the next fix follows it', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    window_with(f.plugin);
    await native.nativeSharing.init(f.plugin);
    published.length = 0;
    vi.setSystemTime(1_800_000_600 * 1000);
    expect(await native.onCheckIn(f.plugin)).toBe(true);
    expect(sent('routine')).toHaveLength(1);
    expect(sent('position')).toHaveLength(0);
    expect(f.named('setNextDue')).toEqual([{ nextDueAt: 1_800_000_600 + 3600 }]);
  });

  it('carries the last fix that went, rounded as it went, when it is recent', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    await native.onTick(tick({ at: 1_800_000_000 }), f.plugin);
    published.length = 0;
    await native.onCheckIn(f.plugin);
    expect(sent('routine')[0].payload.position).toMatchObject({ precision_m: 500 });
  });

  it('a check-in from Status moves the next fix too, told once', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    await native.nativeSharing.init(f.plugin);
    vi.setSystemTime(1_800_001_200 * 1000);
    await session.operator.routine();
    // In the app an effect runs this on every change to the session's due time; Svelte's server build,
    // which node resolves, runs no effects, so the test calls what the effect calls.
    native.followCheckIns(f.plugin);
    native.followCheckIns(f.plugin);
    expect(f.named('setNextDue')).toEqual([{ nextDueAt: 1_800_001_200 + 3600 }]);
  });

  it('does nothing for a phone not signed on', async () => {
    const f = fakePlugin();
    expect(await native.onCheckIn(f.plugin)).toBe(false);
    expect(published).toHaveLength(0);
  });
});

describe('starting and stopping', () => {
  it("starts with the person's own check-in interval and precision, the next check-in an interval on", async () => {
    await session.operator.signOn('Downtown', 8, 30);
    const f = fakePlugin({ running: false });
    expect(await native.nativeSharing.start(f.plugin)).toBe(true);
    expect(f.named('start')).toEqual([{ cadenceMin: 30, precision: 'coarse', nextDueAt: 1_800_000_000 + 1800 }]);
  });

  it("on a team, the team's interval", async () => {
    await session.operator.signOn('Downtown', 8, 60);
    joinTeam(45, 1_900_000_000);
    const f = fakePlugin({ running: false });
    await native.nativeSharing.start(f.plugin);
    expect((f.named('start')[0] as { cadenceMin: number }).cadenceMin).toBe(45);
  });

  it('every sixty minutes where the sign-on chose no check-ins', async () => {
    await session.operator.signOn('Downtown', 8, null);
    const f = fakePlugin({ running: false });
    await native.nativeSharing.start(f.plugin);
    expect((f.named('start')[0] as { cadenceMin: number }).cadenceMin).toBe(60);
  });

  it('will not start for somebody who chose not to share where they are, or who is not signed on', async () => {
    const f = fakePlugin({ running: false });
    expect(await native.nativeSharing.start(f.plugin)).toBe(false);
    chosen = 'off';
    await session.operator.signOn('Downtown', 8, 60);
    expect(await native.nativeSharing.start(f.plugin)).toBe(false);
    expect(f.named('start')).toHaveLength(0);
  });

  it('Stop is the member’s', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    await native.nativeSharing.stop(f.plugin);
    expect(f.named('stop')).toEqual([{ why: 'member' }]);
  });

  it('a page that opens to sharing left on after the patrol ended stops it', async () => {
    const f = fakePlugin({ running: true });
    await native.nativeSharing.init(f.plugin);
    expect(f.named('stop')).toEqual([{ why: 'stood-down' }]);
  });

  it('a fix that came while no page was listening is sent once one is', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    published.length = 0;
    const f = fakePlugin();
    f.hold(tick({}, '9'));
    await native.nativeSharing.init(f.plugin);
    expect(sent('position')).toHaveLength(1);
    expect(f.named('tickDone')).toEqual([{ tickId: '9', sent: true }]);
  });

  it('a fix handed over twice, to the listener and again when asked for, is sent once', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    await native.nativeSharing.init(f.plugin);
    published.length = 0;
    f.emit('tick', tick({}, '12'));
    await vi.waitFor(() => expect(sent('position')).toHaveLength(1));
    expect(await native.onTick(tick({}, '12'), f.plugin)).toBe('nothing');
    expect(sent('position')).toHaveLength(1);
  });

  it('a fix heard through the listener is sent', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    await native.nativeSharing.init(f.plugin);
    published.length = 0;
    f.emit('tick', tick({}, '11'));
    await vi.waitFor(() => expect(sent('position')).toHaveLength(1));
  });
});

describe('a wipe and a burn reach the app', () => {
  it('a panic wipe ends sharing and clears the app’s Wipeable side; a burn clears everything, last', async () => {
    await session.operator.signOn('Downtown', 8, 60);
    const f = fakePlugin();
    const device = { wipe: vi.fn(async () => ({ removed: 0 })), burn: vi.fn(async () => {}), addDistressTile: vi.fn() };
    window_with(f.plugin, device);
    await native.nativeSharing.init(f.plugin);
    storage.panicWipe();
    expect(device.wipe).toHaveBeenCalledTimes(1);
    expect(device.burn).not.toHaveBeenCalled();
    storage.burn();
    expect(device.burn).toHaveBeenCalledTimes(1);
  });
});

describe('on the web', () => {
  it('nothing is there and nothing is wired', async () => {
    expect(native.nativeSharing.available).toBe(false);
    await native.nativeSharing.init(null);
    expect(await native.nativeSharing.start(null)).toBe(false);
    expect(published).toHaveLength(0);
  });
});

/**
 * This phone on an internal mission's team, as the join screen leaves it [`internal/mission.ts`
 * `keepJoined`]: only what `internalTeam` reads, with made-up values.
 */
function joinTeam(cadence: number, ends: number) {
  storage.set('wipeable', 'internal_joined', { id: '0'.repeat(32), visibility: 'internal', cadence, ends });
}

/** The app's global, as its bridge injects it, carrying the given plugins. */
function window_with(sharing: SharingPlugin, device?: unknown) {
  g.window = {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      isPluginAvailable: (n: string) => n === 'NavcomSharing' || (n === 'NavcomDevice' && !!device),
      Plugins: { NavcomSharing: sharing, ...(device ? { NavcomDevice: device } : {}) }
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
}
