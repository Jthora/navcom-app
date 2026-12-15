/**
 * The send guard, held to its one promise: while this device is inside an internal mission, nothing
 * public leaves it, whatever is pressed — and a `Distress` always does [invariant 2].
 *
 * Three layers, so a pass cannot be a pass on nothing:
 *
 * 1. the rule, kind by kind, including kinds nobody has thought of yet;
 * 2. the real app pool, with a mission joined in storage: a refused event never reaches a relay;
 * 3. the source: nothing in the app publishes except through that pool.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimplePool } from 'nostr-tools/pool';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import {
  KIND_ANNOUNCE,
  KIND_CARD,
  KIND_CLAIM,
  KIND_CORRECTION,
  KIND_CREDENTIAL,
  KIND_CREW_EVENT,
  KIND_DELETION,
  KIND_DISTRESS,
  KIND_GIFT_WRAP,
  KIND_INVITE,
  KIND_KEY_BUNDLE,
  KIND_LABEL,
  KIND_OBSERVATION,
  KIND_PEER_PRESENCE,
  KIND_PLACE,
  KIND_PUBLIC_PRESENCE,
  KIND_REPORT,
  KIND_RESPONSE,
  KIND_REVOCATION,
  KIND_SIGNAL,
  KIND_WATCH_STATE,
  MISSION_PACKAGE_KIND
} from '@navcom/core';
import { INTERNAL_KINDS, NAMES_HOLDER, NOT_PUBLIC, refusal } from './guard';

/** Every public kind this app has, by name, and a few it does not have yet. */
const PUBLIC: [string, number][] = [
  ['public card', KIND_CARD],
  ['out tonight', KIND_PUBLIC_PRESENCE],
  ['observation', KIND_OBSERVATION],
  ['directory correction', KIND_CORRECTION],
  ['added place', KIND_PLACE],
  ['mission claim or label', KIND_LABEL],
  ['sealed claim to a poster', KIND_GIFT_WRAP],
  ['mission report', KIND_REPORT],
  ['deletion', KIND_DELETION],
  ['invite', KIND_INVITE],
  ['announcement', KIND_ANNOUNCE],
  ['crew event', KIND_CREW_EVENT],
  ['revocation', KIND_REVOCATION],
  ['credential', KIND_CREDENTIAL],
  ['claim', KIND_CLAIM],
  ['mission package', MISSION_PACKAGE_KIND],
  ['a plain note, which nothing here sends', 1],
  ['profile metadata, which nothing here sends', 0],
  ['a kind from next year', 39_999]
];

const ev = (kind: number, content = '') => ({ kind, content });
const state = (c: Record<string, unknown>) => ev(KIND_WATCH_STATE, JSON.stringify(c));

describe('the rule', () => {
  it('refuses every public kind inside an internal mission', () => {
    for (const [name, kind] of PUBLIC) {
      expect(refusal(ev(kind), true), name).toBe(NOT_PUBLIC);
    }
  });

  it('lets every Distress through, inside a mission or not', () => {
    expect(refusal(ev(KIND_DISTRESS), true)).toBeNull();
    expect(refusal(ev(KIND_DISTRESS), false)).toBeNull();
  });

  it('lets what is sealed to the watch through: signals, answers, peer presence, the key bundle', () => {
    for (const kind of [KIND_SIGNAL, KIND_RESPONSE, KIND_PEER_PRESENCE, KIND_KEY_BUNDLE]) {
      expect(refusal(ev(kind), true), String(kind)).toBeNull();
    }
  });

  it('lets the watch say somebody holds it, never who', () => {
    expect(refusal(state({ state: 'station', holder: null, holder_kind: 'human' }), true)).toBeNull();
    expect(refusal(state({ state: 'dark', holder: null }), true)).toBeNull();
    expect(refusal(state({ state: 'station', holder: 'Heron', holder_kind: 'human' }), true)).toBe(NAMES_HOLDER);
    expect(refusal(state({ state: 'dark', holder: null, retired: { content: '{"by":"Heron"}' } }), true)).toBe(NAMES_HOLDER);
    expect(refusal(ev(KIND_WATCH_STATE, 'not json'), true)).toBe(NAMES_HOLDER);
  });

  it('refuses nothing outside a mission', () => {
    for (const [name, kind] of PUBLIC) expect(refusal(ev(kind), false), name).toBeNull();
    expect(refusal(state({ holder: 'Heron' }), false)).toBeNull();
  });

  it('allows a short list, and no public kind is on it', () => {
    expect([...INTERNAL_KINDS].sort()).toEqual([KIND_WATCH_STATE, KIND_KEY_BUNDLE, KIND_SIGNAL, KIND_DISTRESS, KIND_RESPONSE, KIND_PEER_PRESENCE].sort());
    for (const [name, kind] of PUBLIC) expect(INTERNAL_KINDS.has(kind), name).toBe(false);
  });
});

/** Enough of localStorage for the tiers. */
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
  return store;
}

describe('the real pool, with a mission joined on this phone', () => {
  let dialled: string[][];

  beforeEach(() => {
    vi.resetModules();
    installStorage();
    dialled = [];
    // The library's own publish, which is what dials relays: counted, never run.
    vi.spyOn(SimplePool.prototype, 'publish').mockImplementation((relays: string[]) => {
      dialled.push(relays);
      return relays.map(() => Promise.resolve('ok'));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  async function joined() {
    const storage = await import('../storage');
    storage.set('wipeable', 'internal_joined', { id: 'ab'.repeat(16), visibility: 'internal' });
    return (await import('../pool')).pool();
  }

  it('refuses every public kind before any relay is dialled, and says why', async () => {
    const p = await joined();
    const secret = generateSecretKey();
    for (const [name, kind] of PUBLIC) {
      const event = finalizeEvent({ kind, created_at: 1, tags: [], content: 'synthetic' }, secret);
      const results = await Promise.allSettled(p.publish(['wss://relay.example', 'wss://relay-two.example'], event));
      expect(results.map((r) => r.status), name).toEqual(['rejected', 'rejected']);
      expect(String((results[0] as PromiseRejectedResult).reason), name).toContain('nothing about you is posted publicly');
    }
    expect(dialled).toEqual([]);
  });

  it('still sends a Distress and a check-in', async () => {
    const p = await joined();
    const secret = generateSecretKey();
    for (const kind of [KIND_DISTRESS, KIND_SIGNAL]) {
      await Promise.all(p.publish(['wss://relay.example'], finalizeEvent({ kind, created_at: 1, tags: [], content: 'sealed' }, secret)));
    }
    expect(dialled).toHaveLength(2);
  });

  it('lets a card go again once the member leaves the team', async () => {
    const p = await joined();
    const storage = await import('../storage');
    storage.clearField('wipeable', 'internal_joined');
    await Promise.all(p.publish(['wss://relay.example'], finalizeEvent({ kind: KIND_CARD, created_at: 1, tags: [], content: '' }, generateSecretKey())));
    expect(dialled).toHaveLength(1);
  });

  it('skips the out-tonight listing altogether while on a team', async () => {
    await joined();
    const { announceListed } = await import('../public.svelte');
    await announceListed();
    expect(dialled).toEqual([]);
  });
});

describe('nothing publishes around the pool', () => {
  it('has one pool, and no other way to put an event on a relay', () => {
    const modules = import.meta.glob(['../../**/*.ts', '../../**/*.svelte', '../../../routes/**/*.svelte', '../../../routes/**/*.ts'], {
      eager: true,
      query: '?raw',
      import: 'default'
    }) as Record<string, string>;
    const sources = Object.entries(modules).filter(([path]) => !path.includes('.test.'));
    // A glob that matches nothing passes beautifully; make silence fail.
    expect(sources.length).toBeGreaterThan(100);
    const offenders = sources
      .filter(([path, src]) => {
        if (path.endsWith('/terminal/pool.ts')) return false;
        // Reading the mission feed opens a socket of its own, and sends only requests to read and to stop.
        if (path.endsWith('/missions/live.ts')) {
          const sent = [...src.matchAll(/send\(\[\s*'([A-Z]+)'/g)].map((m) => m[1]);
          return sent.length === 0 || sent.some((verb) => verb !== 'REQ' && verb !== 'CLOSE');
        }
        return /new SimplePool\(|Relay\.connect\(|new WebSocket\(/.test(src);
      })
      .map(([path]) => path);
    expect(offenders, 'something can publish without the send guard').toEqual([]);
  });
});

describe('the Map link while a private team is open', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).localStorage;
  });

  it('goes to this app’s own map, never to another server', async () => {
    vi.resetModules();
    installStorage();
    const storage = await import('../storage');
    const { mapLink } = await import('../fix');
    const p = { lat: 10.5, lon: 20.5, precision_m: 500 };
    expect(mapLink(p)).toContain('openstreetmap.org');
    expect(mapLink(p)).toContain('#map=15/');
    storage.set('wipeable', 'internal_joined', { id: 'ab'.repeat(16), visibility: 'internal' });
    expect(mapLink(p)).toBe('/terminal/map/');
  });
});
