/**
 * Rounding a fix to the public lattice: moved here with `snap` from the terminal's position module
 * [S3 decision memo §2.1]. The rounding is what stands between "roughly where I am" and "which
 * building I am in".
 */
import { describe, expect, it } from 'vitest';
import { METRES_PER_DEGREE, metresBetween, snap, wrapLon } from '../src/index.js';

/** St. Louis, Anchorage, Singapore: a spread of latitudes, because longitude shrinks. */
const PLACES = [
  { name: 'St. Louis', lat: 38.627, lon: -90.199 },
  { name: 'Anchorage', lat: 61.217, lon: -149.863 },
  { name: 'Singapore', lat: 1.352, lon: 103.82 }
];

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6_371_000;
};

describe('snap', () => {
  it('moves a fix by less than the cell it is rounded into', () => {
    for (const p of PLACES) expect(metres(p, snap(p.lat, p.lon, 500)), p.name).toBeLessThan(500);
  });

  it('keeps a cell the same size at every latitude', () => {
    for (const p of PLACES) {
      const here = snap(p.lat, p.lon, 500);
      let lon = p.lon;
      let moved = here;
      while (moved.lon === here.lon) {
        lon += 0.0005;
        moved = snap(p.lat, lon, 500);
      }
      const width = metres(here, moved);
      expect(width, `${p.name} cell width`).toBeGreaterThan(300);
      expect(width, `${p.name} cell width`).toBeLessThan(750);
    }
  });

  it('rounds to a grid rather than jittering', () => {
    expect(snap(38.6271, -90.1991, 500)).toEqual(snap(38.627, -90.199, 500));
  });

  it('leaves a point alone at 0', () => {
    expect(snap(38.627, -90.199, 0)).toEqual({ lat: 38.627, lon: -90.199 });
  });

  it('survives the poles without dividing by zero, and never puts a row past one', () => {
    for (const lat of [89.999, 90, -90]) {
      const out = snap(lat, 12.34, 10_000);
      expect(Number.isFinite(out.lat) && Number.isFinite(out.lon)).toBe(true);
      expect(Math.abs(out.lat)).toBeLessThanOrEqual(90);
    }
  });

  it('never gives a longitude past 180, at any grid', () => {
    for (const metres of [500, 2_000, 5_000, 10_000, 30_000]) {
      for (const lon of [179.9999, -179.9999, 180, -180]) {
        for (const lat of [0, 45, 60, 85]) expect(Math.abs(snap(lat, lon, metres).lon)).toBeLessThanOrEqual(180);
      }
    }
  });
});

describe('the lattice metric', () => {
  it('has one number for a degree of latitude', () => {
    expect(METRES_PER_DEGREE).toBe(111_320);
  });

  it('takes the antimeridian the short way', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(metresBetween({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 })).toBeLessThan(300);
  });
});
