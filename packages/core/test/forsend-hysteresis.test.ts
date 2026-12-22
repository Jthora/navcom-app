/**
 * A phone standing at an edge stays in one cell [S3 decision memo §1.3, A4; 09 S3-hysteresis; 02 R2].
 *
 * The plain grid flipped a still phone between two cells 10 to 22 times an hour, and each flip placed it
 * on the edge between them. With the 100 m margin a still noisy track changes cell at most once.
 * A witness for the Gaussian case: indoor noise has a heavier tail, which DM12 fits (E §2.5).
 */
import { describe, expect, it } from 'vitest';
import { COARSE_M, METRES_PER_DEGREE, RawFix, coarseState, forSend, snap } from '../src/index.js';

function seeded(seed: number) {
  let a = seed;
  const r = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { r, gauss: () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()) };
}

/** Cell changes over a still track `fromEdge` metres east of a column edge, 1 Hz AR(1) noise, τ 30 s. */
function changes(seed: number, sigma: number, fromEdge: number, seconds: number): number {
  const { gauss } = seeded(seed);
  const cell = snap(40.73, -73.99, COARSE_M);
  const kx = METRES_PER_DEGREE * Math.cos((cell.lat * Math.PI) / 180);
  const edgeLon = cell.lon + 250 / kx;
  const A = Math.exp(-1 / 30);
  const innovation = sigma * Math.sqrt(1 - A * A);
  let nx = gauss() * sigma;
  let ny = gauss() * sigma;
  const state = coarseState();
  let last: string | null = null;
  let flips = 0;
  for (let t = 0; t < seconds; t++) {
    nx = A * nx + innovation * gauss();
    ny = A * ny + innovation * gauss();
    const out = forSend(new RawFix(cell.lat + ny / METRES_PER_DEGREE, edgeLon + (fromEdge + nx) / kx, sigma * 1.51, null, t), 'coarse', state)!;
    const here = `${out.lat},${out.lon}`;
    if (last !== null && here !== last) flips++;
    last = here;
  }
  return flips;
}

describe('a still phone at an edge', () => {
  it('changes cell at most once in 10 minutes, σ 3 to 25 m, 0 to 100 m from the edge', () => {
    let seed = 1;
    for (const sigma of [3, 8.5, 15, 25]) {
      for (const fromEdge of [0, 5, 30, 60, 100, -5, -30]) {
        for (let k = 0; k < 5; k++) expect(changes(seed++, sigma, fromEdge, 600), `σ ${sigma}, ${fromEdge} m`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('changes cell at most once in an hour on the edge itself, at a 68% radius of 30 m', () => {
    for (let seed = 100; seed < 110; seed++) expect(changes(seed, 30 / 1.51, 0, 3_600)).toBeLessThanOrEqual(1);
  });

  it('flipped without the margin: the same track, snapped plainly each fix, changes cell many times (positive control)', () => {
    const { gauss } = seeded(7);
    const cell = snap(40.73, -73.99, COARSE_M);
    const kx = METRES_PER_DEGREE * Math.cos((cell.lat * Math.PI) / 180);
    let last = '';
    let flips = 0;
    let nx = 0;
    for (let t = 0; t < 3_600; t++) {
      nx = Math.exp(-1 / 30) * nx + 15 * Math.sqrt(1 - Math.exp(-2 / 30)) * gauss();
      const out = forSend(new RawFix(cell.lat, cell.lon + (250 + nx) / kx, 20, null, t), 'coarse')!;
      const here = `${out.lat},${out.lon}`;
      if (last && here !== last) flips++;
      last = here;
    }
    expect(flips).toBeGreaterThan(10);
  });
});

describe('held state', () => {
  it('starts again after a stop: the next output is the fresh snap', () => {
    const cell = snap(40.73, -73.99, COARSE_M);
    const kx = METRES_PER_DEGREE * Math.cos((cell.lat * Math.PI) / 180);
    const inMargin = new RawFix(cell.lat, cell.lon + 300 / kx, 10, null, 0);
    const state = coarseState();
    forSend(new RawFix(cell.lat, cell.lon, 10, null, 0), 'coarse', state);
    expect(forSend(inMargin, 'coarse', state)).toMatchObject(cell);
    const fresh = forSend(inMargin, 'coarse', coarseState())!;
    expect(fresh).toMatchObject(snap(inMargin.lat(), inMargin.lon(), COARSE_M));
    expect(fresh.lon).not.toBe(cell.lon);
  });

  it('starts again on a change of grid', () => {
    const state = coarseState();
    forSend(new RawFix(40.73, -73.99, 10, null, 0), 'coarse', state);
    expect(forSend(new RawFix(40.73, -73.99, 1_800, null, 1), 'coarse', state)!.precision_m).toBe(2_000);
    expect(state.held?.metres).toBe(2_000);
  });

  it('is never written down: the state holds a lattice point, and the window accuracies only', () => {
    const state = coarseState();
    forSend(new RawFix(40.7302, -73.9921, 10, null, 0), 'coarse', state);
    expect(JSON.stringify(state)).not.toMatch(/40\.7302|73\.9921/);
  });
});
