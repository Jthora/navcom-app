import { describe, expect, it } from 'vitest';
import type { Position } from '@navcom/core';
import { fixDue, FIX_MOVED_METRES, FIX_STILL_SECONDS, refixFirst } from './session.svelte';
import { REFIX_MAX_AGE_MS, REFIX_TIMEOUT_MS } from './position.svelte';
import { BLIP_STALE_SECONDS } from '$lib/map/blips';
import { NEAR_FRESH_SECONDS } from './floor';

/** A point `metres` north of Herald Square. */
const north = (metres: number) => ({ lat: 40.7497 + metres / 111_320, lon: -73.9877, precision_m: 0 });
const sent = (at: number, metres = 0) => ({ ...north(metres), at });

describe('when a phone tells the watch where it is (the owner’s map decisions, 2026-11-03)', () => {
  it('sends the first fix at once', () => {
    expect(fixDue(north(0), null, 1_000)).toBe(true);
  });

  it('sharing exactly, sends once it has moved past what GPS wanders on its own, and not before', () => {
    expect(fixDue(north(FIX_MOVED_METRES - 5), sent(1_000), 1_015)).toBe(false);
    expect(fixDue(north(FIX_MOVED_METRES + 5), sent(1_000), 1_015)).toBe(true);
  });

  it('standing still, says so once in four minutes and no more', () => {
    expect(fixDue(north(2), sent(1_000), 1_000 + FIX_STILL_SECONDS - 1)).toBe(false);
    expect(fixDue(north(2), sent(1_000), 1_000 + FIX_STILL_SECONDS)).toBe(true);
  });

  it('a still phone is never drawn as not heard, nor left out of the nearest, between its fixes', () => {
    expect(FIX_STILL_SECONDS).toBeLessThan(BLIP_STALE_SECONDS);
    expect(FIX_STILL_SECONDS).toBeLessThan(NEAR_FRESH_SECONDS);
  });

  it('standing still, asks for a fix taken now first, unless the one in hand is that new (map audit I3-10)', () => {
    const now = 1_000 + FIX_STILL_SECONDS;
    expect(refixFirst({ ...north(2), at: 1_000 }, sent(1_000), now)).toBe(true);
    expect(refixFirst({ ...north(2), at: now - 5 }, sent(1_000), now)).toBe(false);
    // A fix with no time of its own says nothing about how new it is.
    expect(refixFirst(north(2), sent(1_000), now)).toBe(true);
    // Moved, or the first: it goes as it is, at once.
    expect(refixFirst({ ...north(FIX_MOVED_METRES + 5), at: 1_000 }, sent(1_000), now)).toBe(false);
    expect(refixFirst({ ...north(0), at: 1_000 }, null, now)).toBe(false);
  });

  it('a still phone’s fix is still inside the five minutes to hollow when its next one lands (map audit F3)', () => {
    expect(FIX_STILL_SECONDS + (REFIX_TIMEOUT_MS + REFIX_MAX_AGE_MS) / 1000).toBeLessThan(BLIP_STALE_SECONDS);
  });

  it('sharing roughly, sends when its 500 m square changes, whatever the distance', () => {
    const rough = { lat: 40.75, lon: -73.99, precision_m: 500 };
    expect(fixDue(rough, { ...rough, at: 1_000 }, 1_060)).toBe(false);
    expect(fixDue({ ...rough, lat: 40.7545 }, { ...rough, at: 1_000 }, 1_060)).toBe(true);
  });
});

/*
 * The wire's accuracy_m is for the ring alone [S3 decision memo §2.2]: bucketing it upward into the moved
 * gate would double the threshold (12.9 m sent as 25), so nothing that decides a send reads it.
 */
describe('accuracy_m and the moved decision', () => {
  /*
   * A position as the phone holds and sends it, accuracy_m and all. `fixDue` takes only what it reads, so
   * its type has no accuracy_m: the rule written as a signature, which these pass a whole position to.
   */
  const held = (p: Position): Position => p;

  it('is never read: the same place with another accuracy_m has not moved', () => {
    const sent = { lat: 40.7497, lon: -73.9877, precision_m: 500, accuracy_m: 100, at: 0 };
    expect(fixDue(held({ ...sent, accuracy_m: 500 }), sent, 10)).toBe(false);
    const exact = { lat: 40.7497, lon: -73.9877, precision_m: 0, accuracy_m: 25, at: 0 };
    expect(fixDue(held({ ...north(14), accuracy_m: 10 }), exact, 10)).toBe(false);
    expect(fixDue(held({ ...north(16), accuracy_m: 250 }), exact, 10)).toBe(true);
  });
});
