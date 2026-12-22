/**
 * The departure rule's geometry [S3 decision memo §1.5]: H drawn each night from 100 to 400 m, the
 * start the first fix, "past" the distance less both fixes' 68% accuracies, an act that ends the hold,
 * and the way back held once the phone has been out.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Departure, HOLD_MAX_M, HOLD_MIN_M, HOLD_UNPLACED_SECONDS, METRES_PER_DEGREE, RawFix, drawHold } from '../src/index.js';

const fix = (north: number, accuracy: number | null = 10) => new RawFix(40.71 + north / METRES_PER_DEGREE, -74.006, accuracy, null, 0);

afterEach(() => vi.restoreAllMocks());

describe('H', () => {
  it('is drawn uniformly from 100 to 400 m, from crypto.getRandomValues', () => {
    expect([HOLD_MIN_M, HOLD_MAX_M, HOLD_UNPLACED_SECONDS]).toEqual([100, 400, 600]);
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const drawn = Array.from({ length: 2_000 }, () => drawHold());
    expect(spy).toHaveBeenCalled();
    expect(Math.min(...drawn)).toBeGreaterThanOrEqual(100);
    expect(Math.max(...drawn)).toBeLessThanOrEqual(400);
    // Spread over the range, not stuck at a value.
    expect(drawn.filter((h) => h < 175).length).toBeGreaterThan(300);
    expect(drawn.filter((h) => h > 325).length).toBeGreaterThan(300);
  });

  it('is the most held, never a guessable middle, with no source of randomness', () => {
    vi.spyOn(globalThis, 'crypto', 'get').mockReturnValue(undefined as unknown as typeof globalThis.crypto);
    expect(drawHold()).toBe(400);
  });
});

describe('one night', () => {
  it('takes the first fix as the start, and is past only when the distance less both accuracies is beyond H', () => {
    const d = new Departure(200);
    expect(d.see(fix(0))).toBe(false);
    expect(d.see(fix(219))).toBe(false);
    expect(d.placing).toBe(false);
    expect(d.out).toBe(false);
    expect(d.see(fix(221))).toBe(true);
    expect(d.placing && d.out).toBe(true);
    // Once: the next fix out is not another release.
    expect(d.see(fix(300))).toBe(false);
  });

  it('counts an unknown accuracy as none', () => {
    const d = new Departure(200);
    d.see(fix(0, null));
    expect(d.see(fix(201, null))).toBe(true);
  });

  it('holds what places them on the way back, once they have been out', () => {
    const d = new Departure(150);
    d.see(fix(0));
    d.see(fix(400));
    expect(d.placing).toBe(true);
    d.see(fix(160));
    expect(d.placing).toBe(false);
    expect(d.out).toBe(true);
    d.see(fix(500));
    expect(d.placing).toBe(true);
  });

  it('ends at their own act: placing from there, until they have been out and come back', () => {
    const d = new Departure(300);
    d.see(fix(0));
    expect(d.act()).toBe(true);
    expect(d.out && d.placing).toBe(true);
    expect(d.act()).toBe(false);
    d.see(fix(50));
    expect(d.placing).toBe(true);
    d.see(fix(400));
    d.see(fix(100));
    expect(d.placing).toBe(false);
  });

  it('with no fix yet, centres on the first that comes', () => {
    const d = new Departure(100);
    expect(d.placing).toBe(false);
    d.see(fix(1_000));
    expect(d.placing).toBe(false);
    expect(d.see(fix(1_125))).toBe(true);
  });

  it('keeps its start and its H in memory only: nothing about it can be written down', () => {
    const d = new Departure(123);
    d.see(fix(0));
    expect(JSON.stringify(d)).toBe('{}');
  });
});
