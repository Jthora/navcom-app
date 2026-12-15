/**
 * The private team and its sealed area, joined: a join link that carries an area's ticket brings the
 * area onto the member's phone, the points they drop go to the watch as spot reports the watch reads,
 * and leaving takes the area and the points with it. Synthetic throughout: generated keys, an example
 * host, and the made-up island in the open ocean every area test uses [areas/fakes.ts].
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  joinLink,
  newJoinToken,
  newMissionId,
  newMissionKey,
  newSecretKey,
  parseJoinLink,
  publicKeyOf,
  readSpot,
  type SpotPayload
} from '@navcom/core';
import { sealArea, type MissionArea } from '@navcom/core/areas';
import { areaVectors, memoryStorage } from '$lib/areas/fakes';

const HOST = 'https://blobs.example.net/4be0';
const WATCH = newSecretKey();
const WATCH_PUB = publicKeyOf(WATCH);
const HOLDER_PUB = publicKeyOf(newSecretKey());
const NOW = Math.floor(Date.now() / 1000);

/** The session, stood in for: signed on or not, and every spot it was asked to send. */
const sentSpots: SpotPayload[] = [];
let signedOn = true;
vi.mock('../session.svelte', () => ({
  operator: {
    get session() {
      return signedOn ? { since: 0 } : null;
    },
    sendSpot: async (p: SpotPayload) => {
      if (!signedOn) return false;
      sentSpots.push(p);
      return true;
    }
  }
}));

let fetched: string[];
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  sentSpots.length = 0;
  signedOn = true;
  fetched = [];
});
afterEach(() => vi.unstubAllGlobals());

/** Seals the synthetic area, serves it from HOST, and joins with a link that carries its ticket. */
async function joinWithArea(withTicket = true) {
  const area = structuredClone(areaVectors().valid[0]) as MissionArea;
  const sealed = await sealArea(area);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    fetched.push(url);
    return url === `${HOST}/a` ? new Response(new Uint8Array(sealed.sealed)) : new Response('', { status: 404 });
  });
  const link = parseJoinLink(
    joinLink(
      {
        pubkey: WATCH_PUB,
        relays: ['wss://relay.example'],
        holders: [HOLDER_PUB],
        mission: newMissionId(),
        key: newMissionKey(),
        token: newJoinToken(),
        usableUntil: NOW + 3 * 86400,
        cadence: 60,
        grace: 30,
        precision: 'coarse',
        ends: NOW + 7 * 86400,
        keepDays: 7,
        holderNames: ['Heron'],
        area: sealed.id,
        ...(withTicket ? { areaKey: sealed.key, areaFrom: `${HOST}/a` } : {})
      },
      WATCH,
      NOW
    )
  );
  const mission = await import('./mission');
  mission.keepJoined(link, NOW);
  return { sealed, mission };
}

describe('the team’s area on a member’s phone', () => {
  it('arrives from the ticket the join link carried, once, and is drawn from the Wipeable tier', async () => {
    const { sealed } = await joinWithArea();
    const team = await import('./team-area');
    expect(team.teamAreaTicket()).toEqual({ id: sealed.id, key: sealed.key, from: `${HOST}/a` });
    const got = await team.arriveTeamArea();
    expect(got?.ok).toBe(true);
    const store = await import('$lib/areas/store');
    expect(store.keptArea()?.id).toBe(sealed.id);
    // Opening Status or the map again fetches nothing more: the area is already here.
    const before = fetched.filter((u) => u === `${HOST}/a`).length;
    expect(await team.arriveTeamArea()).toBeNull();
    expect(fetched.filter((u) => u === `${HOST}/a`).length).toBe(before);
  });

  it('is not asked for when the link carried no key for it', async () => {
    await joinWithArea(false);
    const team = await import('./team-area');
    expect(team.teamAreaTicket()).toBeNull();
    expect(await team.arriveTeamArea()).toBeNull();
    expect(fetched).toEqual([]);
  });

  it('goes, with every point, when the member leaves', async () => {
    const { mission } = await joinWithArea();
    const team = await import('./team-area');
    await team.arriveTeamArea();
    const pts = await import('$lib/areas/points');
    signedOn = false;
    pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 140, tag: 'road closed', area: 'area:5e1f0c2a9b7d' });
    expect(pts.keptPoints()).toHaveLength(1);
    mission.forgetJoined();
    await team.forgetTeamArea();
    const store = await import('$lib/areas/store');
    expect(store.keptArea()).toBeNull();
    expect(pts.keptPoints()).toEqual([]);
    expect(pts.canSend()).toBe(false);
  });

  it('stays when a holder closes another team than the one it belongs to', async () => {
    await joinWithArea();
    const team = await import('./team-area');
    await team.arriveTeamArea();
    await team.forgetTeamArea('ef'.repeat(32));
    expect((await import('$lib/areas/store')).keptArea()).not.toBeNull();
  });
});

describe('points dropped on the team’s map', () => {
  it('go to the watch as spot reports the watch reads, every word on the list', async () => {
    await joinWithArea();
    const team = await import('./team-area');
    const pts = await import('$lib/areas/points');
    expect(await team.wireTeamPoints()).toBe(true);
    for (const tag of pts.SPOT_WORDS) {
      const got = pts.dropPoint({ lat: -40.1234567, lon: -13.9876543, precision_m: 140, tag, text: `${tag} here`, area: 'area:5e1f0c2a9b7d' });
      expect(got.ok, tag).toBe(true);
    }
    await vi.waitFor(() => expect(pts.keptPoints().every((p) => p.sent !== null)).toBe(true));
    expect(sentSpots).toHaveLength(pts.SPOT_WORDS.length);
    for (const spot of sentSpots) {
      // What the watch's board does with every spot it hears [watch-side.ts].
      const read = readSpot(JSON.parse(JSON.stringify(spot)));
      expect(read, spot.tags[0]).not.toBeNull();
      expect(read!.position).toEqual({ lat: -40.123, lon: -13.988, precision_m: 140 });
      expect(read!.text).toBe(`${spot.tags[0]} here`);
    }
  });

  it('wait on the phone, saying so, until the member is signed on', async () => {
    await joinWithArea();
    signedOn = false;
    const team = await import('./team-area');
    const pts = await import('$lib/areas/points');
    expect(await team.wireTeamPoints()).toBe(false);
    expect(pts.canSend()).toBe(false);
    pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 140, tag: 'flooding', area: 'area:5e1f0c2a9b7d' });
    expect(sentSpots).toEqual([]);
    signedOn = true;
    expect(await team.wireTeamPoints()).toBe(true);
    await vi.waitFor(() => expect(pts.keptPoints().every((p) => p.sent !== null)).toBe(true));
    expect(sentSpots.map((s) => s.tags)).toEqual([['flooding']]);
  });

  it('never go from a phone that is not on a team', async () => {
    const team = await import('./team-area');
    const pts = await import('$lib/areas/points');
    expect(await team.wireTeamPoints()).toBe(false);
    expect(pts.canSend()).toBe(false);
  });
});

describe('the holder’s start form', () => {
  it('takes the sealing tool’s ticket whole, or a bare reference as before', async () => {
    const { areaFromPaste, MissionError } = await import('./mission');
    const a = 'ab'.repeat(32);
    const ak = 'A'.repeat(43);
    expect(areaFromPaste(JSON.stringify({ a, ak, au: `${HOST}/a` }, null, 2))).toEqual({ area: a, areaKey: ak, areaFrom: `${HOST}/a` });
    expect(areaFromPaste(a)).toEqual({ area: a });
    expect(areaFromPaste('  ')).toEqual({});
    expect(() => areaFromPaste(JSON.stringify({ a }))).toThrow(MissionError);
    expect(() => areaFromPaste('{ not json')).toThrow(MissionError);
  });
});
