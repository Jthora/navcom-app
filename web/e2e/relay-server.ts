import { WebSocketServer, type WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';

/**
 * A real relay, on this machine.
 *
 * `verification.md` lists this under what nothing covers: *"peer presence has never crossed a
 * real relay, and one browser context cannot test two operators meaningfully."* Every
 * two-device test in this suite runs against `ReplayingSocket` — a stub that hands back canned
 * events and never speaks the protocol.
 *
 * ## Why not a public relay
 *
 * `device.ts` already answered that, and it is right: *"that is somebody else's volunteer-run
 * server, it makes results depend on their uptime, and a test that can fail because a stranger
 * rebooted a box is not a test."* Nothing here touches the internet.
 *
 * ## What this does and does not prove
 *
 * It proves the **client's** side is real: an actual WebSocket, `SimplePool` opening and
 * closing subscriptions, `["REQ", …]` with filters the client composed, `["EVENT", …]` frames
 * it signed and serialised, `EOSE`, and events arriving at a second browser context that
 * subscribed independently. All of that is faked by the stub today.
 *
 * It does **not** prove that any particular public relay behaves — their filter handling,
 * rate limits and retention differ, and this deliberately implements NIP-01 plainly. So it
 * closes *"the client has never spoken to a relay"* and leaves *"this works against
 * relay.damus.io"* open, which still needs two phones and a person.
 *
 * ## What it keeps
 *
 * **No ephemeral event** (kinds 20000-29999): each reaches whoever is subscribed when it
 * arrives, and nobody after. That is what most relays do and the case the app has to survive —
 * strfry keeps them for five minutes, others not at all. It used to keep them for the whole run
 * and hand an hour-old acknowledgement to any later subscription, so a test could pass because
 * an answer was published before anybody was listening [audit: relay paths, F25]. A test that
 * publishes one waits on `subscribers` first.
 *
 * Everything else is kept in every version, and `limit` is ignored: a real relay keeps only the
 * newest replaceable event and honours the limit, so a client depending on either is not tested
 * here.
 */

interface Filter {
  ids?: string[];
  authors?: string[];
  kinds?: number[];
  since?: number;
  until?: number;
  limit?: number;
  [tag: string]: unknown;
}

interface Event {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

/** NIP-01 filter matching, plainly. Deliberately not clever. */
function matches(filter: Filter, event: Event): boolean {
  /*
   * A filter that is not a plain object matches nothing, loudly.
   *
   * This is the guard that would have saved weeks. `board.svelte.ts` passed an array of two
   * filters to `subscribeMany`, which takes one, so the REQ went out as
   * `["REQ", id, [f1, f2]]` -- a *filter that is an array*. Every check below reads a named
   * property, an array has none of them, and the loop over `#`-prefixed keys sees "0" and
   * "1". So it fell through every test and returned true: it matched everything, and the
   * board's filter could be corrupted with no observable effect.
   *
   * A test relay that quietly matches everything for a malformed request is worse than one
   * that refuses, because it turns a client bug into a passing test. Matching nothing makes
   * the test fail, which is the point.
   */
  if (typeof filter !== 'object' || filter === null || Array.isArray(filter)) {
    console.error('[relay] malformed filter, matching nothing: ' + JSON.stringify(filter));
    return false;
  }
  if (filter.ids && !filter.ids.includes(event.id)) return false;
  if (filter.authors && !filter.authors.includes(event.pubkey)) return false;
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
  if (typeof filter.since === 'number' && event.created_at < filter.since) return false;
  if (typeof filter.until === 'number' && event.created_at > filter.until) return false;

  for (const [key, want] of Object.entries(filter)) {
    if (!key.startsWith('#') || !Array.isArray(want)) continue;
    const letter = key.slice(1);
    const has = event.tags.filter((t) => t[0] === letter).map((t) => t[1]);
    if (!want.some((w) => has.includes(w as string))) return false;
  }
  return true;
}

export interface LocalRelay {
  url: string;
  /** Everything it accepted, in arrival order — ephemeral events too, though none is kept for a later subscription. */
  received: Event[];
  /** How many open subscriptions this event would reach: wait on it before publishing an ephemeral one. */
  subscribers(event: Event): number;
  /** What the chaos did so far, counted, for a run to say how hard it was pushed [`Chaos`]. */
  chaos: ChaosCount;
  /**
   * Moves this relay's clock to so many seconds from the true one, as a spec moves its pages' clocks:
   * strfry's time rules then read stamps as the pages make them [`RelayOptions.strfry`].
   */
  setClock(seconds: number): void;
  close(): Promise<void>;
}

/**
 * A relay that misbehaves the way the ones out there do, on purpose (the field bench, 2026-12).
 *
 * Everything else here is a relay that does exactly what NIP-01 says, at once and once. Public relays
 * lose messages, are slow, send one twice, hand them over in another order than they were sent, serve
 * old ones again, restart, and keep a clock of their own. Each of those is a way the watch could show
 * somebody something untrue, and none can happen on a relay that behaves. Each is a setting, off unless
 * set, and all of them can be set from the environment, so any spec that starts a relay runs through it
 * unchanged: `NAVCOM_RELAY_CHAOS="drop=0.2,seed=7" npm run test:journeys` [`chaosFromEnv`].
 *
 * What each keeps true, because a real relay keeps it: one connection's frames stay in the order the
 * relay sent them, so a subscription's stored events still come before its `EOSE`. What can move is
 * everything a relay does not promise: whether a publish is taken, when it is, and in which order live
 * events from different publishers reach a subscriber.
 */
export interface Chaos {
  /** Share of messages lost, 0 to 1: a publish taken without a word (no `OK`, nothing kept), and a live event that never reaches a subscriber. */
  drop?: number;
  /** Longest a message is held, in ms: a publish waits up to this before the relay takes it, and each live event waits again on its way to each subscriber. */
  delayMs?: number;
  /** Share of messages held, 0 to 1, where `delayMs` is set. All of them, unless said. */
  delayShare?: number;
  /** Share of live events sent to a subscriber twice. */
  duplicate?: number;
  /** Live events to one connection are held and let go, shuffled, every this many ms; a subscription's stored events come shuffled before its `EOSE`. */
  reorderMs?: number;
  /** Every this many ms, everything this relay holds (stored, and ephemeral still within its five minutes) is sent again to each subscription it matches, as live. */
  replayEveryMs?: number;
  /** Every this many ms the relay goes down: every connection cut, nothing answers for `downMs`, then it is back at the same address with what it stored. */
  restartEveryMs?: number;
  /** How long a restart keeps it down, in ms. 5 s unless said. */
  downMs?: number;
  /** This relay's clock against the true one, in seconds (+ ahead, − behind). strfry's time rules are applied by it [`RelayOptions.strfry`]. */
  skewSeconds?: number;
  /** Where the chaos's dice start, so a run can be repeated. */
  seed?: number;
}

export interface ChaosCount {
  dropped: number;
  delayed: number;
  duplicated: number;
  reordered: number;
  replayed: number;
  restarts: number;
  /** Publishes refused by strfry's time rules, by this relay's clock. */
  refusedForTime: number;
}

/**
 * The chaos named in `NAVCOM_RELAY_CHAOS`, or none: comma-separated, times in seconds.
 *
 * `drop=0.2` · `delay=120` · `delayShare=0.1` · `dup=0.3` · `reorder=3` · `replay=20` ·
 * `restart=60:5` (every 60 s, down 5 s) · `skew=300` or `skew=-300` · `seed=7` · `strfry` (the time
 * rules alone, on the true clock).
 */
export function chaosFromEnv(text: string | undefined = process.env['NAVCOM_RELAY_CHAOS']): { chaos?: Chaos; strfry?: boolean } {
  if (!text || !text.trim()) return {};
  const chaos: Chaos = {};
  let strfry = false;
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [name, raw = ''] = part.split('=');
    const n = Number(raw);
    const need = (ok: boolean) => {
      if (!ok) throw new Error(`NAVCOM_RELAY_CHAOS: cannot read ${JSON.stringify(part)}`);
    };
    switch (name) {
      case 'drop': need(n >= 0 && n <= 1); chaos.drop = n; break;
      case 'delay': need(n >= 0); chaos.delayMs = n * 1000; break;
      case 'delayShare': need(n >= 0 && n <= 1); chaos.delayShare = n; break;
      case 'dup': need(n >= 0 && n <= 1); chaos.duplicate = n; break;
      case 'reorder': need(n > 0); chaos.reorderMs = n * 1000; break;
      case 'replay': need(n > 0); chaos.replayEveryMs = n * 1000; break;
      case 'restart': {
        const [every, down = '5'] = raw.split(':');
        need(Number(every) > 0 && Number(down) >= 0);
        chaos.restartEveryMs = Number(every) * 1000;
        chaos.downMs = Number(down) * 1000;
        break;
      }
      case 'skew': need(Number.isFinite(n) && raw !== ''); chaos.skewSeconds = n; break;
      case 'seed': need(Number.isInteger(n)); chaos.seed = n; break;
      case 'strfry': strfry = true; break;
      default: need(false);
    }
  }
  return { chaos, ...(strfry ? { strfry } : {}) };
}

/** A small seeded generator (mulberry32), so the same seed loses the same messages. */
function dice(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * strfry's defaults (`strfry.conf`, `events`), which `relay.damus.io` and `nos.lol` answer by: an
 * ephemeral event stamped more than 60 s before the relay's clock is refused, and so is any event
 * stamped more than 900 s after it. Ephemeral events it keeps are kept 300 s by their own stamp.
 */
const STRFRY = { ephemeralOlderThan: 60, newerThan: 900, ephemeralLifetime: 300 } as const;

/** NIP-01's ephemeral range: forwarded to whoever is listening, kept for nobody. */
const ephemeral = (kind: number) => kind >= 20000 && kind < 30000;

export interface RelayOptions {
  /**
   * Answer every publish with `OK … false` and this reason.
   *
   * Real relays refuse events constantly — rate limits, size caps, kind policy — and a publisher
   * that only ever meets an accepting relay has never been told no. On a relay with an allowlist
   * of kinds, being told no is the *expected* answer for anything not on it, so it has to be a
   * path the caller handles rather than one it discovers in a build log.
   */
  refuse?: string;
  /**
   * Keep only the newest version of a replaceable or addressable event, and honour `limit`, newest
   * first — as real relays do. Off by default, because the specs written against this relay rely
   * on every version being kept; the journeys turn it on, since a client that depends on an old
   * version surviving, or on more than it asked for, works here and nowhere else.
   *
   * Realistic also keeps ephemeral events for five minutes and hands them to a later subscription,
   * as strfry — `relay.damus.io` among them — does. The live check found it: a watch phone that
   * reloaded was handed the questions and the `Distress` it had already answered, as new
   * [live check, 2026-10-28].
   */
  realistic?: boolean;
  /**
   * strfry's time rules [`STRFRY`]: an ephemeral publish stamped over a minute before this relay's
   * clock is refused, as is any stamped over fifteen minutes after it. On with a skewed clock, or alone.
   */
  strfry?: boolean;
  /** Misbehave on purpose [`Chaos`]. Unset, whatever `NAVCOM_RELAY_CHAOS` says; set, only this. */
  chaos?: Chaos;
  /** Listen on this port rather than any free one: a relay run by itself, that others are told the address of. */
  port?: number;
}

/** NIP-01: kinds 0, 3 and 10000–19999 are replaced per author; 30000–39999 per author and `d`. */
const replaceable = (kind: number) => kind === 0 || kind === 3 || (kind >= 10000 && kind < 20000);
const addressable = (kind: number) => kind >= 30000 && kind < 40000;
const slot = (e: Event) =>
  replaceable(e.kind) ? `${e.kind}:${e.pubkey}` : addressable(e.kind) ? `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : null;

export async function startRelay(options: RelayOptions = {}): Promise<LocalRelay> {
  // Unset, the environment's chaos; set, only what the caller gave (so a spec that needs a relay to behave can say so).
  const fromEnv = options.chaos === undefined && options.strfry === undefined ? chaosFromEnv() : {};
  const chaos: Chaos = options.chaos ?? fromEnv.chaos ?? {};
  const strfry = options.strfry ?? fromEnv.strfry ?? chaos.skewSeconds !== undefined;
  const roll = dice(chaos.seed ?? 1);
  const chance = (p: number | undefined) => p !== undefined && p > 0 && roll() < p;
  const count: ChaosCount = { dropped: 0, delayed: 0, duplicated: 0, reordered: 0, replayed: 0, restarts: 0, refusedForTime: 0 };
  /** This relay's clock, in unix seconds: the true one, unless it is skewed or moved [`setClock`]. */
  let skew = chaos.skewSeconds ?? 0;
  const relayNow = () => Date.now() / 1000 + skew;
  const anyChaos = Object.keys(chaos).some((k) => k !== 'seed');
  if (anyChaos || strfry) console.log(`[relay] chaos ${JSON.stringify(chaos)}${strfry ? ' with strfry time rules' : ''}`);

  const stored: Event[] = [];
  const received: Event[] = [];
  /** Ephemeral events, kept five minutes when realistic, each with when it arrived. */
  const recent: { event: Event; at: number }[] = [];
  const KEEP_EPHEMERAL_MS = 5 * 60_000;
  /** Whether a kept ephemeral event is still kept: by when it arrived, or under strfry's rules, by its own stamp. */
  const stillKept = (r: { event: Event; at: number }, now: number) =>
    strfry ? r.event.created_at >= relayNow() - STRFRY.ephemeralLifetime : now - r.at < KEEP_EPHEMERAL_MS;
  /** Open subscriptions, so a later event reaches a subscriber that asked before it existed. */
  const subs = new Map<WebSocket, Map<string, Filter[]>>();
  /** Timers the chaos set, so closing the relay stops every one. */
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };
  const held = () => chaos.delayMs !== undefined && chaos.delayMs > 0 && (chaos.delayShare === undefined || roll() < chaos.delayShare);
  /** Live events waiting to go to one connection, in a batch the reorder lets go shuffled. */
  const batches = new Map<WebSocket, string[]>();

  const shuffle = <T,>(items: T[]): T[] => {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1));
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
    return items;
  };
  const sendNow = (socket: WebSocket, frame: string) => {
    if (socket.readyState === socket.OPEN) socket.send(frame);
  };
  /** A live event on its way to one subscriber: where the chaos may lose it, hold it, send it twice, or shuffle it. */
  const sendLive = (socket: WebSocket, frame: string) => {
    if (chance(chaos.drop)) {
      count.dropped += 1;
      return;
    }
    const copies = chance(chaos.duplicate) ? 2 : 1;
    if (copies === 2) count.duplicated += 1;
    for (let c = 0; c < copies; c++) {
      const go = () => {
        if (!chaos.reorderMs) return sendNow(socket, frame);
        const batch = batches.get(socket);
        if (batch) return void batch.push(frame);
        batches.set(socket, [frame]);
        later(chaos.reorderMs, () => {
          const out = batches.get(socket) ?? [];
          batches.delete(socket);
          if (out.length > 1) count.reordered += out.length;
          for (const f of shuffle(out)) sendNow(socket, f);
        });
      };
      const wait = held() ? roll() * chaos.delayMs! : 0;
      if (wait > 0) count.delayed += 1;
      if (wait > 0 || c > 0) later(wait + c * 50 + roll() * 200 * c, go);
      else go();
    }
  };

  /** A publish, once the chaos let it through to the relay. */
  const take = (socket: WebSocket, event: Event) => {
    if (options.refuse !== undefined) {
      // Refused, and told why — which is the half a caller needs and the half a relay is
      // under no obligation to supply. Tested because the reason is what tells a person
      // whether to change the payload or the permissions.
      sendNow(socket, JSON.stringify(['OK', event.id, false, options.refuse]));
      return;
    }
    if (strfry) {
      // As strfry says them, so a client reading the reason reads what damus would send.
      const clock = relayNow();
      const why =
        ephemeral(event.kind) && event.created_at < clock - STRFRY.ephemeralOlderThan
          ? 'invalid: ephemeral event expired'
          : event.created_at > clock + STRFRY.newerThan
            ? // strfry's word for a stamp too far ahead is "too late"; "too early" is a stored event too old.
              'invalid: created_at too late'
            : null;
      if (why) {
        count.refusedForTime += 1;
        sendNow(socket, JSON.stringify(['OK', event.id, false, why]));
        return;
      }
    }

    received.push(event);
    const key = options.realistic ? slot(event) : null;
    if (key !== null) {
      const at = stored.findIndex((e) => slot(e) === key);
      const kept = at === -1 ? null : stored[at]!;
      if (kept && (kept.created_at > event.created_at || (kept.created_at === event.created_at && kept.id < event.id))) {
        // An older version: accepted and dropped, as a relay holding a newer one does.
        sendNow(socket, JSON.stringify(['OK', event.id, true, 'duplicate: have a newer version']));
        return;
      }
      if (at !== -1) stored.splice(at, 1);
      stored.push(event);
    } else if (!ephemeral(event.kind)) stored.push(event);
    else if (options.realistic) recent.push({ event, at: Date.now() });
    // Acknowledged, because a client that awaits its own publish hangs without this —
    // the same omission the stubbed socket was fixed for.
    sendNow(socket, JSON.stringify(['OK', event.id, true, '']));

    for (const [peer, theirs] of subs) {
      if (peer.readyState !== peer.OPEN) continue;
      for (const [id, filters] of theirs) {
        if (filters.some((f) => matches(f, event))) sendLive(peer, JSON.stringify(['EVENT', id, event]));
      }
    }
  };

  /** What a subscription is answered with: its stored events, then `EOSE`, as one block on one connection. */
  const answer = (socket: WebSocket, id: string, filters: Filter[]) => {
    const frames: string[] = [];
    if (!options.realistic) {
      for (const event of stored) {
        if (filters.some((f) => matches(f, event))) frames.push(JSON.stringify(['EVENT', id, event]));
      }
    } else {
      const sent = new Set<string>();
      const now = Date.now();
      const replayable = [...stored, ...recent.filter((r) => stillKept(r, now)).map((r) => r.event)];
      for (const filter of filters) {
        let found = replayable.filter((event) => matches(filter, event));
        if (typeof filter.limit === 'number') found = [...found].sort((x, y) => y.created_at - x.created_at).slice(0, filter.limit);
        for (const event of found) {
          if (sent.has(event.id)) continue;
          sent.add(event.id);
          frames.push(JSON.stringify(['EVENT', id, event]));
        }
      }
    }
    if (chaos.reorderMs && frames.length > 1) {
      count.reordered += frames.length;
      shuffle(frames);
    }
    frames.push(JSON.stringify(['EOSE', id]));
    const go = () => {
      for (const f of frames) sendNow(socket, f);
    };
    const wait = held() ? roll() * chaos.delayMs! : 0;
    if (wait > 0) {
      count.delayed += 1;
      later(wait, go);
    } else go();
  };

  const attach = (server: WebSocketServer) =>
    server.on('connection', (socket) => {
      subs.set(socket, new Map());

      socket.on('message', (raw) => {
        let msg: unknown[];
        try {
          msg = JSON.parse(String(raw)) as unknown[];
        } catch {
          return;
        }

        if (msg[0] === 'EVENT') {
          const event = msg[1] as Event;
          if (chance(chaos.drop)) {
            // Lost on the way in: no OK, nothing kept, nobody told.
            count.dropped += 1;
            return;
          }
          const wait = held() ? roll() * chaos.delayMs! : 0;
          if (wait > 0) {
            count.delayed += 1;
            later(wait, () => take(socket, event));
          } else take(socket, event);
          return;
        }

        if (msg[0] === 'REQ') {
          const id = msg[1] as string;
          const filters = msg.slice(2) as Filter[];
          subs.get(socket)?.set(id, filters);
          answer(socket, id, filters);
          return;
        }

        if (msg[0] === 'CLOSE') subs.get(socket)?.delete(msg[1] as string);
      });

      socket.on('close', () => {
        subs.delete(socket);
        batches.delete(socket);
      });
    });

  let wss = new WebSocketServer({ port: options.port ?? 0, host: '127.0.0.1' });
  attach(wss);
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const { port } = wss.address() as AddressInfo;
  let closed = false;

  if (chaos.replayEveryMs) {
    // Everything it holds, again, to every subscription it matches: a relay resyncing, or somebody
    // replaying what they captured. A watch must read none of it as new.
    const every = setInterval(() => {
      const now = Date.now();
      const kept = [...stored, ...recent.filter((r) => stillKept(r, now)).map((r) => r.event)];
      for (const [peer, theirs] of subs) {
        if (peer.readyState !== peer.OPEN) continue;
        for (const [id, filters] of theirs) {
          const again = kept.filter((e) => filters.some((f) => matches(f, e))).slice(-200);
          count.replayed += again.length;
          for (const event of again) sendLive(peer, JSON.stringify(['EVENT', id, event]));
        }
      }
    }, chaos.replayEveryMs);
    timers.add(every as unknown as ReturnType<typeof setTimeout>);
  }

  if (chaos.restartEveryMs) {
    // Down without a word, then back at the same address with what it stored, as a relay restarting does.
    const every = setInterval(() => {
      if (closed) return;
      count.restarts += 1;
      console.log(`[relay] restarting ${port} (down ${chaos.downMs ?? 5000} ms)`);
      for (const socket of subs.keys()) socket.terminate();
      subs.clear();
      batches.clear();
      const old = wss;
      old.close();
      later(chaos.downMs ?? 5000, () => {
        if (closed) return;
        wss = new WebSocketServer({ port, host: '127.0.0.1' });
        wss.on('error', (e) => console.error(`[relay] could not come back on ${port}: ${String(e)}`));
        attach(wss);
      });
    }, chaos.restartEveryMs);
    timers.add(every as unknown as ReturnType<typeof setTimeout>);
  }

  return {
    url: `ws://127.0.0.1:${port}`,
    received,
    chaos: count,
    setClock: (seconds) => {
      skew = seconds;
    },
    subscribers: (event) => {
      let reached = 0;
      for (const [peer, theirs] of subs) {
        if (peer.readyState !== peer.OPEN) continue;
        for (const filters of theirs.values()) if (filters.some((f) => matches(f, event))) reached += 1;
      }
      return reached;
    },
    close: () =>
      new Promise<void>((resolve) => {
        closed = true;
        for (const t of timers) {
          clearTimeout(t);
          clearInterval(t as unknown as ReturnType<typeof setInterval>);
        }
        timers.clear();
        for (const socket of subs.keys()) socket.terminate();
        wss.close(() => resolve());
      })
  };
}
