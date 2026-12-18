#!/usr/bin/env node
// field-plan.mjs: checks a job's small JSON plan against a fixed shape and prints it as plain lines for the
// shell. Anything not in the shape is refused (exit 2, the reason on stderr). Nothing in a plan is ever run.
//   node field-plan.mjs matrix|drill-member|long-night <plan.json> [now-epoch]
import { readFileSync } from 'node:fs';

const [kind, file, nowArg] = process.argv.slice(2);
const NOW = nowArg ? +nowArg : Math.floor(Date.now() / 1000);
const no = (why) => { process.stderr.write(`plan refused: ${why}\n`); process.exit(2); };
const keys = (o, allowed, where) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) no(`${where} must be an object`);
  for (const k of Object.keys(o)) if (!allowed.includes(k)) no(`${where} has an unknown key: ${k}`);
};
const int = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) no(`${what} must be a whole number from ${lo} to ${hi}`); return v; };
const str = (v, re, what) => { if (typeof v !== 'string' || !re.test(v)) no(`${what} is not acceptable`); return v; };

let plan;
try {
  const text = readFileSync(file, 'utf8');
  if (text.length > 16384) no('larger than 16 KB');
  plan = JSON.parse(text);
} catch (e) {
  no(`not readable JSON (${String(e.message).slice(0, 80)})`);
}
const lines = [];

const CONDITIONS = ['screen-off', 'doze', 'standby-rare', 'battery-saver', 'control-stop', 'airplane', 'location-off',
  'approximate', 'notifications-denied', 'reboot', 'offline-map', 'wipe-burn'];
const EXTRA = ['wifi-off', 'browser-load', 'browser-offline'];
// A branch's Vercel preview (a real network path), never production; "local" serves the build from the Mac.
const PREVIEW = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/;

if (kind === 'matrix') {
  keys(plan, ['gap_minutes', 'minutes', 'conditions', 'browser'], 'the plan');
  lines.push(['gap', int(plan.gap_minutes ?? 10, 2, 60, 'gap_minutes')]);
  lines.push(['minutes', int(plan.minutes ?? 30, 5, 180, 'minutes')]);
  const b = plan.browser;
  if (b !== undefined && b !== 'local' && !(typeof b === 'string' && PREVIEW.test(b))) no('browser is "local" or a https://….vercel.app preview');
  if (b) lines.push(['browser', b]);
  const list = plan.conditions ?? [...CONDITIONS.slice(0, -1), ...(b ? ['browser-load', 'browser-offline'] : []), 'wipe-burn'];
  if (!Array.isArray(list) || list.length === 0) no('conditions must be a list');
  for (const c of list) if (!CONDITIONS.includes(c) && !EXTRA.includes(c)) no(`not a condition: ${String(c).slice(0, 40)}`);
  if (!b && list.some((c) => c.startsWith('browser-'))) no('browser rows need "browser"');
  if (new Set(list).size !== list.length) no('a condition is named twice');
  // Wipe and Burn end the profile, so they are always last.
  for (const c of [...list.filter((c) => c !== 'wipe-burn'), ...list.filter((c) => c === 'wipe-burn')]) lines.push(['cond', c]);
} else if (kind === 'drill-member' || kind === 'long-night') {
  const night = kind === 'long-night';
  keys(plan, ['start', 'end', 'devices', 'steps', 'observe_minutes', 'location'], 'the plan');
  const start = Date.parse(str(plan.start, /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/, 'start (UTC, like 2026-12-20T20:00:00Z)')) / 1000;
  if (!Number.isFinite(start)) no('start is not a time');
  if (start < NOW - 900) no('start is more than 15 minutes ago');
  if (start > NOW + 48 * 3600) no('start is more than 48 hours away');
  const when = (v, what) => {
    if (typeof v !== 'string') no(`${what} must be "+H:MM" or a UTC time`);
    const m = /^\+(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(v);
    if (m) return start + +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0);
    const t = Date.parse(str(v, /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/, what)) / 1000;
    if (!Number.isFinite(t)) no(`${what} is not a time`);
    return t;
  };
  const end = when(plan.end, 'end');
  if (end <= start) no('end is not after start');
  if (end - start > (night ? 12 : 6) * 3600) no(`longer than ${night ? 12 : 6} hours`);
  // The quiet hour: nothing of a drill or the long night runs between 11:30 and 12:30 UTC.
  for (let d = Math.floor(start / 86400) * 86400; d <= end; d += 86400) {
    if (start < d + 45000 && end > d + 41400) no('it overlaps 11:30-12:30 UTC; the long night ends before 11:30');
  }
  const loc = plan.location ?? (night ? 'real' : 'mock');
  if (!['mock', 'real'].includes(loc)) no('location must be mock or real');
  if (night && loc !== 'real') no('the long night uses real location, rounded by the app');
  lines.push(['start', start], ['end', end], ['location', loc]);
  lines.push(['observe', 60 * int(plan.observe_minutes ?? (night ? 15 : 5), 1, 60, 'observe_minutes')]);
  keys(plan.devices, ['A', 'B', 'C', 'D'], 'devices');
  const names = Object.keys(plan.devices);
  if (names.length === 0) no('no devices named');
  const web = {};
  for (const n of names) {
    let d = plan.devices[n];
    if (d && typeof d === 'object') {
      keys(d, ['match', 'browser'], `devices.${n}`);
      if (!PREVIEW.test(d.browser ?? '')) no(`devices.${n}.browser must be a https://….vercel.app preview`);
      web[n] = d.browser;
      d = d.match;
    }
    lines.push(['device', n, str(d, /^[A-Za-z0-9 ._-]{2,32}$/, `devices.${n}`), web[n] ?? '']);
  }
  if (!Array.isArray(plan.steps) || plan.steps.length === 0 || plan.steps.length > 300) no('steps must be a list of 1 to 300');
  const ARGS = {
    open: [], 'check-in': [], 'share-start': [], 'share-stop': [], 'airplane-on': [], 'airplane-off': [], 'screen-off': [],
    'wifi-off': [], 'wifi-on': [],
    'screen-on': [], 'distress-stop': [], wipe: [], observe: [], 'observe-ui': [], unplug: [],
    join: ['link', 'name'], rejoin: ['link', 'name'], 'sign-on': ['area', 'routine', 'share'], profile: ['callsign'],
    burn: ['callsign'], 'distress-hold': ['seconds'], note: ['text'], plug: ['minutes']
  };
  const RE = {
    link: /^https:\/\/navcom\.app\/terminal\/join\/#[A-Za-z0-9._~:=&%+\/-]{1,1500}$/,
    name: /^[A-Za-z0-9 ._-]{1,32}$/, area: /^[A-Za-z0-9 ._-]{1,48}$/, callsign: /^[A-Za-z0-9 ._-]{1,32}$/,
    text: /^[A-Za-z0-9 .,:;()'_-]{1,120}$/, share: /^(off|coarse|exact)$/
  };
  const DEFAULTS = { name: 'Drill member', area: 'Drill area', routine: 60, share: 'coarse', seconds: 2, minutes: 30 };
  let last = start;
  plan.steps.forEach((s, i) => {
    const where = `step ${i + 1}`;
    if (!s || typeof s !== 'object') no(`${where} is not an object`);
    if (!(s.do in ARGS)) no(`${where}: not an action: ${String(s.do).slice(0, 30)}`);
    keys(s, ['at', 'device', 'do', ...ARGS[s.do]], where);
    const t = when(s.at, `${where}.at`);
    if (t < start || t > end) no(`${where} is outside start..end`);
    if (t < last) no(`${where} is earlier than the step before it`);
    last = t;
    if (!names.includes(s.device)) no(`${where}: no device ${String(s.device).slice(0, 10)}`);
    if (web[s.device] && s.do.startsWith('share-')) no(`${where}: the browser version has no screen-off sharing`);
    const args = ARGS[s.do].map((k) => {
      const v = s[k] ?? DEFAULTS[k];
      if (v === undefined) no(`${where}: ${s.do} needs ${k}`);
      if (k === 'routine') return [30, 60, 120].includes(v) ? v : no(`${where}: routine is 30, 60 or 120`);
      if (k === 'seconds') return int(v, 2, 10, `${where}.seconds`);
      if (k === 'minutes') return int(v, 1, 240, `${where}.minutes`);
      return str(v, RE[k], `${where}.${k}`);
    });
    lines.push(['step', t, s.device, s.do, ...args]);
  });
} else {
  no('the kind is matrix, drill-member or long-night');
}
process.stdout.write(lines.map((l) => l.join('\t')).join('\n') + '\n');
