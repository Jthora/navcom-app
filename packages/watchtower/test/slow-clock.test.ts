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
 * Marked as failing until the box hears what its own window says it hears; the control beside it
 * shows the harness hears a phone on time.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import type { Event } from "nostr-tools/core";
import { WatchtowerDaemon } from "../src/daemon/watchtower.js";
import type { DaemonConfig } from "../src/daemon/config.js";
import { sealSignal } from "../src/shared/crypto.js";
import { KIND_SIGNAL, KIND_RESPONSE } from "../src/shared/kinds.js";
import { startRelay, eventually, type LocalRelay } from "./helpers/local-relay.js";

const nowS = () => Math.floor(Date.now() / 1000);

function config(urls: string[]): DaemonConfig {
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
    log: { path: "/dev/null", retentionDays: 90, drillStatePath: "/dev/null/nope", escalationLogPath: null },
  };
}

/** A sign-on the phone restated by itself when the box's holding changed, stamped by the phone's clock. */
function restate(operator: Uint8Array, watchtower: string, at: number): Event {
  const payload = {
    callsign: "Wren",
    area: "Gull Point",
    expected_duration: 3600,
    routine_interval: 1800,
    share_position: false,
    position: null,
    restated: true,
    checked_in_at: at - 600,
  };
  return finalizeEvent(
    { kind: KIND_SIGNAL, tags: [["p", watchtower], ["t", "on-station"]], content: sealSignal(operator, [watchtower], payload), created_at: at },
    operator,
  );
}

const answered = (published: Event[], id: string) =>
  published.some((e) => e.kind === KIND_RESPONSE && e.tags.some((t) => t[0] === "e" && t[1] === id));

const daemons: WatchtowerDaemon[] = [];
const relays: LocalRelay[] = [];
afterEach(async () => {
  await Promise.all(daemons.splice(0).map((d) => d.stop()));
  await Promise.all(relays.splice(0).map((r) => r.close()));
  vi.restoreAllMocks();
});

async function justStarted() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const relay = await startRelay();
  relays.push(relay);
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const daemon = new WatchtowerDaemon({ config: config([relay.url]), secretKey, pubkey });
  daemons.push(daemon);
  await daemon.start();
  await eventually(() => expect(relay.openSubs()).toBe(1));
  return { relay, pubkey };
}

describe("a restate from a phone, a moment after the box started", () => {
  it("is heard from a phone on time (the control)", async () => {
    const { relay, pubkey } = await justStarted();
    const event = restate(generateSecretKey(), pubkey, nowS());
    relay.deliver(event);
    await eventually(() => expect(answered(relay.published, event.id)).toBe(true));
  }, 20_000);

  it.fails("is heard from a phone whose clock is five seconds behind, well inside the box's 300 s window", async () => {
    const { relay, pubkey } = await justStarted();
    const event = restate(generateSecretKey(), pubkey, nowS() - 5);
    relay.deliver(event);
    await eventually(() => expect(answered(relay.published, event.id), "the box never heard it").toBe(true), 5_000);
  }, 20_000);
});
