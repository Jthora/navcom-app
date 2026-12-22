/**
 * The home observer of the S3 decision memo §1.5, run against core's own `forSend` and `Departure`
 * [memo A29; the Locator's L1]. A port of the rev-2 rerun (`departure.mjs`, on the Locator's `lib.mjs`):
 * the same operator, route, waits, noise, seeds and observers, with the coarsener and the departure rule
 * replaced by the exported code, so what this measures is what ships.
 *
 * The model, unchanged: a local plane at the equator (x east, y north, metres; there the public lattice
 * is the square c = 500 grid the Locator modelled). The operator signs on at HOME, waits 0–30 s, walks
 * x then y to a CORNER 400–1,400 m away on each axis, stands an hour, walks back y then x, and stands
 * down 60–300 s after reaching home. A fix every 5 s, AR(1) noise σ 15 m, τ 30 s, so a 68% accuracy of
 * 22.6 m. One hostile recipient (the watch and a paired peer) logs every event with its time and knows
 * every distribution and the rule, not H.
 *
 * Two differences from the rerun, both the code's: the trigger is per axis (memo §1.2; the rerun's
 * stopgap re-snapped both axes when either crossed), and "past H" subtracts both fixes' accuracies
 * (memo §1.5 rule 2; the rerun used raw distance, and its observer allowed for neither). The observer
 * here allows for the accuracy term: its expected release radius is E[H] + 2 × 22.6 m.
 *
 * Simulation only: no relay, device or real place.
 */
import { Departure, METRES_PER_DEGREE, RawFix, coarseState, forSend } from '../../src/index.js';

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r: () => number): number {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
/** Acklam's inverse normal, as 07's dwell.mjs. */
function phiInv(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - pl) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  const q = p - 0.5;
  const r2 = q * q;
  return ((((((a[0]! * r2 + a[1]!) * r2 + a[2]!) * r2 + a[3]!) * r2 + a[4]!) * r2 + a[5]!) * q) / (((((b[0]! * r2 + b[1]!) * r2 + b[2]!) * r2 + b[3]!) * r2 + b[4]!) * r2 + 1);
}
const quantile = (v: number[], p: number) => [...v].sort((x, y) => x - y)[Math.min(v.length - 1, Math.floor(p * v.length))]!;
const median = (v: number[]) => quantile(v, 0.5);

const C = 500;
const MARGIN = 100;
const FIX_DT = 5;
const SIGMA = 15;
/** A circular Gaussian's 68% radius at σ per axis. */
const R68 = SIGMA * Math.sqrt(-2 * Math.log(0.32));
const BEH = { d1lo: 0, d1hi: 30, pWait: 0.3, waitMax: 40 };
const PACE0 = 1 / 1.3 + (BEH.pWait * BEH.waitMax) / 2 / 100;
const D1HAT = (BEH.d1lo + BEH.d1hi) / 2;
const D2LO = 60;
const D2HI = 300;
const D2HAT = (D2LO + D2HI) / 2;
const HLO = 100;
const HHI = 400;
/** Where the observer expects the release: E[H] beyond the start, plus the accuracy term the rule subtracts. */
const EH = (HLO + HHI) / 2 + 2 * R68;

interface Site { hx: number; hy: number; cx: number; cy: number; sx: number; sy: number }
interface Path { X: number[]; Y: number[]; tArrive: number; tLeaveCorner: number; tEnd: number }
interface Rec { t: number; i?: number; j?: number }

function buildPath(site: Site, v: number, r: () => number): Path {
  const X: number[] = [];
  const Y: number[] = [];
  let x = site.hx;
  let y = site.hy;
  let since = 0;
  const push = () => {
    X.push(x);
    Y.push(y);
  };
  const d1 = Math.floor(BEH.d1lo + r() * (BEH.d1hi - BEH.d1lo));
  for (let t = 0; t < d1; t++) push();
  if (!X.length) push();
  const walkTo = (tx: number, ty: number) => {
    for (;;) {
      const dx = tx - x;
      const dy = ty - y;
      if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) break;
      if (Math.abs(dx) > 1e-9) {
        const s = Math.min(v, Math.abs(dx));
        x += Math.sign(dx) * s;
        since += s;
      } else {
        const s = Math.min(v, Math.abs(dy));
        y += Math.sign(dy) * s;
        since += s;
      }
      push();
      if (since >= 100) {
        since -= 100;
        if (r() < BEH.pWait) {
          const w = Math.floor(r() * BEH.waitMax);
          for (let k = 0; k < w; k++) push();
        }
      }
    }
  };
  walkTo(site.cx, site.hy);
  walkTo(site.cx, site.cy);
  const tArrive = X.length;
  for (let t = 0; t < 3600; t++) push();
  const tLeaveCorner = X.length;
  walkTo(site.cx, site.hy);
  walkTo(site.hx, site.hy);
  const d2 = Math.floor(D2LO + r() * (D2HI - D2LO));
  for (let t = 0; t < d2; t++) push();
  return { X, Y, tArrive, tLeaveCorner, tEnd: X.length };
}

/** A metre on the plane as a fix: at the equator the lattice is the plane's square grid. */
const asFix = (x: number, y: number, t: number) => new RawFix(y / METRES_PER_DEGREE, x / METRES_PER_DEGREE, R68, null, t);
const cellOf = (p: { lat: number; lon: number }) => [Math.round((p.lon * METRES_PER_DEGREE) / C), Math.round((p.lat * METRES_PER_DEGREE) / C)] as const;

/**
 * One night. `rule`: the departure rule from core, or `none`, today's order (everything at the press).
 * What leaves, as the recipient logs it: the sign-on, presence each minute at a random moment, and the
 * watch's position on today's cadence (a cell change or 240 s, looked at each minute), each with the
 * held cell only where the rule lets a position go then.
 */
function runNight(site: Site, r: () => number, v: number, rule: 'departure' | 'none', hold: number) {
  const P = buildPath(site, v, r);
  const T = P.tEnd;
  const nfix = Math.floor((T - 1) / FIX_DT) + 1;
  const HI = new Int32Array(nfix);
  const HJ = new Int32Array(nfix);
  const placing = new Uint8Array(nfix);
  const A = Math.exp(-FIX_DT / 30);
  const inn = SIGMA * Math.sqrt(1 - A * A);
  let nx = gauss(r) * SIGMA;
  let ny = gauss(r) * SIGMA;
  const state = coarseState();
  const dep = rule === 'departure' ? new Departure(hold) : null;
  let placed = false;
  let tRel = rule === 'departure' ? Infinity : 0;
  for (let k = 0; k < nfix; k++) {
    const t = k * FIX_DT;
    nx = A * nx + inn * gauss(r);
    ny = A * ny + inn * gauss(r);
    const raw = asFix(P.X[t]! + nx, P.Y[t]! + ny, t);
    if (dep && dep.see(raw)) tRel = t;
    const may = !dep || dep.placing;
    if (may) placed = true;
    placing[k] = may ? 1 : 0;
    // As the terminal does: the first snap where the hold ends, the held cell from then on.
    if (placed) {
      const out = forSend(raw, 'coarse', state);
      if (out) [HI[k], HJ[k]] = cellOf(out);
    }
  }
  const at = (u: number) => Math.min(nfix - 1, Math.floor(u / FIX_DT));
  const released = (u: number) => u >= tRel && placing[at(u)] === 1;
  const tPub = tRel === Infinity ? T : tRel;
  const rec: Rec[] = [];
  const cellRec = (u: number): Rec => (released(u) ? { t: u, i: HI[at(u)]!, j: HJ[at(u)]! } : { t: u });
  if (tPub < T) rec.push(cellRec(tPub));
  for (let w = 0; tPub + w * 60 < T; w++) {
    const u = tPub + w * 60 + r() * 60;
    if (u >= T) break;
    rec.push(cellRec(u));
  }
  let li: number | null = null;
  let lj: number | null = null;
  let lt = -1e9;
  for (let w = 0; tPub + w * 60 < T; w++) {
    const u = tPub + w * 60 + r() * 60;
    if (u >= T) break;
    if (!released(u)) continue;
    const k = at(u);
    if (HI[k] !== li || HJ[k] !== lj || u - lt >= 240) {
      rec.push({ t: u, i: HI[k]!, j: HJ[k]! });
      li = HI[k]!;
      lj = HJ[k]!;
      lt = u;
    }
  }
  rec.sort((a, b) => a.t - b.t);
  return { rec, P, tPub, tSd: T };
}

interface Estimate { dep: number | null; depM: number | null; ret: number | null; retA: number | null; pace: number; j0: number | null }

function estimates(site: Site, rule: 'departure' | 'none', d: ReturnType<typeof runNight>): Estimate {
  const s = site.sx;
  const out: Estimate = { dep: null, depM: null, ret: null, retA: null, pace: PACE0, j0: null };
  out.j0 = d.rec.find((x) => x.i !== undefined)?.j ?? null;
  const R = d.rec.filter((x) => x.i !== undefined && x.t < d.P.tArrive);
  const back = (tk: number, thr: number, pace: number) => (rule === 'departure' ? thr - s * (EH + (tk - d.tPub) / pace) : thr - s * ((tk - D1HAT) / pace));
  for (let k = 1; k < R.length; k++) {
    if (R[k]!.i! - R[k - 1]!.i! !== s || R[k]!.j !== R[k - 1]!.j) continue;
    const tk = (R[k - 1]!.t + R[k]!.t) / 2;
    const thr = C * (R[k - 1]!.i! + 0.5 * s) + s * MARGIN;
    let pace = PACE0;
    const k2 = R.findIndex((x, m) => m > k && x.i !== R[k]!.i);
    if (k2 > 0 && R[k2]!.i === R[k]!.i! + s && R[k2]!.j === R[k]!.j) {
      pace = ((R[k2 - 1]!.t + R[k2]!.t) / 2 - tk) / C;
      pace = Math.min(1 / 0.9 + 0.2, Math.max(1 / 1.7, pace));
    }
    out.pace = pace;
    out.dep = back(tk, thr, pace);
    break;
  }
  const SW: { tk: number; thr: number }[] = [];
  for (let k = 1; k < R.length; k++) {
    if (R[k]!.i! - R[k - 1]!.i! === s && R[k]!.j === R[k - 1]!.j) SW.push({ tk: (R[k - 1]!.t + R[k]!.t) / 2, thr: C * (R[k - 1]!.i! + 0.5 * s) + s * MARGIN });
  }
  if (SW.length) {
    let pace = PACE0;
    if (SW.length >= 2) {
      pace = (SW[SW.length - 1]!.tk - SW[0]!.tk) / Math.abs(SW[SW.length - 1]!.thr - SW[0]!.thr);
      pace = Math.min(1 / 0.9 + 0.2, Math.max(1 / 1.7, pace));
    }
    const all = SW.map((w) => back(w.tk, w.thr, pace));
    out.depM = all.reduce((a, b) => a + b, 0) / all.length;
  }
  const R2 = d.rec.filter((x) => x.t >= d.P.tLeaveCorner);
  let kl = -1;
  for (let k = 1; k < R2.length; k++) {
    if (R2[k]!.i !== undefined && R2[k - 1]!.i !== undefined && R2[k]!.i! - R2[k - 1]!.i! === -s && R2[k]!.j === R2[k - 1]!.j) kl = k;
  }
  if (kl > 0) {
    const tk = (R2[kl - 1]!.t + R2[kl]!.t) / 2;
    const thr = C * (R2[kl - 1]!.i! - 0.5 * s) - s * MARGIN;
    out.ret = thr - s * ((d.tSd - D2HAT - tk) / out.pace);
    if (rule === 'departure') {
      let kLast = -1;
      for (let k = 0; k < R2.length; k++) if (R2[k]!.i !== undefined) kLast = k;
      const next = R2.slice(kLast + 1).find((x) => x.i === undefined);
      if (next) out.retA = thr - s * ((((R2[kLast]!.t + next.t) / 2) - tk) / out.pace + EH);
    }
  }
  return out;
}

/** 07's first-cell flap across the walking axis (nights.mjs), for the line. */
function flap(rows: number[]): number {
  const lo = Math.min(...rows);
  const hi = Math.max(...rows);
  if (lo === hi || hi - lo > 1) return (rows.reduce((a, b) => a + b, 0) / rows.length) * C;
  const n = rows.length;
  const f = Math.min(1 - 0.5 / n, Math.max(0.5 / n, rows.filter((v) => v === hi).length / n));
  return C * (lo + 0.5) + SIGMA * phiInv(f);
}

export interface Residual {
  /** The median error on the walking axis, in metres, of the strongest observer, and its share under 10 m. */
  axis: { metres: number; under10: number; observer: string };
  /** The home on a line: the smaller of the walking axis and the flap across it. */
  line: { metres: number; under10: number };
}

/** The home observer over `sites` homes × 30 nights, at 1, 10 and 30 nights, seeded as the rerun was. */
export function homeResidual(sites: number, rule: 'departure' | 'none'): Record<1 | 10 | 30, Residual> {
  const per: Record<number, Record<string, (number | null)[]>> = { 1: {}, 10: {}, 30: {} };
  for (let s = 0; s < sites; s++) {
    const r = mulberry32(1234 + s * 7919);
    const site: Site = (() => {
      const hx = r() * 4 * C;
      const hy = r() * 4 * C;
      const sx = r() < 0.5 ? -1 : 1;
      const sy = r() < 0.5 ? -1 : 1;
      return { hx, hy, cx: hx + sx * (400 + r() * 1000), cy: hy + sy * (400 + r() * 1000), sx, sy };
    })();
    const vP = 1.1 + r() * 0.4;
    const E: Estimate[] = [];
    for (let n = 0; n < 30; n++) {
      // H is drawn each night, as the terminal draws it; from the seed here, so the run repeats.
      const hold = HLO + r() * (HHI - HLO);
      E.push(estimates(site, rule, runNight(site, r, vP * (0.95 + r() * 0.1), rule, hold)));
    }
    for (const N of [1, 10, 30]) {
      const EN = E.slice(0, N);
      const ax = (f: (e: Estimate) => number | null) => {
        const v = EN.map(f).filter((x): x is number => x !== null && Number.isFinite(x));
        return v.length ? Math.abs(median(v) - site.hx) : null;
      };
      const retBest = (e: Estimate) => (e.retA !== null ? e.retA : e.ret);
      const pair = (a: number | null, b: number | null) => (a !== null && b !== null ? (a + b) / 2 : (a ?? b));
      const rows = EN.map((e) => e.j0).filter((x): x is number => x !== null);
      const yErr = rows.length ? Math.abs(flap(rows) - site.hy) : null;
      const xErr = ax((e) => pair(e.depM, e.ret));
      const cols: Record<string, number | null> = {
        dep: ax((e) => e.dep),
        depM: ax((e) => e.depM),
        ret: ax((e) => e.ret),
        retA: ax((e) => e.retA),
        both: ax((e) => pair(e.dep, e.ret)),
        bothA: ax((e) => pair(e.dep, retBest(e))),
        bothM: xErr,
        line: xErr !== null && yErr !== null ? Math.min(xErr, yErr) : null
      };
      for (const [k, v] of Object.entries(cols)) (per[N]![k] ??= []).push(v);
    }
  }
  const out = {} as Record<1 | 10 | 30, Residual>;
  for (const N of [1, 10, 30] as const) {
    const col = (k: string) => {
      const v = per[N]![k]!.filter((x): x is number => x !== null);
      return v.length ? { metres: median(v), under10: v.filter((x) => x < 10).length / v.length } : null;
    };
    let best: Residual['axis'] | null = null;
    for (const k of ['dep', 'depM', 'ret', 'retA', 'both', 'bothA', 'bothM']) {
      const c = col(k);
      if (c && (!best || c.metres < best.metres)) best = { ...c, observer: k };
    }
    out[N] = { axis: best!, line: col('line')! };
  }
  return out;
}
