/**
 * Instrument M: deterministic checks per screen, per card's device, per variant. No persona.
 *
 * One test per (scenario × card × variant), chosen by environment:
 *
 *   PROGRAM_SCENARIOS=watch-distress PROGRAM_CARDS=convert PROGRAM_VARIANTS=A \
 *   PROGRAM_RESULTS=~/relay-work/runs/program \
 *     npx playwright test -c program/playwright.program.config.ts
 *
 * Each writes `<PROGRAM_RESULTS>/m/<scenario>/<card>/<variant>/<stamp>/result.json`, the screenshots it
 * read its pixels from, and a line in `<PROGRAM_RESULTS>/m/index.jsonl`. A check that fails is a
 * finding in the result, not a failed test: the test fails only when the harness itself could not
 * measure (nothing drawn, a crash), because a red run that means "the app has M7" and a red run that
 * means "the harness broke" must not look the same. See docs/design/maps/harness.md.
 */
import { test } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serviceWorkerReady } from '../e2e/device.ts';
import { applyThrottle, cardById, drivable, loadCards, NETWORKS, newCardContext, type Driven } from './profile.ts';
import { openMeasured, SCENARIOS, scenarioById, waitDrawn, type Scenario, type Truth } from './scenarios.ts';
import { applyVariant, confirmVariant, routeFor, type VariantId } from './variants.ts';
import {
  browserVersion, byHost, census, clearPoint, contrast, hex, installProbes, throttleReach, logRequests, metresOf, modeColour, over, panFrames,
  parseColour, presence, quietProbes, readProbes, readRadar, readTokens, shoot, tapTargets, visibleRegion, type RGB
} from './measure.ts';
import type { Page } from '@playwright/test';

const RESULTS = (process.env['PROGRAM_RESULTS'] ?? join(homedir(), 'relay-work/runs/program')).replace(/^~(?=\/)/, homedir());
const list = (v: string | undefined, all: string[]) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : all);
const { cards, source: cardSource } = loadCards();
const SCENARIO_IDS = list(process.env['PROGRAM_SCENARIOS'], Object.keys(SCENARIOS));
const CARD_IDS = list(process.env['PROGRAM_CARDS'], drivable(cards).map((c) => c.id));
const VARIANT_IDS = list(process.env['PROGRAM_VARIANTS'], ['A']) as VariantId[];
/** Runs per combination. Timings on a shared machine vary run to run: judge a timing on the median of three. */
const REPEAT = Math.max(1, Number(process.env['PROGRAM_REPEAT'] ?? 1));

const TOKENS = [
  '--t-alarm', '--t-station', '--t-oncall', '--t-auto', '--t-dark', '--t-ink', '--t-muted', '--t-faint',
  '--t-ground', '--t-sunk', '--t-raised', '--t-line', '--t-line-strong'
];
/** The tokens a mark on the map may be drawn in: every state colour and the inks. */
const MARK_TOKENS = ['--t-alarm', '--t-station', '--t-oncall', '--t-auto', '--t-dark', '--t-ink', '--t-muted', '--t-faint'];
const SIGNATURE = process.env['PROGRAM_SIGNATURE'] as 'low' | 'document' | undefined;
if (SIGNATURE && SIGNATURE !== 'low' && SIGNATURE !== 'document') throw new Error('PROGRAM_SIGNATURE is low or document');
const MAP_OF: Record<string, string> = { streets: '[data-streets]', radar: '[data-radar]', grid: '.grid canvas' };

/** How long a card gets to draw: a throttled cold load at 128 kbps is minutes, not seconds. */
function budgetMs(card: Driven): number {
  const net = card.device.network === '128kbps' ? 240_000 : card.device.network === '0.8mbps' ? 90_000 : 45_000;
  return Math.round(net * (1 + (card.device.cpu - 1) / 5));
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

interface Check {
  id: string;
  view?: string;
  pass: boolean | null;
  value: unknown;
  target: string;
  note?: string;
}

for (const s of SCENARIO_IDS) {
  for (const c of CARD_IDS) {
    for (const v of VARIANT_IDS) {
      for (let rep = 1; rep <= REPEAT; rep++) {
      test(`M · ${s} · ${c} · ${v}${REPEAT > 1 ? ` · #${rep}` : ''}`, async ({ browser, baseURL }) => {
        const card = cardById(c);
        const scenario = scenarioById(s);
        const budget = budgetMs(card);
        test.setTimeout(budget * 3 + 120_000);
        const dir = join(RESULTS, 'm', s, c, v, stamp());
        mkdirSync(dir, { recursive: true });

        const { context, page, cdp } = await newCardContext(browser, card, { ...scenario.contextExtra, baseURL });
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
        let phase = 'setup';
        const requests = logRequests(context, () => phase);
        await installProbes(context);
        await applyVariant(context, v);

        await scenario.prepare(page, context, { signature: SIGNATURE });
        const truth = scenario.truth();
        let visit: string = scenario.visit;
        if (card.device.network === 'offline') {
          // Offline means a returning visit with no signal: the screen opened once with it, and the worker kept.
          await openMeasured(page, scenario.route, 60_000);
          await serviceWorkerReady(page);
          visit = 'returning-offline';
        }
        const throttle = await applyThrottle(context, cdp, card);

        phase = 'open';
        const t0 = Date.now();
        await openMeasured(page, routeFor(scenario.route, v), budget);
        const drawnBy = await waitDrawn(page, scenario, budget);
        const wallDrawn = Date.now() - t0;
        if (!drawnBy) {
          await page.screenshot({ path: join(dir, 'not-drawn.png') });
          throw new Error(`nothing drawn within ${budget} ms (${scenario.drawn.join(' | ')}); see ${dir}`);
        }
        await page.screenshot({ path: join(dir, 'open.png'), animations: 'disabled' });
        // Blips are laid on the streets after the engine's load: give a throttled phone time to draw them.
        await page.waitForTimeout(1000 + 400 * card.device.cpu);
        phase = 'examine';

        const first = drawnBy.includes('streets') ? 'streets' : drawnBy.includes('radar') ? 'radar' : drawnBy.includes('grid') ? 'grid' : 'empty';
        const views: Record<string, unknown> = {};
        const checks: Check[] = [];
        const quiet = () => requests.quiet(1500, card.device.network === '128kbps' ? 180_000 : 90_000);
        if (first !== 'empty') views[first] = await examine(page, first, truth, card, dir, checks, true, quiet);

        // The live map's other view, by its own control, as a person switches.
        let radarAfterMs: number | null = null;
        if (first === 'streets' && (await page.locator('[data-view="radar"]').isVisible().catch(() => false))) {
          const t = Date.now();
          await page.locator('[data-view="radar"]').click();
          await page.locator('[data-radar]').waitFor({ timeout: 15_000 });
          radarAfterMs = Date.now() - t;
          await page.waitForTimeout(300 + 100 * card.device.cpu);
          views['radar'] = await examine(page, 'radar', truth, card, dir, checks, false, quiet);
        }

        const probes = await readProbes(page);
        const variant = await confirmVariant(page, v);
        throttle.stop();
        const logged = await requests.done();
        const self = new URL(baseURL!).host;
        const req = { ...byHost(logged, self), throttle_reach: throttleReach(logged, NETWORKS[card.device.network]?.down ?? null) };
        writeFileSync(join(dir, 'requests.json'), JSON.stringify(logged, null, 1));

        const designPoint = card.device.cpu === 6 && card.device.network === '0.8mbps';
        const drawnMs = probes.seen['streets_drawn'] ?? probes.seen['grid_ready'] ?? probes.seen['radar'] ?? probes.seen['map_empty'] ?? null;
        checks.push({
          id: 'time-to-drawn',
          pass: designPoint && drawnMs !== null ? drawnMs <= 4000 : null,
          value: drawnMs,
          target: '≤ 4000 ms at the design point (0.8 Mbps, 6× CPU); judged only there',
          note: `${visit} visit; network shaper ${throttle.shaper ?? 'none'} (link: the worker shares the link equally, an upper bound; cdp: the worker is not shaped, a lower bound)`
        });
        checks.push({ id: 'no-third-party-requests', pass: req.third_party_hosts.length === 0, value: req.third_party_hosts, target: 'none' });
        if (truth.viewer.callsign === null) {
          const asked = probes.geo.getCurrentPosition + probes.geo.watchPosition;
          checks.push({ id: 'position-not-asked-unasked', pass: asked === 0, value: probes.geo, target: 'no position asked with no identity (audit LC6)' });
        }

        const build = existsSync(new URL('../build/version.json', import.meta.url)) ? JSON.parse(readFileSync(new URL('../build/version.json', import.meta.url), 'utf8')) : null;
        const result = {
          instrument: 'M',
          version: 1,
          at: new Date().toISOString(),
          run: {
            card: { id: card.id, name: card.name, source: cardSource, device: card.device, network_profile: NETWORKS[card.device.network] },
            scenario: { id: scenario.id, title: scenario.title, route: scenario.route, visit },
            signature: { chosen: SIGNATURE ?? null, on_screen: await page.evaluate(() => document.documentElement.dataset['signature'] ?? null) },
            variant: { id: v, ...variant },
            base_url: baseURL,
            build,
            browser: await browserVersion(cdp),
            network_shaper: throttle.shaper,
            flaps: throttle.flips
          },
          timing: {
            first_view: first,
            drawn_by: drawnBy,
            fcp_ms: probes.fcp,
            seen_ms: probes.seen,
            wall_open_to_drawn_ms: wallDrawn,
            radar_after_tap_ms: radarAfterMs
          },
          views,
          requests: req,
          position_asks: probes.geo,
          page_errors: errors,
          checks,
          summary: {
            pass: checks.filter((x) => x.pass === true).map((x) => `${x.id}${x.view ? `@${x.view}` : ''}`),
            fail: checks.filter((x) => x.pass === false).map((x) => `${x.id}${x.view ? `@${x.view}` : ''}`),
            not_judged: checks.filter((x) => x.pass === null).map((x) => `${x.id}${x.view ? `@${x.view}` : ''}`)
          }
        };
        writeFileSync(join(dir, 'result.json'), JSON.stringify(result, null, 2));
        appendFileSync(
          join(RESULTS, 'm', 'index.jsonl'),
          JSON.stringify({ at: result.at, scenario: s, card: c, variant: v, dir, fail: result.summary.fail, pass: result.summary.pass }) + '\n'
        );
        console.log(`[M] ${s} · ${c} · ${v} → ${dir}\n    fail: ${result.summary.fail.join(', ') || 'none'}`);
        await context.close();
      });
      }
    }
  }
}

/** One view of the map, examined: the Distress, the palette, contrast, targets, and frames under a pan. */
async function examine(
  page: Page,
  view: string,
  truth: Truth,
  card: Driven,
  dir: string,
  checks: Check[],
  atOpen: boolean,
  quiet: () => Promise<{ waited_ms: number; in_flight: number }>
) {
  const sel = MAP_OF[view]!;
  const owner = view === 'grid' ? '.grid' : sel;
  const { box, clip } = await visibleRegion(page, sel);
  const tokens = await readTokens(page, owner, TOKENS);
  const out: Record<string, unknown> = { map_box: box, visible_clip: clip, tokens };

  let ground: RGB | null = null;
  if (clip) {
    const img = await shoot(page, clip, join(dir, `${view}.png`));
    ground = modeColour(img);
    const palette = Object.fromEntries(
      ['--t-alarm', '--t-station', '--t-ink'].map((t) => [t, presence(img, clip, t, tokens[t] ?? '', ground!)])
    );
    out['ground_sampled'] = hex(ground);
    out['palette'] = palette;
    if (view !== 'radar') {
      const marks = census(img, clip, Object.fromEntries(MARK_TOKENS.map((t) => [t, tokens[t] ?? ''])), ground);
      out['census'] = marks;
      const off = marks.filter((m) => !m.on_palette && m.px >= 30);
      checks.push({
        id: 'marks-in-palette',
        view,
        pass: view === 'streets' ? off.length === 0 : null,
        value: off,
        target: 'every saturated mark on the canvas is a terminal token (at an opacity the map uses), so a state is the same hue on every screen',
        note: view === 'streets' ? undefined : 'informational: the grid draws layers that are not watch states'
      });
    }

    if (truth.distress.length > 0) {
      const a = palette['--t-alarm']!;
      const strict = a.strict_px >= 12;
      const near = !!a.nearest_other && a.nearest_other.px >= 12 && a.nearest_other.distance <= 60;
      const distress = {
        expected: truth.distress,
        visible: strict || near,
        by_token: strict,
        token_mismatch: !strict && near,
        alarm_px: a.strict_px,
        alarm_px_by_alpha: a.by_alpha,
        mark_box: a.strict_bbox,
        nearest_other: a.nearest_other
      };
      out['distress'] = distress;
      checks.push({
        id: atOpen ? 'distress-in-viewport-at-open' : 'distress-in-viewport',
        view,
        pass: distress.visible,
        value: { alarm_px: a.strict_px, near: a.nearest_other },
        target: 'the Distress in the viewport, always (map-program §0)',
        note: distress.token_mismatch
          ? `drawn in ${a.nearest_other!.hex}, not the token ${tokens['--t-alarm']}`
          : strict && (a.by_alpha['1'] ?? 0) < 12
            ? 'seen only faded: the Distress is drawn at the opacity of an aging position'
            : undefined
      });
      if (distress.token_mismatch) {
        checks.push({ id: 'alarm-drawn-in-token', view, pass: false, value: a.nearest_other, target: `alarm marks in --t-alarm (${tokens['--t-alarm']})` });
      }
    }
  } else {
    out['distress'] = truth.distress.length ? { expected: truth.distress, visible: false, reason: 'no part of the map is in the viewport' } : null;
    if (truth.distress.length) checks.push({ id: 'distress-in-viewport-at-open', view, pass: false, value: 'map not in viewport', target: 'the Distress in the viewport, always' });
  }

  // Contrast: the radar from what it actually computes; canvases from the tokens against the ground they show.
  if (view === 'radar') {
    const radar = await readRadar(page);
    const bg = parseColour(radar.background) ?? parseColour(tokens['--t-sunk'] ?? '') ?? [0, 0, 0];
    const pairs = [] as { what: string; colour: string; ratio: number; min: number; pass: boolean }[];
    const add = (what: string, c: RGB | null, min: number) => {
      if (!c) return;
      const r = contrast(c, bg);
      pairs.push({ what, colour: hex(c), ratio: r, min, pass: r >= min });
    };
    for (const b of radar.blips) {
      const fill = b.colours.mark_fill === 'none' ? null : parseColour(b.colours.mark_fill);
      const mark = fill ?? parseColour(b.colours.mark_stroke);
      add(`blip ${b.name} (${b.state}, ${b.fresh})`, mark ? over(mark, bg, b.colours.opacity) : null, 3);
      if (b.colours.alarm_stroke && b.shown.ring) add(`Distress ring ${b.name}`, parseColour(b.colours.alarm_stroke), 3);
      if (b.shown.label && b.colours.label_fill) add(`label ${b.name}`, over(parseColour(b.colours.label_fill)!, bg, b.colours.opacity), 4.5);
    }
    if (radar.rings[0]) add('distance ring', parseColour(radar.rings[0].stroke), 3);
    if (radar.rings[0]?.label_shown && radar.rings[0].label_fill) add('ring distance label', parseColour(radar.rings[0].label_fill), 4.5);
    out['contrast'] = { against: hex(bg), pairs };
    checks.push({
      id: 'contrast',
      view,
      pass: pairs.every((p) => p.pass),
      value: pairs.filter((p) => !p.pass),
      target: 'non-text ≥ 3:1, text ≥ 4.5:1, against the radar ground'
    });
    out['radar'] = radarTruth(radar, truth, checks);
  } else if (ground) {
    const pairs = ['--t-alarm', '--t-station', '--t-oncall', '--t-ink', '--t-muted']
      .map((t) => ({ t, c: parseColour(tokens[t] ?? '') }))
      .filter((x) => x.c)
      .map(({ t, c }) => ({ what: t, colour: hex(c!), ratio: contrast(c!, ground!), min: 3, pass: contrast(c!, ground!) >= 3 }));
    out['contrast'] = { against: hex(ground), note: 'tokens against the ground the canvas shows; the canvas’s own marks are in `palette`', pairs };
    checks.push({ id: 'contrast', view, pass: pairs.every((p) => p.pass), value: pairs.filter((p) => !p.pass), target: 'blip tokens ≥ 3:1 against the drawn ground' });
  }

  const targets = await tapTargets(page);
  out['tap_targets'] = { total: targets.targets.length, below_44: targets.below_44, below_24: targets.below_24.length, all: targets.targets };
  checks.push({
    id: 'tap-targets-44',
    view,
    pass: targets.below_44.length === 0,
    value: targets.below_44.map((t) => `${t.what} "${t.name}" ${t.width}×${t.height}`),
    target: 'every target ≥ 44 × 44 CSS px (inline links exempt)',
    note: view === 'streets' || view === 'grid' ? 'marks drawn on a canvas are not elements and are not in this count; see distress.mark_box' : undefined
  });

  if ((view === 'streets' || view === 'grid') && clip) {
    await quietProbes(page);
    // Panned once the network is quiet, as M6 measured it: a pan while tiles still arrive is a load, not a pan.
    const settled = await quiet();
    const at = await clearPoint(page, clip, owner);
    if (at) {
      const pan = { ...(await panFrames(page, at)), network_quiet_after_ms: settled.waited_ms, in_flight_at_start: settled.in_flight };
      out['pan'] = pan;
      const limit = view === 'streets' ? 33 : 17;
      checks.push({
        id: 'pan-p95',
        view,
        pass: card.device.cpu === 6 ? (pan.p95_ms ?? Infinity) <= limit : null,
        value: pan.p95_ms,
        target: `p95 ≤ ${limit} ms at 6× CPU (${view === 'streets' ? 'M6' : 'M5'}); judged only at 6×`
      });
    } else out['pan'] = { skipped: 'no uncovered point of the canvas to start a pan from' };
  }
  return out;
}

/**
 * What the radar claims against the truth: who is drawn, and the bearings and distances between them.
 *
 * Read from the SVG (the radar is DOM), with the scale taken from the rings' own labels, so a wrong
 * label is as much a finding as a wrong position. A blip held at the edge past the last ring says only
 * which way, by design, and is left out of the distance comparison.
 */
function radarTruth(radar: Awaited<ReturnType<typeof readRadar>>, truth: Truth, checks: Check[]) {
  // The phone's own blip is matched by its kind, not its words: the app names it for the person holding it.
  const self = truth.on_map.find((p) => p.self)?.callsign;
  for (const b of radar.blips) if (b.kind === 'self' && self) b.name = self;
  const expected = truth.on_map.map((p) => p.callsign);
  const drawn = radar.blips.map((b) => b.name);
  const missing = expected.filter((n) => !drawn.includes(n));
  const unexpected = drawn.filter((n) => !expected.includes(n));
  checks.push({ id: 'who-is-drawn', view: 'radar', pass: missing.length === 0 && unexpected.length === 0, value: { missing, unexpected }, target: 'exactly the people who share, and nobody else' });

  const outer = radar.rings[radar.rings.length - 1];
  const perUnit = outer ? (metresOf(outer.label) ?? NaN) / outer.r : NaN;
  const edge = outer ? outer.r - 0.5 : Infinity;
  const legs: { from: string; to: string; bearing_err: number; distance_err_pct: number | null; clamped: boolean }[] = [];
  for (const a of radar.blips) {
    for (const b of radar.blips) {
      const t = truth.pairs[a.name]?.[b.name];
      if (a === b || !t) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const bearing = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      const err = Math.abs(((bearing - t.bearing_deg + 540) % 360) - 180);
      const clamped = Math.hypot(a.x, a.y) >= edge || Math.hypot(b.x, b.y) >= edge;
      const metres = Math.hypot(dx, dy) * perUnit;
      legs.push({
        from: a.name,
        to: b.name,
        bearing_err: Math.round(err * 10) / 10,
        distance_err_pct: clamped || !Number.isFinite(metres) ? null : Math.round((Math.abs(metres - t.distance_m) / t.distance_m) * 1000) / 10,
        clamped
      });
    }
  }
  const worstBearing = legs.reduce((m, l) => Math.max(m, l.clamped ? 0 : l.bearing_err), 0);
  const worstDistance = legs.reduce((m, l) => Math.max(m, l.distance_err_pct ?? 0), 0);
  if (legs.length) {
    checks.push({
      id: 'radar-geometry',
      view: 'radar',
      pass: radar.heading_up ? null : worstBearing <= 2 && worstDistance <= 5,
      value: { worst_bearing_err_deg: worstBearing, worst_distance_err_pct: worstDistance, pairs: legs.length },
      target: 'bearing within 2°, distance within 5% (by the rings’ own labels), north up',
      note: radar.heading_up ? 'heading-up: compare against the heading, not judged here' : undefined
    });
  }
  const distress = radar.blips.filter((b) => b.state === 'distress');
  return {
    heading_up: radar.heading_up,
    rings: radar.rings,
    metres_per_unit: Number.isFinite(perUnit) ? Math.round(perUnit * 100) / 100 : null,
    who: { expected, drawn, missing, unexpected },
    distress: distress.map((b) => ({ name: b.name, box: b.box, in_viewport: b.in_viewport, ring_shown: b.shown.ring, label_shown: b.shown.label })),
    blip_boxes: radar.blips.map((b) => ({ name: b.name, ...b.box })),
    legs
  };
}
