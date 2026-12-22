// audit-07: the averaging attack on a person who is still (LF13). One night: an hour at one spot, a cell to
// each peer every 60 s. Thirty nights: ten minutes at the same spot each night (a regular start point).
// The observer knows the scheme and the noise model, not the secrets, and takes the best of three estimators:
//   C  the reported lattice point (the face value; averaged over beats)
//   F  flap inversion: P(raw past the public edge) = Phi(d / sigma), solved for d, from every beat
//   F1 the same from the first beat of each night only (hysteresis makes later beats sticky)
// usage: node dwell.mjs [spots=600]
const SPOTS = +(process.argv[2] ?? 600);
const S = 500, FIX_DT = 5, BEAT = 60, SIGMA = 15, TAU = 30;
const A = Math.exp(-FIX_DT / TAU), INNOV = SIGMA * Math.sqrt(1 - A * A);
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
const OFF = 2048, W = 4096;
const enc = (i, j) => (i + OFF) * W + (j + OFF), decI = (c) => Math.floor(c / W) - OFF, decJ = (c) => (c % W) - OFF;
function seg(sec, axis, i, j) { const k = (axis * W + (i + OFF)) * W + (j + OFF); let v = sec.map.get(k); if (v === undefined) { v = (sec.rng() * 2 - 1) * sec.B; sec.map.set(k, v); } return v; }
function cellOf(x, y, sec) {
  if (sec.kind === 'public') return enc(Math.round(x / S), Math.round(y / S));
  if (sec.kind === 'offset') return enc(Math.round((x + sec.ox) / S), Math.round((y + sec.oy) / S));
  const i0 = Math.round(x / S); let j = Math.round(y / S);
  for (let g = 0; g < 3; g++) { if (y >= S * (j + 0.5) + seg(sec, 1, i0, j)) j++; else if (y < S * (j - 0.5) + seg(sec, 1, i0, j - 1)) j--; else break; }
  let i = i0;
  for (let g = 0; g < 3; g++) { if (x >= S * (i + 0.5) + seg(sec, 0, i, j)) i++; else if (x < S * (i - 0.5) + seg(sec, 0, i - 1, j)) i--; else break; }
  return enc(i, j);
}
const drawM = (h, r) => (h ? h.lo + r() * (h.hi - h.lo) : 0);
function update(st, rx, ry, sec, h, r) {
  const c = cellOf(rx, ry, sec);
  if (st.cur === -1) { st.cur = c; st.M = drawM(h, r); return; }
  if (c === st.cur) return;
  if (!h) { st.cur = c; return; }
  const di = decI(c) - decI(st.cur), dj = decJ(c) - decJ(st.cur);
  if (Math.abs(di) > 1 || Math.abs(dj) > 1) { st.cur = c; st.M = drawM(h, r); return; }
  if (di !== 0 && cellOf(rx - Math.sign(di) * st.M, ry, sec) !== c) return;
  if (dj !== 0 && cellOf(rx, ry - Math.sign(dj) * st.M, sec) !== c) return;
  st.cur = c; st.M = drawM(h, r);
}
// secret lifetimes: 'signon' draws a new secret every night; 'device' keeps one for every night
const SCHEMES = {
  'S0-today':             { part: 'public', h: null },
  'S1-hyst100':           { part: 'public', h: { lo: 100, hi: 100 } },
  'S2-offset/signon':     { part: 'offset', sd: S / 4, life: 'signon', h: null },
  'S2d-offset/device':    { part: 'offset', sd: S / 4, life: 'device', h: null },
  'S3-randhyst':          { part: 'public', h: { lo: 50, hi: 200 } },
  'S4-keyed125':          { part: 'keyed', B: 125, life: 'device', h: null },
  'S5-keyed125+randhyst': { part: 'keyed', B: 125, life: 'device', h: { lo: 50, hi: 200 } },
  'S5n-keyed/signon+randhyst': { part: 'keyed', B: 125, life: 'signon', h: { lo: 50, hi: 200 } },
  'S6-keyed100+randhyst150': { part: 'keyed', B: 100, life: 'device', h: { lo: 50, hi: 150 } },
};
function newSecret(sc, r) {
  if (sc.part === 'public') return { kind: 'public' };
  if (sc.part === 'offset') return { kind: 'offset', ox: gauss(r) * sc.sd, oy: gauss(r) * sc.sd };
  return { kind: 'keyed', B: sc.B, map: new Map(), rng: r };
}
const Phiinv = (p) => { // Acklam's rational approximation
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r2 = q * q;
  return (((((a[0] * r2 + a[1]) * r2 + a[2]) * r2 + a[3]) * r2 + a[4]) * r2 + a[5]) * q / (((((b[0] * r2 + b[1]) * r2 + b[2]) * r2 + b[3]) * r2 + b[4]) * r2 + 1);
};
/** Flap inversion along one axis from the indices seen; the centre where nothing flapped. */
function flap(idx) {
  const lo = Math.min(...idx), hi = Math.max(...idx);
  if (lo === hi || hi - lo > 1) return idx.reduce((s, v) => s + v, 0) / idx.length * S;
  const n = idx.length, f = Math.min(1 - 0.5 / n, Math.max(0.5 / n, idx.filter((v) => v === hi).length / n));
  return S * (lo + 0.5) + SIGMA * Phiinv(f);
}
function run(nights, minutes, sc, seed) {
  const r = mulberry32(seed);
  const px = (r() - 0.5) * S + S * 7, py = (r() - 0.5) * S - S * 3;
  let sec = newSecret(sc, r);
  const all = [], firsts = [];
  for (let n = 0; n < nights; n++) {
    if (n > 0 && sc.life === 'signon') sec = newSecret(sc, r);
    const st = { cur: -1, M: 0 };
    let nx = gauss(r) * SIGMA, ny = gauss(r) * SIGMA;
    for (let t = 0; t <= minutes * 60; t += FIX_DT) {
      if (t > 0) { nx = A * nx + INNOV * gauss(r); ny = A * ny + INNOV * gauss(r); }
      update(st, px + nx, py + ny, sec, sc.h, r);
      if (t % BEAT === 0) { all.push(st.cur); if (t === 0) firsts.push(st.cur); }
    }
  }
  const est = {
    C: [all.reduce((s, c) => s + decI(c), 0) / all.length * S, all.reduce((s, c) => s + decJ(c), 0) / all.length * S],
    F: [flap(all.map(decI)), flap(all.map(decJ))],
    F1: [flap(firsts.map(decI)), flap(firsts.map(decJ))]
  };
  const edge = Math.min(Math.abs(((px / S) % 1 + 1) % 1 - 0.5), Math.abs(((py / S) % 1 + 1) % 1 - 0.5)) * S; // to the nearest public edge
  const err = Object.fromEntries(Object.entries(est).map(([k, [x, y]]) => [k, Math.hypot(x - px, y - py)]));
  // the better-placed of the two axes: how exactly the observer puts this person on one line
  const axis = Object.fromEntries(Object.entries(est).map(([k, [x, y]]) => [k, Math.min(Math.abs(x - px), Math.abs(y - py))]));
  return { err, axis, edge, flapped: new Set(all).size > 1 };
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const out = {};
for (const [label, nights, minutes] of [['one night, an hour still', 1, 60], ['30 nights, 10 min each at one spot', 30, 10]]) {
  console.log(`\n== ${label} (${SPOTS} spots, sigma ${SIGMA} m)`);
  out[label] = {};
  for (const [name, sc] of Object.entries(SCHEMES)) {
    const R = Array.from({ length: SPOTS }, (_, i) => run(nights, minutes, sc, 777 + i * 131));
    // the observer's best estimator for this scheme, chosen by median error (they can simulate it too)
    const best = ['C', 'F', 'F1'].map((k) => [k, q(R.map((x) => x.err[k]), 0.5)]).sort((a, b) => a[1] - b[1])[0][0];
    const e = R.map((x) => x.err[best]);
    const near = R.filter((x) => x.edge < 30).map((x) => x.err[best]);
    const nearAxis = R.filter((x) => x.edge < 30).map((x) => x.axis[best]);
    const axis10 = R.filter((x) => x.axis[best] < 10).length / R.length;
    const row = { estimator: best, median: q(e, 0.5), p10: q(e, 0.1), lt25: e.filter((v) => v < 25).length / e.length, lt50: e.filter((v) => v < 50).length / e.length, flapped: R.filter((x) => x.flapped).length / R.length, near_edge_median: near.length ? q(near, 0.5) : NaN, near_edge_n: near.length, near_edge_axis_median: q(nearAxis, 0.5), axis_lt10: axis10 };
    out[label][name] = row;
    console.log(name.padEnd(28), `est=${best} median=${row.median.toFixed(0)}m p10=${row.p10.toFixed(0)}m <25m=${(row.lt25 * 100).toFixed(0)}% <50m=${(row.lt50 * 100).toFixed(0)}% flapped=${(row.flapped * 100).toFixed(0)}% within30mOfEdge: median=${row.near_edge_median.toFixed(0)}m (n=${near.length}) its line to ${row.near_edge_axis_median.toFixed(0)}m; any spot on a line to <10m: ${(axis10 * 100).toFixed(0)}%`);
  }
}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./results-dwell.json', import.meta.url), JSON.stringify(out, null, 2));
