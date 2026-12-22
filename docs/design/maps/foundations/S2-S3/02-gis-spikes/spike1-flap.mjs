// Spike 1 (LF13): a phone sharing at "about 500 m", standing or walking near a cell edge, with GPS error
// modelled as AR(1) per axis. Counts what leaves the phone (beat-sampled cells and sends) today and with
// the proposed spatial hysteresis, and what an observer of those samples learns.
//
//   node spike1-flap.mjs
import { coarsen, fixDue, gridFor, snapHeld, rng, ar1, shift, offset, quantile } from './grid.mjs';

const HERALD = { lat: 40.7497, lon: -73.9877 };
const CELL = 500;
const BEAT = 60; // FIX_EVERY_SECONDS for a coarse sharer, session.svelte.ts:282; presence HEARTBEAT_SECONDS too
const RUNS = 300;

// Per-axis sigma = RMSE/sqrt(2). RMSE anchors: Merry & Bettinger 2019 (open 2.4-6.3 m, near buildings 7.4-13.7,
// intersection with outlier 22.8); arXiv 2603.26706 indoor reported 29-48 m.
const PROFILES = {
  open: { sigma: 3.5, tau: 30 },
  urban: { sigma: 8.5, tau: 60 },
  canyon: { sigma: 17.7, tau: 120 },
  indoor: { sigma: 32, tau: 300 }
};

// The north edge of the cell Herald Square is in, and a point `d` metres south of it (inside the cell).
const home = coarsen(HERALD.lat, HERALD.lon, CELL);
const edgeLat = home.lat + CELL / 111_320 / 2;
const atEdge = (d, eastOff = 0) => ({ lat: edgeLat - d / 111_320, lon: home.lon + eastOff });

function run({ sigma, tau }, d, margin, seconds, seed, walk = 0, cornerD = null) {
  const r = rng(seed);
  const ex = ar1(r, sigma, tau);
  const ny = ar1(r, sigma, tau);
  let held = null;
  let current = null;
  let sent = null;
  let flips = 0;
  let movedSends = 0;
  const samples = [];
  let start = atEdge(d);
  if (cornerD !== null) {
    // a corner: d south of the north edge and d west of the east edge
    const lonStep = CELL / (111_320 * Math.cos((home.lat * Math.PI) / 180));
    start = { lat: edgeLat - cornerD / 111_320, lon: home.lon + lonStep / 2 - cornerD / (111_320 * Math.cos((home.lat * Math.PI) / 180)) };
  }
  for (let t = 0; t < seconds; t++) {
    const truth = shift(start, walk * t, 0);
    const raw = shift(truth, ex(), ny());
    const g = gridFor('coarse', sigma * 1.515); // reported 68% accuracy, calibrated
    const next = margin === null ? coarsen(raw.lat, raw.lon, g) : snapHeld(raw.lat, raw.lon, g, held, margin);
    held = next;
    if (current && (next.lat !== current.lat || next.lon !== current.lon)) flips++;
    current = next;
    if (t % BEAT === 0) {
      samples.push(`${current.lat.toFixed(6)},${current.lon.toFixed(6)}`);
      if (fixDue(current, sent, t)) {
        if (sent && (current.lat !== sent.lat || current.lon !== sent.lon)) movedSends++;
        sent = { ...current, at: t };
      }
    }
  }
  return { flips, movedSends, samples };
}

const pct = (x) => `${(100 * x).toFixed(0)}%`;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

console.log('## A. Standing still for one hour, d metres inside the north edge of a 500 m cell (Herald Square)');
console.log('margin | profile | d m | raw flips/h | cell-change sends/h | P(observer sees >1 cell in the hour)');
for (const margin of [null, 25, 50, 100]) {
  for (const [name, prof] of Object.entries(PROFILES)) {
    for (const d of [0, 5, 10, 20, 40, 80]) {
      const res = Array.from({ length: RUNS }, (_, i) => run(prof, d, margin, 3600, 1000 * d + i + 7));
      const seen2 = res.filter((x) => new Set(x.samples).size > 1).length / RUNS;
      console.log(`${margin === null ? 'none(today)' : margin + ' m'} | ${name} | ${d} | ${mean(res.map((x) => x.flips)).toFixed(1)} | ${mean(res.map((x) => x.movedSends)).toFixed(1)} | ${pct(seen2)}`);
    }
  }
}

console.log('\n## B. Standing still for one hour, d m from a cell CORNER on both axes: distinct cells an observer sees');
console.log('margin | profile | d m | mean distinct cells seen | P(>=3 cells)');
for (const margin of [null, 100]) {
  for (const name of ['urban', 'canyon']) {
    for (const d of [5, 20, 40]) {
      const res = Array.from({ length: RUNS }, (_, i) => run(PROFILES[name], 0, margin, 3600, 5000 + 100 * d + i, 0, d));
      const n = res.map((x) => new Set(x.samples).size);
      console.log(`${margin === null ? 'none(today)' : margin + ' m'} | ${name} | ${d} | ${mean(n).toFixed(2)} | ${pct(n.filter((k) => k >= 3).length / RUNS)}`);
    }
  }
}

console.log('\n## C. Walking 2 km east at 1.4 m/s along a street d m inside a cell edge (grid-plan city), urban/canyon');
console.log('ideal sends = true cells crossed east-west (4 over 2 km)');
console.log('margin | profile | d m | cell-change sends per 2 km (mean, p95)');
for (const margin of [null, 50, 100]) {
  for (const name of ['urban', 'canyon']) {
    for (const d of [0, 10, 25]) {
      const res = Array.from({ length: RUNS }, (_, i) => run(PROFILES[name], d, margin, Math.round(2000 / 1.4), 9000 + 31 * d + i, 1.4));
      const s = res.map((x) => x.movedSends);
      console.log(`${margin === null ? 'none(today)' : margin + ' m'} | ${name} | ${d} | ${mean(s).toFixed(1)}, ${quantile(s, 0.95)}`);
    }
  }
}

// D. What the observer learns: invert the share of beat samples in the far cell to a distance from the line.
// Observer assumes sigma = 10 m (a typical city figure); true sigma per profile.
function invNorm(p) {
  // Acklam's rational approximation
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const dd = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((dd[0] * q + dd[1]) * q + dd[2]) * q + dd[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((dd[0] * q + dd[1]) * q + dd[2]) * q + dd[3]) * q + 1); }
  const q = p - 0.5, r2 = q * q;
  return ((((((a[0] * r2 + a[1]) * r2 + a[2]) * r2 + a[3]) * r2 + a[4]) * r2 + a[5]) * q) / (((((b[0] * r2 + b[1]) * r2 + b[2]) * r2 + b[3]) * r2 + b[4]) * r2 + 1);
}
console.log('\n## D. Observer estimate of distance-to-line from one hour of 60 s samples (today, no hysteresis)');
console.log('profile | true d m | runs with a flip | median |d_hat - d| m among them | p90');
for (const name of ['urban', 'canyon']) {
  for (const d of [5, 10, 20, 40]) {
    const errs = [];
    let flipped = 0;
    for (let i = 0; i < RUNS; i++) {
      const { samples } = run(PROFILES[name], d, null, 3600, 77_000 + 13 * d + i);
      const counts = {};
      for (const s of samples) counts[s] = (counts[s] ?? 0) + 1;
      const own = `${home.lat.toFixed(6)},${home.lon.toFixed(6)}`;
      const pFar = 1 - (counts[own] ?? 0) / samples.length;
      if (pFar === 0 || pFar === 1) continue;
      flipped++;
      const dHat = 10 * invNorm(1 - pFar);
      errs.push(Math.abs(dHat - d));
    }
    console.log(`${name} | ${d} | ${pct(flipped / RUNS)} | ${errs.length ? quantile(errs, 0.5).toFixed(1) : '-'} | ${errs.length ? quantile(errs, 0.9).toFixed(1) : '-'}`);
  }
}

// E. The bound the ring promises: max distance from the reported cell centre to the raw fix, with each margin.
console.log('\n## E. Largest |reported centre - raw fix| seen over all walks (the ring radius is 500 m)');
for (const margin of [null, 50, 100, 103.5, 150]) {
  let worst = 0;
  for (let i = 0; i < 200; i++) {
    const r = rng(424242 + i);
    let held = null;
    const ex = ar1(r, 17.7, 120), ny = ar1(r, 17.7, 120);
    const heading = r() * 2 * Math.PI;
    for (let t = 0; t < 1800; t++) {
      const raw = shift(shift(HERALD, 1.4 * t * Math.sin(heading), 1.4 * t * Math.cos(heading)), ex(), ny());
      const c = margin === null ? coarsen(raw.lat, raw.lon, CELL) : snapHeld(raw.lat, raw.lon, CELL, held, margin);
      held = c;
      const { east, north } = offset(c, raw);
      worst = Math.max(worst, Math.hypot(east, north));
    }
  }
  console.log(`${margin === null ? 'none(today)' : margin + ' m'}: worst ${worst.toFixed(0)} m; theoretical sqrt2*(250+m) = ${(Math.SQRT2 * (250 + (margin ?? 0))).toFixed(0)} m`);
}
