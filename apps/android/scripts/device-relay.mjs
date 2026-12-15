#!/usr/bin/env node
/**
 * A relay and a stand-in watch on this computer, for testing the app on a device over USB, so that nothing
 * a test sends reaches the internet or anybody.
 *
 *   node scripts/device-relay.mjs                (from apps/android, after `npm run core` in web/)
 *   adb reverse tcp:7447 tcp:7447                the device's localhost:7447 is this computer's
 *
 * It makes a fresh watch key and holder key for this run only, kept in memory, and prints the debug-build
 * command that opens Setup on the device with a watch code naming `ws://localhost:7447` and that holder.
 * Then it prints a line for every event the app sends: the kind, the signal type, how old it is, and, for
 * a signal to this watch, what the holder reads in it — the precision and the age of a position, **never
 * its coordinates**. Anything of a public kind is marked UNEXPECTED. On Ctrl-C it writes the counts.
 *
 * Plain NIP-01: events are forwarded to matching subscriptions and kept for nobody. It answers every REQ
 * with EOSE, so the app's listeners settle.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const PORT = Number(process.env.DEVICE_RELAY_PORT ?? 7447);
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(join(REPO, 'web/package.json'));
const { WebSocketServer } = require('ws');
const core = await import(pathToFileURL(join(REPO, 'packages/core/dist/index.js')).href);

const watchSecret = core.newSecretKey();
const holderSecret = core.newSecretKey();
const watch = core.publicKeyOf(watchSecret);
const holder = core.publicKeyOf(holderSecret);
const relay = `ws://localhost:${PORT}`;
const code = core.watchCode({ pubkey: watch, relays: [relay], holders: [holder] }, watchSecret);
const fragment = code.slice(code.indexOf('#'));

/** Kinds a phone signed on to a watch may send it in this test. Anything else is reported. */
const EXPECTED = new Map([
  [core.KIND_SIGNAL, 'signal'],
  [core.KIND_DISTRESS, 'distress'],
  [core.KIND_KEY_BUNDLE, 'post-quantum key bundle']
]);

const counts = {};
const started = Date.now();
const now = () => Math.floor(Date.now() / 1000);
const clock = () => new Date().toISOString().slice(11, 19);
const tag = (e, name) => e.tags.find((t) => t[0] === name)?.[1];

function report(e) {
  const type = tag(e, 't');
  const key = `${e.kind}${type ? `:${type}` : ''}`;
  counts[key] = (counts[key] ?? 0) + 1;
  let line = `${clock()} kind=${e.kind}${type ? ` t=${type}` : ''} age=${now() - e.created_at}s`;
  if (!EXPECTED.has(e.kind)) line += '  UNEXPECTED: not a signal to the watch';
  if (e.kind === core.KIND_SIGNAL && tag(e, 'p') === watch) {
    try {
      const payload = core.openFromGroup(holderSecret, e.pubkey, e.content);
      const p = payload?.position;
      if (p) line += `  holder reads: precision_m=${p.precision_m}${typeof p.at === 'number' ? ` fix-age=${now() - p.at}s` : ''}`;
      else line += '  holder reads: no position';
    } catch {
      line += '  holder could not open it';
    }
  }
  console.log(line);
}

const matches = (f, e) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (!f.ids || f.ids.includes(e.id)) &&
  (!f.since || e.created_at >= f.since) &&
  (!f.until || e.created_at <= f.until) &&
  Object.keys(f)
    .filter((k) => k.startsWith('#'))
    .every((k) => e.tags.some((t) => t[0] === k.slice(1) && f[k].includes(t[1])));

const wss = new WebSocketServer({ port: PORT, host: '127.0.0.1' });
const subs = new Map();
wss.on('connection', (socket) => {
  subs.set(socket, new Map());
  socket.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg[0] === 'EVENT') {
      const e = msg[1];
      report(e);
      socket.send(JSON.stringify(['OK', e.id, true, '']));
      for (const [s, m] of subs) for (const [id, fs] of m) if (fs.some((f) => matches(f, e))) s.send(JSON.stringify(['EVENT', id, e]));
    } else if (msg[0] === 'REQ') {
      subs.get(socket).set(msg[1], msg.slice(2));
      socket.send(JSON.stringify(['EOSE', msg[1]]));
    } else if (msg[0] === 'CLOSE') {
      subs.get(socket).delete(msg[1]);
    }
  });
  socket.on('close', () => subs.delete(socket));
});

console.log(`[device-relay] listening on 127.0.0.1:${PORT}; on the device it is ${relay} after: adb reverse tcp:${PORT} tcp:${PORT}`);
console.log(`[device-relay] a watch for this run only: ${watch.slice(0, 12)}…, one holder ${holder.slice(0, 12)}…`);
console.log('[device-relay] open Setup on the device with it (debug build):');
console.log(`  adb shell am start -n app.navcom/.MainActivity --es app.navcom.debug.OPEN '/terminal/setup/${fragment}'`);

process.on('SIGINT', () => {
  const out = process.env.DEVICE_RELAY_SUMMARY ?? 'device-relay-summary.json';
  writeFileSync(out, JSON.stringify({ seconds: Math.round((Date.now() - started) / 1000), counts }, null, 2));
  console.log(`\n[device-relay] counts: ${JSON.stringify(counts)} (written to ${out})`);
  process.exit(0);
});
