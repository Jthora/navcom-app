#!/usr/bin/env node
// field-cdp.mjs: presses the debug app's own buttons through its WebView's DevTools socket (a debug build
// has it; adb forwards it to <port>). Fixed actions only. Prints one JSON line, never a coordinate.
//   node field-cdp.mjs <port> <action> [arg...]
// state | open <path> | profile <callsign> | relays <ws-url> | watch <file-with-setup-path> | sign-on <area> <routine> <share>
// share-start | share-stop | check-in | distress-hold <seconds> | distress-stop | wipe | burn <callsign>
// join <name> | storage | map <png> | shot <png>
import { readFileSync } from 'node:fs';
import { connect, ev, send, sleep, until, has, waitFor, go, fill, click, hold, pathIs, shot, STATE } from './field-cdp-lib.mjs';

const [port, action, ...args] = process.argv.slice(2);
const done = (o, code = o.ok ? 0 : 1) => { process.stdout.write(JSON.stringify({ action, ...o }) + '\n'); process.exit(code); };
setTimeout(() => done({ ok: false, why: 'took longer than 100 s' }), 100_000).unref();

const ACTIONS = {
  state: async () => ({ ok: true, ...(await ev(STATE)) }),
  open: async ([path]) => { await go(path); return { ok: true, ...(await ev(STATE)) }; },
  profile: async ([callsign]) => {
    await go('/terminal/setup/');
    if (await has('#rename')) return { ok: true, already: true };
    await fill('#callsign', callsign);
    await click({ name: '^create profile' });
    return { ok: await waitFor('#rename') };
  },
  relays: async ([url]) => {
    await go('/terminal/peers/');
    await fill('#relay-list', url);
    await click('[data-relay-save]');
    return { ok: await waitFor('[data-relay-note]', 5000), refused: await has('[data-relay-error]') };
  },
  watch: async ([f]) => {
    await go(readFileSync(f, 'utf8').trim());
    if (await ev(() => !!document.querySelector('#code')?.value && !document.querySelector('#pubkey')?.value)) await click({ name: '^fill in from the code' });
    await click({ name: '^connect$' });
    await sleep(3000);
    const bad = await ev(() => !!document.querySelector('[data-watch-error], [data-code-error]'));
    return { ok: !bad };
  },
  'sign-on': async ([area, routine, share]) => {
    await go('/terminal/sign-on/');
    await fill('#area', area);
    await fill('#hours', '8');
    await fill('#routine', routine === 'never' ? 'null' : routine);
    await fill('#share', share);
    await click('form button[type=submit]');
    return { ok: await pathIs('/terminal/') };
  },
  'share-start': async () => {
    await go('/terminal/');
    if (await waitFor('[data-native-sharing-on]', 2000)) return { ok: true, already: true };
    await click('[data-native-sharing-start]');
    return { ok: await waitFor('[data-native-sharing-on]', 20_000), ...(await ev(STATE)) };
  },
  'share-stop': async () => {
    await go('/terminal/');
    await click('[data-native-sharing-stop]');
    return { ok: await until(() => !document.querySelector('[data-native-sharing-on]'), null, 15_000) };
  },
  'check-in': async () => {
    await go('/terminal/');
    await click({ name: '^check in$' });
    const ok = await until(() => !!document.querySelector('[data-check-in-sent], [data-check-in-held]'), null, 15_000);
    return { ok, ...(await ev(STATE)) };
  },
  'distress-hold': async ([s]) => {
    await go('/terminal/distress/');
    await hold('button.raise', Math.max(2, +s || 2) * 1000);
    await sleep(3000);
    return { ok: true, held_s: +s || 2, ...(await ev(STATE)) };
  },
  'distress-stop': async () => {
    if (!(await ev(() => location.pathname.startsWith('/terminal/distress')))) await go('/terminal/distress/');
    await hold({ name: '^hold to stop' }, 2000);
    return { ok: await waitFor('[data-stopped="here"]', 10_000) };
  },
  wipe: async () => {
    await go('/terminal/wipe/');
    await hold({ name: 'hold to wipe tonight' }, 2000);
    return { ok: await pathIs('/terminal/', 15_000) };
  },
  burn: async ([callsign]) => {
    await go('/terminal/wipe/');
    await fill('#confirm', callsign);
    await click({ name: 'burn this device' });
    return { ok: await waitFor({ name: 'create your profile' }) };
  },
  join: async ([name]) => {
    if (!(await pathIs('/terminal/join/', 20_000))) return { ok: false, why: 'the join page did not open' };
    if (await waitFor('[data-join-ask]', 10_000)) { await fill('#join-name', name); await click('[data-join-share]'); }
    const ok = await waitFor('[data-join-done]', 20_000);
    return { ok, code: ok ? await ev(() => (document.querySelector('[data-join-code]')?.textContent ?? '').trim().slice(0, 24)) : null };
  },
  storage: async () => ({ ok: true, ...(await ev(async () => {
    const keys = Object.keys(localStorage);
    return { local_keys: keys.filter((k) => /^navcom/i.test(k)).slice(0, 40), local_count: keys.length,
      idb: indexedDB.databases ? (await indexedDB.databases()).length : null, caches: self.caches ? (await caches.keys()).length : null };
  })) }),
  map: async ([png]) => {
    await go('/terminal/map/');
    await sleep(12_000);
    const m = await ev(() => {
      const c = document.querySelector('[data-live-map] canvas');
      return { live_map: !!document.querySelector('[data-live-map]'), empty: !!document.querySelector('[data-map-empty]'),
        loading: /Loading/.test(document.querySelector('[data-live-map]')?.textContent ?? ''), canvas: c ? [c.width, c.height] : null };
    });
    await shot(png);
    return { ok: m.live_map && !m.loading, ...m };
  },
  shot: async ([png]) => { await shot(png); return { ok: true }; }
};

if (!/^\d{2,5}$/.test(port ?? '') || !(action in ACTIONS)) done({ ok: false, why: 'usage' }, 2);
try { await connect(port); } catch (e) { done({ ok: false, why: `no DevTools socket: ${e.message}` }, 3); }
try {
  await send('Page.enable');
  await send('Runtime.enable');
  done(await ACTIONS[action](args));
} catch (e) {
  done({ ok: false, why: String(e.message).slice(0, 200) });
}
