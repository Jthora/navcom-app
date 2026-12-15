/**
 * Distress is on every terminal screen, in the same place [`distress-foot.ts`].
 *
 * **The screens come from the routes, not from a list kept here**: every `+page.svelte` under
 * `src/routes/terminal/`, and every screen the offline cache names. A screen added tomorrow is
 * checked the day it lands, and one with no Distress fails by name.
 *
 * The terminal's layout is rendered as the prerender renders it, at each screen's address, and the
 * page the host would serve is made from it by the host's own hook: so what is checked is that the
 * strip is in the page, hidden for a device with nobody on it, and shown by the script inside it
 * before any bundle runs.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { CARRIES_ITS_OWN, distressFoot } from './distress-foot';
import { TERMINAL_ROUTES } from './routes';

const at = { url: new URL('https://navcom.app/terminal/') };
vi.mock('$app/state', () => ({
  page: {
    get url() {
      return at.url;
    }
  }
}));
// The layout's own imports that reach `@navcom/core`, which these tests do not need built.
vi.mock('$lib/terminal/overdue.svelte', () => ({ overdue: { start() {}, stop() {} } }));
vi.mock('$lib/terminal/config', () => ({ loadConfig: () => null }));
vi.mock('$lib/terminal/identity', () => ({ loadIdentity: () => null }));

const ROUTES = fileURLToPath(new URL('../../routes/terminal/', import.meta.url));

/** Every terminal screen's address, from the files: `[region]` given a value, as the prerender does. */
function screens(): string[] {
  const out = new Set<string>();
  for (const file of readdirSync(ROUTES, { recursive: true }) as string[]) {
    if (!/(^|[\\/])\+page\.svelte$/.test(file)) continue;
    const segments = file
      .split(/[\\/]/)
      .slice(0, -1)
      .filter((s) => !/^\(.*\)$/.test(s))
      .map((s) => (s.startsWith('[') ? 'somewhere' : s));
    out.add('/terminal/' + segments.map((s) => `${s}/`).join(''));
  }
  for (const route of TERMINAL_ROUTES) out.add(`/terminal/${route}`);
  return [...out].sort();
}

async function layoutAt(path: string): Promise<string> {
  at.url = new URL(`https://navcom.app${path}`);
  const Layout = (await import('../../routes/terminal/+layout.svelte')).default;
  const children = createRawSnippet(() => ({ render: () => '<p data-screen>the screen</p>' }));
  return render(Layout, { props: { children } }).body;
}

/** The page as the host serves it: through `hooks.server.ts`, which puts the early script in. */
async function served(path: string, html: string): Promise<string> {
  const { handle } = await import('../../hooks.server');
  const response = await handle({
    event: { url: new URL(`https://navcom.app${path}`) } as never,
    resolve: (async (_event: unknown, opts: { transformPageChunk: (c: { html: string; done: boolean }) => string }) =>
      new Response(opts.transformPageChunk({ html: `<body><!--navcom-bootstrap-->${html}</body>`, done: true }))) as never
  });
  return response.text();
}

describe('the screens this covers', () => {
  it('are every terminal screen there is, and the two that carry Distress themselves are among them', () => {
    const all = screens();
    // A floor, so a parse that found nothing cannot pass the loop below by finding nothing.
    expect(all.length).toBeGreaterThanOrEqual(TERMINAL_ROUTES.length);
    for (const own of CARRIES_ITS_OWN) expect(all).toContain(own);
    for (const named of ['/terminal/map/', '/terminal/query/', '/terminal/watch/', '/terminal/setup/', '/terminal/wipe/', '/terminal/peers/', '/terminal/directory/']) {
      expect(all).toContain(named);
    }
  });

  it('puts the strip on every terminal screen but Status and Distress, and nowhere outside the terminal', () => {
    expect(distressFoot('/terminal/')).toBe(false);
    expect(distressFoot('/terminal')).toBe(false);
    expect(distressFoot('/terminal/distress/')).toBe(false);
    expect(distressFoot('/terminal/distress')).toBe(false);
    expect(distressFoot('/terminal/map/')).toBe(true);
    expect(distressFoot('/terminal/directory/somewhere/')).toBe(true);
    expect(distressFoot('/')).toBe(false);
    expect(distressFoot('/directory/')).toBe(false);
  });
});

describe('Distress on every terminal screen', () => {
  for (const path of screens()) {
    if (CARRIES_ITS_OWN.includes(path)) {
      it(`${path}: carries its own, so the layout adds no second one`, async () => {
        const html = await layoutAt(path);
        expect(parse(html).querySelector('[data-distress-foot]')).toBeNull();
        const page = readFileSync(`${ROUTES}${path.slice('/terminal/'.length)}+page.svelte`, 'utf8');
        // Status links to it at its top; the Distress screen is the hold itself.
        expect(page.includes('href="/terminal/distress/"') || page.includes('class="raise"')).toBe(true);
      });
      continue;
    }

    it(`${path}: Distress is at the foot, prerendered, hidden until somebody is on this device, and shown before the bundle`, async () => {
      const html = await layoutAt(path);
      const root = parse(html);
      const strip = root.querySelector('[data-distress-foot]');
      expect(strip, `no Distress on ${path}`).not.toBeNull();

      // First in the document, so nothing a screen draws comes before it.
      const terminal = root.querySelector('.terminal')!;
      expect(terminal.childNodes.find((n) => n.nodeType === 1)).toBe(strip);

      // A real link to the Distress screen, which works before anything has run; it sends nothing.
      const link = strip!.querySelector('a[href="/terminal/distress/"]');
      expect(link).not.toBeNull();
      expect(link!.getAttribute('data-tone')).toBe('alarm');
      expect(link!.text.trim()).toBe('Distress');
      expect(strip!.querySelectorAll('button, form')).toHaveLength(0);

      // Hidden for a device with nobody on it [e2e/distress-before-hydration.spec.ts, the pair].
      expect(strip!.hasAttribute('hidden')).toBe(true);
      expect(strip!.getAttribute('id')).toBe('distress-early');

      // As served: the reveal is inside it, after the link, and only for somebody with a key.
      const page = parse(await served(path, html));
      const early = page.querySelector('#distress-early')!;
      const scripts = early.querySelectorAll('script');
      expect(scripts, 'nothing shows it before the bundle').toHaveLength(1);
      expect(scripts[0]!.textContent).toContain("getElementById('distress-early').hidden=false");
      expect(scripts[0]!.textContent).toContain('.secret');
      expect(early.childNodes.filter((n) => n.nodeType === 1).at(-1)).toBe(scripts[0]);
      expect(page.querySelectorAll('#distress-early')).toHaveLength(1);
    });
  }
});

describe('the signature toggle, in words a person uses', () => {
  it('names the screen it switches to, day or night', async () => {
    const html = await layoutAt('/terminal/map/');
    const toggle = parse(html).querySelector('[data-signature-toggle]')!;
    // Rendered with nothing on the device: the document default, so it offers the night screen.
    expect(toggle.text.trim()).toBe('Night screen');
    expect(toggle.getAttribute('aria-label')).toBe('Switch to the night screen (dim amber)');
    expect(readFileSync(`${ROUTES}+layout.svelte`, 'utf8')).toContain("'Switch to the day screen (brighter)'");
  });
});
