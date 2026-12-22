// Spike 3 (LF14). An exact sharer: watchPosition at 1 Hz, a beat every 15 s (FIX_MOVING_SECONDS,
// session.svelte.ts:287), a send when "moved" or every 240 s still. Counts what a standing phone sends and
// the trail the watch draws from it (board.svelte.ts:197-203 keeps every exact fix for 10 min), and how far
// behind a walker the watch's last fix is, under four "moved" rules.
//
//   node spike3-moved.mjs
import { metresApart, FIX_STILL_SECONDS, rng, gauss, ar1, shift, quantile, movedSignificant } from './grid.mjs';

const START = { lat: 40.7497, lon: -73.9877 };
const BEAT = 15;
const RUNS = 200;
const PROFILES = {
  open: { sigma: 3.5, tau: 30 },
  urban: { sigma: 8.5, tau: 60 },
  canyon: { sigma: 17.7, tau: 120 },
  indoor: { sigma: 32, tau: 300 }
};
const RULES = {
  'today: d >= 15 m': (fix, sent) => metresApart(sent, fix) >= 15,
  'audit: d >= max(15, acc_now)': (fix, sent) => metresApart(sent, fix) >= Math.max(15, fix.acc),
  'proposed: d >= max(15, hypot(acc_now, acc_sent))': (fix, sent) => movedSignificant(fix, sent, 1.0, 15),
  'strict: d >= max(15, 2*acc_now)': (fix, sent) => metresApart(sent, fix) >= Math.max(15, 2 * fix.acc),
  // coords.speed (GNSS Doppler), modelled as |true velocity + N(0, 0.3 m/s) per axis| (an assumption, LIKELY)
  'speed-gated: d >= max(15, 2*acc) or (d >= 15 and speed >= 1.0)': (fix, sent) => {
    const d = metresApart(sent, fix);
    return d >= Math.max(15, 2 * fix.acc) || (d >= 15 && fix.speed >= 1.0);
  }
};

function run(prof, rule, seconds, seed, speed, accScale = 1, repeatHeld = false) {
  const r = rng(seed);
  const r2 = rng(seed ^ 0x5bd1e995);
  const gaussR = () => gauss(r2);
  const ex = ar1(r, prof.sigma, prof.tau), ny = ar1(r, prof.sigma, prof.tau);
  const acc = prof.sigma * 1.515 * accScale; // reported 68% radius; accScale < 1 = an optimistic phone
  let sent = null, movedSends = 0, trail = [], phantom = 0;
  const lags = [];
  for (let t = 0; t < seconds; t++) {
    const truth = shift(START, speed * t, 0);
    const p = shift(truth, ex(), ny());
    const vE = speed + 0.3 * gaussR(), vN = 0.3 * gaussR();
    const fix = { ...p, acc, speed: Math.hypot(vE, vN) };
    if (t % BEAT === 0) {
      let due = !sent, moved = false;
      if (sent && rule(fix, sent)) { due = true; moved = true; movedSends++; }
      if (sent && t - sent.at >= FIX_STILL_SECONDS) due = true;
      if (due) {
        // PROPOSED: a still re-send repeats the point already sent, with a new time, instead of the wander.
        const out = repeatHeld && sent && !moved ? { ...sent } : fix;
        if (sent && speed === 0) phantom += metresApart(sent, out);
        sent = { ...out, at: t };
        trail.push(sent);
      }
    }
    if (sent && t > 60) lags.push(metresApart(sent, truth));
  }
  return { movedSends: movedSends * (3600 / seconds), phantomPer10: phantom * (600 / seconds), lagMean: lags.reduce((a, b) => a + b, 0) / lags.length, lagP95: quantile(lags, 0.95) };
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

console.log('## Standing still one hour (phone on a bench): "moved" sends per hour, and phantom trail metres per 10 min on the watch');
console.log('rule | profile | moved sends/h | phantom trail m/10 min');
for (const [rn, rule] of Object.entries(RULES)) {
  for (const [pn, prof] of Object.entries(PROFILES)) {
    const res = Array.from({ length: RUNS }, (_, i) => run(prof, rule, 3600, 11 + i, 0));
    console.log(`${rn} | ${pn} | ${mean(res.map((x) => x.movedSends)).toFixed(1)} | ${mean(res.map((x) => x.phantomPer10)).toFixed(0)}`);
  }
}

console.log('\n## Walking 1.4 m/s for 20 min: sends/h, and how far the watch\'s last fix is behind the truth');
console.log('rule | profile | moved sends/h | lag mean m | lag p95 m');
for (const [rn, rule] of Object.entries(RULES)) {
  for (const [pn, prof] of Object.entries(PROFILES)) {
    const res = Array.from({ length: RUNS }, (_, i) => run(prof, rule, 1200, 5_000 + i, 1.4));
    console.log(`${rn} | ${pn} | ${mean(res.map((x) => x.movedSends)).toFixed(0)} | ${mean(res.map((x) => x.lagMean)).toFixed(0)} | ${mean(res.map((x) => x.lagP95)).toFixed(0)}`);
  }
}

console.log('\n## Sensitivity: a phone that reports accuracy 0.6x its real error (optimistic), standing still');
console.log('rule | profile | moved sends/h | phantom m/10 min');
for (const rn of ['today: d >= 15 m', 'proposed: d >= max(15, hypot(acc_now, acc_sent))', 'speed-gated: d >= max(15, 2*acc) or (d >= 15 and speed >= 1.0)']) {
  for (const pn of ['urban', 'canyon']) {
    const res = Array.from({ length: RUNS }, (_, i) => run(PROFILES[pn], RULES[rn], 3600, 900 + i, 0, 0.6));
    console.log(`${rn} | ${pn} | ${mean(res.map((x) => x.movedSends)).toFixed(1)} | ${mean(res.map((x) => x.phantomPer10)).toFixed(0)}`);
  }
}

console.log('\n## With still re-sends repeating the point already sent (PROPOSED), standing still and walking');
console.log('rule | profile | moved sends/h still | phantom m/10 min | walking lag p95 m');
for (const rn of ['today: d >= 15 m', 'speed-gated: d >= max(15, 2*acc) or (d >= 15 and speed >= 1.0)']) {
  for (const [pn, prof] of Object.entries(PROFILES)) {
    const still = Array.from({ length: RUNS }, (_, i) => run(prof, RULES[rn], 3600, 11 + i, 0, 1, true));
    const walk = Array.from({ length: RUNS }, (_, i) => run(prof, RULES[rn], 1200, 5_000 + i, 1.4, 1, true));
    console.log(`${rn} | ${pn} | ${mean(still.map((x) => x.movedSends)).toFixed(1)} | ${mean(still.map((x) => x.phantomPer10)).toFixed(0)} | ${mean(walk.map((x) => x.lagP95)).toFixed(0)}`);
  }
}
