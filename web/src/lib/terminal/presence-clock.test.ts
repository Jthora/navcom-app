/**
 * The two presence messages, stamped on this phone's measured clock [`measured-clock.ts`].
 *
 * Both are ephemeral -- a peer's heartbeat (`20913`) and *out tonight* (`20914`) -- and a relay
 * running strfry's defaults refuses either stamped more than 60 s behind its own clock. A phone a
 * minute slow went silent to every peer and off every board, while its own screen said it was out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import { KIND_PEER_PRESENCE, KIND_PUBLIC_PRESENCE, newSecretKey, publicKeyOf, stampNow, stampOffset } from '@navcom/core';

const ME = newSecretKey();
const MY = publicKeyOf(ME);
const PEER = publicKeyOf(newSecretKey());
const CONTACT = newSecretKey();

vi.mock('./identity', () => ({ loadIdentity: () => ({ secretKey: ME, pubkey: MY, callsign: 'Wren' }) }));
vi.mock('./peers', () => ({ peers: () => [], buddies: () => [], peerPubkeys: () => [PEER] }));
vi.mock('./relays', () => ({ relays: () => ['wss://r'] }));
vi.mock('./subscribe', () => ({ subscribeLive: () => ({ close() {} }) }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}) }));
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
