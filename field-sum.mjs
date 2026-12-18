#!/usr/bin/env node
// field-sum.mjs: mac-field's reading and scoring, in one place, so the shell never parses JSON.
//   put <result.json> <a.b.c> @file | =json | text      sets one key of the job's result
//   vitest <report.json>                                 counts and failing names
//   pw <report.json>                                     Playwright: passed, failed, flaky, skipped, names
//   score <relay.log> <windows.tsv>                      the device rows, from what the test relay saw
//   obs <observations.jsonl>                             the drill's observations, as one array
//   redact <result.json>                                 every string and number of a result, as posted
// It prints JSON on stdout. It never prints a coordinate: the relay log it reads holds none.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [cmd, ...a] = process.argv.slice(2);
const read = (f) => readFileSync(f, 'utf8');
const out = (x) => process.stdout.write(JSON.stringify(x) + '\n');
const MAX_NAMES = 25;

function put(file, key, spec) {
  const r = existsSync(file) ? JSON.parse(read(file)) : {};
  let v;
  if (spec.startsWith('@')) v = existsSync(spec.slice(1)) ? JSON.parse(read(spec.slice(1))) : null;
  else if (spec.startsWith('=')) v = JSON.parse(spec.slice(1));
  else v = spec;
  const path = key.split('.');
  let o = r;
  for (const k of path.slice(0, -1)) o = o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {});
  o[path.at(-1)] = v;
  writeFileSync(file, JSON.stringify(r, null, 1), { mode: 0o600 });
}

function vitest(file) {
  const r = JSON.parse(read(file));
  const failed = [];
  let loadErrors = 0;
  for (const f of r.testResults ?? []) {
    const bad = (f.assertionResults ?? []).filter((x) => x.status === 'failed');
    for (const x of bad) failed.push(String(x.fullName ?? x.title ?? '').replace(/\s+/g, ' '));
    if (f.status === 'failed' && bad.length === 0) { loadErrors++; failed.push(String(f.name ?? '').replace(/^.*\/web\//, 'web/') + ' (did not load)'); }
  }
  const n = (x) => (Number.isFinite(x) ? x : 0);
  return { files: (r.testResults ?? []).length, total: n(r.numTotalTests), passed: n(r.numPassedTests), failed: n(r.numFailedTests),
    skipped: n(r.numPendingTests) + n(r.numTodoTests), load_errors: loadErrors, failed_names: failed.slice(0, MAX_NAMES) };
}

function pw(file) {
  const r = JSON.parse(read(file));
  const names = [];
  const walk = (s, trail) => {
    const here = s.title && !/\.(spec|test)\.[cm]?[jt]s$/.test(s.title) ? [...trail, s.title] : trail;
    for (const sp of s.specs ?? []) for (const t of sp.tests ?? []) {
      if (t.status === 'unexpected') names.push(`${(s.file ?? sp.file ?? '').split('/').pop()}: ${[...here, sp.title].join(' > ')}${t.projectName ? ` [${t.projectName}]` : ''}`);
    }
    for (const c of s.suites ?? []) walk(c, here);
  };
  for (const s of r.suites ?? []) walk(s, []);
  const st = r.stats ?? {};
  const errors = (r.errors ?? []).map((e) => String(e.message ?? '').split('\n')[0].slice(0, 200));
  return { passed: st.expected ?? 0, failed: st.unexpected ?? 0, flaky: st.flaky ?? 0, skipped: st.skipped ?? 0,
    failed_names: names.slice(0, MAX_NAMES), errors: errors.slice(0, 5) };
}

// One relay line, as the stamper wrote it: "<ISO> HH:MM:SS kind=N t=type age=Ns  holder reads: ...".
function parse(line) {
  const m = /^(\S+Z) \S+ kind=(\d+)(?: t=(\S+))? age=(-?\d+)s(.*)$/.exec(line);
  if (!m) return null;
  const at = Date.parse(m[1]) / 1000;
  const rest = m[5];
  const p = /precision_m=(\d+)/.exec(rest);
  const fa = /fix-age=(-?\d+)s/.exec(rest);
  return { at, iso: m[1], kind: +m[2], t: m[3] ?? null, age: +m[4], precision: p ? +p[1] : null,
    fixAge: fa ? +fa[1] : null, noPosition: /no position/.test(rest), unexpected: /UNEXPECTED/.test(rest) };
}

const TIMING = new Set(['screen-off', 'doze', 'standby-rare', 'battery-saver']);
function score(logFile, winFile) {
  const ev = read(logFile).split('\n').map(parse).filter(Boolean);
  const rows = [];
  for (const w of read(winFile).split('\n').filter(Boolean)) {
    const [name, from, to, gap, extra = ''] = w.split('\t');
    const x = Object.fromEntries(extra.split(';').filter(Boolean).map((kv) => kv.split('=')));
    const [f, t, g] = [+from, +to, +gap];
    const grace = Math.min(60, g / 10); // a share already on its way when the change was made
    const inWin = ev.filter((e) => e.at >= f && e.at <= t);
    const pos = inWin.filter((e) => e.t === 'position');
    const row = { name, from: new Date(f * 1000).toISOString(), to: new Date(t * 1000).toISOString(), gap_s: g,
      positions: pos.length, expected: g > 0 ? Math.floor((t - f) / g) : null, arrivals: pos.map((e) => e.iso),
      precision_m: [...new Set(pos.map((e) => e.precision).filter((v) => v !== null))],
      no_position: pos.filter((e) => e.noPosition).length, max_fix_age_s: Math.max(-1, ...pos.map((e) => e.fixAge ?? -1)),
      checkins: inWin.filter((e) => e.t === 'routine').map((e) => ({ at: e.iso, age_s: e.age })), ...x };
    let pass = null, why = '';
    if (TIMING.has(name)) {
      const pts = [f, ...pos.map((e) => e.at), t];
      const worst = Math.max(...pts.slice(1).map((p, i) => p - pts[i]));
      row.max_spacing_s = worst;
      pass = worst <= g + 600;
      why = `every share within ${g / 60} min + 10 of the one before (worst gap ${Math.round(worst / 60)} min)`;
    } else if (name === 'control-stop') {
      const late = pos.filter((e) => e.at > f + grace).length;
      pass = late === 0; why = `sharing stopped: no share may arrive (${late} did)`;
    } else if (name === 'location-off') {
      const placed = pos.filter((e) => e.at > f + grace && e.precision !== null).length;
      pass = placed === 0 && (pos.length > 0 || x.said === 'location-off');
      why = placed ? `${placed} share(s) carried a position with location off` : pos.length ? 'only "no position" arrived' : x.said === 'location-off' ? 'nothing sent; the app said location is off' : 'nothing arrived and the app did not say why';
    } else if (name === 'approximate') {
      const fine = pos.filter((e) => e.at > f + grace && e.precision !== null && e.precision < 1000).length;
      pass = pos.length > 0 && fine === 0; why = fine ? `${fine} share(s) finer than 1 km with only approximate allowed` : pos.length ? 'every share rough' : 'nothing arrived';
    } else if (name === 'airplane' || name === 'wifi-off') {
      const press = +(x.press ?? 0);
      const back = ev.filter((e) => e.t === 'routine' && e.at > t && e.at <= t + 900);
      const own = back.filter((e) => Math.abs(e.at - e.age - press) <= 120);
      row.after = back.map((e) => ({ at: e.iso, age_s: e.age }));
      pass = press > 0 && own.length > 0; why = own.length ? 'the held check-in arrived after the return, dated when it was pressed' : 'no check-in dated at the press arrived within 15 min of the return';
    } else {
      pass = x.pass === '1' ? true : x.pass === '0' ? false : null; why = x.why ?? '';
    }
    rows.push({ ...row, pass, rule: why });
  }
  return { unexpected_kinds: ev.filter((e) => e.unexpected).length, events: ev.length, rows };
}

// The same rule as redact() in field-lib.sh, inside JSON: a long decimal anywhere is a coordinate's shape.
const red = (v) => typeof v === 'number' ? (/\.\d{4,}/.test(String(v)) ? null : v)
  : typeof v === 'string' ? v.replace(/-?\d{1,3}\.\d{4,}/g, '[x]').replace(/(geo:)[^ ;&"]+/gi, '$1[x]')
    .replace(/(lat(?:itude)?|lon(?:g(?:itude)?)?|lng)(["=: ]+)[^ ,;&"]+/gi, '$1$2[x]')
  : Array.isArray(v) ? v.map(red) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(lat|latitude|lon|lng|long|longitude)$/i.test(k) ? '[x]' : red(x)])) : v;

try {
  if (cmd === 'redact') writeFileSync(a[0], JSON.stringify(red(JSON.parse(read(a[0]))), null, 1), { mode: 0o600 });
  else if (cmd === 'put') put(a[0], a[1], a[2] ?? '');
  else if (cmd === 'vitest') out(vitest(a[0]));
  else if (cmd === 'pw') out(pw(a[0]));
  else if (cmd === 'score') out(score(a[0], a[1]));
  else if (cmd === 'obs') out(read(a[0]).split('\n').filter(Boolean).slice(-600).map((l) => JSON.parse(l)));
  else { process.stderr.write('field-sum: put | vitest | pw | score | obs\n'); process.exit(2); }
} catch (e) {
  process.stderr.write(`field-sum ${cmd}: ${String(e?.message ?? e).slice(0, 300)}\n`);
  process.exit(1);
}
