/**
 * A notice told again, as the operator's phone reads it (decided 2026-12-22).
 *
 * The watch tells what stands again to anybody it hears from afterwards, as a new notice signed when it
 * goes (a relay running strfry refused one sent on the stamp it was first said on, a minute later). So
 * the stamp no longer says when it was said: `said_at` does, and a phone that dated it by its stamp
 * would show a notice it had put down again, bring back one the watch had cleared, and read a
 * five-minute-old police line as just said. Real sealed events, through the subscription that hears them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import { finalizeEvent } from 'nostr-tools/pure';
import { buildResponse, newSecretKey, noticeSaidAt, publicKeyOf, type ResponsePayload } from '@navcom/core';

const WATCH = newSecretKey();
const W = publicKeyOf(WATCH);
const ME = newSecretKey();
const MY = publicKeyOf(ME);
const SIGN_ON = 'e'.repeat(64);

vi.mock('./identity', () => ({ loadIdentity: () => ({ pubkey: MY, secretKey: ME }) }));
vi.mock('./config', () => ({ loadConfig: () => ({ pubkey: W, relays: ['wss://watch.example'], holders: [] }) }));
const heard = vi.hoisted(() => ({ onevent: null as ((e: Event) => void) | null }));
vi.mock('./subscribe', () => ({
  subscribeLive: (_relays: string[], _filter: unknown, h: { onevent: (e: Event) => void }) => {
    heard.onevent = h.onevent;
    return { close: () => {} };
  }
}));

let notice: typeof import('./notice.svelte').notice;

beforeEach(async () => {
  vi.resetModules();
  heard.onevent = null;
  ({ notice } = await import('./notice.svelte'));
  const { overdue } = await import('./overdue.svelte');
  overdue.start();
  expect(heard.onevent, 'nothing listened for the watch').not.toBeNull();
});

const S = 1_800_000_000;

/** A notice from the watch, stamped `stamp`; told again where `saidAt` is given. */
function aNotice(text: string | null, stamp: number, saidAt?: unknown): Event {
  const payload = {
    type: 'notice',
    responder: { kind: 'human', callsign: 'Vale' },
    text,
    provenance: null,
    ...(saidAt === undefined ? {} : { said_at: saidAt })
  } as ResponsePayload;
  return finalizeEvent(buildResponse(WATCH, MY, SIGN_ON, payload, stamp), WATCH);
}
const hear = (e: Event) => heard.onevent!(e);

describe('a notice told again, five minutes after it was said', () => {
  it('is not shown again once it was put down', () => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S));
    notice.clear();
    hear(aNotice('Police line across 8th Ave at 33rd.', S + 300, S));
    expect(notice.text, 'a notice put down came back when it was told again').toBeNull();
  });

  it('held already, stays one notice, as old as it is', () => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S));
    hear(aNotice('Police line across 8th Ave at 33rd.', S + 300, S));
    expect(notice.text).toBe('Police line across 8th Ave at 33rd.');
    expect(notice.at, 'it read five minutes newer than it is').toBe(S);
  });

  it('never heard before, is shown, dated as it was said', () => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S + 300, S));
    expect(notice.text).toBe('Police line across 8th Ave at 33rd.');
    expect(notice.at).toBe(S);
  });

  it('does not bring back what the watch cleared after it', () => {
    hear(aNotice('Road closed at Gull Point.', S));
    hear(aNotice(null, S + 100));
    hear(aNotice('Road closed at Gull Point.', S + 300, S));
    expect(notice.text, 'a cleared notice came back when it was told again').toBeNull();
  });

  it('does not replace a newer notice', () => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S + 200));
    hear(aNotice('Road closed at Gull Point.', S + 300, S));
    expect(notice.text).toBe('Police line across 8th Ave at 33rd.');
  });

  it('a clearing told again clears the notice it followed, and only that', () => {
    hear(aNotice('Road closed at Gull Point.', S));
    hear(aNotice(null, S + 400, S + 100));
    expect(notice.text).toBeNull();
    hear(aNotice('Gull Point open again.', S + 200));
    expect(notice.text).toBe('Gull Point open again.');
  });
});

describe('a said_at that cannot be believed is dated by its stamp', () => {
  it.each([
    ['later than the event carrying it', S + 900],
    ['not a number', String(S)],
    ['not a whole second', S + 0.5],
    ['negative', -1],
    ['not finite', Number.POSITIVE_INFINITY]
  ])('%s', (_how, saidAt) => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S + 300, saidAt));
    expect(notice.at).toBe(S + 300);
    expect(noticeSaidAt({ said_at: saidAt as number }, S + 300)).toBe(S + 300);
  });

  it('a notice with none is dated by its stamp, as before', () => {
    hear(aNotice('Police line across 8th Ave at 33rd.', S));
    expect(notice.at).toBe(S);
  });
});
