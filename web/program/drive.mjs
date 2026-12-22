#!/usr/bin/env node
/**
 * Instrument W's driver: one call, one screen, for a persona agent walking through a variant.
 *
 *   node web/program/drive.mjs --card <id> --scenario <id> --variant <A|B|AA|known-bad|@token>
 *        --actions <file.json> --out <dir> [--pixel-only] [--signature low|document]
 *        [--shaper link|cdp] [--judge <dir>] [--base <url>]
 *
 * Every call starts from nothing: one Chromium at the card's viewport, pixel ratio, CPU and network,
 * the scenario seeded, the screen opened, the variant applied, and the action list replayed from its
 * start. Then it writes what the persona may see, and closes the browser. A persona extends its own
 * action list and calls again; there is no session to drift.
 *
 * **What the persona gets, in --out:**
 *   screen.png     the viewport, at the card's pixel ratio
 *   snapshot.yaml  a compact accessibility snapshot of the page (not with --pixel-only)
 *   step.json      what each action did, in words a person would know ("nothing on screen says X")
 *
 * **What it never gets:** the scenario's ground truth and the variant's name. Both go to the judge's
 * file (--judge, or PROGRAM_JUDGE, or ~/relay-work/runs/program/judge), which must lie outside --out.
 * For blinded runs pass `--variant @<token>`: the token is looked up in PROGRAM_BLIND (a JSON file of
 * token → variant, written by the orchestrator), and the name is never printed.
 *
 * Actions (a JSON array; see docs/design/maps/harness.md):
 *   { "do": "tap", "text": "Radar" }               { "do": "tap", "role": "button", "name": "Follow" }
 *   { "do": "tap", "label": "Lark, Zone Guardians" } { "do": "tap", "x": 180, "y": 320 }
 *   { "do": "type", "text": "Penn", "label": "Search" }   { "do": "press", "key": "Enter" }
 *   { "do": "scroll", "dy": 400 }   { "do": "scroll", "dy": -300, "at": { "x": 180, "y": 300 } }
 *   { "do": "wait", "ms": 1500 }
 *
 * Exit: 0 written; 2 usage; 1 the harness could not drive (server down, nothing drawn).
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, resolve, isAbsolute } from 'node:path';
import { serviceWorkerReady } from '../e2e/device.ts';
import { applyThrottle, cardById, loadCards, newCardContext } from './profile.ts';
import { openMeasured, scenarioById, waitDrawn } from './scenarios.ts';
import { applyVariant, confirmVariant, routeFor, VARIANTS } from './variants.ts';

const usage = (why) => {
  process.stderr.write(`drive: ${why}\nusage: node web/program/drive.mjs --card <id> --scenario <id> --variant <${VARIANTS.join('|')}|@token> --actions <file.json> --out <dir> [--pixel-only] [--signature low|document] [--shaper link|cdp] [--judge <dir>] [--base <url>]\n`);
  process.exit(2);
};

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};
const tilde = (p) => (p ? p.replace(/^~(?=\/|$)/, homedir()) : p);

const cardId = arg('--card');
const scenarioId = arg('--scenario');
const variantArg = arg('--variant');
const actionsFile = tilde(arg('--actions'));
const out = tilde(arg('--out'));
const pixelOnly = argv.includes('--pixel-only');
const signature = arg('--signature');
const shaper = arg('--shaper') ?? process.env['PROGRAM_SHAPER'] ?? 'link';
const judgeDir = resolve(tilde(arg('--judge') ?? process.env['PROGRAM_JUDGE'] ?? join(homedir(), 'relay-work/runs/program/judge')));
const base = (arg('--base') ?? process.env['PROGRAM_BASE_URL'] ?? 'http://localhost:4791').replace(/\/$/, '');

if (!cardId || !scenarioId || !variantArg || !actionsFile || !out) usage('missing an argument');
if (signature !== undefined && signature !== 'low' && signature !== 'document') usage('--signature is low or document');
if (shaper !== 'link' && shaper !== 'cdp') usage('--shaper is link or cdp');

/* The variant, by name or by a blind token. */
let variant = variantArg;
if (variantArg.startsWith('@')) {
  const mapFile = tilde(process.env['PROGRAM_BLIND'] ?? '');
  if (!mapFile || !existsSync(mapFile)) usage('a blind token needs PROGRAM_BLIND, a JSON file of token → variant');
  const map = JSON.parse(readFileSync(mapFile, 'utf8'));
  variant = map[variantArg.slice(1)];
  if (!variant) usage(`no variant for token ${variantArg}`);
}
if (!VARIANTS.includes(variant)) usage(`variant must be one of ${VARIANTS.join(', ')}`);

/* The judge's file is never where the persona reads. */
const outAbs = resolve(out);
const inside = (child, parent) => {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};
if (inside(judgeDir, outAbs) || inside(outAbs, judgeDir)) usage(`--judge (${judgeDir}) must not be inside --out (${outAbs}), nor --out inside it`);

let card, scenario, actions;
try {
  card = cardById(cardId);
  scenario = scenarioById(scenarioId);
  actions = JSON.parse(readFileSync(actionsFile, 'utf8'));
} catch (e) {
  usage(e.message);
}
if (!Array.isArray(actions)) usage('the actions file must hold a JSON array');

try {
  const r = await fetch(`${base}/version.json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
} catch (e) {
  process.stderr.write(`drive: nothing serving the build at ${base} (${e.message}). From the repo: node web/scripts/serve-build.mjs --port 4791\n`);
  process.exit(1);
}

mkdirSync(outAbs, { recursive: true });
const runId = `${scenarioId}.${cardId}.${basename(outAbs)}.${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
const settle = (page) => page.waitForTimeout(300 + 60 * card.device.cpu);

/** Finds what an action names, the way a person looks for it: by its words, its role, or its label. */
function locate(page, a) {
  const exact = a.exact ?? false;
  if (a.role) return page.getByRole(a.role, a.name ? { name: a.name, exact } : {});
  if (a.label) return page.getByLabel(a.label, { exact });
  if (a.text) return page.getByText(a.text, { exact });
  return null;
}

/** The first match a person could see without scrolling, or why there is none. */
async function onScreen(page, loc, what) {
  const all = loc.filter({ visible: true });
  const n = await all.count();
  if (n === 0) return { el: null, said: `nothing on screen matches ${what}` };
  const vp = page.viewportSize();
  for (let i = 0; i < n; i++) {
    const box = await all.nth(i).boundingBox();
    if (box && box.y + box.height > 0 && box.y < vp.height && box.x + box.width > 0 && box.x < vp.width) return { el: all.nth(i), said: null };
  }
  const box = await all.first().boundingBox();
  return { el: null, said: `${what} is ${box && box.y >= vp.height ? 'below' : 'above'} the screen; scroll to it first` };
}

async function act(page, a) {
  const what = a.role ? `${a.role} "${a.name ?? ''}"` : a.label ? `label "${a.label}"` : a.text ? `"${a.text}"` : null;
  switch (a.do) {
    case 'tap': {
      if (typeof a.x === 'number' && typeof a.y === 'number') {
        if (card.device.touch) await page.touchscreen.tap(a.x, a.y);
        else await page.mouse.click(a.x, a.y);
        return { ok: true, said: `tapped at ${a.x}, ${a.y}` };
      }
      const loc = locate(page, a);
      if (!loc) return { ok: false, said: 'a tap needs text, role (and name), label, or x and y' };
      const { el, said } = await onScreen(page, loc, what);
      if (!el) return { ok: false, said };
      if (card.device.touch) await el.tap({ timeout: 5000 });
      else await el.click({ timeout: 5000 });
      return { ok: true, said: `tapped ${what}` };
    }
    case 'type': {
      if (typeof a.text !== 'string') return { ok: false, said: 'type needs text' };
      const into = a.role || a.label ? locate(page, { ...a, text: undefined }) : null;
      if (into) {
        const { el, said } = await onScreen(page, into, a.role ? `${a.role} "${a.name ?? ''}"` : `label "${a.label}"`);
        if (!el) return { ok: false, said };
        await el.click({ timeout: 5000 });
      }
      await page.keyboard.type(a.text, { delay: 30 });
      return { ok: true, said: `typed "${a.text}"` };
    }
    case 'press':
      if (typeof a.key !== 'string') return { ok: false, said: 'press needs a key' };
      await page.keyboard.press(a.key);
      return { ok: true, said: `pressed ${a.key}` };
    case 'scroll':
      if (a.at) {
        await page.mouse.move(a.at.x, a.at.y);
        await page.mouse.wheel(a.dx ?? 0, a.dy ?? 0);
        return { ok: true, said: `scrolled ${a.dy ?? 0} at ${a.at.x}, ${a.at.y}` };
      }
      await page.evaluate(([dx, dy]) => window.scrollBy(dx, dy), [a.dx ?? 0, a.dy ?? 0]);
      return { ok: true, said: `scrolled the page ${a.dy ?? 0}` };
    case 'wait':
      await page.waitForTimeout(Math.min(Math.max(0, Number(a.ms) || 0), 30_000));
      return { ok: true, said: `waited ${a.ms} ms` };
    default:
      return { ok: false, said: `unknown action "${a.do}"` };
  }
}

const browser = await chromium.launch({ headless: true });
let code = 0;
const judge = {
  run: runId,
  at: new Date().toISOString(),
  out: outAbs,
  card: cardId,
  cards_from: loadCards().source,
  scenario: scenarioId,
  variant,
  variant_token: variantArg.startsWith('@') ? variantArg : null,
  pixel_only: pixelOnly,
  signature: signature ?? null,
  base,
  actions: [],
  truth: null,
  variant_confirmed: null,
  timing: {},
  page_errors: []
};
try {
  const { context, page, cdp } = await newCardContext(browser, card, { ...scenario.contextExtra, baseURL: base });
  page.on('pageerror', (e) => judge.page_errors.push(e.message.slice(0, 300)));
  await applyVariant(context, variant);
  await scenario.prepare(page, context, { signature });
  judge.truth = scenario.truth();
  if (card.device.network === 'offline') {
    await openMeasured(page, scenario.route, 60_000);
    await serviceWorkerReady(page);
  }
  const throttle = await applyThrottle(context, cdp, card, shaper);
  judge.network_shaper = throttle.shaper;
  const budget = card.device.network === '128kbps' ? 240_000 : 90_000;
  const t0 = Date.now();
  await openMeasured(page, routeFor(scenario.route, variant), budget);
  const drawn = await waitDrawn(page, scenario, budget);
  judge.timing.open_to_drawn_ms = Date.now() - t0;
  judge.timing.drawn_by = drawn;
  await page.waitForTimeout(800 + 300 * card.device.cpu);

  const steps = [];
  for (const [i, a] of actions.entries()) {
    let r;
    try {
      r = await act(page, a);
    } catch (e) {
      r = { ok: false, said: `could not: ${String(e.message).split('\n')[0]}` };
    }
    steps.push({ i, action: a, ...r });
    await settle(page);
  }
  judge.actions = steps;
  await page.waitForTimeout(400 + 100 * card.device.cpu);
  judge.variant_confirmed = await confirmVariant(page, variant);

  await page.screenshot({ path: join(outAbs, 'screen.png'), animations: 'disabled' });
  if (!pixelOnly) {
    // Compact: what the page presents, without link targets, which a person does not read off a screen.
    const tree = (await page.locator('body').ariaSnapshot()).split('\n').filter((l) => !/^\s*- \/url:/.test(l));
    writeFileSync(join(outAbs, 'snapshot.yaml'), tree.join('\n') + '\n');
  }
  const scrolled = await page.evaluate(() => Math.round(window.scrollY));
  writeFileSync(
    join(outAbs, 'step.json'),
    JSON.stringify(
      {
        viewport: card.device.viewport,
        dpr: card.device.dpr,
        scrolled_px: scrolled,
        map_on_screen: drawn !== null,
        actions: steps.map(({ i, action, ok, said }) => ({ i, action, ok, said }))
      },
      null,
      2
    )
  );
  throttle.stop();
  await context.close();
  process.stdout.write(`${join(outAbs, 'screen.png')}\n${pixelOnly ? '' : `${join(outAbs, 'snapshot.yaml')}\n`}${join(outAbs, 'step.json')}\n`);
} catch (e) {
  judge.error = String(e?.stack ?? e).slice(0, 2000);
  process.stderr.write(`drive: ${String(e?.message ?? e).split('\n')[0]}\n`);
  code = 1;
} finally {
  await browser.close();
  const jd = join(judgeDir, scenarioId, cardId);
  mkdirSync(jd, { recursive: true });
  writeFileSync(join(jd, `${runId}.json`), JSON.stringify(judge, null, 2));
}
process.exit(code);
