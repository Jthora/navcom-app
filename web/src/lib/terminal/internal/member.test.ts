/**
 * A member's phone on an internal team: what its sign-on carries, what stopping sharing sends, and
 * what a check-in from the Android shell's hourly wake sends. One stand-in relay, synthetic keys.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import {
  KIND_SIGNAL,
  joinLink,
  newJoinToken,
  newMissionId,
  newMissionKey,
  newSecretKey,
  openFromGroup,
  parseJoinLink,
  publicKeyOf,
  type Position
} from '@navcom/core';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
const HOLDER = newSecretKey();
const HOLDER_PUB = publicKeyOf(HOLDER);
const WATCH = newSecretKey();
const WATCH_PUB = publicKeyOf(WATCH);
const NOW = 1_900_000_000;
const MISSION_KEY = newMissionKey();

let config: { pubkey: string; relays: string[]; holders: string[] } | null = null;
let fix: Position | null = null;
let chosen: 'off' | 'coarse' | 'exact' = 'coarse';

vi.mock('../identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Kite' }) }));
vi.mock('../config', () => ({ loadConfig: () => config, storedWatch: () => config }));
vi.mock('../pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));
vi.mock('../position.svelte', async () => {
  const core = await vi.importActual<typeof import('@navcom/core')>('@navcom/core');
  return {
    position: {
      get current() {
        return fix;
      },
      // No departure hold in this stand-in: an act's position is the one in hand.
      forAct: () => fix,
      // A fix read some other way, rounded by core's one path, as the real module does when it follows nothing.
      offer: (f: { lat: number; lon: number; at?: number }) => {
        if (chosen !== 'coarse' && chosen !== 'exact') return null;
        const r = core.RawFix.from({ coords: { latitude: f.lat, longitude: f.lon }, ...(f.at !== undefined ? { timestamp: f.at * 1000 } : {}) });
        return r ? core.forSend(r, chosen) : null;
      },
      start: () => {},
      stop: () => {
        fix = null;
      },
      whenFirstFix: () => {}
    },
    precision: () => chosen,
    setPrecision: (p: typeof chosen) => {
      chosen = p;
    }
  };
});

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
const published: Event[] = [];
let down = false;
const bus = {
  subscribeMany: (_u: string[], _f: Filter, h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  subscribeMap: (_r: unknown[], h: Handlers) => (queueMicrotask(() => h.oneose?.()), { close() {} }),
  publish: (urls: string[], event: Event) => {
    if (down) return urls.map(() => Promise.reject(new Error('no signal')));
    published.push(event);
    return urls.map(() => Promise.resolve('ok'));
  },
  close: () => {}
};
vi.mock('../pool', () => ({ pool: () => bus }));

const sent = (type: string) =>
  published
    .filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === type))
    .map((e) => openFromGroup<Record<string, unknown>>(HOLDER, MY, e.content));

function installStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
}

let session: typeof import('../session.svelte');
let api: typeof import('./api');

beforeEach(async () => {
  vi.resetModules();
  installStorage();
  published.length = 0;
  down = false;
  fix = null;
  chosen = 'coarse';
  config = { pubkey: WATCH_PUB, relays: ['wss://relay.example'], holders: [HOLDER_PUB] };
  session = await import('../session.svelte');
  api = await import('./api');
  const m = await import('./mission');
  const link = parseJoinLink(
    joinLink(
      {
        pubkey: WATCH_PUB,
        relays: ['wss://relay.example'],
        holders: [HOLDER_PUB],
        mission: newMissionId(),
        key: MISSION_KEY,
        token: newJoinToken(),
        usableUntil: NOW + 3 * 86400,
        cadence: 60,
        grace: 30,
        precision: 'coarse',
        ends: NOW + 7 * 86400,
        keepDays: 7,
        holderNames: ['Heron']
      },
      WATCH,
      NOW
    )
  );
  m.keepJoined(link, NOW);
});

afterEach(() => {
  session.operator.forget();
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe('a member on an internal team', () => {
  it('is on the team, and says so to whoever asks', () => {
    expect(api.onInternalTeam()).toBe(true);
    expect(api.internalTeam()).toMatchObject({ cadenceMinutes: 60, signedOn: false });
  });

  it('carries the join proof on every sign-on to that watch, and never the mission key', async () => {
    fix = { lat: 10, lon: 20, precision_m: 500 };
    await session.operator.signOn('with the team', 4, 60);
    const [payload] = sent('on-station');
    expect(payload?.join).toMatchObject({ token: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(JSON.stringify(published)).not.toContain(MISSION_KEY);
    expect(JSON.stringify(sent('on-station'))).not.toContain(MISSION_KEY);
  });

  it('carries none to another watch', async () => {
    config = { pubkey: publicKeyOf(newSecretKey()), relays: ['wss://relay.example'], holders: [HOLDER_PUB] };
    await session.operator.signOn('elsewhere', 2, 60);
    expect(sent('on-station')[0]?.join).toBeUndefined();
  });

  it('stops sharing in one tap: the watch is told once, and no position goes after it', async () => {
    fix = { lat: 10, lon: 20, precision_m: 500 };
    await session.operator.signOn('with the team', 4, 60);
    published.length = 0;
    await session.operator.stopSharing();
    expect(chosen).toBe('off');
    const told = sent('on-station');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ share_position: false, position: null });
    expect(session.operator.session).not.toBeNull();
    await session.operator.routine();
    expect(sent('routine')[0]?.position).toBeUndefined();
    expect(sent('position')).toEqual([]);
  });
});

describe('a sign-on the phone restates by itself (2026-12)', () => {
  it('carries the time they gave to be back, and what is left of it, never less than nothing', async () => {
    await session.operator.signOn('with the team', 4, 60);
    const until = session.operator.session!.expectedUntil;
    published.length = 0;
    await session.operator.stopSharing();
    const told = sent('on-station')[0]!;
    expect(told).toMatchObject({ restated: true, expected_until: until });
    expect(told.expected_duration).toBeGreaterThanOrEqual(0);
    expect(until - (told.expected_duration as number)).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });
});

describe('checkInNow, for the Android shell’s hourly wake', () => {
  it('sends nothing when not signed on', async () => {
    expect(await api.checkInNow({ lat: 10.1234567, lon: 20.7654321 })).toBe('not-signed-on');
    expect(published).toEqual([]);
  });

  it('rounds the fix to what the member chose, and keeps how long ago it was taken', async () => {
    await session.operator.signOn('with the team', 4, 60);
    const taken = Math.floor(Date.now() / 1000) - 30;
    expect(await api.checkInNow({ lat: 10.1234567, lon: 20.7654321, at: taken })).toBe('sent');
    const position = sent('routine')[0]?.position as Position;
    expect(position.precision_m).toBe(500);
    expect(position.lat).not.toBe(10.1234567);
    // On the clock the check-in is stamped on (S2 S-6): its age, as the phone measured it, beside the stamp.
    const event = published.find((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === 'routine'))!;
    expect(event.created_at - position.at!).toBeGreaterThanOrEqual(30);
    expect(event.created_at - position.at!).toBeLessThanOrEqual(31);
  });

  it('sends no position when the member shares none, whatever the caller read', async () => {
    chosen = 'off';
    await session.operator.signOn('with the team', 4, 60);
    expect(await api.checkInNow({ lat: 10.1234567, lon: 20.7654321 })).toBe('sent');
    expect(sent('routine')[0]?.position).toBeUndefined();
  });

  it('checks in with no fix when given none', async () => {
    await session.operator.signOn('with the team', 4, 60);
    expect(await api.checkInNow(null)).toBe('sent');
    expect(sent('routine')).toHaveLength(1);
    expect(sent('routine')[0]?.position).toBeUndefined();
  });
});

describe('shareFixNow, the hourly tick', () => {
  it('sends a position update and never a check-in', async () => {
    await session.operator.signOn('with the team', 4, 60);
    published.length = 0;
    expect(await api.shareFixNow({ lat: 10.1234567, lon: 20.7654321, at: NOW })).toBe('sent');
    expect(sent('routine')).toEqual([]);
    const [p] = sent('position');
    expect((p?.position as Position).precision_m).toBe(500);
  });

  it('sends nothing when the member shares no position', async () => {
    chosen = 'off';
    await session.operator.signOn('with the team', 4, 60);
    published.length = 0;
    expect(await api.shareFixNow({ lat: 10, lon: 20 })).toBe('not-shared');
    expect(published).toEqual([]);
  });
});

describe('a check-in, said plainly', () => {
  it('says when it went and when the next is due', async () => {
    await session.operator.signOn('with the team', 4, 60);
    const before = Math.floor(Date.now() / 1000);
    await session.operator.routine();
    expect(session.operator.lastCheckIn).toBeGreaterThanOrEqual(before);
    expect(session.operator.checkInDue).toBe(session.operator.lastCheckIn! + 3600);
  });

  it('held for signal is not a failure, and survives the page closing', async () => {
    await session.operator.signOn('with the team', 4, 60);
    down = true;
    await session.operator.routine();
    expect(session.operator.heldCheckIn).not.toBeNull();
    expect(session.operator.error).toBeNull();
    const pressed = session.operator.heldCheckIn;
    // The page closes (nothing is told: a closed page runs no code); a new one loads the same storage
    // and picks the patrol back up.
    vi.resetModules();
    const again = await import('../session.svelte');
    again.operator.resume();
    expect(again.operator.heldCheckIn).toBe(pressed);
    down = false;
    again.operator.forget();
  });

  /*
   * Five minutes with no signal (the field bench, 2026-12). Stamped when it was pressed, it was refused by
   * every relay running strfry's defaults (`invalid: ephemeral event expired`, past 60 s), on every retry,
   * for good. Signed when it goes, it carries the press inside, sealed, and its fix keeps its own time.
   */
  it('held five minutes, goes signed when it goes, carrying when it was pressed and when its fix was taken', async () => {
    vi.useFakeTimers();
    try {
      await session.operator.signOn('with the team', 4, 60);
      const pressed = Math.floor(Date.now() / 1000);
      // With the phone's own error, which the held check-in carries as it was [S3 A27].
      fix = { lat: -40.5, lon: -130.5, precision_m: 500, accuracy_m: 100, at: pressed - 40 };
      down = true;
      await session.operator.routine();
      expect(session.operator.heldCheckIn).toBe(pressed);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      down = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(session.operator.heldCheckIn).toBeNull();
      const went = published.filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === 'routine'));
      expect(went).toHaveLength(1);
      expect(went[0]!.created_at).toBeGreaterThanOrEqual(pressed + 5 * 60);
      expect(sent('routine')[0]).toEqual({ position: { lat: -40.5, lon: -130.5, precision_m: 500, accuracy_m: 100, at: pressed - 40 }, checked_in_at: pressed });
      // The phone counts it from the press too, and so does what it tells a new holder.
      expect(session.operator.lastCheckIn).toBe(pressed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('held, a fix with no time of its own goes dated no later than the press', async () => {
    vi.useFakeTimers();
    try {
      await session.operator.signOn('with the team', 4, 60);
      const pressed = Math.floor(Date.now() / 1000);
      fix = { lat: -40.5, lon: -130.5, precision_m: 500 };
      down = true;
      await session.operator.routine();
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      down = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(sent('routine')[0]).toEqual({ position: { lat: -40.5, lon: -130.5, precision_m: 500, at: pressed }, checked_in_at: pressed });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sent at once, goes as it always did: stamped when it was pressed, with nothing added', async () => {
    await session.operator.signOn('with the team', 4, 60);
    fix = { lat: -40.5, lon: -130.5, precision_m: 500 };
    const before = Math.floor(Date.now() / 1000);
    await session.operator.routine();
    const went = published.filter((e) => e.kind === KIND_SIGNAL && e.tags.some((t) => t[0] === 't' && t[1] === 'routine'));
    expect(went[0]!.created_at).toBeGreaterThanOrEqual(before);
    expect(sent('routine')).toEqual([{ position: { lat: -40.5, lon: -130.5, precision_m: 500 } }]);
  });
});
