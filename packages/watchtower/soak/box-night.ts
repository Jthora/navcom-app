/**
 * The box holding a watch through a long night, against a relay that misbehaves (the field bench,
 * 2026-12). By hand, never in a run: hours, not seconds.
 *
 *   npm run soak -- --out <dir> [--hours 10] [--until 2026-12-17T11:00:00Z] [--chaos "drop=0.05,…"]
 *
 * What runs, all on this machine and nothing on the internet:
 *
 * - **The test relay**, with chaos [web `e2e/relay-server.ts`]: by default it loses 5% of messages,
 *   holds 5% for up to two minutes, sends 20% twice, shuffles what it forwards, serves everything it
 *   holds again every five minutes, and restarts every half hour, down for twenty seconds.
 * - **The daemon** [`src/daemon`], with short timings so the night has many turns in it: check-ins
 *   every five minutes, past their time two minutes after that. It is stopped and started again on a
 *   schedule, by `SIGTERM` and by `SIGKILL` in turn, with five hours left alone in the middle so its
 *   memory is read over a long stretch.
 * - **Two phones**, simulated as the app behaves: each signs on once, checks in by a person's tap
 *   (a check-in no relay took is held and tried again every thirty seconds, signed when it goes, with
 *   the time it was pressed inside), and restates its sign-on, marked restated with its last
 *   check-in, whenever the box's holding changes. **Wren** checks in steadily, on a true clock.
 *   **Raven**, on a clock four minutes fast, goes quiet for fifteen minutes every half hour, so the
 *   overdue ladder turns about twice an hour. (A clock that is slow is not here: the box does not
 *   hear it after a restart at all, which `test/slow-clock.test.ts` shows by itself.)
 *
 * What it reads, every minute, into `<dir>/summary.json`: each process's memory, every daemon run and
 * how it ended, every overdue the box wrote to its accountability log against the silences that
 * should cause one, and any written twice for one silence; and whether each phone was back on the
 * box's board after each restart. The board itself is never read: it is memory only, by design, and
 * the daemon's own `[board]` lines are what it says about it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import type { Event } from "nostr-tools/core";
import type { SimplePool } from "nostr-tools/pool";
import { buildSignal, watchtowerAt, type OnStationPayload, type SignalPayload, type SignalType } from "@navcom/core";
import { nodePool } from "../src/shared/nostr-node.js";
import { openResponse } from "../src/shared/crypto.js";
import { loadOrCreateKeypair } from "../src/shared/identity.js";

const here = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(here, "..");
const WEB = resolve(PACKAGE, "../../web");

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};

const OUT = resolve(arg("--out") ?? "soak-out");
const HOURS = Number(arg("--hours") ?? "10");
const UNTIL = arg("--until") ? Date.parse(arg("--until")!) : Infinity;
const CHAOS = arg("--chaos") ?? "drop=0.05,delay=120,delayShare=0.05,dup=0.2,reorder=2,replay=300,restart=1800:20,seed=11";
/** When the daemon is stopped and started again, in minutes from the start: three early, five hours alone, then every 45. */
const RESTARTS = (arg("--restarts") ?? "35,80,125,425,470,515,560")
  .split(",")
  .map((m) => Number(m) * 60_000);
const CADENCE = 300;
const GRACE = 120;

const started = Date.now();
const deadline = Math.min(started + HOURS * 3_600_000, UNTIL);
const nowS = () => Math.floor(Date.now() / 1000);
const iso = (ms: number) => new Date(ms).toISOString();

mkdirSync(OUT, { recursive: true, mode: 0o700 });
const EVENTS = join(OUT, "events.jsonl");
const say = (what: Record<string, unknown>) => {
  const line = JSON.stringify({ at: iso(Date.now()), ...what });
  appendFileSync(EVENTS, line + "\n");
  console.log(line);
};

async function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });
}

/** Resident memory of a process and all its children, in kB, from /proc. */
function rssOf(pid: number | undefined): number | null {
  if (!pid) return null;
  const tree = new Set([pid]);
  let grew = true;
  const all: { pid: number; ppid: number }[] = [];
  for (const name of safeList("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      all.push({ pid: Number(name), ppid });
    } catch {
      /* gone */
    }
  }
  while (grew) {
    grew = false;
    for (const p of all) if (tree.has(p.ppid) && !tree.has(p.pid)) (tree.add(p.pid), (grew = true));
  }
  let kb = 0;
  for (const p of tree) {
    try {
      const m = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, "utf8"));
      if (m) kb += Number(m[1]);
    } catch {
      /* gone */
    }
  }
  return kb || null;
}
function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/* ---------------------------------------------------------------- the relay and the daemon */

const port = await freePort();
const RELAY_URL = `ws://127.0.0.1:${port}`;
const relayLog = createWriteStream(join(OUT, "relay.log"), { flags: "a" });
const relay = spawn(process.execPath, ["--import", "tsx", "e2e/chaos-relay.ts", "--port", String(port), "--realistic", "--chaos", CHAOS], {
  cwd: WEB,
  stdio: ["ignore", "pipe", "pipe"],
});
relay.stdout.pipe(relayLog);
relay.stderr.pipe(relayLog);
await new Promise((r) => setTimeout(r, 4000));

const keyPath = join(OUT, "watchtower.key");
const { pubkey: WATCH } = loadOrCreateKeypair(keyPath);
const LOG = join(OUT, "accountability.jsonl");

interface Phone {
  name: string;
  secret: Uint8Array;
  pubkey: string;
  /** This phone's clock against the true one, in seconds. */
  skew: number;
  pool: SimplePool;
  signedOnAt: number | null;
  /** Their last check-in that went, by when it was pressed, on this phone's clock. */
  lastCheckIn: number | null;
  held: { at: number } | null;
  knownSince: number | null;
  contacts: number[];
  silentFrom: number | null;
}

function phone(name: string, skew: number): Phone {
  const secret = generateSecretKey();
  return {
    name,
    secret,
    pubkey: getPublicKey(secret),
    skew,
    pool: nodePool({ enablePing: true }),
    signedOnAt: null,
    lastCheckIn: null,
    held: null,
    knownSince: null,
    contacts: [],
    silentFrom: null,
  };
}
const wren = phone("Wren", 0);
const raven = phone("Raven", 240);
const phones = [wren, raven];

const config = `# The soak's daemon: short timings so a night has many turns in it.
[identity]
privkey_path = "${keyPath}"

[relays]
urls = ["${RELAY_URL}"]

[watch]
routine_interval_default = ${CADENCE}
overdue_grace = ${GRACE}
hard_expiry = 43200
heartbeat_interval_seconds = 30
sweep_interval_seconds = 15
query_timeout_seconds = 8
max_event_age_seconds = 300

[authorization]
allowed_pubkeys = [${phones.map((p) => `"${p.pubkey}"`).join(", ")}]

[log]
path = "${LOG}"
retention_days = 90
drill_state_path = "${join(OUT, "drill.json")}"
handled_path = "${join(OUT, "handled-signals")}"
`;
const CONFIG = join(OUT, "watchtower.toml");
writeFileSync(CONFIG, config, { mode: 0o600 });

interface Run {
  n: number;
  pid: number | undefined;
  startedAt: number;
  endedAt: number | null;
  how: string | null;
  rss: { at: number; kb: number }[];
}
const runs: Run[] = [];
let daemon: ChildProcess | null = null;
let stopping = false;

function startDaemon(): void {
  const n = runs.length + 1;
  const out = createWriteStream(join(OUT, `daemon-${String(n).padStart(2, "0")}.log`), { flags: "a" });
  const child = spawn(process.execPath, ["--import", "tsx", "src/daemon/index.ts", CONFIG], {
    cwd: PACKAGE,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.pipe(out);
  child.stderr?.pipe(out);
  const run: Run = { n, pid: child.pid, startedAt: Date.now(), endedAt: null, how: null, rss: [] };
  runs.push(run);
  daemon = child;
  say({ daemon: "started", run: n, pid: child.pid });
  child.on("exit", (code, signal) => {
    run.endedAt = Date.now();
    run.how = run.how ?? `exited by itself: code ${code} signal ${signal}`;
    say({ daemon: "ended", run: n, code, signal, how: run.how });
    if (daemon === child) daemon = null;
    // A box that died by itself is started again, as systemd would, and counted.
    if (!stopping && run.how.startsWith("exited by itself")) setTimeout(startDaemon, 10_000);
  });
}

function restartDaemon(hard: boolean): void {
  const child = daemon;
  const run = runs.at(-1);
  if (!child || !run) return startDaemon();
  run.how = hard ? "killed (SIGKILL) by the soak" : "stopped (SIGTERM) by the soak";
  child.kill(hard ? "SIGKILL" : "SIGTERM");
  setTimeout(() => {
    if (!stopping) startDaemon();
  }, 10_000);
}

/* ---------------------------------------------------------------- the phones */

const address = watchtowerAt(WATCH);
const phoneNow = (p: Phone) => nowS() + p.skew;

async function send(p: Phone, type: SignalType, payload: SignalPayload, createdAt = phoneNow(p)): Promise<boolean> {
  const event = finalizeEvent(buildSignal(p.secret, address, type, payload, createdAt), p.secret) as Event;
  const results = await Promise.allSettled(p.pool.publish([RELAY_URL], event));
  const ok = results.some((r) => r.status === "fulfilled");
  const reason = results.map((r) => (r.status === "rejected" ? String(r.reason) : "ok")).join("; ");
  say({ phone: p.name, sent: type, id: event.id.slice(0, 8), created_at: createdAt, ok, ...(ok ? {} : { reason }) });
  return ok;
}

function signOnPayload(p: Phone, restated: boolean): OnStationPayload {
  const remaining = Math.max(0, Math.floor((deadline - Date.now()) / 1000) + 3600);
  return {
    callsign: p.name,
    area: "Gull Point",
    expected_duration: remaining,
    routine_interval: CADENCE,
    share_position: false,
    position: null,
    ...(restated ? { restated: true as const, ...(p.lastCheckIn ?? p.signedOnAt ? { checked_in_at: (p.lastCheckIn ?? p.signedOnAt)! } : {}) } : {}),
  } as OnStationPayload;
}

async function signOn(p: Phone): Promise<void> {
  const at = phoneNow(p);
  if (await send(p, "on-station", signOnPayload(p, false), at)) p.signedOnAt = at;
  else setTimeout(() => void signOn(p), 30_000);
}

/** A person's tap: sent now, or held and tried every thirty seconds, carrying the time it was pressed. */
async function checkIn(p: Phone): Promise<void> {
  const at = phoneNow(p);
  if (p.held) return; // one held at a time, as the app keeps one
  p.held = { at };
  await sendHeld(p);
}
async function sendHeld(p: Phone): Promise<void> {
  const held = p.held;
  if (!held) return;
  // Signed when it goes, carrying the press once that is earlier, as the app sends it [web `sendHeldCheckIn`].
  const late = phoneNow(p) > held.at;
  if (await send(p, "routine", { position: null, ...(late ? { checked_in_at: held.at } : {}) } as SignalPayload)) {
    p.lastCheckIn = held.at;
    p.held = null;
    say({ phone: p.name, checkedIn: held.at, wentAfter: phoneNow(p) - held.at });
  } else setTimeout(() => void sendHeld(p), 30_000);
}

/** The phone hears the watch state, and restates its sign-on when the holding changes [web `watch.svelte.ts`]. */
function listen(p: Phone): void {
  const open = () => {
    const sub = p.pool.subscribe(
      [RELAY_URL],
      { kinds: [10910, 20912], authors: [WATCH] },
      {
        onevent(e: Event) {
          if (e.kind === 10910) {
            let since: number | null = null;
            try {
              since = (JSON.parse(e.content) as { since?: number }).since ?? null;
            } catch {
              return;
            }
            if (since === null) return;
            const was = p.knownSince;
            if (was !== null && since <= was) return;
            p.knownSince = since;
            if (was !== null && p.signedOnAt !== null) {
              say({ phone: p.name, holdingChanged: { from: was, to: since } });
              void send(p, "on-station", signOnPayload(p, true));
            }
            return;
          }
          if (!e.tags.some((t) => t[0] === "p" && t[1] === p.pubkey)) return;
          try {
            const r = openResponse<{ type?: string }>(p.secret, WATCH, e.content);
            if (r.type === "contact") {
              p.contacts.push(Date.now());
              say({ phone: p.name, contactHeard: e.id.slice(0, 8), created_at: e.created_at });
            }
          } catch {
            /* not for this phone */
          }
        },
        onclose(reasons: { url: string; reason: string }[]) {
          if (stopping) return;
          say({ phone: p.name, subscriptionClosed: reasons });
          setTimeout(open, 5_000);
        },
      },
    );
    return sub;
  };
  open();
}

/* ---------------------------------------------------------------- the night */

say({ soak: "starting", out: OUT, relay: RELAY_URL, chaos: CHAOS, watch: WATCH, until: iso(deadline), phones: phones.map((p) => ({ name: p.name, pubkey: p.pubkey, skew: p.skew })) });
startDaemon();
await new Promise((r) => setTimeout(r, 15_000));
for (const p of phones) listen(p);
await new Promise((r) => setTimeout(r, 5_000));
for (const p of phones) await signOn(p);

const timers: ReturnType<typeof setTimeout>[] = [];
const jitter = (s: number) => (s + (Math.random() * 40 - 20)) * 1000;

// Wren: a steady person, checking in a little before each is due.
const wrenTap = () => {
  void checkIn(wren);
  timers.push(setTimeout(wrenTap, jitter(270)));
};
timers.push(setTimeout(wrenTap, jitter(270)));

// Raven: three check-ins, then fifteen minutes with nothing, then checking in again.
const silences: { from: number; to: number | null }[] = [];
let ravenTaps = 0;
const ravenTap = () => {
  if (ravenTaps > 0 && ravenTaps % 3 === 0 && raven.silentFrom === null) {
    raven.silentFrom = Date.now();
    silences.push({ from: Date.now(), to: null });
    say({ phone: "Raven", quiet: "from now, for 900 s" });
    timers.push(
      setTimeout(() => {
        raven.silentFrom = null;
        silences.at(-1)!.to = Date.now();
        say({ phone: "Raven", quiet: "over, checking in" });
        ravenTaps += 1;
        void checkIn(raven);
        timers.push(setTimeout(ravenTap, jitter(270)));
      }, 900_000),
    );
    return;
  }
  ravenTaps += 1;
  void checkIn(raven);
  timers.push(setTimeout(ravenTap, jitter(270)));
};
timers.push(setTimeout(ravenTap, jitter(270)));

// Stopped in turn by SIGTERM (a box shut down) and SIGKILL (a box that lost power).
RESTARTS.forEach((at, i) => {
  if (started + at < deadline) timers.push(setTimeout(() => restartDaemon(i % 2 === 1), at));
});

/* ---------------------------------------------------------------- reading it */

interface LogLine {
  at: number;
  action: string;
  outcome: string;
  subject: { pubkey: string } | null;
}
function readLog(): LogLine[] {
  if (!existsSync(LOG)) return [];
  return readFileSync(LOG, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        const v = JSON.parse(l) as { entry?: LogLine } & LogLine;
        return v.entry ?? v;
      } catch {
        return null;
      }
    })
    .filter((v): v is LogLine => !!v && typeof v.action === "string");
}

/** Seconds from a daemon run's start until its board first had this phone, by its own `[board] +` line; null if never. */
function backOnBoard(run: Run, p: Phone): number | null {
  const file = join(OUT, `daemon-${String(run.n).padStart(2, "0")}.log`);
  if (!existsSync(file)) return null;
  const short = p.pubkey.slice(0, 8);
  const line = readFileSync(file, "utf8")
    .split("\n")
    .find((l) => l.startsWith(`[board] + ${short}`));
  const at = line ? /last_contact=(\S+)/.exec(line)?.[1] : undefined;
  return at ? Math.round((Date.parse(at) - run.startedAt) / 1000) : null;
}

function summary(final: boolean) {
  const log = readLog();
  const overdue = (p: Phone) => log.filter((l) => l.action === "marked-overdue" && l.subject?.pubkey === p.pubkey).map((l) => l.at);
  const ravenMarks = overdue(raven);
  const wrenMarks = overdue(wren);
  const restartTimes = runs.slice(1).map((r) => r.startedAt / 1000);
  const perSilence = silences.map((s) => {
    const from = s.from / 1000;
    const to = (s.to ?? Date.now()) / 1000;
    // Raven's last check-in before the silence was about 270 s before it began; due 300 s after that.
    const marks = ravenMarks.filter((t) => t >= from && t <= to + 60);
    const contacts = raven.contacts.filter((t) => t / 1000 >= from && t / 1000 <= to + 60).length;
    const restartsInside = restartTimes.filter((t) => t >= from && t <= to).length;
    return { from: iso(s.from), to: s.to ? iso(s.to) : null, overdueMarks: marks.length, firstMarkAfter: marks[0] ? Math.round(marks[0] - from) : null, contacts, restartsInside };
  });
  const ravenOutside = ravenMarks.filter((t) => !silences.some((s) => t >= s.from / 1000 && t <= (s.to ?? Date.now()) / 1000 + 60));
  const back = runs.map((r) => ({
    run: r.n,
    startedAt: iso(r.startedAt),
    endedAt: r.endedAt ? iso(r.endedAt) : null,
    how: r.how,
    rssKbFirst: r.rss[0]?.kb ?? null,
    rssKbMax: r.rss.reduce((m, x) => Math.max(m, x.kb), 0) || null,
    rssKbLast: r.rss.at(-1)?.kb ?? null,
    minutes: Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 60_000),
    backOnBoardAfterSeconds: Object.fromEntries(phones.map((p) => [p.name, backOnBoard(r, p)])),
  }));
  const relayStats = (() => {
    try {
      const lines = readFileSync(join(OUT, "relay.log"), "utf8").split("\n").filter((l) => l.startsWith("{"));
      return JSON.parse(lines.at(-1) ?? "{}") as unknown;
    } catch {
      return null;
    }
  })();
  const s = {
    final,
    at: iso(Date.now()),
    hoursRun: +((Date.now() - started) / 3_600_000).toFixed(2),
    until: iso(deadline),
    chaos: CHAOS,
    relay: relayStats,
    relayRssKb: relayRss,
    daemonRuns: back,
    crashes: runs.filter((r) => r.how?.startsWith("exited by itself")).length,
    raven: { silences: perSilence, silencesWithNoMark: perSilence.filter((x) => x.to && x.overdueMarks === 0).length, silencesMarkedMoreThanOnce: perSilence.filter((x) => x.overdueMarks > 1).length, marksOutsideSilences: ravenOutside.map((t) => iso(t * 1000)) },
    wren: { overdueMarks: wrenMarks.map((t) => iso(t * 1000)), restartsBefore: wrenMarks.map((t) => Math.round(t - Math.max(0, ...restartTimes.filter((r) => r <= t)))) },
    logEntries: log.length,
  };
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(s, null, 2));
  return s;
}

let relayRss: { at: string; kb: number | null }[] = [];
const sample = setInterval(() => {
  const run = runs.at(-1);
  if (run && run.endedAt === null) {
    const kb = rssOf(run.pid);
    if (kb) run.rss.push({ at: Date.now(), kb });
  }
  const rk = rssOf(relay.pid);
  relayRss.push({ at: iso(Date.now()), kb: rk });
  if (relayRss.length > 2000) relayRss = relayRss.filter((_, i) => i % 2 === 0);
  appendFileSync(join(OUT, "memory.csv"), `${iso(Date.now())},${run?.n ?? ""},${run && run.endedAt === null ? (run.rss.at(-1)?.kb ?? "") : ""},${rk ?? ""}\n`);
  summary(false);
}, 60_000);

const end = async (why: string) => {
  if (stopping) return;
  stopping = true;
  say({ soak: "ending", why });
  clearInterval(sample);
  for (const t of timers) clearTimeout(t);
  const run = runs.at(-1);
  if (run && run.endedAt === null) run.how = "stopped (SIGTERM) at the end";
  daemon?.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 5_000));
  for (const p of phones) {
    // Home: each phone stands down, so the board is empty when the box goes.
    await send(p, "stood-down", {} as SignalPayload).catch(() => false);
    p.pool.destroy();
  }
  relay.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 2_000));
  const s = summary(true);
  say({ soak: "ended", hoursRun: s.hoursRun, crashes: s.crashes, ravenSilences: s.raven.silences.length, silencesMarkedMoreThanOnce: s.raven.silencesMarkedMoreThanOnce, wrenMarks: s.wren.overdueMarks.length });
  process.exit(0);
};
timers.push(setTimeout(() => void end("deadline"), deadline - Date.now()));
process.on("SIGINT", () => void end("SIGINT"));
process.on("SIGTERM", () => void end("SIGTERM"));
