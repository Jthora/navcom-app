/**
 * A phone whose clock is a little behind the box's, just after the box starts (the field bench, 2026-12).
 *
 * The daemon subscribes with `since` set to the moment it started [watchtower.ts `startListening`], and
 * a relay applies `since` to live events as well as stored ones. So a signal stamped before that
 * moment never reaches it, from a phone whose clock is any amount behind, until the box has run that
 * long. The daemon's own window says otherwise: it acts on anything stamped within
 * `max_event_age_seconds` (300) either way, and its config says a narrower window "ignores phones that
 * believe they are heard".
 *
 * It matters most at the one moment the box needs to hear everybody: straight after it restarts, when
 * each phone restates its sign-on within a second or two of seeing the new holding. A phone two
 * seconds slow restates into the filter, is never heard, and does not restate again; its check-ins
 * after that are for a board entry the box does not have. The soak found it [soak/box-night.ts].
 *
 * The box now listens from its window before it started, so it hears what its window says it hears.
 * What a relay hands it again from that stretch is acted on once: a box keeps the ids of the signals it
 * has acted on, on disk beside its log, for as long as its listener remembers them [`daemon/handled.ts`],
 * so a box that restarts does not act again on what it acted on before. Without that, a restarted box
 * read a fast phone's sign-on from before the restart as a fresh one (the field bench's soak) and moved
 * that person's next check-in later.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import type { Event } from "nostr-tools/core";
import { WatchtowerDaemon } from "../src/daemon/watchtower.js";
import type { DaemonConfig } from "../src/daemon/config.js";
import { sealSignal } from "../src/shared/crypto.js";
import { KIND_SIGNAL, KIND_RESPONSE } from "../src/shared/kinds.js";
import { startRelay, eventually, type LocalRelay } from "./helpers/local-relay.js";

const nowS = () => Math.floor(Date.now() / 1000);

function config(urls: string[], handledPath?: string): DaemonConfig {
  return {
    identity: { privkeyPath: "/dev/null" },
    relays: { urls },
    watch: {
      routineIntervalDefault: 3600,
      overdueGrace: 1800,
      hardExpiry: 14400,
      heartbeatIntervalSeconds: 3600,
      sweepIntervalSeconds: 3600,
      queryTimeoutSeconds: 8,
      maxEventAgeSeconds: 300,
    },
    authorization: { allowedPubkeys: [], open: true },
    log: {
      path: "/dev/null", retentionDays: 90, drillStatePath: "/dev/null/nope", escalationLogPath: null,
      ...(handledPath ? { handledPath } : {}),
    },
  };
}

/** A sign-on the phone restated by itself when the box's holding changed, stamped by the phone's clock. */
function restate(operator: Uint8Array, watchtower: string, at: number, extra: Record<string, unknown> = { restated: true, checked_in_at: at - 600 }): Event {
  const payload = {
    callsign: "Wren",
    area: "Gull Point",
    expected_duration: 3600,
    routine_interval: 1800,
    share_position: false,
    position: null,
    ...extra,
  };
  return finalizeEvent(
    { kind: KIND_SIGNAL, tags: [["p", watchtower], ["t", "on-station"]], content: sealSignal(operator, [watchtower], payload), created_at: at },
    operator,
  );
}

const answers = (published: Event[], id: string) =>
  published.filter((e) => e.kind === KIND_RESPONSE && e.tags.some((t) => t[0] === "e" && t[1] === id)).length;
const answered = (published: Event[], id: string) => answers(published, id) > 0;

const daemons: WatchtowerDaemon[] = [];
const relays: LocalRelay[] = [];
afterEach(async () => {
  await Promise.all(daemons.splice(0).map((d) => d.stop()));
  await Promise.all(relays.splice(0).map((r) => r.close()));
  vi.restoreAllMocks();
});

async function justStarted(over: { relay?: LocalRelay; secretKey?: Uint8Array; handledPath?: string } = {}) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const relay = over.relay ?? (await startRelay());
  if (!over.relay) relays.push(relay);
  const secretKey = over.secretKey ?? generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const daemon = new WatchtowerDaemon({ config: config([relay.url], over.handledPath), secretKey, pubkey });
  daemons.push(daemon);
  const subs = relay.openSubs();
  await daemon.start();
  await eventually(() => expect(relay.openSubs()).toBe(subs + 1));
  return { relay, pubkey, secretKey, daemon };
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function handledFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "navcom-handled-"));
  dirs.push(dir);
  return join(dir, "handled-signals");
}

/** The box stopped and started again on the same relay, with the same key and the same files. */
async function restarted(first: Awaited<ReturnType<typeof justStarted>>, handledPath?: string) {
  await first.daemon.stop();
  daemons.splice(daemons.indexOf(first.daemon), 1);
  await eventually(() => expect(first.relay.openSubs()).toBe(0));
  return justStarted({ relay: first.relay, secretKey: first.secretKey, ...(handledPath ? { handledPath } : {}) });
}

describe("a restate from a phone, a moment after the box started", () => {
  it("is heard from a phone on time (the control)", async () => {
    const { relay, pubkey } = await justStarted();
    const event = restate(generateSecretKey(), pubkey, nowS());
    relay.deliver(event);
    await eventually(() => expect(answered(relay.published, event.id)).toBe(true));
  }, 20_000);

  it("is heard from a phone whose clock is five seconds behind, well inside the box's 300 s window", async () => {
    const { relay, pubkey } = await justStarted();
    const event = restate(generateSecretKey(), pubkey, nowS() - 5);
    relay.deliver(event);
    await eventually(() => expect(answered(relay.published, event.id), "the box never heard it").toBe(true), 5_000);
  }, 20_000);

  it("is heard from a phone four minutes behind, still inside the box's window", async () => {
    const { relay, pubkey } = await justStarted();
    const event = restate(generateSecretKey(), pubkey, nowS() - 240);
    relay.deliver(event);
    await eventually(() => expect(answered(relay.published, event.id), "the box never heard it").toBe(true), 5_000);
  }, 20_000);
});

describe("what a relay hands a restarted box again", () => {
  it("is acted on once: a signal the box answered before it restarted is not answered again", async () => {
    const path = handledFile();
    const first = await justStarted({ handledPath: path });
    const event = restate(generateSecretKey(), first.pubkey, nowS());
    first.relay.deliver(event);
    await eventually(() => expect(answers(first.relay.published, event.id)).toBe(1));
    const second = await restarted(first, path);
    // The relay hands it over again: it kept it, or it was in flight across the restart.
    second.relay.deliver(event);
    const another = restate(generateSecretKey(), second.pubkey, nowS());
    second.relay.deliver(another);
    await eventually(() => expect(answered(second.relay.published, another.id)).toBe(true));
    expect(answers(second.relay.published, event.id), "answered again after the restart").toBe(1);
  }, 30_000);

  it("never takes a fast phone's sign-on from before the restart for a fresh one (the field bench, 2026-12)", async () => {
    // The soak: a phone four minutes fast signed on; the box restarted; the relay handed the restarted box
    // that sign-on again, stamped (by the phone's clock) after the box's start, so nothing told it apart
    // from a new one. It was answered and logged again, and put her on the board as freshly signed on,
    // with the whole of the time she gave ahead of her, until her restate came.
    const path = handledFile();
    const first = await justStarted({ handledPath: path });
    const raven = generateSecretKey();
    const ravenPub = getPublicKey(raven);
    const signedOn = restate(raven, first.pubkey, nowS() + 240, {});
    first.relay.deliver(signedOn);
    await eventually(() => expect(answered(first.relay.published, signedOn.id)).toBe(true));
    const second = await restarted(first, path);
    second.relay.deliver(signedOn);
    // Something after it, from somebody else, so the box has read both before anything is checked.
    const after = restate(generateSecretKey(), second.pubkey, nowS());
    second.relay.deliver(after);
    await eventually(() => expect(answered(second.relay.published, after.id)).toBe(true));
    expect(answers(second.relay.published, signedOn.id), "answered again after the restart").toBe(1);
    expect(second.daemon.board.get(ravenPub), "on the board from a sign-on made before the restart").toBeUndefined();
    // Her phone restates once it sees the new holding, and that puts her on the board.
    const again = restate(raven, second.pubkey, nowS() + 241, { restated: true, checked_in_at: signedOn.created_at });
    second.relay.deliver(again);
    await eventually(() => expect(second.daemon.board.get(ravenPub)?.status).toBe("active"));
  }, 30_000);
});
