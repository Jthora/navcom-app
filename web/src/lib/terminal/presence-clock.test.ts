/**
 * The two presence messages, stamped on this phone's measured clock [`measured-clock.ts`].
 *
 * Both are ephemeral -- a peer's heartbeat (`20913`) and *out tonight* (`20914`) -- and a relay
 * running strfry's defaults refuses either stamped more than 60 s behind its own clock. A phone a
 * minute slow went silent to every peer and off every board, while its own screen said it was out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import { KIND_PEER_PRESENCE, KIND_PUBLIC_PRESENCE, eventClock, newSecretKey, publicKeyOf, readPresence, stampNow, stampOffset } from '@navcom/core';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
/** The one peer, whose phone reads what this one sends. */
const PEER_KEY = newSecretKey();
const PEER = publicKeyOf(PEER_KEY);
const CONTACT = newSecretKey();

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./peers', () => ({ peers: () => [], buddies: () => [], peerPubkeys: () => [PEER] }));
vi.mock('./relays', () => ({ relays: () => ['wss://r'] }));
vi.mock('./subscribe', () => ({ subscribeLive: () => ({ close() {} }) }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));
vi.mock('./card', () => ({
  contactKey: () => CONTACT,
  ensureContactKey: () => CONTACT,
  listed: () => true,
  myCard: () => ({ region: 'new-york', doing: '' }),
  saveCard: () => {},
  setCardSent: () => {},
  unpublishCard: () => {}
}));
vi.mock('./internal/active', () => ({ internalActive: () => false }));

/** Everything handed to a relay, as the routine sender is handed it. */
const sent = vi.hoisted(() => [] as Event[]);
vi.mock('./refusing.svelte', () => ({
  sendRoutine: async (urls: readonly string[], event: Event) => {
    sent.push(event);
    return [...urls];
  }
}));

/** This phone's clock against the site's, as the measurement would hand it over. */
const clock = vi.hoisted(() => ({ offset: null as number | null }));
vi.mock('./measured-clock', () => ({
  measuredClock: {
    offset: () => clock.offset,
    current: () => clock.offset,
    now: () => stampNow(clock.offset),
    stamp: (at: number) => at + stampOffset(clock.offset),
    moment: (at?: number) => at ?? Math.floor(Date.now() / 1000),
    event: (stamped?: number) => eventClock({ offset: stamped ?? stampOffset(clock.offset), measured: clock.offset, wallMs: Date.now() }),
    read: async () => {}
  }
}));

/** Whether a relay running strfry's defaults, its clock 90 s ahead of this phone's, takes it. */
const taken = (e: Event) => e.created_at >= Math.floor(Date.now() / 1000) + 90 - 60;

beforeEach(() => {
  sent.length = 0;
  clock.offset = null;
});

afterEach(() => {
  vi.resetModules();
});

describe('a peer’s heartbeat from a phone 90 s slow', () => {
  const beat = async () => {
    const { presence } = await import('./presence.svelte');
    await presence.announce({ callsign: 'Wren', status: 'out', area: 'Downtown', until: Math.floor(Date.now() / 1000) + 3600 });
    const wraps = sent.filter((e) => e.kind === KIND_PEER_PRESENCE);
    expect(wraps.length, 'no heartbeat went to the peer').toBeGreaterThan(0);
    return wraps;
  };

  it('is refused on its own clock, and taken once the offset is measured, moved no further', async () => {
    expect((await beat()).some(taken), 'the failure this fixes did not happen without it').toBe(false);
    sent.length = 0;
    clock.offset = 89;
    const before = Math.floor(Date.now() / 1000);
    const wraps = await beat();
    expect(wraps.every(taken)).toBe(true);
    for (const w of wraps) expect(w.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 89);
    expect(wraps[0]!.created_at).toBeGreaterThanOrEqual(before + 89);
  });
});

describe('out tonight, from a phone 90 s slow', () => {
  const listed = async () => {
    const { announceListed } = await import('./public.svelte');
    await announceListed();
    const said = sent.filter((e) => e.kind === KIND_PUBLIC_PRESENCE);
    expect(said, 'nothing was said on the city’s board').toHaveLength(1);
    return said[0]!;
  };

  it('is refused on its own clock, and taken once the offset is measured, moved no further', async () => {
    expect(taken(await listed()), 'the failure this fixes did not happen without it').toBe(false);
    sent.length = 0;
    clock.offset = 89;
    const before = Math.floor(Date.now() / 1000);
    const e = await listed();
    expect(taken(e)).toBe(true);
    expect(e.created_at).toBeGreaterThanOrEqual(before + 89);
    expect(e.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 89);
  });
});

/*
 * One clock inside the heartbeat (S2 S-6). Its stamp went on the measured clock and the time they gave
 * to be back and when their fix was taken stayed on the phone's own, so a peer reading either against
 * the stamp read it off by the whole correction: a buddy told about a phone measured ten minutes fast
 * ten minutes late, and its fix ten minutes younger than it was.
 */
describe('a heartbeat from a phone measured 90 s slow or 600 s fast', () => {
  it.each([89, -600])('carries how long ago its fix was taken and how long until they are back, measured %s', async (offset) => {
    clock.offset = offset;
    const now = Math.floor(Date.now() / 1000);
    const { presence } = await import('./presence.svelte');
    await presence.announce({
      callsign: 'Wren',
      status: 'out',
      area: 'Downtown',
      until: now + 3600,
      position: { lat: 40.75, lon: -73.99, precision_m: 0, at: now - 40 }
    });
    const wraps = sent.filter((e) => e.kind === KIND_PEER_PRESENCE);
    expect(wraps.length).toBeGreaterThan(0);
    for (const wrap of wraps) {
      const read = readPresence(PEER_KEY, wrap, [MY])!;
      expect(read, 'the peer could not read it').not.toBeNull();
      expect(read.at - wrap.created_at).toBe(0);
      expect(read.payload.until - read.at).toBeGreaterThanOrEqual(3599);
      expect(read.payload.until - read.at).toBeLessThanOrEqual(3600);
      expect(read.at - read.payload.position!.at!).toBeGreaterThanOrEqual(40);
      expect(read.at - read.payload.position!.at!).toBeLessThanOrEqual(41);
    }
  });
});
