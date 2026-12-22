import { describe, expect, it } from 'vitest';
import type { BoardEntry } from '@navcom/core';
import { ageWords, clockOf, freshness, operatorBlips, ownFix, stampOf, watchBlips, BLIP_AGING_SECONDS, BLIP_STALE_SECONDS } from './blips';
import { bearing, compassPoint, middle, offset, ringsFor } from './geometry';
import { directionsTo } from './directions';
import { headingOf } from './compass.svelte';

const NOW = 1_800_000_000;
const penn = { lat: 40.7506, lon: -73.9935 };
const herald = { lat: 40.7497, lon: -73.9877 };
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
        { pubkey: 'p', callsign: 'Kite', heard: NOW - 30, payload: { position: { ...herald, precision_m: 500 } } },
        { pubkey: 'q', callsign: 'Quiet', heard: NOW - 30, payload: {} }
      ],
      () => 'out',
      { id: 'new-york-daytime-1', name: 'Drop-in, W 30th St', lat: 40.749, lon: -73.995 }
    );
    expect(blips.map((b) => [b.kind, b.label])).toEqual([['self', 'You'], ['operator', 'Kite'], ['place', 'Drop-in, W 30th St']]);
  });

  it('fade from a minute, and go hollow when nothing has been heard for five', () => {
    // The numbers the prose says: map.md §9 and the radar say them in words, and the test below reads them.
    expect([BLIP_AGING_SECONDS, BLIP_STALE_SECONDS]).toEqual([60, 300]);
    const [b] = operatorBlips(null, NOW, [{ pubkey: 'p', callsign: 'Kite', heard: NOW - 10, payload: { position: { ...herald, precision_m: 0 } } }], () => 'out', null);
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
    const [b] = operatorBlips(null, later, [{ pubkey: 'p', callsign: 'Kite', heard, payload: { position: { ...herald, precision_m: 0 } } }], () => 'unheard', null);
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
  const peer = (heard: number, at: number | undefined, fixAt: number | undefined) =>
    operatorBlips(null, NOW, [{ pubkey: 'p', callsign: 'Kite', heard, ...(at === undefined ? {} : { at }), payload: { position: { ...herald, precision_m: 0, ...(fixAt === undefined ? {} : { at: fixAt }) } } }], () => 'out', null)[0]!;

  it('is dated by when their phone took the fix, measured on their own clock', () => {
    // Heard now, from a phone ten minutes slow, carrying a fix it took half an hour before sending.
    const slow = NOW - 600;
    const b = peer(NOW, slow, slow - 1800);
    expect(b.at).toBe(NOW - 1800);
    expect(freshness(b, NOW)).toBe('stale');
  });

  it('is not drawn old, or new, because their clock is off', () => {
    expect(peer(NOW, NOW - 600, NOW - 600).at).toBe(NOW);
    expect(peer(NOW, NOW + 600, NOW + 590).at).toBe(NOW - 10);
  });

  it('is never dated later than they were heard', () => {
    expect(peer(NOW - 30, NOW - 30, NOW + 3600).at).toBe(NOW - 30);
    // With no time for the message, the older of the fix’s and when they were heard.
    expect(peer(NOW - 30, undefined, NOW - 400).at).toBe(NOW - 400);
    expect(peer(NOW - 30, undefined, NOW + 400).at).toBe(NOW - 30);
    // A fix with no time of its own: when they were heard, as before.
    expect(peer(NOW - 30, NOW - 30, undefined).at).toBe(NOW - 30);
  });

  it('says a fix from a time when they were heard since, and last heard when they were not', () => {
    const t = Math.floor(new Date(2026, 11, 22, 23, 11).getTime() / 1000);
    const heardNow = operatorBlips(null, t + 1800, [{ pubkey: 'p', callsign: 'Kite', heard: t + 1800, at: t + 1800, payload: { position: { ...herald, precision_m: 0, at: t } } }], () => 'out', null)[0]!;
    expect(ageWords(heardNow, t + 1800)).toBe('fix from 23:11');
    const silent = operatorBlips(null, t + 1800, [{ pubkey: 'p', callsign: 'Kite', heard: t, at: t, payload: { position: { ...herald, precision_m: 0, at: t } } }], () => 'unheard', null)[0]!;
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
