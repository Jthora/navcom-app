/**
 * The Distress screen, rendered as the prerender renders it, in each state a run passes through.
 *
 * What is checked is what a person meets: sending is the same hold it was; stopping is a hold
 * too, never a tap; the screen says whether it will stay lit; and after a stop the words are true
 * (the watch still sees the Distress, because a stop sends nothing [invariant 2]).
 *
 * The hold itself, that a tap fires nothing and the full time does, is `hold.test.ts`: the stop
 * here is `Action` with `hold`, which is that timer.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, type HTMLElement } from 'node-html-parser';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DistressPhase } from '@navcom/core';

type Op = {
  hasWatch: boolean;
  watchStranded: boolean;
  callsign: string | null;
  session: null;
  distress: DistressPhase[];
  distressRunning: boolean;
  distressRaisedAt: number | null;
  error: string | null;
  raiseDistress: ReturnType<typeof vi.fn>;
  standDownDistress: ReturnType<typeof vi.fn>;
};

const fake = vi.hoisted(() => ({
  operator: null as unknown as Op,
  screen: { supported: true, state: 'off' as string }
}));

vi.mock('$lib/terminal/session.svelte', () => ({
  get operator() {
    return fake.operator;
  }
}));
vi.mock('$lib/terminal/heard.svelte', () => ({ heard: { last: null } }));
vi.mock('$lib/components/heard', () => ({ HeardSlot: () => {} }));
vi.mock('$lib/terminal/config', () => ({ retiredWatch: () => null, loadConfig: () => null }));
vi.mock('$lib/terminal/screen-on.svelte', () => ({
  screenOn: {
    get supported() {
      return fake.screen.supported;
    },
    get state() {
      return fake.screen.state;
    },
    keep() {}
  }
}));

const RAISED = 1_765_000_000_000;
const took: DistressPhase = {
  phase: 'accounted', attempt: 1, took: ['wss://a'], refused: [], unconfirmed: [], unreached: [], withheld: []
};
const tookNothing: DistressPhase = {
  phase: 'accounted', attempt: 1, took: [], refused: [], unconfirmed: [], unreached: [{ url: 'wss://a', reason: 'offline' }], withheld: []
} as unknown as DistressPhase;

beforeEach(async () => {
  // One module for every test, as in the app: the record of a stop starts empty each time.
  (await stopModule()).yourStop.record(null);
  fake.operator = {
    hasWatch: true,
    watchStranded: false,
    callsign: 'Wren',
    session: null,
    distress: [],
    distressRunning: false,
    distressRaisedAt: null,
    error: null,
    raiseDistress: vi.fn(),
    standDownDistress: vi.fn()
  };
  fake.screen.supported = true;
  fake.screen.state = 'off';
});

async function screen(): Promise<HTMLElement> {
  const Page = (await import('../../routes/terminal/distress/+page.svelte')).default;
  return parse(render(Page, { props: { data: {} } as never }).body);
}

async function stopModule() {
  return import('./distress-stop.svelte');
}

const text = (el: HTMLElement | null) => (el?.text ?? '').replace(/\s+/g, ' ').trim();

describe('before anything is sent', () => {
  it('is the same hold it was, named for what it sends, with one line for words above it', async () => {
    const page = await screen();
    const send = page.querySelector('button.raise')!;
    expect(send).not.toBeNull();
    expect(send.getAttribute('aria-label')).toBe('Hold to send Distress');
    expect(text(send)).toBe('Hold to send');
    // One line, not a box: the hold sits higher on a small phone.
    expect(page.querySelector('textarea')).toBeNull();
    const words = page.querySelector('input#d')!;
    expect(words.getAttribute('placeholder')).toBe('two of them, heading east');
    expect(text(page.querySelector('label[for="d"]'))).toBe('Words, if you can (optional)');
  });

  it('says it sends while the screen is open, below the hold, and nothing it cannot keep', async () => {
    const page = await screen();
    const said = page.querySelector('[data-keeps-sending]')!;
    expect(text(said)).toBe('Keeps sending until a person answers, while this screen is open.');
    // Below the hold, so the hold is higher.
    const order = page.querySelectorAll('button.raise, [data-keeps-sending]');
    expect(order.map((e) => e.tagName.toLowerCase())).toEqual(['button', 'p']);
    expect(page.text).not.toMatch(/Keep this screen open/);
  });

  /*
   * Where the browser keeps the screen lit, a second sentence follows the first, and Svelte drops a
   * space at the start of a block: it read *"while this screen is open.It stays lit by itself."*
   * (tutorial capture, 2026-12-15). Read from the compiled page, since the prerender never shows it.
   */
  it('keeps the space before *it stays lit by itself*, where it says so', async () => {
    const { compile } = await import('svelte/compiler');
    const source = readFileSync(fileURLToPath(new URL('../../routes/terminal/distress/+page.svelte', import.meta.url)), 'utf8');
    const { js } = compile(source, { generate: 'server', filename: '+page.svelte' });
    expect(js.code).toContain('It stays lit by itself.');
    expect(js.code).toMatch(/[`'"] It stays lit by itself\./);
  });
});

describe('while it is sending', () => {
  beforeEach(() => {
    fake.operator.distressRunning = true;
    fake.operator.distressRaisedAt = RAISED;
    fake.operator.distress = [{ phase: 'sending', attempt: 1 }, took];
  });

  it('stops only by a hold, as long as sending’s, and offers no tap that stops it', async () => {
    const page = await screen();
    const stop = page.querySelector('[data-stand-down] button')!;
    expect(stop).not.toBeNull();
    expect(stop.hasAttribute('data-hold'), 'stopping is one tap').toBe(true);
    expect(text(stop)).toBe('Hold to stop — I am safe');
    // Nothing else on the screen stops it.
    for (const b of page.querySelectorAll('button')) {
      if (b === stop) continue;
      expect(text(b)).not.toMatch(/stop|stand down|safe/i);
    }
    // And rendering it stopped nothing.
    expect(fake.operator.standDownDistress).not.toHaveBeenCalled();
  });

  it('says the screen is kept on where it is', async () => {
    fake.screen.state = 'kept';
    const page = await screen();
    expect(text(page.querySelector('[data-slot="screen"]'))).toMatch(/Kept on/);
    expect(text(page.querySelector('section.live'))).not.toMatch(/May sleep/);
  });

  it('says plainly when it may sleep, refused or not possible here, and what to do', async () => {
    for (const state of ['refused', 'unsupported']) {
      fake.screen.state = state;
      const page = await screen();
      const slot = text(page.querySelector('[data-slot="screen"]'));
      expect(slot, state).toMatch(/May sleep/);
      expect(slot, state).toMatch(/tap it now and then/);
    }
  });

  it('says to keep NavCom open, because closing it ends the sending', async () => {
    const page = await screen();
    expect(page.text).toMatch(/Keep NavCom open\.\s*Sending stops if it is closed\./);
  });

  it('says the cause when relays refused an attempt for this phone’s clock, and the relays’ words otherwise', async () => {
    fake.operator.distress = [
      { phase: 'sending', attempt: 1 },
      {
        phase: 'unreachable',
        attempt: 1,
        error: 'Failed to publish to any relay (1 tried): wss://a: invalid: ephemeral event expired',
        clock: { refused: 'behind', relays: 2, others: [], measured: null, stamped: 0, next: 0, again: false }
      },
      { phase: 'sending', attempt: 2 },
      { phase: 'unreachable', attempt: 2, error: 'Failed to publish to any relay (1 tried): wss://a: blocked: no' },
      { phase: 'sending', attempt: 3 },
      // One relay's word, the site's time reading the phone right: the relays' words, not the phone.
      {
        phase: 'unreachable',
        attempt: 3,
        error: 'Failed to publish to any relay (2 tried): wss://a: invalid: ephemeral event expired; wss://b: connection failure',
        clock: {
          refused: 'behind',
          relays: 1,
          others: [{ url: 'wss://b', reason: 'connection failure' }],
          measured: 0,
          stamped: 0,
          next: 0,
          again: false
        }
      }
    ];
    const page = await screen();
    const lines = page.querySelectorAll('section.live ol li').map(text);
    expect(lines).toContain(
      'Attempt 1 — refused: this phone’s clock is behind, by more than the relays allow. ' +
        'Set the time to automatic — it keeps trying by itself — or reach somebody another way.'
    );
    expect(lines).toContain('Attempt 2 — no relay took it: Failed to publish to any relay (1 tried): wss://a: blocked: no');
    expect(lines).toContain(
      'Attempt 3 — no relay took it: Failed to publish to any relay (2 tried): wss://a: invalid: ephemeral event expired; wss://b: connection failure'
    );
    expect(lines.filter((l) => /this phone’s clock is/.test(l)), 'blamed the phone on one relay’s word').toHaveLength(1);
    expect(page.text, 'said an attempt left that no relay took').not.toMatch(/left the phone/);
  });

  it('says each new attempt to a screen reader as it arrives', async () => {
    const page = await screen();
    expect(page.querySelector('section.live ol')!.getAttribute('aria-live')).toBe('polite');
  });
});

describe('after it stopped', () => {
  beforeEach(() => {
    fake.operator.distressRunning = false;
    fake.operator.distressRaisedAt = RAISED;
  });

  it('stopped here, and out to the watch: says the watch still sees it and will try to reach them', async () => {
    fake.operator.distress = [{ phase: 'sending', attempt: 1 }, { phase: 'sent', attempt: 1 }, took];
    (await stopModule()).yourStop.record(RAISED);
    const page = await screen();
    const said = page.querySelector('[data-stopped="here"]')!;
    expect(said).not.toBeNull();
    expect(text(said.querySelector('h2'))).toBe('Stopped on this phone.');
    expect(text(said)).toContain('The watch still sees your Distress. Someone on watch will try to reach you: answer them.');
    expect(text(said)).toContain('If it was a mistake, tell them with Query.');
    expect(said.querySelector('a[href="/terminal/query/"]')).not.toBeNull();
    // Not the old words, which were not true of this.
    expect(page.text).not.toMatch(/Nobody answered/);
  });

  it('stopped here before any relay took it: says so, and never that the watch sees it', async () => {
    fake.operator.distress = [{ phase: 'sending', attempt: 1 }, tookNothing];
    (await stopModule()).yourStop.record(RAISED);
    const page = await screen();
    const said = text(page.querySelector('[data-stopped="here"]'));
    expect(said).toContain('No relay confirmed taking it. If the watch has it, someone will try to reach you: answer them.');
    expect(said).not.toContain('still sees');
  });

  it('ended some other way: keeps the words it had', async () => {
    fake.operator.distress = [{ phase: 'sending', attempt: 1 }, took];
    const page = await screen();
    expect(page.querySelector('[data-stopped="here"]')).toBeNull();
    expect(text(page.querySelector('[data-stopped="ended"]'))).toBe(
      "Stopped. Nobody answered. Anyone already paged wasn't told it stopped."
    );
  });

  it('a new run is not the one stopped here', async () => {
    fake.operator.distress = [took];
    (await stopModule()).yourStop.record(RAISED - 60_000);
    const page = await screen();
    expect(page.querySelector('[data-stopped="here"]')).toBeNull();
  });

  it('sends again only by the same hold as the first time, never a tap', async () => {
    fake.operator.distress = [took];
    const page = await screen();
    const again = page.querySelector('button.raise.small')!;
    expect(again).not.toBeNull();
    expect(text(again)).toBe('Hold to send again');
    expect(again.getAttribute('aria-label')).toBe('Hold to send Distress again');
    expect(page.querySelectorAll('button').filter((b) => /send again/i.test(text(b)))).toHaveLength(1);
  });
});

describe('what is said aloud when it changes', () => {
  it('nobody coming, and somebody answering, interrupt a screen reader', async () => {
    fake.operator.distressRunning = true;
    fake.operator.distressRaisedAt = RAISED;
    fake.operator.distress = [took, { phase: 'nobody-answering', elapsedMs: 600_000 } as unknown as DistressPhase];
    let page = await screen();
    expect(page.querySelector('section.nobody')!.getAttribute('role')).toBe('alert');

    fake.operator.distressRunning = false;
    fake.operator.distress = [
      took,
      { phase: 'acknowledged', attempt: 1, by: 'executor', response: { responder: { callsign: 'Kite' }, text: 'on my way' } } as unknown as DistressPhase
    ];
    page = await screen();
    const answered = page.querySelector('section.answered')!;
    expect(answered.getAttribute('role')).toBe('alert');
    expect(text(answered)).toContain('Kite has it.');
  });
});

describe('the record of a stop', () => {
  it('is of one run, by when it was raised', async () => {
    const { yourStop } = await stopModule();
    expect(yourStop.was(RAISED)).toBe(false);
    yourStop.record(RAISED);
    expect(yourStop.was(RAISED)).toBe(true);
    expect(yourStop.was(RAISED + 1)).toBe(false);
    expect(yourStop.was(null)).toBe(false);
  });

  it('counts a run as out when a relay took it or may have it, or the watch said anything', async () => {
    const { gotOut } = await stopModule();
    expect(gotOut([])).toBe(false);
    expect(gotOut([{ phase: 'sending', attempt: 1 }, { phase: 'unreachable', attempt: 1, error: 'x' }, tookNothing])).toBe(false);
    expect(gotOut([{ phase: 'sent', attempt: 1 }])).toBe(true);
    expect(gotOut([took])).toBe(true);
    expect(gotOut([{ ...(tookNothing as object), unconfirmed: [{ url: 'wss://a', reason: 'timed out' }] } as unknown as DistressPhase])).toBe(true);
    expect(gotOut([{ phase: 'agent-holding', attempt: 1, response: {} } as unknown as DistressPhase])).toBe(true);
  });
});
