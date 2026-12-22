/**
 * What the Distress screen says when an attempt was refused for this phone's clock
 * [`distress-clock.ts`]: the cause in plain words, what helps, and that there are other ways to reach
 * somebody -- never delivery that did not happen, and never advice that cannot help.
 */
import { describe, expect, it } from 'vitest';
import type { ClockCause } from '@navcom/core';
import { clockLine, span } from './distress-clock';

const cause = (c: Partial<ClockCause>): ClockCause => ({
  refused: 'behind',
  measured: null,
  stamped: 0,
  next: 0,
  again: false,
  ...c
});

describe('an attempt refused for this phone’s clock', () => {
  it('measured three minutes behind, after it was signed on the site’s time: says how far, and what to do', () => {
    expect(clockLine(2, cause({ measured: 179, stamped: 179, next: 179 }))).toBe(
      'Attempt 2 — refused: this phone’s clock is about 3 minutes behind, and the relays refused even the site’s time. ' +
        'It keeps trying by itself — reach somebody another way.'
    );
  });

  it('never measured: says it is behind, to set automatic time, and that there are other ways', () => {
    const line = clockLine(1, cause({}));
    expect(line).toBe(
      'Attempt 1 — refused: this phone’s clock is behind, by more than the relays allow. ' +
        'Set the time to automatic — it keeps trying by itself — or reach somebody another way.'
    );
    expect(line, 'claimed delivery').not.toMatch(/sent\b|delivered|left the phone|has it/i);
  });

  it('measured after it went: says the next goes now on the site’s time, and nothing about delivery', () => {
    const line = clockLine(1, cause({ measured: 89, next: 89, again: true }));
    expect(line).toBe('Attempt 1 — refused: this phone’s clock is about 89 seconds behind. Sending again now, on the site’s time.');
  });

  it('a measurement the relays refused the way it moved the stamp: goes again on the phone’s own clock', () => {
    expect(clockLine(1, cause({ measured: -1_200, stamped: -1_200, next: 0, again: true }))).toBe(
      'Attempt 1 — refused: the relays say this phone’s clock is behind, though by the site’s it reads about 20 minutes ahead. ' +
        'Sending again now, on this phone’s own clock.'
    );
  });

  it('the site says the phone is right: does not send anybody into their settings', () => {
    expect(clockLine(3, cause({ measured: 4 }))).toBe(
      'Attempt 3 — refused: the relays say this phone’s clock is behind, though by the site’s it reads right. ' +
        'It keeps trying by itself — reach somebody another way.'
    );
  });

  it('ahead, measured or not', () => {
    expect(clockLine(1, cause({ refused: 'ahead' }))).toMatch(/this phone’s clock is ahead, by more than the relays allow\. Set the time to automatic/);
    expect(clockLine(1, cause({ refused: 'ahead', measured: -1_200, stamped: -1_200, next: -1_200 }))).toMatch(
      /this phone’s clock is about 20 minutes ahead, and the relays refused even the site’s time\. It keeps trying/
    );
  });

  it('says a span the way a person would', () => {
    expect(span(61)).toBe('61 seconds');
    expect(span(-179)).toBe('3 minutes');
    expect(span(3 * 3600)).toBe('3 hours');
    expect(span(9 * 86_400)).toBe('9 days');
  });
});
