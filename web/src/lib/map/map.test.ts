import { describe, expect, it, vi } from 'vitest';
import { Color, expression, latest } from '@maplibre/maplibre-gl-style-spec';
import type { BoardEntry } from '@navcom/core';
import { freshness, operatorBlips, watchBlips, BLIP_STALE_SECONDS } from './blips';
import { bearing, compassPoint, middle, offset, onRadar, ringsFor, turning, unwrapTurn } from './geometry';
import { directionsTo } from './directions';
import { blipLayers } from './blip-layers';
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
      [{ operator: 'b', callsign: 'Raven', type: 'distress', position: null }, { operator: 'a', callsign: 'Kite', type: 'assist', position: null }]
    );
    expect(blips.map((b) => [b.label, b.team, b.state, b.asking, b.precision_m])).toEqual([
      ['Kite', 'Rescue Rangers', 'out', 'assist', 0],
      ['Raven', null, 'distress', 'distress', 500]
    ]);
  });

  it('include somebody asking from a fix whose sign-on this board has not heard', () => {
    const blips = watchBlips([], [{ operator: 'z', callsign: 'Owl', type: 'distress', position: { ...penn, precision_m: 0 } }]);
    expect(blips.map((b) => [b.label, b.state])).toEqual([['Owl', 'distress']]);
  });
});

describe('an operator’s blips', () => {
  it('are themselves, the peers who share, and where they are going, and nobody else', () => {
    const blips = operatorBlips(
      { ...penn, precision_m: 0 },
      NOW,
      [
        { pubkey: 'p', callsign: 'Kite', heard: NOW - 30, payload: { position: { ...herald, precision_m: 500 } } },
        { pubkey: 'q', callsign: 'Quiet', heard: NOW - 30, payload: {} }
      ],
      () => 'out',
      { id: 'new-york-daytime-1', name: 'Drop-in, W 30th St', lat: 40.749, lon: -73.995 }
    );
    expect(blips.map((b) => [b.kind, b.label])).toEqual([['self', 'You'], ['operator', 'Kite'], ['place', 'Drop-in, W 30th St']]);
  });

  it('fade, and go hollow when nothing has been heard for three minutes', () => {
    const [b] = operatorBlips(null, NOW, [{ pubkey: 'p', callsign: 'Kite', heard: NOW - 10, payload: { position: { ...herald, precision_m: 0 } } }], () => 'out', null);
    expect(freshness(b!, NOW)).toBe('fresh');
    expect(freshness(b!, NOW + 90)).toBe('aging');
    expect(freshness(b!, NOW + BLIP_STALE_SECONDS)).toBe('stale');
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
  const blip = blipLayers(colours, 'Noto Sans Medium').find((l) => l.id === 'blip') as { paint: Record<string, unknown> };
  const rgba = (c: { r: number; g: number; b: number; a: number }) => [c.r, c.g, c.b, c.a].map((v) => v.toFixed(3)).join();
  const paint = (property: 'circle-color' | 'circle-stroke-color' | 'circle-stroke-width', properties: Record<string, string | boolean>) => {
    const spec = (latest as unknown as Record<string, Record<string, unknown>>)['paint_circle']![property];
    const made = expression.createExpression(blip.paint[property], spec as never);
    if (made.result !== 'success') throw new Error(JSON.stringify(made.value));
    const out = made.value.evaluate({ zoom: 15 }, { type: 'Point', properties } as never) as number | string | Color;
    // A colour literal comes back as written; MapLibre parses it where it paints, and so does this.
    return typeof out === 'number' ? out : rgba(typeof out === 'string' ? Color.parse(out)! : out);
  };
  const ground = rgba(Color.parse(colours.ground)!);
  const muted = rgba(Color.parse(colours.muted)!);
  const every = ['self', 'operator', 'place'].flatMap((kind) =>
    ['', 'out', 'overdue', 'distress'].flatMap((state) =>
      ['fresh', 'aging', 'stale'].flatMap((fresh) => [true, false].map((selected) => ({ kind, state, asking: '', fresh, selected })))
    )
  );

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
    for (const b of every.filter((b) => b.fresh === 'stale' && b.kind !== 'place' && !b.selected)) {
      expect(paint('circle-color', b), JSON.stringify(b)).toBe(ground);
      expect(paint('circle-stroke-color', b), JSON.stringify(b)).toBe(muted);
      expect(paint('circle-stroke-width', b) as number, JSON.stringify(b)).toBeGreaterThanOrEqual(2);
    }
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
