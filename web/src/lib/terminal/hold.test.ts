/**
 * A hold is the deliberate act: it fires only after the whole time, and nothing shorter does
 * anything. Stopping a `Distress`, taking the watch and wiping are all this timer [`Action`].
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdFor } from './hold';

const MS = 1200;
let fired = 0;
let ends: boolean[] = [];

const make = () =>
  holdFor({
    ms: () => MS,
    fire: () => fired++,
    onend: (complete) => ends.push(complete)
  });

beforeEach(() => {
  fired = 0;
  ends = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('a hold, by pointer', () => {
  it('does nothing for a tap', () => {
    const h = make();
    h.press();
    vi.advanceTimersByTime(150);
    h.release();
    vi.advanceTimersByTime(MS * 3);
    expect(fired).toBe(0);
    expect(ends).toEqual([false]);
  });

  it('does nothing when let go a moment before the time', () => {
    const h = make();
    h.press();
    vi.advanceTimersByTime(MS - 1);
    h.release();
    vi.advanceTimersByTime(MS);
    expect(fired).toBe(0);
  });

  it('fires once, at the full time, held', () => {
    const h = make();
    h.press();
    vi.advanceTimersByTime(MS);
    expect(fired).toBe(1);
    // Letting go afterwards undoes nothing and fires nothing more.
    h.release();
    vi.advanceTimersByTime(MS * 2);
    expect(fired).toBe(1);
    expect(ends).toEqual([true]);
  });

  it('does not start again over itself: a second press inside a hold is the same hold', () => {
    const h = make();
    h.press();
    vi.advanceTimersByTime(MS / 2);
    h.press();
    vi.advanceTimersByTime(MS / 2);
    expect(fired).toBe(1);
  });

  it('leaves nothing armed when the control is taken away mid-hold', () => {
    const h = make();
    h.press();
    h.dispose();
    vi.advanceTimersByTime(MS * 2);
    expect(fired).toBe(0);
  });
});

describe('a hold, by keyboard or switch', () => {
  it('holds on Space, ignoring the key’s own repeat, and fires at the full time', () => {
    const h = make();
    expect(h.keydown({ key: ' ' })).toBe(true);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(MS / 12);
      h.keydown({ key: ' ', repeat: true });
    }
    expect(fired).toBe(0);
    vi.advanceTimersByTime(MS);
    expect(fired).toBe(1);
    h.keyup({ key: ' ' });
    expect(fired).toBe(1);
  });

  it('does nothing when Enter is let up early', () => {
    const h = make();
    h.keydown({ key: 'Enter' });
    vi.advanceTimersByTime(MS / 3);
    expect(h.keyup({ key: 'Enter' })).toBe(true);
    vi.advanceTimersByTime(MS * 2);
    expect(fired).toBe(0);
  });

  it('leaves every other key to the browser', () => {
    const h = make();
    expect(h.keydown({ key: 'Tab' })).toBe(false);
    expect(h.keydown({ key: 'a' })).toBe(false);
    vi.advanceTimersByTime(MS * 2);
    expect(fired).toBe(0);
    expect(h.holding).toBe(false);
  });

  it('is not let go by a key coming up on a hold a pointer started', () => {
    const h = make();
    h.press();
    h.keyup({ key: 'Enter' });
    vi.advanceTimersByTime(MS);
    expect(fired).toBe(1);
  });
});
