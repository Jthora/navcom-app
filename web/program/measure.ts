/**
 * Instrument M's measurements: deterministic, no persona, black-box wherever it can be.
 *
 * Each function reads what a person would get (pixels on screen, elements a finger can reach, bytes
 * that left the phone) rather than the app's internal state, so a measurement cannot agree with a bug
 * by sharing its assumptions. Where something can only be read from the DOM, it says so.
 */
import type { BrowserContext, CDPSession, Locator, Page, Request } from '@playwright/test';
import { decodePng, type Image } from './png.ts';

/* ------------------------------------------------------------------------------------------------ */
/* Probes installed before the app runs                                                              */
/* ------------------------------------------------------------------------------------------------ */

/** Markers whose first appearance is timed, in ms from the document's navigation start. */
export const MARKERS = {
  hydrated: 'html[data-hydrated="true"]',
  streets_present: '[data-streets]',
  streets_drawn: '[data-streets][data-drawn="true"]',
  radar: '[data-radar]',
  grid_ready: '[data-grid="ready"]',
  map_empty: '[data-map-empty]'
} as const;

/**
 * Times each marker's first appearance, counts every ask for the phone's position, and keeps the long
 * tasks, all from inside the page. Runs in the top frame only.
 */
export async function installProbes(context: BrowserContext): Promise<void> {
  await context.addInitScript((markers: Record<string, string>) => {
    if (window !== window.top) return;
    const w = window as unknown as {
      __programSeen: Record<string, number>;
      __programGeo: { getCurrentPosition: number; watchPosition: number };
      __programLong: { start: number; duration: number }[];
      __programObserver: MutationObserver | null;
    };
    w.__programSeen = {};
    w.__programLong = [];
    w.__programGeo = { getCurrentPosition: 0, watchPosition: 0 };
    const check = () => {
      for (const [name, sel] of Object.entries(markers)) {
        if (w.__programSeen[name] === undefined && document.querySelector(sel)) w.__programSeen[name] = performance.now();
      }
    };
    w.__programObserver = new MutationObserver(check);
    w.__programObserver.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-hydrated', 'data-drawn', 'data-grid'] });
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__programLong.push({ start: e.startTime, duration: e.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      /* no long-task timing in this engine */
    }
    const geo = navigator.geolocation;
    if (geo) {
      const get = geo.getCurrentPosition.bind(geo);
      const watch = geo.watchPosition.bind(geo);
      geo.getCurrentPosition = (...a: Parameters<Geolocation['getCurrentPosition']>) => {
        w.__programGeo.getCurrentPosition++;
        return get(...a);
      };
      geo.watchPosition = (...a: Parameters<Geolocation['watchPosition']>) => {
        w.__programGeo.watchPosition++;
        return watch(...a);
      };
    }
  }, MARKERS as unknown as Record<string, string>);
}

export async function readProbes(page: Page): Promise<{
  seen: Record<string, number>;
  geo: { getCurrentPosition: number; watchPosition: number };
  fcp: number | null;
}> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __programSeen?: Record<string, number>;
      __programGeo?: { getCurrentPosition: number; watchPosition: number };
    };
    const fcp = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');
    const round = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
    return {
      seen: round(w.__programSeen ?? {}),
      geo: w.__programGeo ?? { getCurrentPosition: 0, watchPosition: 0 },
      fcp: fcp ? Math.round(fcp.startTime) : null
    };
  });
}

/** Stops the marker observer, so it costs nothing while frames are timed. */
export async function quietProbes(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __programObserver?: MutationObserver }).__programObserver?.disconnect());
}

/* ------------------------------------------------------------------------------------------------ */
/* Requests                                                                                          */
/* ------------------------------------------------------------------------------------------------ */

interface Logged {
  url: string;
  host: string;
  type: string;
  method: string;
  status: number | null;
  failed: string | null;
  bytes: number;
  fromServiceWorker: boolean;
  /** What the harness was doing when it was asked: setting up, opening the screen, or examining it. */
  phase: string;
  /** Who asked: the page, or its service worker (whose requests a page-level throttle may not reach). */
  by: 'page' | 'service-worker';
  /** When it started, ms since logging began, and how long until its response ended. */
  start_ms: number;
  duration_ms: number | null;
}

/** Every request the context makes from now on, each tagged with the phase it was made in. */
export function logRequests(
  context: BrowserContext,
  phase: () => string
): { done: () => Promise<Logged[]>; quiet: (holdMs: number, maxMs: number) => Promise<{ waited_ms: number; in_flight: number }> } {
  const out: Logged[] = [];
  const pending: Promise<void>[] = [];
  const started = new WeakMap<Request, string>();
  const t0 = Date.now();
  let inFlight = 0;
  let lastChange = Date.now();
  context.on('request', (r) => {
    started.set(r, phase());
    inFlight++;
    lastChange = Date.now();
  });
  const record = (r: Request, failed: string | null) => {
    inFlight = Math.max(0, inFlight - 1);
    lastChange = Date.now();
    pending.push(
      (async () => {
        const res = await r.response().catch(() => null);
        const sizes = await r.sizes().catch(() => null);
        let host = '';
        try {
          host = new URL(r.url()).host || new URL(r.url()).protocol;
        } catch {
          host = '?';
        }
        out.push({
          url: r.url().length > 200 ? `${r.url().slice(0, 200)}…` : r.url(),
          host,
          type: r.resourceType(),
          method: r.method(),
          status: res?.status() ?? null,
          failed,
          bytes: sizes ? sizes.responseBodySize + sizes.responseHeadersSize : 0,
          fromServiceWorker: res?.fromServiceWorker() ?? false,
          phase: started.get(r) ?? phase(),
          by: r.serviceWorker() ? 'service-worker' : 'page',
          start_ms: Math.max(0, Math.round(r.timing().startTime - t0)),
          duration_ms: r.timing().responseEnd >= 0 ? Math.round(r.timing().responseEnd) : null
        });
      })()
    );
  };
  context.on('requestfinished', (r) => record(r, null));
  context.on('requestfailed', (r) => record(r, r.failure()?.errorText ?? 'failed'));
  return {
    done: async () => {
      await Promise.all(pending);
      return out;
    },
    /** Until nothing has been in flight for `holdMs`, or `maxMs` has passed. */
    quiet: async (holdMs, maxMs) => {
      const t = Date.now();
      while (Date.now() - t < maxMs && !(inFlight === 0 && Date.now() - lastChange >= holdMs)) await new Promise((r) => setTimeout(r, 100));
      return { waited_ms: Date.now() - t, in_flight: inFlight };
    }
  };
}

/**
 * Whether the card's network reached what the service worker fetched: the fastest large worker
 * download, against the card's own downlink. Faster than the downlink means the throttle did not
 * apply there, and the run's bytes-and-timing understate a real first visit by that much.
 */
export function throttleReach(logged: Logged[], downBytesPerS: number | null) {
  const rate = (r: Logged) => (r.duration_ms && r.duration_ms > 0 ? r.bytes / (r.duration_ms / 1000) : 0);
  // Over the wire only: a page request the worker answered from its cache never crossed the network.
  const big = (by: Logged['by']) => logged.filter((r) => r.by === by && !r.fromServiceWorker && r.bytes >= 50_000 && r.duration_ms);
  const fastest = (by: Logged['by']) => Math.round(Math.max(0, ...big(by).map(rate)));
  const sw = logged.filter((r) => r.by === 'service-worker');
  return {
    service_worker_requests: sw.length,
    service_worker_bytes: sw.reduce((n, r) => n + r.bytes, 0),
    fastest_page_Bps: fastest('page'),
    fastest_service_worker_Bps: fastest('service-worker'),
    card_down_Bps: downBytesPerS,
    service_worker_unthrottled: downBytesPerS === null ? null : fastest('service-worker') > downBytesPerS * 2,
    page_unthrottled: downBytesPerS === null ? null : fastest('page') > downBytesPerS * 2,
    served_from_worker_cache: logged.filter((r) => r.by === 'page' && r.fromServiceWorker).length
  };
}

export function byHost(logged: Logged[], self: string) {
  const hosts: Record<string, { requests: number; bytes: number; failed: number; from_service_worker: number; types: Record<string, number> }> = {};
  for (const r of logged) {
    const h = (hosts[r.host] ??= { requests: 0, bytes: 0, failed: 0, from_service_worker: 0, types: {} });
    h.requests++;
    h.bytes += r.bytes;
    if (r.failed || (r.status !== null && r.status >= 400)) h.failed++;
    if (r.fromServiceWorker) h.from_service_worker++;
    h.types[r.type] = (h.types[r.type] ?? 0) + 1;
  }
  const third = Object.keys(hosts).filter((h) => h !== self && !/^(data|blob|navcom-streets):?$/.test(h));
  return {
    total: logged.length,
    bytes: logged.reduce((n, r) => n + r.bytes, 0),
    by_host: hosts,
    third_party_hosts: third,
    failed: logged.filter((r) => r.failed || (r.status !== null && r.status >= 400)).map((r) => `${r.status ?? r.failed} ${r.url}`),
    from_service_worker: logged.filter((r) => r.fromServiceWorker).length,
    by_phase: logged.reduce<Record<string, number>>((m, r) => ((m[r.phase] = (m[r.phase] ?? 0) + 1), m), {})
  };
}

/* ------------------------------------------------------------------------------------------------ */
/* Colour                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

export type RGB = [number, number, number];

export function parseColour(s: string): RGB | null {
  const t = s.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(t);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1]![i]! + m![1]![i]!, 16)) as RGB;
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(t);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16)) as RGB;
  m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(t);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

export const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function luminance([r, g, b]: RGB): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 2 contrast ratio. */
export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/** A colour drawn at an opacity over a ground, as the eye gets it. */
export const over = (c: RGB, ground: RGB, alpha: number): RGB => c.map((v, i) => v * alpha + ground[i]! * (1 - alpha)) as RGB;

/** The map's tokens as they resolve where the map is, not where they are declared. */
export async function readTokens(page: Page, at: string, names: string[]): Promise<Record<string, string>> {
  return page.evaluate(
    ([at, names]) => {
      const el = document.querySelector(at as string) ?? document.documentElement;
      const cs = getComputedStyle(el);
      return Object.fromEntries((names as string[]).map((n) => [n, cs.getPropertyValue(n).trim()]));
    },
    [at, names] as [string, string[]]
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* Pixels                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

export interface Region {
  /** CSS px, viewport coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An element's box, clipped to the viewport: the part of it a person sees without scrolling. */
export async function visibleRegion(page: Page, selector: string): Promise<{ box: Region | null; clip: Region | null }> {
  const box = await page.locator(selector).first().boundingBox();
  const vp = page.viewportSize()!;
  if (!box) return { box: null, clip: null };
  const x0 = Math.max(0, box.x);
  const y0 = Math.max(0, box.y);
  const x1 = Math.min(vp.width, box.x + box.width);
  const y1 = Math.min(vp.height, box.y + box.height);
  return { box, clip: x1 - x0 >= 1 && y1 - y0 >= 1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null };
}

/**
 * A screenshot of a region as the screen shows it, with whatever is painted over the map that is not
 * the map masked out (the Distress strip at the foot, the watch's notice line), so their colours are
 * never read as the map's. A blip under them is, correctly, not seen.
 */
export async function shoot(page: Page, clip: Region, path: string | null): Promise<Image> {
  const covers: Locator[] = [page.locator('[data-distress-foot]:visible'), page.locator('[data-notice-line]:visible')];
  const buf = await page.screenshot({ clip, mask: covers, maskColor: '#FF00FF', animations: 'disabled', ...(path ? { path } : {}) });
  return decodePng(buf);
}

export interface Presence {
  token: string;
  rgb: RGB | null;
  /** Pixels within `tolerance` of the token, drawn at any of the opacities the map uses, in CSS px². */
  strict_px: number;
  /** The same, by opacity: a mark the map fades with age is still its colour, over its ground. */
  by_alpha: Record<string, number>;
  /** Where they are, in CSS px, viewport coordinates. */
  strict_bbox: Region | null;
  /** The most-used colour near the token that is not it: a hue drawn from a stale or fallback value. */
  nearest_other: { hex: string; px: number; distance: number; contrast_vs_token: number } | null;
}

/**
 * Whether a token's colour is on screen in an image, strictly, and what nearly is.
 *
 * Strict means within 12 on every channel of the token, or of the token at one of `alphas` over the
 * image's ground, which an anti-aliased edge misses and a filled mark or a stroke of two pixels does
 * not. The map fades a blip to 0.7 as its position ages [blips.ts freshness], so a Distress heard a
 * minute before the screen drew is the alarm at 0.7, and is still the alarm. `nearest_other` is the
 * commonest colour within 60 (RGB distance) of the token that matches none of these: a mark drawn in
 * a hard-coded colour beside the token shows up there.
 */
export function presence(img: Image, clip: Region, token: string, tokenValue: string, ground: RGB, alphas = [1, 0.7, 0.6], tolerance = 12): Presence {
  const rgb = parseColour(tokenValue);
  if (!rgb) return { token, rgb: null, strict_px: 0, by_alpha: {}, strict_bbox: null, nearest_other: null };
  const targets = alphas.map((a) => ({ a, c: over(rgb, ground, a) }));
  const hits: Record<string, number> = Object.fromEntries(alphas.map((a) => [String(a), 0]));
  let n = 0;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const others = new Map<number, number>();
  const d = img.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const hit = targets.find(
      (t) => Math.abs(d[i]! - t.c[0]) <= tolerance && Math.abs(d[i + 1]! - t.c[1]) <= tolerance && Math.abs(d[i + 2]! - t.c[2]) <= tolerance
    );
    if (hit) {
      n++;
      hits[String(hit.a)]!++;
      const x = p % img.width;
      const y = (p - x) / img.width;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    } else {
      const dr = d[i]! - rgb[0];
      const dg = d[i + 1]! - rgb[1];
      const db = d[i + 2]! - rgb[2];
      if (dr * dr + dg * dg + db * db <= 60 * 60) {
        const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
        others.set(key, (others.get(key) ?? 0) + 1);
      }
    }
  }
  let best: [number, number] | null = null;
  for (const [k, c] of others) if (!best || c > best[1]) best = [k, c];
  const sx = img.width / clip.width;
  const sy = img.height / clip.height;
  const area = sx * sy;
  const nearest =
    best && best[1] / area >= 4
      ? (() => {
          const c: RGB = [(best[0] >> 16) & 255, (best[0] >> 8) & 255, best[0] & 255];
          return {
            hex: hex(c),
            px: Math.round(best[1] / area),
            distance: Math.round(Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2])),
            contrast_vs_token: contrast(c, rgb)
          };
        })()
      : null;
  return {
    token,
    rgb,
    strict_px: Math.round(n / area),
    by_alpha: Object.fromEntries(Object.entries(hits).map(([a, k]) => [a, Math.round(k / area)])),
    strict_bbox: n > 0 ? { x: Math.round(clip.x + x0 / sx), y: Math.round(clip.y + y0 / sy), width: Math.round((x1 - x0 + 1) / sx), height: Math.round((y1 - y0 + 1) / sy) } : null,
    nearest_other: nearest
  };
}

/**
 * The saturated colours a canvas draws, each against the nearest terminal token at the opacities the
 * map uses, so a mark drawn in a colour that is no token (a hard-coded fallback, the wrong signature)
 * shows up whatever its hue. Unsaturated colours (the basemap's greys, labels) are not counted.
 */
export function census(img: Image, clip: Region, tokens: Record<string, string>, ground: RGB, minPx = 15) {
  const sx = img.width / clip.width;
  const area = sx * (img.height / clip.height);
  const counts = new Map<number, number>();
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    if (hi < 102 || (hi - lo) / hi < 0.3) continue;
    if (r === 255 && g === 0 && b === 255) continue; // the harness's own mask
    const key = (r << 16) | (g << 8) | b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const palette: { name: string; alpha: number; rgb: RGB }[] = [];
  for (const [name, value] of Object.entries(tokens)) {
    const c = parseColour(value);
    if (c) for (const alpha of [1, 0.7, 0.6, 0.45, 0.3]) palette.push({ name, alpha, rgb: over(c, ground, alpha) });
  }
  return [...counts.entries()]
    .map(([k, n]) => ({ rgb: [(k >> 16) & 255, (k >> 8) & 255, k & 255] as RGB, px: Math.round(n / area) }))
    .filter((c) => c.px >= minPx)
    .sort((a, b) => b.px - a.px)
    .slice(0, 8)
    .map((c) => {
      const near = palette.reduce(
        (best, p) => {
          const dist = Math.hypot(p.rgb[0] - c.rgb[0], p.rgb[1] - c.rgb[1], p.rgb[2] - c.rgb[2]);
          return dist < best.dist ? { dist, p } : best;
        },
        { dist: Infinity, p: null as (typeof palette)[number] | null }
      );
      return {
        hex: hex(c.rgb),
        px: c.px,
        nearest_token: near.p ? `${near.p.name}${near.p.alpha < 1 ? ` at ${near.p.alpha}` : ''}` : null,
        distance: Math.round(near.dist),
        on_palette: near.dist <= 24
      };
    });
}

/** The commonest colour in an image: on a map, its ground. */
export function modeColour(img: Image): RGB {
  const counts = new Map<number, number>();
  const d = img.data;
  for (let i = 0; i < d.length; i += 16) {
    const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = 0;
  let n = -1;
  for (const [k, c] of counts) if (c > n) [best, n] = [k, c];
  return [(best >> 16) & 255, (best >> 8) & 255, best & 255];
}

/* ------------------------------------------------------------------------------------------------ */
/* Tap targets                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

export interface Target {
  what: string;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  in_viewport: boolean;
  /** A link inside a run of text, which WCAG's target-size criteria exempt. */
  inline: boolean;
}

/** Every element a finger can operate on this screen, with its size in CSS px. */
export async function tapTargets(page: Page): Promise<{ targets: Target[]; below_44: Target[]; below_24: Target[] }> {
  const targets = await page.evaluate(() => {
    const sel = [
      'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
      '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="switch"]', '[role="tab"]', '[role="menuitem"]',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',');
    const seen = new Set<Element>();
    const out: Target[] = [];
    for (const el of document.querySelectorAll(sel)) {
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
      if (el.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
      const parent = el.parentElement;
      const inline =
        el.tagName === 'A' && cs.display === 'inline' && !!parent && (parent.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 8;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
      const attrs = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => a.name).slice(0, 2).join(' ');
      out.push({
        what: `${el.tagName.toLowerCase()}${attrs ? ` [${attrs}]` : ''}`,
        name,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        x: Math.round(r.left),
        y: Math.round(r.top),
        in_viewport: r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
        inline
      });
    }
    return out;
  });
  const small = (n: number) => targets.filter((t) => !t.inline && (t.width < n || t.height < n));
  return { targets, below_44: small(44), below_24: small(24) };
}

/* ------------------------------------------------------------------------------------------------ */
/* Frames                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

/** A point of a region nothing covers, nearest its middle: where a finger would start a pan. */
export async function clearPoint(page: Page, region: Region, owner: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ([r, owner]) => {
      const R = r as { x: number; y: number; width: number; height: number };
      const root = document.querySelector(owner as string);
      const ok: [number, number][] = [];
      for (let i = 1; i < 12; i++) {
        for (let j = 1; j < 12; j++) {
          const x = R.x + (R.width * i) / 12;
          const y = R.y + (R.height * j) / 12;
          const top = document.elementFromPoint(x, y);
          if (top && root && root.contains(top) && top.tagName === 'CANVAS') ok.push([x, y]);
        }
      }
      if (ok.length === 0) return null;
      const mx = R.x + R.width / 2;
      const my = R.y + R.height / 2;
      const [x, y] = ok.reduce((a, b) => (Math.hypot(b[0] - mx, b[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? b : a));
      return { x, y };
    },
    [region, owner] as [Region, string]
  );
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! * 10) / 10;
};

/**
 * Frame times while the map is panned by a finger's worth of drag: left 240 px and back, an event
 * every 16 ms as a touchscreen sends them, with the frames counted by `requestAnimationFrame` in the
 * page and the long tasks by the page's own observer. Mouse events, which both map engines take as
 * a pan; the touch path itself is not what is timed.
 */
export async function panFrames(page: Page, at: { x: number; y: number }) {
  await page.evaluate(() => {
    const w = window as unknown as { __programFrames: { t: number[]; on: boolean; marks: Record<string, number> } };
    w.__programFrames = { t: [], on: true, marks: {} };
    const loop = (ts: number) => {
      if (!w.__programFrames.on) return;
      w.__programFrames.t.push(ts);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.waitForTimeout(300);
  const mark = (name: string) =>
    page.evaluate((n) => ((window as unknown as { __programFrames: { marks: Record<string, number> } }).__programFrames.marks[n] = performance.now()), name);
  await mark('start');
  const t0 = Date.now();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  const steps = 30;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(at.x - i * 8, at.y + i * 2);
    await page.waitForTimeout(16);
  }
  for (let i = steps - 1; i >= 0; i--) {
    await page.mouse.move(at.x - i * 8, at.y + i * 2);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  const wall = Date.now() - t0;
  await mark('end');
  await page.waitForTimeout(600);
  const got = await page.evaluate(() => {
    const w = window as unknown as {
      __programFrames: { t: number[]; on: boolean; marks: Record<string, number> };
      __programLong?: { start: number; duration: number }[];
    };
    w.__programFrames.on = false;
    return { t: w.__programFrames.t, marks: w.__programFrames.marks, long: w.__programLong ?? [] };
  });
  const from = got.marks['start']!;
  const to = got.marks['end']! + 500;
  // The frame interval at rest, before the drag: headless Chromium's pacing is not a phone's 60 Hz.
  const idle = got.t.filter((t) => t < from);
  const idleDeltas = idle.slice(1).map((t, i) => t - idle[i]!);
  const ts = got.t.filter((t) => t >= from && t <= to);
  const deltas = ts.slice(1).map((t, i) => t - ts[i]!);
  const long = got.long.filter((l) => l.start + l.duration >= from && l.start <= to);
  return {
    input: 'mouse drag, 240 px left and back, 60 moves at about 16 ms',
    idle_p50_ms: pct(idleDeltas, 50),
    drag_wall_ms: wall,
    frames: deltas.length,
    p50_ms: pct(deltas, 50),
    p95_ms: pct(deltas, 95),
    worst_ms: deltas.length ? Math.round(Math.max(...deltas) * 10) / 10 : null,
    over_33_ms: deltas.filter((d) => d > 33.4).length,
    over_50_ms: deltas.filter((d) => d > 50).length,
    long_tasks: long.length,
    long_task_ms: Math.round(long.reduce((n, l) => n + l.duration, 0))
  };
}

/** The CDP session's view of the browser, for the result's header. */
export async function browserVersion(cdp: CDPSession): Promise<string> {
  const v = (await cdp.send('Browser.getVersion').catch(() => null)) as { product?: string } | null;
  return v?.product ?? 'unknown';
}

/* ------------------------------------------------------------------------------------------------ */
/* The radar, which is SVG: read from the DOM, and said to be                                         */
/* ------------------------------------------------------------------------------------------------ */

export interface RadarBlip {
  name: string;
  team: string | null;
  state: string | null;
  kind: string | null;
  fresh: string | null;
  /** SVG units from the radar's middle; north up unless the radar says heading-up. */
  x: number;
  y: number;
  /** CSS px, viewport coordinates. */
  box: Region;
  in_viewport: boolean;
  colours: { mark_fill: string; mark_stroke: string; opacity: number; label_fill: string | null; alarm_stroke: string | null };
  shown: { ring: boolean | null; label: boolean };
}

/** Everything the radar draws, as it draws it: blips, rings and what the rings say they are. */
export async function readRadar(page: Page): Promise<{
  background: string;
  heading_up: boolean;
  rings: { r: number; label: string | null; stroke: string; label_fill: string | null; label_shown: boolean }[];
  blips: RadarBlip[];
}> {
  return page.evaluate(() => {
    const svg = document.querySelector('[data-radar]') as SVGSVGElement;
    const shown = (el: Element | null) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0;
    };
    const ringEls = [...svg.querySelectorAll('circle.ring')];
    const labelEls = [...svg.querySelectorAll('text.ring-label')];
    const rings = ringEls.map((c, i) => ({
      r: Number(c.getAttribute('r')),
      label: labelEls[i]?.textContent?.trim() ?? null,
      stroke: getComputedStyle(c).stroke,
      label_fill: labelEls[i] ? getComputedStyle(labelEls[i]!).fill : null,
      label_shown: shown(labelEls[i] ?? null)
    }));
    const blips = [...svg.querySelectorAll('[data-blip]')].map((g) => {
      const m = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/.exec(g.getAttribute('transform') ?? '');
      const mark = g.querySelector('.mark')!;
      const label = g.querySelector('.label');
      const alarm = g.querySelector('.alarm');
      const r = g.getBoundingClientRect();
      const aria = g.getAttribute('aria-label') ?? '';
      const [name, ...team] = aria.split(', ');
      const ms = getComputedStyle(mark);
      return {
        name: name ?? '',
        team: team.length ? team.join(', ') : null,
        state: g.getAttribute('data-state'),
        kind: g.getAttribute('data-kind'),
        fresh: g.getAttribute('data-fresh'),
        x: m ? Number(m[1]) : NaN,
        y: m ? Number(m[2]) : NaN,
        box: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 },
        in_viewport: r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
        colours: {
          mark_fill: ms.fill,
          mark_stroke: ms.stroke,
          opacity: Number(getComputedStyle(g).opacity) * Number(ms.opacity),
          label_fill: label ? getComputedStyle(label).fill : null,
          alarm_stroke: alarm ? getComputedStyle(alarm).stroke : null
        },
        shown: { ring: alarm ? shown(alarm) : null, label: shown(label) }
      };
    });
    return { background: getComputedStyle(svg).backgroundColor, heading_up: svg.getAttribute('data-heading-up') === 'true', rings, blips };
  });
}

/** "2.5 km" or "500 m", as metres. */
export function metresOf(label: string | null): number | null {
  const m = /([\d.]+)\s*(km|m)\b/.exec(label ?? '');
  return m ? Number(m[1]) * (m[2] === 'km' ? 1000 : 1) : null;
}
