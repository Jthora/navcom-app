/**
 * What a member reads and does in a mission area: distances to the border line and the crossings, the
 * points they drop for the watch (map decision 31), and official warnings from a copy of MeteoAlarm.
 * Synthetic throughout: a made-up island in the open ocean, and a made-up feed in MeteoAlarm's shape.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readArea } from '@navcom/core/areas';
import { areaVectors, memoryStorage } from './fakes';
import { fromBorder, nearestCrossings } from './measure';
import { areaWarnings, meteoalarmPage, warnCodes, warnCountries } from './warnings';

const NOW = Date.parse('2026-06-01T00:00:00Z');
const read = readArea(areaVectors().valid[0], NOW);
if (!read.ok) throw new Error(read.why);
const area = read.area;

let local: ReturnType<typeof memoryStorage>;
beforeEach(() => {
  vi.resetModules();
  local = memoryStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

describe('distances in the area', () => {
  it('measures to the border line as its source draws it, and names the source, never a side', () => {
    // On the drawn line's middle vertex: no distance at all.
    expect(fromBorder(area, { lat: -40.1, lon: -13.9 })!.metres).toBeLessThan(1);
    // A tenth of a degree of longitude west of it, at 40° south: about 8.5 km.
    const b = fromBorder(area, { lat: -40.1, lon: -14.0 })!;
    expect(b.metres).toBeGreaterThan(7_000);
    expect(b.metres).toBeLessThan(9_000);
    expect(b.credit).toBe('Drawn for the tests; no real place');
  });

  it('lists the nearest crossings, nearest first', () => {
    const [c] = nearestCrossings(area, { lat: -40.1, lon: -13.9 });
    expect(c!.names['en']).toBe('North gate');
    expect(c!.metres).toBeLessThan(200);
    expect(c!.modes).toEqual(['road', 'foot']);
  });
});

describe('points dropped for the watch', () => {
  it('keeps a word from the list, and refuses any other word', async () => {
    const pts = await import('./points');
    expect(pts.dropPoint({ lat: -40.1234567, lon: -13.9876543, precision_m: 140, tag: 'road closed', area: 'area:5e1f0c2a9b7d' }).ok).toBe(true);
    expect(pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 50, tag: 'a person seen', area: 'area:5e1f0c2a9b7d' })).toEqual({ ok: false, why: 'pick one of the words' });
    expect(pts.keptPoints()).toHaveLength(1);
  });

  it('is never finer than it was placed: rounded to what the zoom showed', async () => {
    const pts = await import('./points');
    const got = pts.dropPoint({ lat: -40.1234567, lon: -13.9876543, precision_m: 140, tag: 'long queue', area: 'area:5e1f0c2a9b7d' });
    expect(got.ok && got.point.at).toEqual({ lat: -40.123, lon: -13.988, precision_m: 140 });
    expect(pts.rounded(-40.1234567, -13.9876543, 3)).toEqual({ lat: -40.1235, lon: -13.9877, precision_m: 10 });
  });

  it('sends a point dropped while another is going in the same run, not on the next visit', async () => {
    const pts = await import('./points');
    const sent: string[] = [];
    let release: () => void = () => {};
    pts.setSpotSender(async (p) => {
      sent.push(p.tags[0]);
      if (sent.length === 1) await new Promise<void>((r) => (release = r));
      return true;
    });
    pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 50, tag: 'road closed', area: 'area:5e1f0c2a9b7d' });
    // The first is on its way, and not yet taken, when the second is dropped.
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    pts.dropPoint({ lat: -40.2, lon: -13.9, precision_m: 50, tag: 'flooding', area: 'area:5e1f0c2a9b7d' });
    release();
    await vi.waitFor(() => expect(pts.keptPoints().every((p) => p.sent !== null)).toBe(true));
    expect(sent).toEqual(['road closed', 'flooding']);
  });

  it('keeps text to a line', async () => {
    const pts = await import('./points');
    expect(pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 50, tag: 'other', text: 'x'.repeat(281), area: 'area:5e1f0c2a9b7d' }).ok).toBe(false);
  });

  it('waits on the phone with no way to send, and goes, oldest first, once there is one', async () => {
    const pts = await import('./points');
    pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 50, tag: 'road closed', area: 'area:5e1f0c2a9b7d' });
    pts.dropPoint({ lat: -40.2, lon: -13.9, precision_m: 50, tag: 'flooding', text: 'water over the road', area: 'area:5e1f0c2a9b7d' });
    expect(pts.keptPoints().every((p) => p.sent === null)).toBe(true);
    // No signal: the first does not go, so neither does the second.
    const sent: unknown[] = [];
    pts.setSpotSender(async () => false);
    expect(await pts.sendKept()).toBe(0);
    pts.setSpotSender(async (p) => (sent.push(p), true));
    await vi.waitFor(() => expect(pts.keptPoints().every((p) => p.sent !== null)).toBe(true));
    expect(sent).toEqual([
      { visibility: 'internal', tags: ['road closed'], at: { lat: -40.1, lon: -13.9, precision_m: 50 }, seen_at: expect.any(Number), area: 'area:5e1f0c2a9b7d' },
      { visibility: 'internal', tags: ['flooding'], text: 'water over the road', at: { lat: -40.2, lon: -13.9, precision_m: 50 }, seen_at: expect.any(Number), area: 'area:5e1f0c2a9b7d' }
    ]);
  });

  it('is deleted by a panic wipe, sent or not', async () => {
    const pts = await import('./points');
    const { panicWipe } = await import('$lib/terminal/storage');
    pts.dropPoint({ lat: -40.1, lon: -13.9, precision_m: 50, tag: 'road closed', area: 'area:5e1f0c2a9b7d' });
    panicWipe();
    expect(pts.keptPoints()).toEqual([]);
  });

  it('carries no word for a person', async () => {
    const { SPOT_WORDS } = await import('./points');
    for (const w of SPOT_WORDS) expect(w).not.toMatch(/\b(person|people|man|woman|child|him|her|seen|sighting|missing|suspect|face)\b/i);
  });
});

describe('official warnings, from a copy of MeteoAlarm', () => {
  const info = (lang: string, level: string, code: string, expires: string, words: string) => ({
    language: lang,
    event: words,
    headline: words,
    senderName: 'Synthetic weather office',
    onset: '2026-05-31T00:00:00Z',
    expires,
    web: 'https://example.org/warning',
    parameter: [{ valueName: 'awareness_level', value: level }],
    area: [{ areaDesc: code === 'XA001' ? 'West county' : 'Elsewhere', geocode: [{ value: code, valueName: 'NUTS3' }] }]
  });
  const feed = {
    warnings: [
      { alert: { identifier: 'w1', sent: '2026-05-31T00:00:00Z', info: [info('xa-XA', '2; yellow; Moderate', 'XA001', '2026-06-02T00:00:00Z', 'Snow, local words'), info('en-GB', '2; yellow; Moderate', 'XA001', '2026-06-02T00:00:00Z', 'Snow')] } },
      { alert: { identifier: 'w2', sent: '2026-05-31T00:00:00Z', info: [info('en-GB', '3; orange; Severe', 'XA001', '2026-06-03T00:00:00Z', 'Wind')] } },
      { alert: { identifier: 'w3', sent: '2026-05-31T00:00:00Z', info: [info('en-GB', '4; red; Extreme', 'XB999', '2026-06-03T00:00:00Z', 'Elsewhere')] } },
      { alert: { identifier: 'w4', sent: '2026-05-20T00:00:00Z', info: [info('en-GB', '3; orange; Severe', 'XA001', '2026-05-21T00:00:00Z', 'Over')] } },
      { not: 'a warning' }
    ]
  };

  it('reads the area’s regions only, in force, worst first, in English where given', () => {
    const got = areaWarnings({ read_at: NOW, feeds: [feed] }, warnCodes(area), NOW);
    expect(got.map((w) => [w.id, w.level, w.event])).toEqual([
      ['w2', 'orange', 'Wind'],
      ['w1', 'yellow', 'Snow']
    ]);
    expect(got[0]!.regions).toEqual(['West county']);
    expect(got[0]!.link).toBe('https://example.org/warning');
  });

  it('knows which countries to offer MeteoAlarm’s own page for, from the codes alone', () => {
    expect(warnCodes(area)).toEqual(['XA001']);
    expect(warnCountries(['XA001', 'XB712', 'XA002'])).toEqual(['XA', 'XB']);
    expect(meteoalarmPage('xa')).toBe('https://meteoalarm.org/en/live/region/XA');
  });

  it('skips what is not in MeteoAlarm’s shape rather than guessing', () => {
    expect(areaWarnings({ read_at: NOW, feeds: [null, 'x', { warnings: 'no' }] }, ['XA001'], NOW)).toEqual([]);
  });
});
