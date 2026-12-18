// field-cdp-lib.mjs: the DevTools primitives field-cdp.mjs presses the app's buttons with: a page, its
// markers, a fill, a press, a held finger. Imported, never run.
import { writeFileSync } from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
let seq = 0;
const waiting = new Map();
export const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
export async function connect(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const prefix = process.env.FIELD_CDP_PREFIX || '';
  const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && String(t.url ?? '').startsWith(prefix));
  if (!page) throw new Error(prefix ? 'no tab of the browser version' : 'no page in the app');
  // Android gives "ws:///devtools/page/N" (no host): the same path, on the port adb forwards.
  ws = new WebSocket(`ws://127.0.0.1:${port}${new URL(page.webSocketDebuggerUrl.replace('ws:///', 'ws://x/')).pathname}`);
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    msg.error ? w.reject(new Error(msg.error.message)) : w.resolve(msg.result);
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('socket refused')); });
}
// Runs fn(arg) in the page and returns its value. fn must be self-contained.
export async function ev(fn, arg = null) {
  const r = await send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? 'page error');
  return r.result?.value;
}
export const FIND = (t) => {
  if (typeof t === 'string') return document.querySelector(t);
  const re = new RegExp(t.name, 'i');
  return [...document.querySelectorAll('button, a, [role=button], input[type=submit]')]
    .find((e) => re.test((e.getAttribute('aria-label') || e.textContent || e.value || '').trim())) ?? null;
};
export async function until(test, arg, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ev(test, arg).catch(() => false)) return true; await sleep(250); }
  return false;
}
export const has = (t) => ev(`(t) => !!(${FIND})(t)`, t).catch(() => false);
export const waitFor = (t, ms = 15_000) => until(`(t) => !!(${FIND})(t)`, t, ms);
export async function go(path) { // a new document, hydrated: the old one is marked so it cannot pass for it
  const { origin, now } = await ev(() => { window.__fieldOld = 1; return { origin: location.origin, now: location.pathname }; });
  await send('Page.navigate', { url: origin + path });
  // The same page: the navigation only moved the fragment, so reload it, once that navigation has settled.
  for (let i = 0; now === path.split('#')[0] && i < 20; i++) {
    await sleep(300);
    if (await send('Page.reload', {}).then(() => true, () => false)) break;
  }
  const ok = await until(() => !window.__fieldOld && document.documentElement.dataset.hydrated === 'true', null, 20_000);
  if (!ok) throw new Error(`${path.split('#')[0]} did not open`);
}
export async function fill(t, value) {
  if (!(await waitFor(t))) throw new Error(`no field ${t}`);
  await ev(`(a) => { const e = (${FIND})(a.t); e.value = a.v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }`, { t, v: String(value) });
}
export async function click(t, ms = 15_000) {
  if (!(await waitFor(t, ms))) throw new Error(`nothing to press: ${typeof t === 'string' ? t : t.name}`);
  await ev(`(t) => (${FIND})(t).click()`, t);
}
export async function hold(t, ms) { // a finger held down, as trusted input, then lifted
  if (!(await waitFor(t))) throw new Error(`nothing to hold: ${typeof t === 'string' ? t : t.name}`);
  const r = await ev(`(t) => { const e = (${FIND})(t); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }`, t);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
  await sleep(ms);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
}
export const pathIs = (p, ms = 15_000) => until((p) => location.pathname === p, p, ms);
// What the screen says, from the app's own markers: never the page's whole text, which may hold a place.
export const STATE = () => {
  const q = (s) => document.querySelector(s);
  const txt = (s) => (q(s)?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const ci = ['sent', 'held', 'due', 'due-since'].find((k) => q(`[data-check-in-${k}]`)) ?? (q('[data-nudged]') ? 'nudged' : null);
  return {
    path: location.pathname, hydrated: document.documentElement.dataset.hydrated === 'true',
    sharing: q('[data-native-sharing-on]') ? 'on' : q('[data-native-sharing-stopped]') ? 'stopped' : q('[data-native-sharing-offer]') ? 'offer' : null,
    sharing_text: txt('[data-native-sharing-on]') || txt('[data-native-sharing-stopped]') || null,
    no_notice: !!q('[data-native-sharing-no-notice]'), check_in: ci, check_in_text: ci ? txt(`[data-check-in-${ci}], [data-nudged]`) : null,
    stopped: q('[data-stopped]')?.dataset.stopped ?? null, join: q('[data-join-done]') ? 'waiting' : q('[data-join-ask]') ? 'ask' : null
  };
};

export async function shot(png) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(png, Buffer.from(r.data, 'base64'), { mode: 0o600 });
}
