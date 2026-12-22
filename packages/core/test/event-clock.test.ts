/**
 * One clock inside an event (S2 S-6).
 *
 * Since every ephemeral stamp went on the measured clock, a time a phone kept on its own clock and
 * sealed beside the stamp read off by the whole correction: a check-in from a phone measured ten
 * minutes slow counted from ten minutes before it was pressed, and its fix read ten minutes old. Every
 * time inside an event is now written on the clock its `created_at` is on, so the difference a reader
 * takes is the interval this phone measured.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEALED_TIMES, eventClock, onEventClock, stampOffset, type Moment } from '../src/signing-clock';

/** 2026-12-22 21:00:00 UTC, as this phone's wall clock reads it. */
const WALL = 1_798_059_600_000;
const S = WALL / 1000;

describe('the clock one event is sealed on', () => {
  for (const measured of [null, 90, -600, 20]) {
    it(`puts a moment before the event at the same distance from created_at, measured ${String(measured)}`, () => {
      const clock = eventClock({ offset: stampOffset(measured), measured, wallMs: WALL });
      expect(clock.created_at).toBe(S + stampOffset(measured));
      for (const ago of [0, 1, 45, 600, 3600]) expect(clock.created_at - clock.past(S - ago)).toBe(ago);
      // A deadline moves by the stamp's offset: what was left is what is left.
      for (const ahead of [0, 60, 7200]) expect(clock.ahead(S + ahead) - clock.created_at).toBe(ahead);
    });
  }

  it('never puts a moment after the event, whatever the wall clock said of it', () => {
    const clock = eventClock({ offset: 90, measured: 90, wallMs: WALL });
    expect(clock.past(S + 3600)).toBe(clock.created_at);
  });

  it('hands back a time that is not one as it came, for a reader to read as unknown', () => {
    const clock = eventClock({ offset: 90, measured: 90, wallMs: WALL });
    for (const bad of [Number.NaN, Infinity, -Infinity]) expect(clock.past(bad)).toBe(bad);
    expect(clock.ahead(Number.NaN)).toBeNaN();
  });

  /*
   * The wall clock can be set under a moment the phone holds: automatic time turned on, as the Distress
   * screen asks. Read by the wall alone a moment from before a set back reads younger than it is.
   */
  describe('a moment this page noted on its monotonic clock', () => {
    const MONO = 5_000_000;
    const noted = (m: Moment) => (at: number) => (at === m.at ? m : undefined);

    it('reads how long ago it was by the monotonic clock when the wall was set back since', () => {
      // Pressed 300 s ago by the monotonic clock; the wall was set back 600 s since, so it says -300.
      const pressedAt = S + 300;
      const clock = eventClock({ offset: 0, wallMs: WALL, monoMs: MONO, moment: noted({ at: pressedAt, mono: MONO - 300_000 }) });
      expect(clock.created_at - clock.past(pressedAt)).toBe(300);
    });

    it('reads it by the wall when the monotonic clock stopped in sleep', () => {
      // Slept 20 min with the monotonic clock stopped: the wall says 1,200 s, monotonic 0.
      const clock = eventClock({ offset: 0, wallMs: WALL, monoMs: MONO, moment: noted({ at: S - 1200, mono: MONO }) });
      expect(clock.created_at - clock.past(S - 1200)).toBe(1200);
    });

    it('reads it by both ends’ measurements when both undercount', () => {
      // Measured -600 then (the phone was 600 fast), slept 600 s with monotonic time stopped, its wall
      // set back right meanwhile, then measured 0: the wall says 0 s elapsed, monotonic 0, truth 600.
      const at = S;
      const clock = eventClock({ offset: 0, measured: 0, wallMs: WALL, monoMs: MONO, moment: noted({ at, mono: MONO, measured: -600 }) });
      expect(clock.created_at - clock.past(at)).toBe(600);
      // Only where both ends were measured.
      const unmeasured = eventClock({ offset: 0, measured: null, wallMs: WALL, monoMs: MONO, moment: noted({ at, mono: MONO, measured: -600 }) });
      expect(unmeasured.created_at - unmeasured.past(at)).toBe(0);
    });

    it('takes no second from the monotonic clock that the wall did not lose', () => {
      // 40.9 s by the monotonic clock, 40 whole seconds by the wall: the same 40.
      const clock = eventClock({ offset: 0, wallMs: WALL + 900, monoMs: MONO, moment: noted({ at: S - 40, mono: MONO - 40_900 }) });
      expect(clock.created_at - clock.past(S - 40)).toBe(40);
    });
  });
});

describe('a payload put on its event’s clock', () => {
  /** A phone measured 600 s fast: its stamp moves 600 s earlier, and so does everything inside it. */
  const clock = eventClock({ offset: -600, measured: -600, wallMs: WALL });

  it('moves every time a sign-on, a check-in, a fix and a heartbeat carry, and nothing else', () => {
    const sealed = onEventClock(
      {
        callsign: 'Wren',
        area: 'north',
        expected_duration: 3600,
        routine_interval: 1800,
        share_position: true,
        position: { lat: 40.75, lon: -73.99, precision_m: 0, at: S - 40 },
        restated: true as const,
        checked_in_at: S - 900,
        expected_until: S + 3600
      },
      clock
    );
    expect(clock.created_at - sealed.position.at).toBe(40);
    expect(clock.created_at - sealed.checked_in_at).toBe(900);
    expect(sealed.expected_until - clock.created_at).toBe(3600);
    expect(sealed).toMatchObject({ callsign: 'Wren', expected_duration: 3600, routine_interval: 1800, position: { lat: 40.75, lon: -73.99, precision_m: 0 } });

    const beat = onEventClock({ callsign: 'Wren', status: 'out' as const, area: null, until: S + 7200 }, clock);
    expect(beat.until - clock.created_at).toBe(7200);
    const spot = onEventClock({ visibility: 'internal' as const, tags: ['road closed' as const], seen_at: S - 120 }, clock);
    expect(clock.created_at - spot.seen_at).toBe(120);
  });

  it('leaves a fix with no time of its own, and a payload with no times, as they were', () => {
    const fix = { lat: 1, lon: 2, precision_m: 500 };
    expect(onEventClock({ position: fix }, clock)).toEqual({ position: fix });
    expect(onEventClock({ distress_id: 'x' }, clock)).toEqual({ distress_id: 'x' });
    expect(onEventClock({ position: null, area: null }, clock)).toEqual({ position: null, area: null });
  });

  it('never changes the payload it was handed', () => {
    const payload = { position: { lat: 1, lon: 2, precision_m: 0, at: S - 5 }, checked_in_at: S - 5 };
    const before = structuredClone(payload);
    onEventClock(payload, clock);
    expect(payload).toEqual(before);
  });
});

/*
 * A time added to a payload later and missed here is sealed on the phone's own clock beside a stamp on
 * the measured one: the defect this closes, back. So the payload types are read for every field that
 * holds a time, and each must be one `onEventClock` moves.
 */
describe('every time a payload carries', () => {
  const files = ['events/signal.ts', 'events/presence.ts'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'));
  /** `name?: number` fields named as times: `…_at`, `at`, `until`, `since`, `expires`. */
  const timeFields = files.flatMap((src) =>
    [...src.matchAll(/^\s+([a-z_]+)\??:\s*number\b/gm)].map((m) => m[1]!).filter((f) => /(^|_)(at|until|since|expires)$/.test(f))
  );

  it('is found in the payload types', () => {
    expect(timeFields).toEqual(expect.arrayContaining(['at', 'checked_in_at', 'expected_until', 'seen_at', 'since', 'until']));
  });

  it('is one a payload is put on its event’s clock by', () => {
    // `at` is a fix's own, inside `position`, and what a reader keeps of a heartbeat's stamp.
    const moved = new Set(Object.keys(SEALED_TIMES).map((k) => k.replace(/^position\./, '')));
    for (const f of timeFields) expect(moved, `${f} is a time inside a payload that is not moved onto its event's clock`).toContain(f);
  });
});
