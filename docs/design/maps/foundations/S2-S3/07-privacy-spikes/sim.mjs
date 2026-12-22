// audit-07 (S2/S3 privacy): a walker crossing ~500 m cells for an hour, under today's coarsening and
// under proposed schemes, and a Bayesian observer (particle filter + genealogy smoother) that knows the
// scheme (Kerckhoffs) and reconstructs the path from the cells a peer receives (one every 60 s, the
// presence beat, presence.svelte.ts:29). Local metric plane; cells of S metres, centred on multiples of S
// as position.svelte.ts:71-91 does (Math.round to a global lattice).
//
// usage: node sim.mjs [runs=30] [particles=2000] [only=schemeName,...]

const RUNS = +(process.argv[2] ?? 30);
const N = +(process.argv[3] ?? 2000);
const ONLY = process.argv[4] ? process.argv[4].split(',') : null;

const S = 500;            // the coarse grid, position.svelte.ts:34
const FIX_DT = 5;         // a fix every 5 s (watchPosition, network location)
const BEAT = 60;          // presence to peers every 60 s, constant (presence.svelte.ts:29)
const T = 3600;           // one hour
const SIGMA = 15;         // network-location noise per axis, metres (coarse mode is enableHighAccuracy:false)
const TAU = 30;           // its correlation time, seconds
const A = Math.exp(-FIX_DT / TAU);
const INNOV = SIGMA * Math.sqrt(1 - A * A);

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

const OFF = 2048, W = 4096;
const enc = (i, j) => (i + OFF) * W + (j + OFF);
const decI = (c) => Math.floor(c / W) - OFF;
const decJ = (c) => (c % W) - OFF;

// ---- partitions -------------------------------------------------------------------------------
// public: today's fixed global lattice. offset: AOSP LocationFudger's idea, a secret offset added to the
// position before snapping (the reported lattice is unchanged, so the offset is not revealed by it).
// keyed: every edge segment between two cells moved by its own secret amount in [-B, B].
function cellOf(x, y, sec) {
  if (sec.kind === 'public') return enc(Math.round(x / S), Math.round(y / S));
  if (sec.kind === 'offset') return enc(Math.round((x + sec.ox) / S), Math.round((y + sec.oy) / S));
  const i0 = Math.round(x / S);
  let j = Math.round(y / S);
  for (let g = 0; g < 3; g++) {
    if (y >= S * (j + 0.5) + seg(sec, 1, i0, j)) j++;
    else if (y < S * (j - 0.5) + seg(sec, 1, i0, j - 1)) j--;
    else break;
  }
  let i = i0;
  for (let g = 0; g < 3; g++) {
    if (x >= S * (i + 0.5) + seg(sec, 0, i, j)) i++;
    else if (x < S * (i - 0.5) + seg(sec, 0, i - 1, j)) i--;
    else break;
  }
  return enc(i, j);
}
function seg(sec, axis, i, j) {
  const k = (axis * W + (i + OFF)) * W + (j + OFF);
  let v = sec.map.get(k);
  if (v === undefined) { v = (sec.rng() * 2 - 1) * sec.B; sec.map.set(k, v); }
  return v;
}

// ---- the phone's side: which cell is reported --------------------------------------------------
function drawM(h, r) { return h ? h.lo + r() * (h.hi - h.lo) : 0; }
/** state: {cur, M}. Hysteresis: switch only once the raw fix is M past the shared edge. */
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

// ---- schemes ------------------------------------------------------------------------------------
const SCHEMES = {
  'S0-today':            { part: 'public', h: null },
  'S1-hyst100':          { part: 'public', h: { lo: 100, hi: 100 } },
  'S2-offset/signon':    { part: 'offset', sd: S / 4, h: null },
  'S3-randhyst':         { part: 'public', h: { lo: 50, hi: 200 } },
  'S4-keyed125':         { part: 'keyed', B: 125, h: null },
  'S5-keyed125+randhyst': { part: 'keyed', B: 125, h: { lo: 50, hi: 200 } },
  'S6-keyed100+randhyst150': { part: 'keyed', B: 100, h: { lo: 50, hi: 150 } },
};
function newSecret(sc, r) {
  if (sc.part === 'public') return { kind: 'public' };
  if (sc.part === 'offset') return { kind: 'offset', ox: gauss(r) * sc.sd, oy: gauss(r) * sc.sd };
  return { kind: 'keyed', B: sc.B, map: new Map(), rng: r };
}
function copySecret(s, r) {
  if (s.kind === 'public') return s;
  if (s.kind === 'offset') return { kind: 'offset', ox: s.ox + gauss(r) * 2, oy: s.oy + gauss(r) * 2 };
  return { kind: 'keyed', B: s.B, map: new Map(s.map), rng: r };
}

// ---- the walker (truth) -------------------------------------------------------------------------
// A patrol on a street grid aligned with the lattice (as US section-line grids are with a lat/lon
// lattice): streets every 200 m E-W and 100 m N-S, a random phase against the lattice; 1.1-1.5 m/s;
// straight 60%, left 20%, right 20% at each corner; three stops of 4-10 minutes.
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
function walker(r) {
  const bx = 200, by = 100;
  const phx = r() * S * 4, phy = r() * S * 4;
  let x = phx, y = phy;
  let d = Math.floor(r() * 4);
  const v = 1.1 + r() * 0.4;
  const stops = [0, 1, 2].map(() => 300 + r() * 3000).sort((a, b) => a - b).map((s) => [s, s + 240 + r() * 360]);
  const X = new Float64Array(T + 1), Y = new Float64Array(T + 1), D = new Uint8Array(T + 1);
  let toNext = (d % 2 === 0 ? bx : by);
  for (let t = 0; t <= T; t++) {
    X[t] = x; Y[t] = y;
    const dwell = stops.some(([a, b]) => t >= a && t < b);
    D[t] = dwell ? 1 : 0;
    if (dwell) continue;
    let left = v;
    while (left > 0) {
      const stepLen = Math.min(left, toNext);
      x += DX[d] * stepLen; y += DY[d] * stepLen; left -= stepLen; toNext -= stepLen;
      if (toNext <= 1e-9) {
        const u = r();
        if (u < 0.2) d = (d + 1) % 4; else if (u < 0.4) d = (d + 3) % 4;
        toNext = d % 2 === 0 ? bx : by;
      }
    }
  }
  return { X, Y, D };
}

/** What the peer receives: the reported cell at every beat (k = 0..60), and when the watch's `position` signal would go. */
function observe(truth, sc, r) {
  const sec = newSecret(sc, r);
  const st = { cur: -1, M: 0 };
  let nx = gauss(r) * SIGMA, ny = gauss(r) * SIGMA;
  const obs = [], sends = [];
  let lastSentCell = -1, lastSentT = -1e9;
  for (let t = 0; t <= T; t += FIX_DT) {
    if (t > 0) { nx = A * nx + INNOV * gauss(r); ny = A * ny + INNOV * gauss(r); }
    update(st, truth.X[t] + nx, truth.Y[t] + ny, sec, sc.h, r);
    if (t % BEAT === 0) {
      obs.push(st.cur);
      // session.svelte.ts:298-307 + 394: a beat every 60 s sends when the cell changed or 240 s passed.
      if (st.cur !== lastSentCell || t - lastSentT >= 240) { sends.push({ t, changed: st.cur !== lastSentCell }); lastSentCell = st.cur; lastSentT = t; }
    }
  }
  return { obs, sends, sec };
}

// ---- the observer ------------------------------------------------------------------------------
function attack(obs, sc, ref, r) {
  const K = obs.length - 1;
  const px = new Float64Array(N), py = new Float64Array(N), pv = new Float64Array(N);
  const ph = new Uint8Array(N), pd = new Uint8Array(N);
  const pnx = new Float64Array(N), pny = new Float64Array(N), pM = new Float64Array(N);
  const pcur = new Int32Array(N);
  let psec = new Array(N);
  let w = new Float64Array(N).fill(1 / N);
  const c0 = obs[0];
  const cx = decI(c0) * S, cy = decJ(c0) * S;
  const span = S / 2 + 3 * SIGMA + (sc.sd ? 3 * sc.sd : 0) + (sc.B ?? 0) + 20;
  // a particle consistent with cell `c` (and with the known start, where the observer has one)
  function seed(i, c, at) {
    const sx = decI(c) * S, sy = decJ(c) * S;
    for (let tries = 0; ; tries++) {
      if (tries > 2_000_000) throw new Error('seed failed');
      const x = at ? at.x : sx + (r() * 2 - 1) * span, y = at ? at.y : sy + (r() * 2 - 1) * span;
      const nx = gauss(r) * SIGMA, ny = gauss(r) * SIGMA;
      const sec = newSecret(sc, r);
      const s0 = { cur: -1, M: 0 };
      update(s0, x + nx, y + ny, sec, sc.h, r);
      if (s0.cur !== c) continue;
      px[i] = x; py[i] = y; pnx[i] = nx; pny[i] = ny; pcur[i] = s0.cur; pM[i] = s0.M; psec[i] = sec;
      ph[i] = Math.floor(r() * 4); pv[i] = 1.0 + r() * 0.6; pd[i] = r() < 0.15 ? 1 : 0;
      return;
    }
  }
  for (let i = 0; i < N; i++) seed(i, c0, ref);
  const posX = [Float64Array.from(px)], posY = [Float64Array.from(py)], anc = [Int32Array.from({ length: N }, (_, i) => i)];
  const filt = [[mean(px, w), mean(py, w)]];
  const st = { cur: 0, M: 0 };
  let reseeds = 0;
  for (let t = FIX_DT; t <= T; t += FIX_DT) {
    for (let i = 0; i < N; i++) {
      // motion prior: stop for ~6 min about every 12; turn 90 degrees about every 150 s; 0.8-1.8 m/s
      if (pd[i]) { if (r() < FIX_DT / 360) pd[i] = 0; }
      else if (r() < FIX_DT / 720) pd[i] = 1;
      if (!pd[i]) {
        if (r() < FIX_DT / 150) ph[i] = (ph[i] + (r() < 0.5 ? 1 : 3)) % 4;
        pv[i] = Math.min(1.8, Math.max(0.8, pv[i] + gauss(r) * 0.05));
        px[i] += DX[ph[i]] * pv[i] * FIX_DT; py[i] += DY[ph[i]] * pv[i] * FIX_DT;
      }
      pnx[i] = A * pnx[i] + INNOV * gauss(r); pny[i] = A * pny[i] + INNOV * gauss(r);
      st.cur = pcur[i]; st.M = pM[i];
      update(st, px[i] + pnx[i], py[i] + pny[i], psec[i], sc.h, r);
      pcur[i] = st.cur; pM[i] = st.M;
    }
    if (t % BEAT !== 0) continue;
    const k = t / BEAT, o = obs[k];
    // lost (almost nobody explains the cell): re-seed half the misses inside it, so the observer recovers
    let hits = 0; for (let i = 0; i < N; i++) if (pcur[i] === o) hits++;
    if (hits < N / 50) { let n = 0; for (let i = 0; i < N && n < N / 2; i++) if (pcur[i] !== o) { seed(i, o, null); n++; } reseeds++; }
    let sum = 0;
    for (let i = 0; i < N; i++) { w[i] *= pcur[i] === o ? 1 : 1e-6; sum += w[i]; }
    for (let i = 0; i < N; i++) w[i] /= sum;
    posX.push(Float64Array.from(px)); posY.push(Float64Array.from(py));
    filt.push([mean(px, w), mean(py, w)]);
    if (k === K) break;
    let ess = 0; for (let i = 0; i < N; i++) ess += w[i] * w[i]; ess = 1 / ess;
    const a = new Int32Array(N);
    if (ess < N / 2) {
      // systematic resampling
      const u0 = r() / N; let c = w[0], j = 0;
      for (let i = 0; i < N; i++) { const u = u0 + i / N; while (u > c && j < N - 1) { j++; c += w[j]; } a[i] = j; }
      const cp = (arr) => { const o2 = arr.slice(); for (let i = 0; i < N; i++) arr[i] = o2[a[i]]; };
      cp(px); cp(py); cp(pv); cp(ph); cp(pd); cp(pnx); cp(pny); cp(pM); cp(pcur);
      for (let i = 0; i < N; i++) { px[i] += gauss(r) * 4; py[i] += gauss(r) * 4; } // roughening
      const ns = new Array(N); for (let i = 0; i < N; i++) ns[i] = copySecret(psec[a[i]], r); psec = ns;
      w.fill(1 / N);
    } else for (let i = 0; i < N; i++) a[i] = i;
    anc.push(a);
  }
  // genealogy smoother: every beat, from the final particles' ancestry
  const sm = Array.from({ length: K + 1 }, () => [0, 0]);
  for (let i = 0; i < N; i++) {
    let j = i;
    for (let k = K; k >= 0; k--) {
      sm[k][0] += w[i] * posX[k][j]; sm[k][1] += w[i] * posY[k][j];
      if (k > 0) j = anc[k - 1][j];
    }
  }
  return { filt, sm, reseeds };
}
function mean(a, w) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * w[i]; return s; }

// ---- reporting ----------------------------------------------------------------------------------
function q(arr, p) { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
const frac = (arr, f) => arr.filter(f).length / arr.length;

const results = {};
const t0 = Date.now();
for (const [name, sc] of Object.entries(SCHEMES)) {
  if (ONLY && !ONLY.includes(name)) continue;
  for (const refMode of [false, true]) {
    const key = name + (refMode ? ' +start known' : '');
    const E = { naive: [], filt: [], sm: [], smDwell: [], smMove: [], naiveDwell: [], sends: [], changes: [] };
    for (let run = 0; run < RUNS; run++) {
      const r = mulberry32(1000 + run * 7919);           // same walk and noise for every scheme
      const truth = walker(r);
      const ro = mulberry32(5000 + run * 104729);
      const { obs, sends } = observe(truth, sc, ro);
      const ra = mulberry32(9000 + run * 15485863 + (refMode ? 1 : 0));
      const { filt, sm } = attack(obs, sc, refMode ? { x: truth.X[0], y: truth.Y[0] } : null, ra);
      E.sends.push(sends.length); E.changes.push(sends.filter((s) => s.changed).length - 1);
      for (let k = 0; k < obs.length; k++) {
        const t = k * BEAT, tx = truth.X[t], ty = truth.Y[t];
        const nv = Math.hypot(decI(obs[k]) * S - tx, decJ(obs[k]) * S - ty);
        const fe = Math.hypot(filt[k][0] - tx, filt[k][1] - ty);
        const se = Math.hypot(sm[k][0] - tx, sm[k][1] - ty);
        E.naive.push(nv); E.filt.push(fe); E.sm.push(se);
        (truth.D[t] ? E.smDwell : E.smMove).push(se);
        if (truth.D[t]) E.naiveDwell.push(nv);
      }
    }
    const row = {
      naive_med: q(E.naive, 0.5), naive_p90: q(E.naive, 0.9), naive_max: q(E.naive, 0.999), filt_med: q(E.filt, 0.5), sm_med: q(E.sm, 0.5), sm_p10: q(E.sm, 0.1),
      sm_lt50: frac(E.sm, (e) => e < 50), sm_lt100: frac(E.sm, (e) => e < 100),
      dwell_sm_med: q(E.smDwell, 0.5), dwell_naive_med: q(E.naiveDwell, 0.5), move_sm_med: q(E.smMove, 0.5),
      leak_ratio: q(E.sm, 0.5) / q(E.naive, 0.5),
      position_signals_per_h: E.sends.reduce((a, b) => a + b, 0) / RUNS,
      cell_changes_per_h: E.changes.reduce((a, b) => a + b, 0) / RUNS
    };
    results[key] = row;
    console.log(key.padEnd(40), Object.entries(row).map(([k, v]) => `${k}=${v.toFixed(k.startsWith('sm_lt') || k === 'leak_ratio' ? 2 : 0)}`).join(' '), `(${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./results-walk.json', import.meta.url), JSON.stringify({ RUNS, N, SIGMA, TAU, S, results }, null, 2));
