import { describe, expect, it, vi } from 'vitest';
import { Color, expression, featureFilter, latest } from '@maplibre/maplibre-gl-style-spec';
import { dateEvent, senderSeconds, type BoardEntry } from '@navcom/core';
import { ageWords, clockOf, freshness, inDistress, operatorBlips, ownFix, stampOf, watchBlips, BLIP_AGING_SECONDS, BLIP_STALE_SECONDS } from './blips';
import { bearing, compassPoint, middle, offset, onRadar, ringsFor, turning, unwrapTurn } from './geometry';
import { directionsTo } from './directions';
import { blipLayers, ALARM_RING_PX, BROKEN_RING_DOTS } from './blip-layers';
import { compass, headingOf, perFrame, screenAngle, screenHeading } from './compass.svelte';

const NOW = 1_800_000_000;
const penn = { lat: 40.7506, lon: -73.9935 };
const herald = { lat: 40.7497, lon: -73.9877 };
/** How far apart two angles are, either way round, in degrees. */
const gap = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const entry = (over: Partial<BoardEntry>): BoardEntry => ({
  operator: 'pk', callsign: 'Raven', area: 'Midtown', signed_on: NOW - 600, expected_until: NOW + 3600,
  routine_interval: null, routine_due: null, last_contact: NOW - 60, position: null, position_at: null, status: 'active', ...over
});

describe('the watch’s blips', () => {
  it('are everybody on the board who shares where they are, with their state and what they are asking', () => {
    const blips = watchBlips(
      [
        entry({ operator: 'a', callsign: 'Kite', team: 'Rescue Rangers', position: { ...herald, precision_m: 0 }, position_at: NOW - 20 }),
        entry({ operator: 'b', callsign: 'Raven', status: 'distress', position: { ...penn, precision_m: 500 }, position_at: NOW - 5 }),
        entry({ operator: 'c', callsign: 'Quiet' })
      ],
      [{ operator: 'b', callsign: 'Raven', type: 'distress', position: null, at: NOW - 5 }, { operator: 'a', callsign: 'Kite', type: 'assist', position: null, at: NOW - 20 }]
    );
    expect(blips.map((b) => [b.label, b.team, b.state, b.asking, b.precision_m])).toEqual([
      ['Kite', 'Rescue Rangers', 'out', 'assist', 0],
      ['Raven', null, 'distress', 'distress', 500]
    ]);
  });

  it('include somebody asking from a fix whose sign-on this board has not heard', () => {
    const blips = watchBlips([], [{ operator: 'z', callsign: 'Owl', type: 'distress', position: { ...penn, precision_m: 0 }, at: NOW - 30 }]);
    expect(blips.map((b) => [b.label, b.state])).toEqual([['Owl', 'distress']]);
  });

  /*
   * A Distress from somebody not on this board was drawn with no time: it read fresh for as long as the
   * screen was open, and its panel called it a place on record (map audit LF5, 2026-12-22).
   */
  it('date somebody asking off the board by their signal, or by their fix where it is older, and let it age', () => {
    const ask = { operator: 'z', callsign: 'Owl', type: 'distress', position: { ...penn, precision_m: 0 }, at: NOW - 30 };
    const [b] = watchBlips([], [ask]);
    expect(b!.at).toBe(NOW - 30);
    expect(ageWords(b!, NOW)).toBe('30s ago');
    expect(freshness(b!, NOW + BLIP_STALE_SECONDS)).toBe('stale');
    // Sent before this board was listening: dated by when they sent it.
    expect(watchBlips([], [{ ...ask, before: NOW - 400 }])[0]!.at).toBe(NOW - 400);
    // Their fix taken earlier than the signal: the fix's own time. Never later than the signal.
    expect(watchBlips([], [{ ...ask, position: { ...penn, precision_m: 0, at: NOW - 900 } }])[0]!.at).toBe(NOW - 900);
    expect(watchBlips([], [{ ...ask, position: { ...penn, precision_m: 0, at: NOW + 900 } }])[0]!.at).toBe(NOW - 30);
  });

  it('read a person with no time as unknown and hollow, and only a place on record as having none', () => {
    const person = { id: 'x', kind: 'operator', label: 'Owl', team: null, lat: penn.lat, lon: penn.lon, precision_m: 0, at: null, state: 'distress', asking: 'distress' } as const;
    expect(freshness(person, NOW)).toBe('stale');
    expect(ageWords(person, NOW)).toBe('unknown');
    const place = { ...person, id: 'p', kind: 'place', state: null, asking: null } as const;
    expect(freshness(place, NOW)).toBe('fresh');
    expect(ageWords(place, NOW)).toBeNull();
  });
});

describe('an operator’s blips', () => {
  it('are themselves, the peers who share, and where they are going, and nobody else', () => {
    const blips = operatorBlips(
      { ...penn, precision_m: 0 },
      NOW,
      [
        { pubkey: 'p', callsign: 'Kite', heard: NOW - 30, fixAt: NOW - 30, payload: { position: { ...herald, precision_m: 500 } } },
        { pubkey: 'q', callsign: 'Quiet', heard: NOW - 30, fixAt: null, payload: {} }
      ],
      () => 'out',
      { id: 'new-york-daytime-1', name: 'Drop-in, W 30th St', lat: 40.749, lon: -73.995 }
    );
    expect(blips.map((b) => [b.kind, b.label])).toEqual([['self', 'You'], ['operator', 'Kite'], ['place', 'Drop-in, W 30th St']]);
  });

  it('fade from a minute, and go hollow when nothing has been heard for five', () => {
    // The numbers the prose says: map.md §9 and the radar say them in words, and the test below reads them.
    expect([BLIP_AGING_SECONDS, BLIP_STALE_SECONDS]).toEqual([60, 300]);
    const [b] = operatorBlips(null, NOW, [{ pubkey: 'p', callsign: 'Kite', heard: NOW - 10, fixAt: NOW - 10, payload: { position: { ...herald, precision_m: 0 } } }], () => 'out', null);
    expect(freshness(b!, NOW)).toBe('fresh');
    expect(freshness(b!, NOW + 90)).toBe('aging');
    expect(freshness(b!, NOW - 10 + BLIP_STALE_SECONDS - 1)).toBe('aging');
    expect(freshness(b!, NOW - 10 + BLIP_STALE_SECONDS)).toBe('stale');
  });

  /*
   * A peer left the map at three missed heartbeats, before the five minutes to hollow, so a phone that
   * stopped vanished rather than staying where it was last heard (map audit LC4, 2026-12-22).
   */
  it('keep a peer heard long ago where they were last heard, hollow, with the time and nothing more', () => {
    const heard = Math.floor(new Date(2026, 11, 22, 23, 41).getTime() / 1000);
    const later = heard + 25 * 60;
    const [b] = operatorBlips(null, later, [{ pubkey: 'p', callsign: 'Kite', heard, fixAt: heard, payload: { position: { ...herald, precision_m: 0 } } }], () => 'unheard', null);
    expect(b).toMatchObject({ label: 'Kite', lat: herald.lat, lon: herald.lon, at: heard, state: 'out' });
    expect(freshness(b!, later)).toBe('stale');
    expect(ageWords(b!, later)).toBe('last heard 23:41');
    expect(stampOf(b!, freshness(b!, later), later)).toBe('23:41');
    // While current, the age, and no time beside the name.
    expect(ageWords(b!, heard + 90)).toBe('90s ago');
    expect(stampOf(b!, freshness(b!, heard + 90), heard + 90)).toBeNull();
    // A time of day stops saying which night after twelve hours.
    expect(ageWords(b!, heard + 14 * 3600)).toBe('last heard 14 h ago');
    for (const t of [heard + 30, heard + 200, later, heard + 14 * 3600]) {
      expect(`${ageWords(b!, t)} ${stampOf(b!, freshness(b!, t), t)}`).not.toMatch(/missing|lost|late|absent|gone|overdue/i);
    }
  });
});

/*
 * Your own blip read "0s ago" at every tick, dated now rather than by its fix, so a phone that had
 * lost its GPS drew you where you had been as where you are; and the page never said that the phone
 * had refused, or had no fix (map audit LC3, 2026-12-22).
 */
/*
 * A peer's blip was dated by when their heartbeat was heard, whatever the fix it carried: a fix kept while
 * their phone was locked, or from a GPS that had stopped, went out on every beat and read as current
 * (map audit LF4, the peers' side, 2026-12-22).
 */
describe('a peer’s blip', () => {
  /**
   * A peer as presence holds one [presence.svelte.ts]: their heartbeat stamped `stamp` on their clock,
   * heard live at `heard` on this one, carrying a fix stamped `fixAt` on theirs, dated by core
   * `dateEvent`.
   */
  const peer = (heard: number, stamp: number, fixAt: unknown, now = NOW) => {
    const dated = dateEvent({
      created_at: senderSeconds(stamp),
      received: { wall: heard, mono: heard },
      stored: false,
      self: null,
      d_last: null,
      ...(fixAt === undefined ? {} : { fixAt })
    });
    const p = { pubkey: 'p', callsign: 'Kite', heard: dated.sent.wall, fixAt: dated.fix?.wall ?? null };
    const position = { ...herald, precision_m: 0, ...(fixAt === undefined ? {} : { at: fixAt }) };
    return operatorBlips(null, now, [{ ...p, payload: { position } }], () => 'out', null)[0]!;
  };

  it('is dated by when their phone took the fix, measured on their own clock', () => {
    // Heard now, from a phone a minute slow, carrying a fix it took half an hour before sending.
    const slow = NOW - 60;
    const b = peer(NOW, slow, slow - 1800);
    expect(b.at).toBe(NOW - 1800);
    expect(freshness(b, NOW)).toBe('stale');
  });

  it('is not drawn old, or new, because their clock is off', () => {
    expect(peer(NOW, NOW - 60, NOW - 60).at).toBe(NOW);
    expect(peer(NOW, NOW + 600, NOW + 590).at).toBe(NOW - 10);
    // Ten minutes slow is past what a relay keeping strfry's rules takes: on one that took it, it reads
    // older by what is past 75 s, never younger (R5).
    expect(peer(NOW, NOW - 600, NOW - 600).at).toBe(NOW - 525);
  });

  it('is never dated later than they were heard, and a fix with no time it can be read by is unknown', () => {
    expect(peer(NOW - 30, NOW - 30, NOW - 30 + 100).at).toBe(NOW - 30);
    // Stamped an hour after its own message is not a time at all (Adv F9); none at all, no age (Adv F2).
    for (const fixAt of [NOW + 3600, undefined, 'x', Number.NaN]) {
      const b = peer(NOW - 30, NOW - 30, fixAt);
      expect(b.at, String(fixAt)).toBeNull();
      expect(freshness(b, NOW)).toBe('stale');
      expect(ageWords(b, NOW)).toBe('unknown');
    }
  });

  it('says a fix from a time when they were heard since, and last heard when they were not', () => {
    const t = Math.floor(new Date(2026, 11, 22, 23, 11).getTime() / 1000);
    const heardNow = peer(t + 1800, t + 1800, t, t + 1800);
    expect(ageWords(heardNow, t + 1800)).toBe('fix from 23:11');
    const silent = operatorBlips(null, t + 1800, [{ pubkey: 'p', callsign: 'Kite', heard: t, fixAt: t, payload: { position: { ...herald, precision_m: 0, at: t } } }], () => 'unheard', null)[0]!;
    expect(ageWords(silent, t + 1800)).toBe('last heard 23:11');
  });
});

describe('your own blip', () => {
  it('is dated by when the phone took its fix, and goes hollow when no new one comes', () => {
    const [you] = operatorBlips({ ...penn, precision_m: 0, at: NOW - BLIP_STALE_SECONDS - 60 }, NOW, [], () => 'out', null);
    expect(you!.at).toBe(NOW - BLIP_STALE_SECONDS - 60);
    expect(freshness(you!, NOW)).toBe('stale');
  });

  it('is never dated later than now, whatever the fix says', () => {
    const [you] = operatorBlips({ ...penn, precision_m: 0, at: NOW + 3600 }, NOW, [], () => 'out', null);
    expect(you!.at).toBe(NOW);
  });

  it('says when the phone refused, when no fix comes, and when the last is old, and nothing while it is current', () => {
    const at = Math.floor(new Date(2026, 11, 22, 23, 41).getTime() / 1000);
    expect(clockOf(at)).toBe('23:41');
    expect(ownFix({ denied: false, unavailable: false, at }, at + 30)).toBeNull();
    expect(ownFix({ denied: false, unavailable: false, at: null }, at)).toBeNull();
    expect(ownFix({ denied: false, unavailable: false, at }, at + BLIP_STALE_SECONDS)).toEqual({
      value: 'No new fix since 23:41', tone: 'cold', sub: 'your mark is where you were then'
    });
    expect(ownFix({ denied: false, unavailable: true, at }, at + 30)).toEqual({ value: 'No new fix since 23:41', tone: 'warn', sub: 'weak signal or indoors' });
    expect(ownFix({ denied: false, unavailable: true, at: null }, at)).toEqual({ value: 'No fix', tone: 'warn', sub: 'weak signal or indoors' });
    expect(ownFix({ denied: true, unavailable: false, at: null }, at)?.value).toBe('Refused');
    expect(ownFix({ denied: true, unavailable: false, at }, at + 30)?.sub).toContain('no new fix since 23:41');
    // A clock time no longer says which night: past twelve hours, how long.
    expect(ownFix({ denied: false, unavailable: false, at }, at + 14 * 3600)?.value).toBe('No fix for 14 h');
  });

  it('says it in five words or fewer, and never that anything is wrong with anybody', async () => {
    const { wordCount } = await import('../terminal/panel');
    const at = NOW - 20 * 3600;
    for (const s of [
      { denied: true, unavailable: false, at },
      { denied: false, unavailable: true, at },
      { denied: false, unavailable: false, at },
      { denied: false, unavailable: false, at: NOW - BLIP_STALE_SECONDS }
    ]) {
      const said = ownFix(s, NOW)!;
      expect(wordCount(said.value)).toBeLessThanOrEqual(5);
      expect(`${said.value} ${said.sub}`).not.toMatch(/missing|lost|late|absent|overdue|danger/i);
    }
  });
});

/*
 * A time that is not a finite number fails every comparison, so `freshness` read it as younger than a
 * minute: fresh, for as long as the screen was open, with `NaN:NaN` beside it once anything else read it
 * (map audit RC42, 2026-12-22). Every reader of a blip's age, over every kind of time that is not one.
 */
describe('a fix whose time is not a number', () => {
  const NOT_A_TIME: unknown[] = [NaN, Infinity, -Infinity, '1800000000', undefined, true, {}, [NOW], Number.MAX_VALUE * 2];
  const CLOCKS = [NOW, NOW + BLIP_STALE_SECONDS, NOW + 14 * 3600, 0, -1];
  const blip = (kind: 'self' | 'operator' | 'place', at: unknown, over: Record<string, unknown> = {}) =>
    ({ id: 'x', kind, label: 'Owl', team: null, ...penn, precision_m: 0, at, state: kind === 'place' ? null : 'out', asking: null, ...over }) as never;
  const said = (...parts: unknown[]) => expect(parts.map(String).join(' ')).not.toMatch(/NaN|Infinity|undefined|object/);

  it('is unknown and hollow for a person, at any clock, and never fresh', () => {
    for (const at of NOT_A_TIME)
      for (const now of CLOCKS)
        for (const kind of ['self', 'operator'] as const)
          for (const over of [{}, { state: 'overdue' }, { state: 'distress', asking: 'distress' }, { heard: now }]) {
            const b = blip(kind, at, over);
            const what = `${kind} ${String(at)} at ${now} ${JSON.stringify(over)}`;
            const f = freshness(b, now);
            expect(f, what).toBe('stale');
            expect(ageWords(b, now), what).toBe('unknown');
            expect(stampOf(b, f, now), what).toBe('unknown');
          }
  });

  it('is unknown when the clock reading it is not one, whatever the fix says', () => {
    for (const now of [NaN, Infinity, -Infinity]) {
      const b = blip('operator', NOW);
      expect(freshness(b, now)).toBe('stale');
      expect(ageWords(b, now)).toBe('unknown');
      expect(stampOf(b, 'stale', now)).toBe('unknown');
    }
  });

  it('leaves a place on record without an age, as one with no time', () => {
    for (const at of [null, ...NOT_A_TIME]) {
      const b = blip('place', at);
      expect(freshness(b, NOW)).toBe('fresh');
      expect(ageWords(b, NOW)).toBeNull();
      expect(stampOf(b, 'stale', NOW)).toBeNull();
    }
  });

  it('says nothing about your own fix it cannot read, and never a number that is not one', () => {
    for (const at of NOT_A_TIME)
      for (const now of CLOCKS)
        for (const denied of [true, false])
          for (const unavailable of [true, false]) {
            const out = ownFix({ denied, unavailable, at: at as never }, now);
            // Read as a phone with no fix yet: exactly what it says with none.
            expect(out, `${String(at)} at ${now}`).toEqual(ownFix({ denied, unavailable, at: null }, now));
            if (out) said(out.value, out.sub ?? '');
          }
  });

  it('reads every blip the map builds as unknown where it could not be dated, never as current', () => {
    for (const at of NOT_A_TIME) {
      const fix = { ...herald, precision_m: 0, at } as never;
      const blips = [
        ...operatorBlips(fix, NOW, [{ pubkey: 'p', callsign: 'Kite', heard: NOW, fixAt: at as never, payload: { position: fix } }], () => 'out', null),
        ...watchBlips([], [{ operator: 'z', callsign: 'Owl', type: 'distress', position: fix, at: NOW, before: at as never }])
      ];
      expect(blips.length).toBe(3);
      for (const b of blips.filter((b) => !(typeof b.at === 'number' && Number.isFinite(b.at)))) {
        // One that could not be dated reads as unknown, never as current.
        expect(freshness(b, NOW), `${b.id} ${String(at)}`).toBe('stale');
      }
      for (const b of blips) said(ageWords(b, NOW), stampOf(b, freshness(b, NOW), NOW));
    }
  });
});

describe('the prose about a blip’s age', () => {
  it('says the thresholds the code has', async () => {
    const { readFileSync } = await import('node:fs');
    const map = readFileSync(new URL('../../../../docs/design/map.md', import.meta.url), 'utf8');
    const radar = readFileSync(new URL('../components/map/Radar.svelte', import.meta.url), 'utf8');
    const words = ['zero', 'a minute', 'two', 'three', 'four', 'five', 'six'];
    const said = `hollow once nothing has been heard for ${words[BLIP_STALE_SECONDS / 60]}`;
    expect(map.replace(/\s+/g, ' ')).toContain(`fades from ${words[BLIP_AGING_SECONDS / 60]}, and is ${said}`);
    expect(radar.replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ')).toContain(`fading from ${words[BLIP_AGING_SECONDS / 60]}, then ${said}`);
  });
});

describe('where one point is from another', () => {
  it('measures east and north, and the bearing, at street scale', () => {
    const o = offset(penn, herald);
    expect(o.east).toBeGreaterThan(450);
    expect(o.east).toBeLessThan(510);
    expect(o.north).toBeLessThan(-80);
    expect(compassPoint(bearing(penn, herald))).toBe('E');
    expect(compassPoint(bearing(herald, penn))).toBe('W');
    expect(compassPoint(359)).toBe('N');
  });

  it('chooses three rings a person can read, the last clear of the farthest blip', () => {
    expect(ringsFor(420)).toEqual([100, 250, 500]);
    expect(ringsFor(480)).toEqual([250, 500, 1_000]);
    expect(ringsFor(600)).toEqual([250, 500, 1_000]);
    expect(ringsFor(0)).toEqual([50]);
    expect(ringsFor(1e9)).toEqual([5_000, 10_000, 25_000]);
  });

  it('finds the middle of a laptop’s blips, and none of nothing', () => {
    expect(middle([penn, herald])!.lat).toBeCloseTo((penn.lat + herald.lat) / 2, 6);
    expect(middle([])).toBeNull();
  });
});

describe('the blips over the streets, as MapLibre paints them', () => {
  // The fallbacks streets.ts reads when the page has no tokens; distinct, as the real ones are.
  const colours = { station: '#7fbf7f', oncall: '#e0a030', alarm: '#e04030', ink: '#e8e8e8', ground: '#0b0e12', muted: '#8a8f98' };
  const layers = blipLayers(colours, 'Noto Sans Medium') as unknown as { id: string; filter?: unknown; paint: Record<string, unknown> }[];
  const layer = (id: string) => layers.find((l) => l.id === id)!;
  const rgba = (c: { r: number; g: number; b: number; a: number }) => [c.r, c.g, c.b, c.a].map((v) => v.toFixed(3)).join();
  type Painted = number | string | number[];
  /** A circle layer's paint property for one feature, as MapLibre evaluates it; its default where the layer sets none. */
  const paintOf = (id: string, property: string, properties: Record<string, string | boolean>): Painted => {
    const spec = (latest as unknown as Record<string, Record<string, { default?: unknown }>>)['paint_circle']![property]!;
    // As MapLibre parses a layer's paint: where it is in the style, and the property's own spec, so its types are checked too.
    const made = expression.createExpression(layer(id).paint[property] ?? spec.default, `layers.${id}.paint.${property}`, spec as never);
    if (made.result !== 'success') throw new Error(JSON.stringify(made.value));
    const out = made.value.evaluate({ zoom: 15 }, { type: 'Point', properties } as never) as number | string | Color | number[];
    // A colour literal comes back as written; MapLibre parses it where it paints, and so does this.
    return typeof out === 'number' || Array.isArray(out) ? out : rgba(typeof out === 'string' ? Color.parse(out)! : out);
  };
  const paint = (property: 'circle-color' | 'circle-stroke-color' | 'circle-stroke-width', properties: Record<string, string | boolean>) =>
    paintOf('blip', property, properties);
  /** Whether a layer draws a feature at all, by its filter as MapLibre reads it. */
  const draws = (id: string, properties: Record<string, string | boolean>) =>
    featureFilter(layer(id).filter as never, `layers.${id}.filter`).filter({ zoom: 15 } as never, { type: 1, properties } as never);
  const ground = rgba(Color.parse(colours.ground)!);
  const muted = rgba(Color.parse(colours.muted)!);
  const alarm = rgba(Color.parse(colours.alarm)!);
  const every = ['self', 'operator', 'place'].flatMap((kind) =>
    ['', 'out', 'overdue', 'distress'].flatMap((state) =>
      ['', 'assist', 'distress'].flatMap((asking) =>
        ['fresh', 'aging', 'stale'].flatMap((fresh) => [true, false].map((selected) => ({ kind, state, asking, fresh, selected })))
      )
    )
  );
  const inDistressOf = (b: (typeof every)[number]) =>
    inDistress({ state: (b.state || null) as never, asking: (b.asking || null) as never });

  it('never paints a blip ground on ground, in any state', () => {
    for (const b of every) {
      const fill = paint('circle-color', b);
      const stroke = paint('circle-stroke-color', b);
      const width = paint('circle-stroke-width', b) as number;
      const seen = fill !== ground || (stroke !== ground && width >= 2);
      expect(seen, JSON.stringify(b)).toBe(true);
    }
  });

  it('draws somebody gone quiet as a hollow ring in the muted grey, two pixels or more', () => {
    for (const b of every.filter((b) => b.fresh === 'stale' && b.kind !== 'place' && !b.selected && !inDistressOf(b))) {
      expect(paint('circle-color', b), JSON.stringify(b)).toBe(ground);
      expect(paint('circle-stroke-color', b), JSON.stringify(b)).toBe(muted);
      expect(paint('circle-stroke-width', b) as number, JSON.stringify(b)).toBeGreaterThanOrEqual(2);
    }
  });

  /*
   * Freshness was tested before Distress, so a Distress whose phone sent no new fix was painted ground
   * with a grey edge: the sealed channel drawn as somebody gone quiet (map audit RC4, 2026-12-22).
   */
  it('paints a Distress in the alarm, whole and unfaded, however old its fix', () => {
    const distress = every.filter(inDistressOf);
    expect(new Set(distress.map((b) => b.fresh))).toEqual(new Set(['fresh', 'aging', 'stale']));
    for (const b of distress.filter((b) => b.kind !== 'place')) {
      const what = JSON.stringify(b);
      expect(paint('circle-color', b), what).toBe(alarm);
      expect(paintOf('blip', 'circle-opacity', b), what).toBe(1);
      expect(paintOf('blip', 'circle-stroke-opacity', b), what).toBe(1);
      if (!b.selected) expect(paint('circle-stroke-color', b), what).not.toBe(muted);
    }
  });

  it('rings an ask of Distress in the alarm at every age, whole while current and broken once old, never fainter', () => {
    const broken = Array.from({ length: BROKEN_RING_DOTS }, (_, i) => `alarm-old-${i}`);
    for (const b of every.filter((b) => b.asking === 'distress')) {
      const what = JSON.stringify(b);
      const old = b.fresh === 'stale';
      expect(draws('alarm', b), what).toBe(!old);
      for (const id of broken) expect(draws(id, b), `${id} ${what}`).toBe(old);
      // Whichever is drawn is the alarm at full strength.
      expect(paintOf('alarm', 'circle-stroke-color', b), what).toBe(alarm);
      expect(paintOf('alarm', 'circle-stroke-opacity', b), what).toBe(1);
      expect(paintOf('alarm', 'circle-stroke-width', b) as number, what).toBeGreaterThanOrEqual(2.5);
      for (const id of broken) {
        expect(paintOf(id, 'circle-color', b), `${id} ${what}`).toBe(alarm);
        expect(paintOf(id, 'circle-opacity', b), `${id} ${what}`).toBe(1);
        // Each dot wider than the whole ring's stroke, so the broken ring carries no less of the alarm.
        expect((paintOf(id, 'circle-radius', b) as number) * 2, `${id} ${what}`).toBeGreaterThan(paintOf('alarm', 'circle-stroke-width', b) as number);
      }
    }
    // Nobody else is ringed, at any age.
    for (const b of every.filter((b) => b.asking !== 'distress')) {
      expect(draws('alarm', b)).toBe(false);
      for (const id of broken) expect(draws(id, b)).toBe(false);
    }
    // The dots lie on the whole ring's circle, around it.
    const at = broken.map((id) => layer(id).paint['circle-translate'] as [number, number]);
    for (const [x, y] of at) expect(Math.hypot(x, y)).toBeCloseTo(ALARM_RING_PX, 6);
    expect(new Set(at.map(([x, y]) => Math.round((Math.atan2(y, x) * 180) / Math.PI))).size).toBe(BROKEN_RING_DOTS);
  });
});

describe('the radar, north up and heading up', () => {
  /** A point `metres` from `from` at `deg` clockwise from north: the inverse of `offset`, near enough. */
  const toward = (from: { lat: number; lon: number }, deg: number, metres: number) => {
    const rad = Math.PI / 180;
    const lat = from.lat + (metres * Math.cos(deg * rad)) / 6_371_000 / rad;
    const lon = from.lon + (metres * Math.sin(deg * rad)) / (6_371_000 * Math.cos(((from.lat + lat) / 2) * rad)) / rad;
    return { lat, lon };
  };
  /** Where on the screen a point is, in degrees clockwise from the top, with SVG's y pointing down. */
  const onScreen = (p: { x: number; y: number }) => ((Math.atan2(p.x, -p.y) * 180) / Math.PI + 360) % 360;

  it('puts dead ahead at the top and a quarter turn clockwise on the right, at every heading', () => {
    for (let heading = 0; heading < 360; heading++) {
      for (const [turn, where] of [[0, 'top'], [90, 'right'], [180, 'bottom'], [270, 'left']] as const) {
        const p = onRadar(penn, toward(penn, heading + turn, 300), heading, 0.1, 92);
        expect(gap(onScreen(p), turn), `heading ${heading}, target ${where}`).toBeLessThan(0.01);
        expect(Math.hypot(p.x, p.y)).toBeCloseTo(30, 1);
      }
    }
  });

  it('agrees with its own N, which SVG turns by rotate(-heading)', () => {
    for (let heading = 0; heading < 360; heading += 7) {
      const t = (-heading * Math.PI) / 180;
      // rotate(t) about the middle, applied to the N drawn at the top, (0, -1).
      const n = { x: -(-1) * Math.sin(t), y: -1 * Math.cos(t) };
      const north = onRadar(penn, toward(penn, 0, 300), heading, 0.1, 92);
      expect(gap(onScreen(north), onScreen(n)), `heading ${heading}`).toBeLessThan(0.01);
    }
  });

  it('north up is a heading of nothing: north at the top, east on the right', () => {
    const up = onRadar(penn, toward(penn, 0, 300), null, 0.1, 92);
    const east = onRadar(penn, toward(penn, 90, 300), null, 0.1, 92);
    expect(up.x).toBeCloseTo(0, 6);
    expect(up.y).toBeCloseTo(-30, 1);
    expect(east.x).toBeCloseTo(30, 1);
    expect(east.y).toBeCloseTo(0, 6);
    expect(onRadar(penn, herald, null, 0.1, 92)).toEqual(onRadar(penn, herald, 0, 0.1, 92));
  });

  it('holds anybody past the last ring at its edge, still pointing their way', () => {
    const far = onRadar(penn, toward(penn, 135, 5_000), 45, 0.1, 92);
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(92, 6);
    expect(gap(onScreen(far), 90)).toBeLessThan(0.01);
  });
});

describe('Go’s arrow, turning past north', () => {

  it('turns the short way: 359° to 1° is 2°, and back', () => {
    expect(unwrapTurn(359, 1)).toBe(361);
    expect(unwrapTurn(1, 359)).toBe(-1);
    expect(unwrapTurn(725, 10)).toBe(730);
    expect(unwrapTurn(null, 270)).toBe(270);
  });

  it('always lands on the angle asked for, never more than half a turn from the last', () => {
    for (const from of [-725, -181, -1, 0, 0.5, 179, 180, 181, 359, 360, 1_081]) {
      for (let to = -360; to <= 720; to += 3) {
        const got = unwrapTurn(from, to);
        expect(gap(got, to), `${from} → ${to}`).toBeLessThan(1e-9);
        expect(Math.abs(got - from), `${from} → ${to}`).toBeLessThanOrEqual(180);
      }
    }
  });

  it('follows a phone turned slowly through north without a full spin, and starts over with nothing to point at', () => {
    const turn = turning();
    const way = 0;
    let last = turn(way - 350)!;
    for (const heading of [352, 355, 358, 359, 0, 1, 3, 6, 10, 6, 1, 359, 354]) {
      const next = turn(way - heading)!;
      expect(Math.abs(next - last), `heading ${heading}`).toBeLessThan(10);
      last = next;
    }
    expect(turn(null)).toBeNull();
    expect(turn(90)).toBe(90);
  });
});

describe('directions, handed to the phone’s own map', () => {
  it('names a place and never a person, walking', () => {
    const place = directionsTo({ lat: 40.749, lon: -73.995 }, 'Drop-in, W 30th St');
    expect(place[0]!.href).toBe('geo:40.749000,-73.995000?q=40.749000,-73.995000(Drop-in%2C%20W%2030th%20St)');
    expect(place.map((h) => h.label)).toEqual(['Your map app', 'Apple Maps', 'Google Maps', 'OpenStreetMap']);
    expect(place.find((h) => h.label === 'Google Maps')!.href).toContain('travelmode=walking');
    const person = directionsTo({ lat: 40.7497, lon: -73.9877 });
    expect(person.map((h) => h.href).join(' ')).not.toMatch(/\(/);
  });
});

describe('which way the phone faces', () => {
  it('reads iOS’s compass heading, and an absolute alpha the other way round, and nothing else', () => {
    expect(headingOf({ webkitCompassHeading: 90 })).toBe(90);
    expect(headingOf({ absolute: true, alpha: 90 })).toBe(270);
    expect(headingOf({ absolute: false, alpha: 90 })).toBeNull();
    expect(headingOf({})).toBeNull();
  });

  it('takes the screen’s own turn from the standard angle, else the old one iOS had, else upright', () => {
    expect(screenAngle({ screen: { orientation: { angle: 270 } }, orientation: -90 })).toBe(270);
    expect(screenAngle({ screen: {}, orientation: 90 })).toBe(90);
    expect(screenAngle({ orientation: -90 })).toBe(-90);
    expect(screenAngle({})).toBe(0);
  });

  it('turned on its side, faces where the screen’s top points, not the phone’s top edge', () => {
    // Facing north with the screen upright, a quarter turn anticlockwise or clockwise, or upside down:
    // the phone's top edge swings round, and the heading the person sees stays north.
    for (const [device, angle] of [[0, 0], [270, 90], [90, 270], [90, -90], [180, 180]] as const) {
      expect(screenHeading(device, angle), `${device} at ${angle}`).toBe(0);
    }
    for (let device = 0; device < 360; device++) {
      for (const angle of [0, 90, 180, 270, -90]) {
        const h = screenHeading(device, angle);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(360);
        expect(gap(h, device + angle)).toBeLessThan(1e-9);
      }
    }
    // Upright, nothing changes: what the phone read is what is drawn.
    expect(screenHeading(headingOf({ absolute: true, alpha: 90 })!, screenAngle({}))).toBe(270);
  });

  it('draws a burst of readings once, the last of them, at the next frame, and none after stopping', () => {
    const queued: (() => void)[] = [];
    const drawn: number[] = [];
    const frames = perFrame<number>(
      (h) => drawn.push(h),
      (run) => queued.push(run),
      (id) => (queued[id - 1] = () => {})
    );
    for (const h of [10, 11, 12, 13, 14]) frames.push(h);
    expect(queued).toHaveLength(1);
    expect(drawn).toEqual([]);
    queued.shift()!();
    expect(drawn).toEqual([14]);
    frames.push(20);
    frames.push(21);
    frames.stop();
    queued.forEach((run) => run());
    expect(drawn).toEqual([14]);
  });

  it('once started, draws a phone on its side by its screen, once a frame, and stops clean', async () => {
    const frames: (() => void)[] = [];
    const win = Object.assign(new EventTarget(), { DeviceOrientationEvent: class {}, ondeviceorientationabsolute: null, screen: { orientation: { angle: 90 } } });
    vi.stubGlobal('window', win);
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    try {
      expect(await compass.start()).toBe(true);
      // The top edge faces west (alpha 90 is 270°); a quarter turn anticlockwise, the screen faces north.
      for (const alpha of [80, 85, 90]) win.dispatchEvent(Object.assign(new Event('deviceorientationabsolute'), { absolute: true, alpha }));
      expect(compass.heading).toBeNull();
      expect(frames).toHaveLength(1);
      frames.shift()!();
      expect(compass.heading).toBe(0);
      compass.stop();
      expect(compass.heading).toBeNull();
    } finally {
      compass.stop();
      vi.unstubAllGlobals();
    }
  });
});

describe('the street extracts', () => {
  it('each carries the day it was built, so a new extract is a new file the host may cache forever', async () => {
    const { STREET_AREAS } = await import('./tiles');
    const vercel = JSON.parse((await import('node:fs')).readFileSync(new URL('../../../../vercel.json', import.meta.url), 'utf8'));
    for (const a of STREET_AREAS) expect(a.url).toContain(`${a.id}-${a.built.replaceAll('-', '')}`);
    expect(new Set(STREET_AREAS.map((a) => a.url)).size).toBe(STREET_AREAS.length);
    const rule = (vercel.headers as { source: string; headers: { key: string; value: string }[] }[]).find((h) => h.source === '/tiles/(.*)');
    expect(rule?.headers.find((h) => h.key === 'cache-control')?.value).toMatch(/immutable/);
  });

  it('are on disk at the size and digest the app checks a save against', async () => {
    const { STREET_AREAS } = await import('./tiles');
    const { readFileSync, statSync } = await import('node:fs');
    const { createHash } = await import('node:crypto');
    for (const a of STREET_AREAS) {
      const file = new URL(`../../../static${a.url}`, import.meta.url);
      expect(statSync(file).size, a.id).toBe(a.bytes);
      expect(createHash('sha256').update(readFileSync(file)).digest('hex'), a.id).toBe(a.sha256);
    }
  });

  it('give a point the borough it is in, by the river too, and nothing outside the city', async () => {
    const { areaAt } = await import('./tiles');
    const at = (lat: number, lon: number) => areaAt({ lat, lon })?.id ?? null;
    expect(at(40.758, -73.9855)).toBe('manhattan'); // Times Square
    expect(at(40.6928, -73.9903)).toBe('brooklyn'); // Borough Hall, inside Manhattan's box by a hair
    expect(at(40.7675, -73.833)).toBe('queens'); // Flushing
    expect(at(40.8448, -73.8648)).toBe('bronx'); // Parkchester
    expect(at(40.6437, -74.0736)).toBe('staten-island'); // St George, beside the New Jersey box
    expect(at(40.7178, -74.0431)).toBe('new-jersey'); // Jersey City
    expect(at(40.7357, -74.1724)).toBe('new-jersey'); // Newark
    expect(at(40.7062, -73.6187)).toBe(null); // Hempstead, Long Island
  });
});

describe('where two areas’ boxes overlap (LF1)', () => {
  // Each extract is the whole of its box cut from one build, so every box that holds a place has its streets.
  const WALL_ST = { lat: 40.7069, lon: -74.0113 };
  const CITY_HALL = { lat: 40.7128, lon: -74.006 };
  const BOROUGH_HALL = { lat: 40.6929, lon: -73.9904 };
  const LIC = { lat: 40.7447, lon: -73.9485 };
  const TIMES_SQUARE = { lat: 40.758, lon: -73.9855 };
  /** The z15 tile a point is on, as MapLibre asks for it. */
  const tileAt = (p: { lat: number; lon: number }, z = 15): [number, number, number] => {
    const n = 2 ** z;
    const r = (p.lat * Math.PI) / 180;
    return [z, Math.floor(((p.lon + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
  };

  it('reads Lower Manhattan as saved with only Manhattan saved, though Brooklyn’s box is deeper there', async () => {
    const { areaAt, savedAt, offersAt } = await import('./tiles');
    // The guess that misfiled it is still the guess; it no longer decides what is saved.
    expect(areaAt(WALL_ST)?.id).toBe('brooklyn');
    for (const p of [WALL_ST, CITY_HALL]) {
      expect(savedAt(p, ['manhattan'])?.id).toBe('manhattan');
      expect(offersAt(p, ['manhattan'])).toEqual([]);
    }
    // And Long Island City, deeper in Manhattan's box, with only Queens saved.
    expect(savedAt(LIC, ['queens'])?.id).toBe('queens');
  });

  it('offers every area that would have the streets, the deepest first, rather than one wrong one', async () => {
    const { offersAt } = await import('./tiles');
    expect(offersAt(BOROUGH_HALL, []).map((a) => a.id)).toEqual(['brooklyn', 'manhattan']);
    expect(offersAt(CITY_HALL, []).map((a) => a.id)).toEqual(['brooklyn', 'manhattan']);
    expect(offersAt(TIMES_SQUARE, []).map((a) => a.id)).toEqual(['manhattan']);
    expect(offersAt(TIMES_SQUARE, ['brooklyn']).map((a) => a.id)).toEqual(['manhattan']);
  });

  it('reads a tile from a saved archive whose box holds it before one from navcom.app', async () => {
    const { STREET_AREAS, holderOf, tileEdges } = await import('./tiles');
    const archives = (saved: string[]) => STREET_AREAS.map((a) => ({ bbox: a.bbox, saved: saved.includes(a.id) }));
    const id = (i: number) => STREET_AREAS[i]?.id ?? null;
    for (const p of [WALL_ST, CITY_HALL]) {
      const tile = tileEdges(...tileAt(p));
      // Only Manhattan saved, and no signal: the Financial District comes from the phone, not a hole.
      expect(id(holderOf(tile, archives(['manhattan'])))).toBe('manhattan');
      // Nothing saved: read from navcom.app, from the box it is deepest in, as before.
      expect(id(holderOf(tile, archives([])))).toBe('brooklyn');
    }
    // A low zoom tile touches every box, and is still read from the phone where one is saved.
    expect(id(holderOf(tileEdges(...tileAt(TIMES_SQUARE, 8)), archives(['staten-island'])))).toBe('staten-island');
    // Nowhere near any of them: nobody's.
    expect(holderOf(tileEdges(...tileAt({ lat: 51.5, lon: -0.12 })), archives(['manhattan']))).toBe(-1);
  });
});
