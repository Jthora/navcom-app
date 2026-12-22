/**
 * The departure leak, reduced and seeded [S3 decision memo §1.5, A29; the Locator's L1].
 *
 * The home observer runs against core's own `forSend` and `Departure` (`position-leak/home.ts`), on 60
 * homes × 30 nights, and each value below is what it measured when this was written, held to ±3 m. A
 * witness, not a goal: it bites when somebody fixes the leak as surely as when somebody widens it.
 *
 * Measured 2026-12-22, median error on the walking axis of the strongest observer, then the home on a
 * line (the smaller of that and the flap across it), after 1, 10 and 30 nights:
 *
 * |                     | 60 homes, axis | 60 homes, line | 300 homes, axis | 300 homes, line |
 * |---------------------|----------------|----------------|-----------------|-----------------|
 * | today's order       | 38, 20, 15 m   | 32, 19, 14 m   | 35, 21, 16 m    | 35, 19, 13 m    |
 * | the departure rule  | 74, 32, 21 m   | 50, 27, 24 m   | 63, 36, 29 m    | 47, 29, 22 m    |
 *
 * The memo's rerun gave, at 300 homes, 34, 20 and 16 m with today's order and 51, 30 and 21 m with the
 * rule on the axis; 30, 15 and 11 m and 41, 22 and 15 m on a line. Today's order reproduces. The rule
 * as built measures wider than the rerun: its trigger is per axis, its first snap is where the hold
 * ends, and its release subtracts both accuracies (the observer here allows for that).
 *
 * It goes red if the sign-on goes at the press: that is today's order, 38 m on the first night here.
 */
import { describe, expect, it } from 'vitest';
import { homeResidual } from './position-leak/home.js';

const HOMES = 60;
function near(measured: number, recorded: number): void {
  expect(measured).toBeGreaterThanOrEqual(recorded - 3);
  expect(measured).toBeLessThanOrEqual(recorded + 3);
}

describe('the home, with the departure rule (stopgap)', () => {
  it('is where it was measured, on the walking axis and on a line, after 1, 10 and 30 nights', () => {
    const r = homeResidual(HOMES, 'departure');
    near(r[1].axis.metres, 73.5);
    near(r[10].axis.metres, 32.3);
    near(r[30].axis.metres, 20.9);
    near(r[1].line.metres, 50.2);
    near(r[10].line.metres, 26.5);
    near(r[30].line.metres, 23.7);
  }, 60_000);

  it('is harder to read than with the sign-on at the press, most on the first nights', () => {
    const held = homeResidual(HOMES, 'departure');
    const pressed = homeResidual(HOMES, 'none');
    near(pressed[1].axis.metres, 38.4);
    near(pressed[10].axis.metres, 19.7);
    near(pressed[30].axis.metres, 14.5);
    expect(held[1].axis.metres - pressed[1].axis.metres).toBeGreaterThan(20);
    expect(held[1].line.metres).toBeGreaterThan(pressed[1].line.metres);
  }, 60_000);
});
