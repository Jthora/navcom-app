// Spike 2. Two rejected alternatives and one more flapping source.
//  (a) A grid offset drawn afresh at each sign-on (the audit's owner option, C10): what an observer who
//      sees the same stationary person over N nights learns by intersecting the cells.
//  (b) Geo-indistinguishability-style fresh noise per fix: what averaging N reports recovers.
//  (c) gridFor's accuracy switch (position.svelte.ts:50-53) with accuracy hovering near 500 m: how often
//      the grid itself changes, and how often an "exact" sharer is labelled exact at 300-500 m accuracy.
//
//   node spike2-offsets-grids.mjs
import { coarsen, gridFor, gridForHeld, rng, gauss, shift, offset, quantile } from './grid.mjs';

const HOME = { lat: 40.6782, lon: -73.9442 }; // a Brooklyn block, standing for anybody's home
const CELL = 500;
const RUNS = 2000;

// (a) per-sign-on offset: each night the grid is shifted by U(0, CELL) in each axis; the observer knows each
// night's offset (it is implied by the reported centre, which is a grid node of that night's grid) and
// intersects the squares. Width of the intersection per axis, in metres.
console.log('## (a) Per-sign-on random grid offset: the observer intersects the nightly cells (stationary at home)');
console.log('nights | median box (m x m) | p10 box | area vs one cell');
for (const nights of [1, 3, 5, 10, 20, 30]) {
  const areas = [];
  const sides = [];
  for (let i = 0; i < RUNS; i++) {
    const r = rng(31 + i * 7919);
    let lo = [-Infinity, -Infinity];
    let hi = [Infinity, Infinity];
    for (let n = 0; n < nights; n++) {
      for (const ax of [0, 1]) {
        const off = r() * CELL; // grid lines at off + k*CELL
        const truth = 0; // home at 0 in a local metric frame
        const k = Math.floor((truth - off) / CELL);
        const a = off + k * CELL;
        lo[ax] = Math.max(lo[ax], a);
        hi[ax] = Math.min(hi[ax], a + CELL);
      }
    }
    const w = hi[0] - lo[0], h = hi[1] - lo[1];
    sides.push(Math.sqrt(w * h));
    areas.push(w * h);
  }
  const med = quantile(sides, 0.5), p10 = quantile(sides, 0.1);
  console.log(`${nights} | ${med.toFixed(0)} x ${med.toFixed(0)} | ${p10.toFixed(0)} x ${p10.toFixed(0)} | ${(quantile(areas, 0.5) / (CELL * CELL) * 100).toFixed(1)}%`);
}
console.log('fixed grid (today, and with hysteresis): 500 x 500 every night, 100%');

// (b) fresh planar-Laplace noise per report with epsilon chosen so the mean displacement is 500 m
// (planar Laplace radius ~ Gamma(2, 1/eps), mean 2/eps): averaging N reports of a stationary person.
console.log('\n## (b) Fresh noise per report (planar Laplace, mean displacement 500 m): error of the average of N reports');
console.log('reports | median error m | p90 m');
for (const n of [1, 4, 15, 60, 240]) {
  const errs = [];
  for (let i = 0; i < RUNS; i++) {
    const r = rng(99 + i * 104729);
    let sx = 0, sy = 0;
    for (let k = 0; k < n; k++) {
      const rad = (-Math.log(r()) - Math.log(r())) * 250; // Gamma(2, 250): mean 500
      const th = r() * 2 * Math.PI;
      sx += rad * Math.cos(th);
      sy += rad * Math.sin(th);
    }
    errs.push(Math.hypot(sx / n, sy / n));
  }
  console.log(`${n} | ${quantile(errs, 0.5).toFixed(0)} | ${quantile(errs, 0.9).toFixed(0)}`);
}
console.log('(60 reports = one hour of 60 s heartbeats; 240 = four hours)');

// (c) accuracy hovering around the 500 m switch: Android network/fused fixes indoors. Log-accuracy AR(1),
// median m, multiplicative spread s, correlation 120 s, one fix a second, sampled at 60 s beats.
console.log('\n## (c) gridFor switching with accuracy near 500 m, coarse sharer, one hour, sampled at 60 s beats');
console.log('median acc | spread | grid changes/h today | step-down at 70% | worst accuracy of last 300 s | share of beats labelled finer than the fix (today / worst-300 s)');
for (const [med, s] of [[300, 1.5], [450, 1.3], [500, 1.3], [600, 1.5], [1800, 1.2]]) {
  const today = [], held = [], win = [], underT = [], underW = [];
  for (let i = 0; i < 300; i++) {
    const r = rng(7 + i * 131);
    const phi = Math.exp(-1 / 120);
    let z = gauss(r);
    let gH = null, cT = 0, cH = 0, cW = 0, prevT = null, prevH = null, prevW = null, uT = 0, uW = 0, beats = 0;
    const recent = [];
    for (let t = 0; t < 3600; t++) {
      z = phi * z + Math.sqrt(1 - phi * phi) * gauss(r);
      const acc = med * Math.exp(Math.log(s) * z);
      recent.push(acc);
      if (recent.length > 300) recent.shift();
      const gT = gridFor('coarse', acc);
      gH = gridForHeld('coarse', acc, gH);
      const gW = gridFor('coarse', Math.max(...recent));
      if (t % 60 === 0) {
        beats++;
        if (prevT !== null && gT !== prevT) cT++;
        if (prevH !== null && gH !== prevH) cH++;
        if (prevW !== null && gW !== prevW) cW++;
        if (gT < acc) uT++;
        if (gW < acc) uW++;
        prevT = gT; prevH = gH; prevW = gW;
      }
    }
    today.push(cT); held.push(cH); win.push(cW); underT.push(uT / beats); underW.push(uW / beats);
  }
  const m = (xs, f = 1) => (xs.reduce((a, b) => a + b, 0) / xs.length * f).toFixed(1);
  console.log(`${med} m | x${s} | ${m(today)} | ${m(held)} | ${m(win)} | ${m(underT, 100)}% / ${m(underW, 100)}%`);
}

// (d) "exact" with a wide fix: gridFor('exact', acc) is 0 for any acc <= 500, so the fix goes labelled
// exact, with no ring, into the watch's trail (board.svelte.ts:198 keeps only precision_m === 0).
console.log('\n## (d) gridFor("exact", accuracy): what precision_m the wire carries');
for (const acc of [5, 25, 65, 150, 300, 499, 500, 501, 1999, 2000, 2001]) {
  console.log(`accuracy ${acc} m (68%) -> precision_m ${gridFor('exact', acc)}; 95% radius ${(acc * 1.6214).toFixed(0)} m`);
}

// (e) Android "approximate" fixes arrive already snapped by LocationFudger to a 2000 m grid with an offset
// (sigma 500 m) and accuracy 2000; NavCom snaps them again to its own 2000 m grid. Worst |output - truth|.
console.log('\n## (e) Double snapping: Android approximate (2 km grid + offset) then NavCom 2 km grid');
{
  let worst = 0;
  const errs = [];
  for (let i = 0; i < 20000; i++) {
    const r = rng(5 + i);
    const truth = shift(HOME, (r() - 0.5) * 6000, (r() - 0.5) * 6000);
    const offE = gauss(r) * 500, offN = gauss(r) * 500; // AOSP: sigma = accuracy/4
    const fudgedIn = shift(truth, offE, offN);
    // AOSP's grid constants and origin are not ours (LIKELY): model its 2 km grid at an unknown phase.
    const ph = { e: r() * 2000, n: r() * 2000 };
    const moved = shift(fudgedIn, ph.e, ph.n);
    const snapped = coarsen(moved.lat, moved.lon, 2000);
    const android = shift(snapped, -ph.e, -ph.n);
    const ours = coarsen(android.lat, android.lon, gridFor('coarse', 2000));
    const { east, north } = offset(truth, ours);
    const e = Math.hypot(east, north);
    errs.push(e);
    worst = Math.max(worst, e);
  }
  console.log(`|NavCom output - truth|: median ${quantile(errs, 0.5).toFixed(0)} m, p95 ${quantile(errs, 0.95).toFixed(0)} m, worst ${worst.toFixed(0)} m; labelled precision_m 2000`);
}
