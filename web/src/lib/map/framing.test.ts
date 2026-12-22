import { describe, expect, it } from 'vitest';
import { FIT_MAX_ZOOM, USABLE_ZOOM, fit, frameBlips, inView, strayed, type FramePoint } from './framing';
import { middle } from './geometry';

/** A phone held upright, the streets box as the map screen lays it out. */
const PHONE = { width: 360, height: 560 };
const PENN = { lat: 40.7506, lon: -73.9935 };
const HERALD = { lat: 40.7497, lon: -73.9877 };
const CONEY = { lat: 40.5755, lon: -73.9707 };
const PARKCHESTER = { lat: 40.8448, lon: -73.8648 };
const north = (from: { lat: number; lon: number }, metres: number) => ({ lat: from.lat + metres / 111_320, lon: from.lon });

describe('where the street map opens', () => {
  it('opens on everybody where everybody can be read at once', () => {
    const board: FramePoint[] = Array.from({ length: 8 }, (_, i) => ({ lat: 40.745 + i * 0.002, lon: -73.99 + i * 0.001 }));
    const f = frameBlips(board, PHONE)!;
    expect(f.zoom).toBeGreaterThanOrEqual(USABLE_ZOOM);
    expect([f.shown, f.of]).toEqual([8, 8]);
    for (const p of board) expect(inView(f, PHONE, p, 24)).toBe(true);
  });

  it('keeps the Distress on screen when the middle of everybody would have left it off (M7)', () => {
    // The seeded board: two in Midtown, one of them in Distress, and somebody far out in the Bronx.
    const distress = { ...PENN, must: true };
    const board: FramePoint[] = [distress, HERALD, PARKCHESTER];
    // What it did: zoom 15 on the mean, and the Distress was nowhere on the screen.
    expect(inView({ center: middle(board)!, zoom: 15 }, PHONE, distress)).toBe(false);
    const f = frameBlips(board, PHONE)!;
    expect(inView(f, PHONE, distress, 24)).toBe(true);
    expect(f.zoom).toBeGreaterThanOrEqual(USABLE_ZOOM);
    // Herald Square is half a kilometre away and fits; the Bronx does not, and is left for "Show everyone".
    expect(inView(f, PHONE, HERALD, 24)).toBe(true);
    expect([f.shown, f.of]).toEqual([2, 3]);
  });

  it('opens on a Distress alone, close enough to read, when nobody else is near it', () => {
    const distress = { ...CONEY, must: true };
    const board: FramePoint[] = [PENN, HERALD, north(PENN, 300), distress];
    const f = frameBlips(board, PHONE)!;
    expect(inView(f, PHONE, distress, 24)).toBe(true);
    expect(f.zoom).toBe(FIT_MAX_ZOOM);
    expect([f.shown, f.of]).toEqual([1, 4]);
  });

  it('adds the nearest to the Distress first, and stops at the first that would make the streets unreadable', () => {
    const distress = { ...CONEY, must: true };
    const near = north(CONEY, 300);
    const nearer = north(CONEY, -150);
    const further = north(CONEY, 900);
    const far = north(CONEY, 6_000);
    const f = frameBlips([far, further, distress, near, nearer, PENN], PHONE)!;
    expect(f.zoom).toBeGreaterThanOrEqual(USABLE_ZOOM);
    for (const p of [distress, near, nearer, further]) expect(inView(f, PHONE, p, 24)).toBe(true);
    expect(inView(f, PHONE, far)).toBe(false);
    expect([f.shown, f.of]).toEqual([4, 6]);
  });

  it('keeps every Distress on screen, at whatever zoom that takes', () => {
    const a = { ...CONEY, must: true };
    const b = { ...PARKCHESTER, must: true };
    const f = frameBlips([a, b, PENN], PHONE)!;
    expect(f.zoom).toBeLessThan(USABLE_ZOOM);
    expect(inView(f, PHONE, a, 24) && inView(f, PHONE, b, 24)).toBe(true);
  });

  it('shows everybody when asked, however far out that is', () => {
    const board: FramePoint[] = [{ ...CONEY, must: true }, PENN, PARKCHESTER];
    const f = frameBlips(board, PHONE, { everyone: true })!;
    expect(f.zoom).toBeLessThan(USABLE_ZOOM);
    expect([f.shown, f.of]).toEqual([3, 3]);
    for (const p of board) expect(inView(f, PHONE, p, 24)).toBe(true);
  });

  it('with nobody to favour, shows everybody, however far out that is', () => {
    const f = frameBlips([CONEY, PENN, PARKCHESTER], PHONE)!;
    expect([f.shown, f.of]).toEqual([3, 3]);
    for (const p of [CONEY, PENN, PARKCHESTER]) expect(inView(f, PHONE, p, 24)).toBe(true);
  });

  it('opens on one blip at the zoom it always did, and on nothing not at all', () => {
    const f = fit([PENN], PHONE);
    expect(f.zoom).toBe(FIT_MAX_ZOOM);
    expect(f.center.lat).toBeCloseTo(PENN.lat, 9);
    expect(f.center.lon).toBeCloseTo(PENN.lon, 9);
    expect(frameBlips([], PHONE)).toBeNull();
  });

  it('gives a box not laid out yet a camera, not NaN', () => {
    const f = fit([PENN, HERALD], { width: 0, height: 0 });
    expect(Number.isFinite(f.zoom)).toBe(true);
    expect(Number.isFinite(f.center.lat) && Number.isFinite(f.center.lon)).toBe(true);
  });
});

describe('following somebody', () => {
  it('moves the camera only when they moved by more than a few pixels', () => {
    const middle = { x: 180, y: 280 };
    expect(strayed({ x: 182, y: 283 }, middle)).toBe(false);
    expect(strayed({ x: 180, y: 290 }, middle)).toBe(true);
  });
});
