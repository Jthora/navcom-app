/**
 * The fix a card on the Watch screen shows, and how old it says it is [`distress-card.ts`].
 *
 * The failure is the one invariant 7 is about: a fix read younger than it is. The card dated a
 * Distress's fix by when the signal arrived, so a fix lost half an hour before read under eighty
 * seconds old on every retry (safety audit D1, D2).
 */
import { describe, expect, it } from 'vitest';
import { cardFix } from './distress-card';

const T = 1_800_000_000;
const here = { lat: 40.75, lon: -73.99, precision_m: 0 };
const there = { lat: 40.7, lon: -74, precision_m: 500 };

describe('the fix on a card', () => {
  it('is dated by when the phone took it, not by when the signal arrived', () => {
    const f = cardFix({ operator: 'r', position: { ...here, at: T - 1_800 }, position_at: T - 1_800, at: T }, undefined)!;
    expect(f).toEqual({ p: { ...here, at: T - 1_800 }, at: T - 1_800, from: 'signal' });
  });

  it('on a card kept before the board dated fixes: its own time, never later than it arrived', () => {
    expect(cardFix({ operator: 'r', position: { ...here, at: T - 600 }, at: T }, undefined)!.at).toBe(T - 600);
    // A sender's clock ahead of ours does not make it newer than its arrival.
    expect(cardFix({ operator: 'r', position: { ...here, at: T + 600 }, at: T }, undefined)!.at).toBe(T);
    // With no time of its own: no younger than the signal, and handed over as history, no younger than that.
    expect(cardFix({ operator: 'r', position: here, at: T }, undefined)!.at).toBe(T);
    expect(cardFix({ operator: 'r', position: here, at: T, before: T - 300 }, undefined)!.at).toBe(T - 300);
  });

  it('is the newer of the signal’s and the one their phone shared since, said as which', () => {
    const signal = { operator: 'r', position: here, position_at: T - 1_800, at: T };
    expect(cardFix(signal, { position: there, position_at: T - 60 })).toEqual({ p: there, at: T - 60, from: 'since' });
    expect(cardFix(signal, { position: there, position_at: T - 3_600 })!.from).toBe('signal');
    // The board's own entry for them, moved by this very signal: the same fix, said as the signal's.
    expect(cardFix(signal, { position: here, position_at: T - 1_800 })!.from).toBe('signal');
  });

  it('with none in the signal, the last they shared; with neither, none', () => {
    expect(cardFix({ operator: 'r', position: null, at: T }, { position: there, position_at: T - 900 })).toEqual({
      p: there,
      at: T - 900,
      from: 'since'
    });
    expect(cardFix({ operator: 'r', position: null, at: T }, { position: there, position_at: null })).toBeNull();
    expect(cardFix({ operator: 'r', position: null, at: T }, undefined)).toBeNull();
  });
});
