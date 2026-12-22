import { describe, expect, it } from 'vitest';
import { noticeSaidAt } from '../src/index.js';

/**
 * When a `notice` was said (decided 2026-12-22): one told again is a new notice signed when it goes,
 * carrying the stamp it was first sent with, so a reader holds it by that and never shows it twice.
 */
describe('noticeSaidAt', () => {
  const S = 1_800_000_000;

  it('is the said_at of a notice told again', () => {
    expect(noticeSaidAt({ said_at: S }, S + 300)).toBe(S);
  });

  it('is the stamp of a notice with none', () => {
    expect(noticeSaidAt({}, S)).toBe(S);
  });

  it.each([
    ['later than the event carrying it', S + 301],
    ['the same as its stamp', S + 300],
    ['a string', String(S)],
    ['a fraction', S + 0.5],
    ['negative', -1],
    ['NaN', Number.NaN],
    ['null', null]
  ])('is the stamp where said_at is %s', (_how, said) => {
    expect(noticeSaidAt({ said_at: said as number }, S + 300)).toBe(S + 300);
  });
});
