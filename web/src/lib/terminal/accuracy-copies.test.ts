/**
 * `accuracy_m` survives every copy [S3 decision memo §2.3, A27].
 *
 * Each of these rebuilt a `Position` from named fields and dropped the phone's own error, so the fix a
 * helper reads in a `Distress` came with no ring. One case per site: the last-known record, a dropped
 * point's spot report, the four blips, and the ring drawn from what they carry. (Core's `readSpot` is in
 * core's forsend-accuracy test; `asPressed` in member.test.ts.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newSecretKey, publicKeyOf, type BoardEntry, type Position } from '@navcom/core';

const ME = newSecretKey();
vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: publicKeyOf(ME), callsign: 'Wren' }) }));
vi.mock('./session.svelte', () => ({ operator: { session: null, sendSpot: async () => true } }));

beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
});

const FIX: Position = { lat: 40.73, lon: -73.99, precision_m: 500, accuracy_m: 100, at: 1_000 };

describe('the last-known record a helper reads in a Distress', () => {
  it('keeps accuracy_m, and only what is part of a fix', async () => {
    const { noteHeard, lastKnownOf } = await import('./internal/last-known');
    noteHeard('m1', 'pk', 'Kite', 'position', {}, 1_000, { ...FIX, junk: 'x' } as Position);
    expect(lastKnownOf('m1')[0]?.fix).toEqual({ lat: 40.73, lon: -73.99, precision_m: 500, accuracy_m: 100 });
  });
});

describe('a dropped point sent as a spot report', () => {
  it('keeps the point’s accuracy_m where it has one, and adds none where it has not', async () => {
    const { spotOfPoint } = await import('./internal/team-area');
    const point = { tags: ['road closed'], at: { lat: 1, lon: 2, precision_m: 50 }, seen_at: 1 } as unknown as Parameters<typeof spotOfPoint>[0];
    expect(spotOfPoint(point).position).toEqual({ lat: 1, lon: 2, precision_m: 50 });
    const placed = { ...point, at: { lat: 1, lon: 2, precision_m: 50, accuracy_m: 25 } } as typeof point;
    expect(spotOfPoint(placed).position).toEqual({ lat: 1, lon: 2, precision_m: 50, accuracy_m: 25 });
  });
});

describe('the blips', () => {
  it('carry accuracy_m from the board, an asker off it, yourself and a peer, and ring by it', async () => {
    const { watchBlips, operatorBlips, ringOf } = await import('$lib/map/blips');
    const entry = { operator: 'a', callsign: 'A', position: FIX, position_at: 1_000, status: 'active' } as unknown as BoardEntry;
    const asking = { operator: 'b', callsign: 'B', type: 'distress', position: { ...FIX, accuracy_m: 500 }, at: 1_000 };
    const [onBoard, offBoard] = watchBlips([entry], [asking]);
    expect(onBoard?.accuracy_m).toBe(100);
    expect(offBoard?.accuracy_m).toBe(500);
    expect(ringOf(onBoard!)).toBe(662);

    const self = { lat: 40.7301, lon: -73.9902, precision_m: 0, accuracy_m: 12, at: 1_000 };
    const peer = { pubkey: 'c', callsign: 'C', heard: 1_000, fixAt: 1_000, payload: { position: { ...FIX, precision_m: 0, accuracy_m: 25 } } };
    const [you, them] = operatorBlips(self, 1_000, [peer], () => 'out', null);
    expect(you?.accuracy_m).toBe(12);
    expect(ringOf(you!)).toBeCloseTo(1.62 * 12);
    expect(them?.accuracy_m).toBe(25);
  });

  it('draw no ring for a place, nor for an exact fix that gave no accuracy', async () => {
    const { operatorBlips, ringOf } = await import('$lib/map/blips');
    const [you, place] = operatorBlips({ lat: 1, lon: 2, precision_m: 0 }, 5, [], () => 'out', { id: 'p', name: 'P', lat: 1, lon: 2 });
    expect(ringOf(you!)).toBeNull();
    expect(ringOf(place!)).toBeNull();
  });
});
