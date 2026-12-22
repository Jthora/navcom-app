/**
 * One event on this device's clock (S2 decision §1.3): the dating half of AC2 and AC6, and the types
 * that keep a sender's time from being read as this device's.
 *
 * The state table these feed -- fresh, aging, stale, last-known -- is the surfaces' half, with AC4 and
 * AC5; what is held here is what every surface will read it from.
 */
import { describe, expect, it } from 'vitest';
import {
  LEAST_INTERVAL_SECONDS,
  LONGEST_INTERVAL_SECONDS,
  STORED_GRACE_SECONDS,
  TRANSIT_CAP_SECONDS,
  age,
  dateEvent,
  senderSeconds,
  type Evidence,
  type LocalInstant,
  type SenderSeconds
} from '../src/dating';

const NOW = 1_800_000_000;
const here = (wall: number): LocalInstant => ({ wall, mono: wall - NOW + 9_000 });
const evidence = (over: Partial<Evidence> & { created: number }): Evidence => ({
  created_at: senderSeconds(over.created),
  received: here(NOW),
  stored: false,
  self: null,
  d_last: null,
  ...over
});

describe('a live event', () => {
  it('is dated by its arrival, and its fix by the interval its sender measured', () => {
    // A phone ten minutes fast, heard at once: its stamp says nothing about now, its interval does.
    const d = dateEvent(evidence({ created: NOW + 600, fixAt: NOW + 600 - 40, deadlines: { until: NOW + 600 + 3600, checked_in_at: NOW + 600 - 900, expected_until: NOW + 600 + 60 } }));
    expect(d.sentBasis).toBe('live');
    expect(d.sent).toEqual(here(NOW));
    expect(d.fix).toEqual(here(NOW - 40));
    expect(d.until).toEqual(here(NOW + 3600));
    expect(d.pressed).toEqual(here(NOW - 900));
    expect(d.expected_until).toEqual(here(NOW + 60));
    expect(d.sample).toBe(-600);
  });

  it('is never dated later than its stamp plus the transit cap, so a relay holding it cannot make it new', () => {
    // A correct clock's event, handed over live two hours late.
    const d = dateEvent(evidence({ created: NOW - 7200, fixAt: NOW - 7200 }));
    expect(d.sent.wall).toBe(NOW - 7200 + TRANSIT_CAP_SECONDS);
    expect(d.fix!.wall).toBe(NOW - 7200 + TRANSIT_CAP_SECONDS);
  });

  it('reads a stamp in this device’s frame through its measured offset', () => {
    // This device is 120 s behind (self +120); the sender is right, and its event was delayed 200 s.
    const d = dateEvent(evidence({ created: NOW + 120 - 200, self: 120, fixAt: NOW + 120 - 200 }));
    expect(d.sent.wall).toBe(NOW - 200 + TRANSIT_CAP_SECONDS);
  });
});

describe('a stored copy (AC2, the dating half)', () => {
  it('is never live, never later than its arrival or its stamp, and is no sample', () => {
    const d = dateEvent(evidence({ created: NOW - 240, stored: true, fixAt: NOW - 240 }));
    expect(d.sentBasis).toBe('about');
    expect(d.sent.wall).toBe(NOW - 240);
    expect(d.sample).toBeNull();
    // From a fast sender, it is no later than it arrived.
    expect(dateEvent(evidence({ created: NOW + 600, stored: true, d_last: -600 })).sent.wall).toBe(NOW);
  });

  it('from a sender with a live sample, is dated no later than its stamp plus that sample and the grace', () => {
    // Heard live 600 s fast (sample -600); a copy it kept from 240 s ago reads 240 s old, not as just sent.
    const d = dateEvent(evidence({ created: NOW + 600 - 240, stored: true, d_last: -600 }));
    expect(d.sentBasis).toBe('about');
    expect(d.sent.wall).toBe(NOW - 240 + STORED_GRACE_SECONDS);
  });

  it('with no sample and a stamp ahead of its arrival, has no clock time to say', () => {
    const d = dateEvent(evidence({ created: NOW + 600, stored: true }));
    expect(d.sentBasis).toBe('about-untimed');
    expect(d.sent.wall).toBe(NOW);
  });

  it('is never fresh-looking: no sample makes it younger, only older', () => {
    for (const sample of [-900, -60, 0, 60, 900]) {
      const d = dateEvent(evidence({ created: NOW - 100, stored: true, d_last: sample }));
      expect(d.sent.wall).toBeLessThanOrEqual(NOW - 100);
    }
  });
});

/*
 * A fix with no time it can be read by has no age, and is never fresh: main's writer sends none (Adv
 * F2), garbage read as `NaN` was fresh for as long as the screen was open (RC42), and a fix stamped far
 * after its own message is not a time at all (Adv F9).
 */
describe('an unreadable fix time (AC6)', () => {
  const created = NOW - 10;
  const unreadable: [string, unknown][] = [
    ['"x"', 'x'],
    ['NaN', Number.NaN],
    ['+Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['1e15', 1e15],
    ['-1', -1],
    ['null', null],
    ['{}', {}],
    ['a missing at', undefined],
    ['an interval over a day', created - LONGEST_INTERVAL_SECONDS - 1],
    ['an interval below -120 s', created - LEAST_INTERVAL_SECONDS + 1]
  ];
  it.each(unreadable)('%s is unknown, and dates no fix', (_, fixAt) => {
    for (const stored of [false, true]) {
      const d = dateEvent(evidence({ created, stored, ...(fixAt === undefined ? {} : { fixAt }) }));
      expect(d.fixBasis).toBe('unknown');
      expect(d.fix).toBeNull();
    }
  });

  it('a fix a little after its own message is clock jitter: the message’s time, never later', () => {
    const d = dateEvent(evidence({ created, fixAt: created + 100 }));
    expect(d.fixBasis).toBe('taken');
    expect(d.fix).toEqual(d.sent);
  });

  it('a deadline that is not a number is not dated', () => {
    const d = dateEvent(evidence({ created, deadlines: { until: 'nine', expected_until: Number.NaN, checked_in_at: null } }));
    expect(d.until).toBeUndefined();
    expect(d.expected_until).toBeUndefined();
    expect(d.pressed).toBeUndefined();
  });
});

describe('an age', () => {
  it('is the longer of wall and monotonic time elapsed, and never less than nothing', () => {
    expect(age(here(NOW - 30), here(NOW))).toBe(30);
    // The wall set back ten minutes: the monotonic clock still says 30 s.
    expect(age(here(NOW - 30), { wall: NOW - 600, mono: here(NOW).mono })).toBe(30);
    // Asleep with the monotonic clock stopped: the wall says 20 minutes.
    expect(age(here(NOW - 1200), { wall: NOW, mono: here(NOW - 1200).mono })).toBe(1200);
    expect(age(here(NOW + 60), here(NOW))).toBe(0);
  });
});

describe('a sender’s time, kept apart from this device’s', () => {
  it('cannot be subtracted from or compared with one of this device’s, which the compiler checks', () => {
    const created: SenderSeconds = senderSeconds(NOW);
    const now = NOW;
    // @ts-expect-error -- a sender's stamp is not on this device's clock: date it, do not subtract it
    const wrong = now - created;
    // @ts-expect-error -- nor compare it
    const earlier = created < now;
    // At run time it is the number it was, so dating costs nothing.
    expect(typeof created).toBe('number');
    expect([typeof wrong, typeof earlier]).toEqual(['number', 'boolean']);
  });
});
