/**
 * *Within 500 m* is a worst case, by construction [S3 decision memo §1.1, §1.2, A1].
 *
 * The stopgap is the public 500 m grid with a fixed 100 m margin, per axis: a held cell's row changes
 * only once the fix is 100 m past its edge, and its column likewise within the row just held. So each
 * axis is off by at most c/2 + M = 350 m and the point by at most √2 × 350 = 494.97 m in the lattice
 * metric, at most 497 m true for |lat| ≤ 85°. The fixtures sit 0.01 m either side of that corner, where a
 * trigger that waited for *every* changed axis (07's harness, 666 m) would be caught.
 *
 * Metric named: the lattice metric is 111,320 m a degree of latitude and that times the cosine of the
 * row's latitude for longitude; true metres are haversine at R = 6,399,594 m, WGS84's largest radius of
 * curvature, which is the worst case.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOUND_M,
  COARSE_M,
  MARGIN_M,
  METRES_PER_DEGREE,
  RawFix,
  axisMetres,
  coarseState,
  forSend,
  forSendBreaches,
  snap,
  type CoarseState
} from '../src/index.js';

const R_MAX = 6_399_594;
const RAD = Math.PI / 180;
/** Haversine at the largest radius of curvature: the most metres any two points this close can be apart. */
function trueMetres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_MAX * Math.asin(Math.min(1, Math.sqrt(h)));
}
const latticeMetres = (sent: { lat: number; lon: number }, raw: { lat: number; lon: number }) => {
  const { north, east } = axisMetres(sent, raw, sent.lat);
  return Math.hypot(north, east);
};
/** A point `east` and `north` lattice metres from a cell's point, in that cell's row metric. */
function off(cell: { lat: number; lon: number }, east: number, north: number): { lat: number; lon: number } {
  const lon = cell.lon + east / (METRES_PER_DEGREE * Math.cos(cell.lat * RAD));
  return { lat: cell.lat + north / METRES_PER_DEGREE, lon: lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon };
}
const send = (p: { lat: number; lon: number }, state: CoarseState) => forSend(new RawFix(p.lat, p.lon, 10, null, 0), 'coarse', state);
/** A state holding the cell `cell` is in. */
function holding(cell: { lat: number; lon: number }): CoarseState {
  const state = coarseState();
  send(cell, state);
  return state;
}

const REACH = COARSE_M / 2 + MARGIN_M;
const LATITUDES = [0, 45, -45, 60, -60, 84.99, -84.99];

describe('the bound, made to find the corner', () => {
  it('holds on the constants, here and in forSend before it rounds', () => {
    expect(Math.SQRT2 * REACH).toBeLessThanOrEqual(BOUND_M);
    expect(BOUND_M).toBeLessThan(500);
  });

  /*
   * Core's main entry re-exports every position module, so a statement that runs when one loads is a side
   * effect every importer of `@navcom/core` must keep, with the module and what it imports. A check here
   * that threw at load took fix.js and the ML-KEM stack into the landing page's mount (12.5 kB, budget,
   * 2026-12-22). Declarations only, at the top level of each.
   */
  it('runs nothing when a position module loads', () => {
    for (const name of ['lattice.ts', 'fix.ts', 'departure.ts', 'index.ts']) {
      const source = readFileSync(fileURLToPath(new URL(`../src/position/${name}`, import.meta.url)), 'utf8');
      const top = source.split('\n').filter((line) => /^[^\s/*}\])]/.test(line));
      const ran = top.filter((line) => !/^(import|export|const|let|function|class|type|interface|declare)\b/.test(line));
      expect(ran, name).toEqual([]);
    }
  });

  it('holds the cell 0.01 m inside every corner, within 495 m lattice and 500 m true', () => {
    for (const lat of LATITUDES) {
      const cell = snap(lat, 12.34, COARSE_M);
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const raw = off(cell, sx * (REACH - 0.01), sy * (REACH - 0.01));
        if (Math.abs(raw.lat) > 85) continue;
        const out = send(raw, holding(cell))!;
        expect({ lat: out.lat, lon: out.lon }, `${lat} ${sx},${sy}`).toEqual(cell);
        expect(latticeMetres(out, raw)).toBeLessThanOrEqual(BOUND_M);
        expect(trueMetres(out, raw)).toBeLessThanOrEqual(500);
      }
    }
  });

  it('switches 0.01 m past a corner, on either axis alone and on both at once, and stays inside the bound', () => {
    for (const lat of LATITUDES) {
      const cell = snap(lat, 12.34, COARSE_M);
      const cases: [number, number][] = [
        [REACH + 0.01, REACH - 0.01],
        [REACH - 0.01, REACH + 0.01],
        [-(REACH + 0.01), -(REACH + 0.01)],
        [REACH + 0.01, -(REACH + 0.01)]
      ];
      for (const [east, north] of cases) {
        const raw = off(cell, east, north);
        if (Math.abs(raw.lat) > 85) continue;
        const out = send(raw, holding(cell))!;
        expect(out.lat !== cell.lat || out.lon !== cell.lon, `${lat} ${east},${north}`).toBe(true);
        // The axis that crossed has switched.
        if (Math.abs(north) > REACH) expect(out.lat).not.toBe(cell.lat);
        else expect(out.lat).toBe(cell.lat);
        expect(latticeMetres(out, raw)).toBeLessThanOrEqual(BOUND_M);
        expect(trueMetres(out, raw)).toBeLessThanOrEqual(500);
      }
    }
  });

  /*
   * On a sphere the columns of two rows do not line up, so a row that changes judges its column afresh:
   * the new row's column nearest the one held, kept while the fix is within its reach, and otherwise the
   * column containing the fix. Either way each axis is inside c/2 + M in the new row's own metric.
   */
  it('switches both axes in one update on a diagonal crossing, each inside its reach in the new row', () => {
    for (const lat of LATITUDES) {
      for (const [east, north] of [[400, 400], [-400, 400], [400, -400], [-360, -351]] as const) {
        const cell = snap(lat, -73.99, COARSE_M);
        const state = holding(cell);
        const raw = off(cell, east, north);
        if (Math.abs(raw.lat) > 85) continue;
        const out = send(raw, state)!;
        expect(out.lat).toBe(snap(raw.lat, raw.lon, COARSE_M).lat);
        const { north: dn, east: de } = axisMetres(out, raw, out.lat);
        expect(dn).toBeLessThanOrEqual(REACH);
        expect(de).toBeLessThanOrEqual(REACH);
        expect(state.held).toMatchObject({ lat: out.lat, lon: out.lon });
      }
    }
  });

  it('keeps it across the antimeridian, at the seam, both ways', () => {
    for (const lat of [0, 45, -60, 84.9]) {
      for (const lon of [179.999, -179.999]) {
        const state = coarseState();
        for (let east = -800; east <= 800; east += 7) {
          const raw = off({ lat, lon }, east, 0);
          const out = send(raw, state)!;
          expect(Math.abs(out.lon)).toBeLessThanOrEqual(180);
          expect(latticeMetres(out, raw), `${lat},${raw.lon}`).toBeLessThanOrEqual(BOUND_M);
          expect(trueMetres(out, raw)).toBeLessThanOrEqual(500);
        }
      }
    }
  });

  it('refuses the base grid poleward of 85°, held or not: nothing is sent', () => {
    const state = holding(snap(84.99, 10, COARSE_M));
    expect(send({ lat: 85.001, lon: 10 }, state)).toBeNull();
    expect(send({ lat: -87, lon: 10 }, coarseState())).toBeNull();
  });

  it('never breaks it over 1,000,000 steps of AR(1) walks, with no refusal for |lat| ≤ 85°', () => {
    let seed = 2026;
    const r = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
    const before = forSendBreaches();
    let steps = 0;
    let worst = 0;
    const A = Math.exp(-5 / 30);
    const innovation = 15 * Math.sqrt(1 - A * A);
    for (let w = 0; w < 1_000; w++) {
      // A tenth of the walks start at the seam, where the columns run out.
      let x = 0;
      let y = 0;
      const start = { lat: (r() * 2 - 1) * 84.5, lon: w % 10 === 0 ? 179.99 : (r() * 2 - 1) * 180 };
      const heading = r() * 2 * Math.PI;
      const speed = r() < 0.3 ? 0 : 0.6 + r() * 1.4;
      let nx = gauss() * 15;
      let ny = gauss() * 15;
      const state = coarseState();
      for (let k = 0; k < 1_000; k++, steps++) {
        x += Math.cos(heading) * speed * 5;
        y += Math.sin(heading) * speed * 5;
        nx = A * nx + innovation * gauss();
        ny = A * ny + innovation * gauss();
        const raw = off(start, x + nx, y + ny);
        const out = forSend(new RawFix(raw.lat, raw.lon, 20, null, k * 5), 'coarse', state);
        if (out === null) expect.fail(`walk ${w} step ${k}: refused`);
        const d = latticeMetres(out!, raw);
        if (d > worst) worst = d;
        if (d > BOUND_M || trueMetres(out!, raw) > 500) expect.fail(`walk ${w} step ${k}: ${d} m`);
      }
    }
    expect(steps).toBe(1_000_000);
    expect(worst).toBeLessThanOrEqual(BOUND_M);
    expect(forSendBreaches()).toBe(before);
  }, 120_000);
});
