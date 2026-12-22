// audit-07: what the cleartext cadence of `position` signals tells anybody subscribed to kind 20910 on a
// public relay (the `t` tag is in the clear, signal.ts:358; the event is signed by the operational key).
// Sending rules as built: session.svelte.ts:281-307, 394 — coarse: a check every 60 s, sent when the cell
// changed or 240 s passed; exact: a check every 15 s, sent when moved >= 15 m or 240 s passed.
// The same walker as sim.mjs. The observer sees only send times, and calls a minute "moving" when it
// holds a send that the 240 s rule does not explain.
// usage: node cadence.mjs [runs=200]
const RUNS = +(process.argv[2] ?? 200);
const S = 500, T = 3600;
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
function walker(r) {
  const bx = 200, by = 100, phx = r() * S * 4, phy = r() * S * 4;
  let x = phx, y = phy, d = Math.floor(r() * 4); const v = 1.1 + r() * 0.4;
  const stops = [0, 1, 2].map(() => 300 + r() * 3000).sort((a, b) => a - b).map((s) => [s, s + 240 + r() * 360]);
  const X = new Float64Array(T + 1), Y = new Float64Array(T + 1), D = new Uint8Array(T + 1);
  let toNext = d % 2 === 0 ? bx : by;
  for (let t = 0; t <= T; t++) {
    X[t] = x; Y[t] = y; const dwell = stops.some(([a, b]) => t >= a && t < b); D[t] = dwell ? 1 : 0; if (dwell) continue;
    let left = v;
    while (left > 0) { const st = Math.min(left, toNext); x += DX[d] * st; y += DY[d] * st; left -= st; toNext -= st; if (toNext <= 1e-9) { const u = r(); if (u < 0.2) d = (d + 1) % 4; else if (u < 0.4) d = (d + 3) % 4; toNext = d % 2 === 0 ? bx : by; } }
  }
  return { X, Y, D };
}
function simulate(mode, sigma, tau, threshold, constant) {
  let acc = 0, minutes = 0, sends = 0, dwellSends = 0, dwellMinutes = 0, tp = 0, fp = 0, pos = 0, neg = 0;
  for (let run = 0; run < RUNS; run++) {
    const r = mulberry32(1000 + run * 7919), w = walker(r);
    const a = Math.exp(-1 / tau), inn = sigma * Math.sqrt(1 - a * a);
    let nx = gauss(r) * sigma, ny = gauss(r) * sigma;
    const every = mode === 'exact' ? 15 : 60;
    let lastX = null, lastY = null, lastCell = null, lastT = -1e9;
    const sendT = [];
    for (let t = 0; t <= T; t++) {
      if (t > 0) { nx = a * nx + inn * gauss(r); ny = a * ny + inn * gauss(r); }
      if (t % every !== 0) continue;
      const rx = w.X[t] + nx, ry = w.Y[t] + ny;
      let due;
      if (constant) due = true;
      else if (mode === 'exact') due = lastX === null || Math.hypot(rx - lastX, ry - lastY) >= threshold(sigma) || t - lastT >= 240;
      else { const c = `${Math.round(rx / S)},${Math.round(ry / S)}`; due = c !== lastCell || t - lastT >= 240; lastCell = c; }
      if (due) { sendT.push(t); lastT = t; lastX = rx; lastY = ry; }
    }
    sends += sendT.length;
    // per minute: truth moving = moved > 30 m; observer's call = a send not explained by the 240 s rule
    for (let m = 1; m < 60; m++) {
      const t0 = m * 60, t1 = t0 + 60;
      const moving = Math.hypot(w.X[t1] - w.X[t0], w.Y[t1] - w.Y[t0]) > 30;
      const inMin = sendT.filter((t) => t > t0 && t <= t1);
      const call = inMin.some((t) => { const prev = sendT[sendT.indexOf(t) - 1] ?? -1e9; return t - prev < 240; });
      minutes++; if (call === moving) acc++;
      if (moving) { pos++; if (call) tp++; } else { neg++; if (call) fp++; }
      if (!moving && w.D[t0] && w.D[t1]) { dwellMinutes++; dwellSends += inMin.length; }
    }
  }
  return { per_hour: sends / RUNS, accuracy: acc / minutes, detects_moving: tp / pos, false_moving: fp / neg, sends_per_still_hour: (dwellSends / Math.max(1, dwellMinutes)) * 60 };
}
const rows = [
  ['coarse, as built (cell changed or 240 s, checked every 60 s)', 'coarse', 15, 30, null, false],
  ['coarse, constant 60 s', 'coarse', 15, 30, null, true],
  ['exact, as built, GPS sigma 5 m (open sky)', 'exact', 5, 20, () => 15, false],
  ['exact, as built, GPS sigma 15 m (street canyon)', 'exact', 15, 20, () => 15, false],
  ['exact, moved >= max(15, 2.45 sigma) (LF14 proposal), sigma 15', 'exact', 15, 20, (s) => Math.max(15, 2.45 * s), false],
  ['exact, constant 15 s', 'exact', 15, 20, null, true]
];
const out = {};
for (const [label, mode, sigma, tau, thr, constant] of rows) {
  const res = simulate(mode, sigma, tau, thr, constant);
  out[label] = res;
  console.log(label.padEnd(66), Object.entries(res).map(([k, v]) => `${k}=${v.toFixed(2)}`).join(' '));
}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./results-cadence.json', import.meta.url), JSON.stringify(out, null, 2));
