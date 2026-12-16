import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "smol-toml";
import { STALE_AFTER_SECONDS } from "@navcom/core";
import { relayList } from "../shared/relay-urls.js";
import type { Authorization } from "./authorization.js";

/**
 * Daemon configuration, per the brief's exact TOML shape:
 *
 *   [identity]
 *   privkey_path = "/var/lib/navcom/watchtower.key"
 *
 *   [relays]
 *   urls = ["wss://relay.example", "wss://relay2.example"]
 *
 *   [watch]
 *   routine_interval_default = 3600
 *   overdue_grace           = 1800
 *   hard_expiry             = 14400
 *
 * "Every timing value must be changeable without a code change" -- so
 * every field below has a config key; none are hardcoded constants
 * inside the daemon's logic.
 *
 * heartbeat_interval_seconds is NOT in the brief's sample block. It's
 * required to make check 06 ("kill the daemon, client renders dark")
 * actually work: kind 10910 is a REPLACEABLE event, so a relay that
 * still holds the daemon's last-published copy would keep serving it to
 * a freshly-connecting client even after the daemon has died -- absence
 * alone can't be what "dark" means in a live test against a real relay.
 * The daemon instead republishes 10910 on this interval as a heartbeat,
 * and the CLI's dark-detection (see client/dark.ts) treats a
 * `created_at` older than a staleness multiple of this interval as dark,
 * not just a missing event. Documented here as a deliberate fill of an
 * underspecified area, not a silent guess.
 */
export interface DaemonConfig {
  identity: {
    privkeyPath: string;
  };
  relays: {
    urls: string[];
  };
  watch: {
    routineIntervalDefault: number;
    overdueGrace: number;
    hardExpiry: number;
    heartbeatIntervalSeconds: number;
    sweepIntervalSeconds: number;
    queryTimeoutSeconds: number;
    /**
     * How far from now a signal or Distress may be stamped and still be acted on, either way.
     *
     * A signed event is valid for ever and any relay can serve one again [F12]. `since` is the
     * relay's to honour, so it is not a defence; this is. The executor holds the same rule.
     *
     * **Never below {@link STALE_AFTER_SECONDS}**, refused at load [#4]: a phone reads this watch as
     * up until its state is that old, so a window narrower than that ignores phones that have
     * every reason to believe they are heard.
     */
    maxEventAgeSeconds: number;
  };
  /** Who may sign on: closed unless listed, open only by `open = true` [authorization.ts]. */
  authorization: Authorization;
  log: {
    /** Where the accountability log lives. Retained, unlike the board. */
    path: string;
    /** Entries older than this are dropped on rotation. Spec default is 90 days. */
    retentionDays: number;
    /**
     * Where the escalation executor writes its drill results.
     *
     * Read, never written, by the daemon. The two processes share one file and nothing
     * else, which is what keeps a hung executor from being able to hang the watch.
     */
    drillStatePath: string;
    /**
     * Where the escalation executor keeps its own accountability log, if it has one.
     *
     * Read-only, same rule as `drillStatePath`: this daemon never writes here and never
     * depends on the executor being alive to read it. `null` when not configured -- most
     * deployments today don't set `EscalationConfig.log.path` to anything the daemon also
     * knows about, and `log-review` degrades to answering from this watch's own log alone,
     * same as before this field existed.
     */
    escalationLogPath: string | null;
    /**
     * Where the escalation executor writes where it hears: its `[escalation] hearing_state_path`
     * (`shared/hearing.ts`).
     *
     * Read, never written, by the daemon, as the drill file is. Set, the watch state is published
     * only on relays where this daemon and the executor both hear, and a file that is missing,
     * unreadable, about another watch or more than 90 seconds old means the executor hears nowhere:
     * the watch reads Dark, and the log says why.
     *
     * **No default**, deliberately. A default would turn every box upgraded to this version Dark
     * until its executor had written the file. Unset, the daemon publishes wherever it hears, as
     * before, and says at every start what that costs.
     */
    hearingStatePath?: string;
    /**
     * Where this daemon keeps the ids of the signals it has acted on, for twice its event window and a
     * minute, so a restarted box does not act again on one a relay hands it again [handled.ts]. Ids and
     * times only. Absent (a config built in code, as the tests build it): kept in memory only.
     */
    handledPath?: string;
  };
}

const DEFAULTS = {
  routineIntervalDefault: 3600,
  overdueGrace: 1800,
  hardExpiry: 14400,
  heartbeatIntervalSeconds: 60,
  sweepIntervalSeconds: 15,
  // 8s, not the CLI's own 10s RESPONSE_TIMEOUT_MS -- leaves margin for
  // the encrypt+publish round trip that still has to happen AFTER
  // answerQuery() resolves. Session one's hardcoded answer returns
  // instantly, so nothing has exercised this yet; the moment answerQuery()
  // becomes a real call to a Mecha Jono bridge (a network call that can
  // hang), this is what keeps a stuck call from leaving the operator
  // waiting past their own client's timeout with the daemon still "working
  // on it" indefinitely.
  queryTimeoutSeconds: 8,
  // Five minutes either way: the age at which a phone reads this watch as Dark, and the least the
  // executor accepts too. A phone whose clock is further off than that is not heard by either
  // process, already reads the watch as Dark, and both processes say so in their logs.
  maxEventAgeSeconds: 300,
  // The spec's default. The board is Live and expires; the log is the opposite, and this
  // is the only number that says how long "retained" means.
  logRetentionDays: 90,
  logPath: "/var/lib/navcom/accountability.jsonl",
  drillStatePath: "/var/lib/navcom/drill.json",
  handledPath: "/var/lib/navcom/handled-signals",
};

interface RawToml {
  identity?: { privkey_path?: string };
  relays?: { urls?: string[] };
  watch?: {
    routine_interval_default?: number;
    overdue_grace?: number;
    hard_expiry?: number;
    heartbeat_interval_seconds?: number;
    sweep_interval_seconds?: number;
    query_timeout_seconds?: number;
    max_event_age_seconds?: number;
  };
  authorization?: {
    allowed_pubkeys?: string[];
    open?: boolean;
  };
  log?: {
    path?: string;
    retention_days?: number;
    drill_state_path?: string;
    escalation_log_path?: string;
    hearing_state_path?: unknown;
    handled_path?: unknown;
  };
}

const HEX64_PUBKEY = /^[0-9a-f]{64}$/;

// Found in review: every [watch] field below used to flow through a bare
// `?? DEFAULTS.x` with no type or sign check. TOML happily parses
// `overdue_grace = "1800"` (a quoting typo) as a STRING, which satisfies
// `?? default` (a non-undefined value) and gets returned as-is despite
// DaemonConfig's type declaring `number` -- TypeScript's compile-time
// type is not a runtime guarantee for data that came from a parsed file.
// Downstream, `entry.expectedUntil + overdueGraceSeconds` with a string
// operand is JS string CONCATENATION, not addition, silently corrupting
// every overdue/hard-expiry comparison in Board.sweep() rather than
// failing loudly. A zero or negative interval is just as dangerous in
// the other direction: `setInterval(fn, 0)` fires in a tight loop,
// hammering the relay with heartbeat publishes.
function positiveNumber(raw: unknown, fieldName: string, fallback: number, configPath: string): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(
      `Config [watch] ${fieldName} must be a positive number, got ${JSON.stringify(raw)} (${configPath})`,
    );
  }
  return raw;
}


/**
 * `max_event_age_seconds`, refused below the phone's staleness threshold [#4].
 *
 * The phone reads this watch as up until the watch state is {@link STALE_AFTER_SECONDS} old, and
 * judges that age by its own clock. A window narrower than that ignores every signal from a phone
 * whose clock is off by more than the window and less than the threshold -- a phone that reads the
 * watch as up, and whose sign-on, Query and Distress get silence. Refused rather than raised
 * quietly, the way every other bad value here is.
 */
function eventAgeWindow(raw: unknown, configPath: string): number {
  const seconds = positiveNumber(raw, "max_event_age_seconds", DEFAULTS.maxEventAgeSeconds, configPath);
  if (seconds < STALE_AFTER_SECONDS) {
    throw new Error(
      `Config [watch] max_event_age_seconds must be at least ${STALE_AFTER_SECONDS}, got ${seconds} (${configPath}). ` +
        `A phone reads this watch as up until its state is ${STALE_AFTER_SECONDS}s old by the phone's own clock, so a ` +
        `narrower window ignores phones that believe they are heard.`,
    );
  }
  return seconds;
}

/** The pairing link an operator's Peers screen gives: their code after the `#`. */
const PAIRING_LINK = /^https:\/\/navcom\.app\/terminal\/peers\/#([0-9a-f]{64})$/;

// Who may sign on, closed by default (SC7, 2026-11-04) [authorization.ts]. An empty or missing
// list parses -- `--check` and the CLIs read configs too -- and the daemon itself refuses to start
// on it unless `open = true` says the board is open on purpose. Same fail-loud convention as
// positiveNumber() and the relay URL check above: a typo'd code should error at startup, not
// silently admit or refuse the wrong people. An entry may be the code itself or the pairing link
// the operator's Peers screen gives, since that is what somebody texts.
function parseAllowedPubkeys(raw: unknown, configPath: string): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error(
      `Config [authorization] allowed_pubkeys must be an array, got ${JSON.stringify(raw)} (${configPath})`,
    );
  }
  const codes = raw.map((p) => (typeof p === "string" ? (PAIRING_LINK.exec(p.trim())?.[1] ?? p.trim()) : p));
  const badEntry = codes.findIndex((p) => typeof p !== "string" || !HEX64_PUBKEY.test(p));
  if (badEntry !== -1) {
    throw new Error(
      `Config [authorization] allowed_pubkeys contains an invalid entry (must be 64-char lowercase hex pubkey, or a navcom.app pairing link): ${JSON.stringify(raw[badEntry])} (${configPath})`,
    );
  }
  return [...new Set(codes as string[])];
}

function parseAuthorization(raw: { allowed_pubkeys?: unknown; open?: unknown } | undefined, configPath: string): Authorization {
  const allowedPubkeys = parseAllowedPubkeys(raw?.allowed_pubkeys, configPath);
  if (raw?.open !== undefined && typeof raw.open !== "boolean") {
    throw new Error(`Config [authorization] open must be true or false, got ${JSON.stringify(raw.open)} (${configPath})`);
  }
  const open = raw?.open === true;
  if (open && allowedPubkeys.length > 0) {
    // Both at once is a config somebody is halfway through changing: which did they mean?
    throw new Error(
      `Config [authorization] sets open = true and also lists allowed_pubkeys; an open board hears everyone, ` +
        `so the list would do nothing. Remove one of them (${configPath})`,
    );
  }
  return { allowedPubkeys, open };
}

/** A path, or nothing; an empty string or a number is a typo worth stopping for, not "none". */
function optionalPath(raw: unknown, section: string, field: string, configPath: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new Error(`Config [${section}] ${field} must be a non-empty string, got ${JSON.stringify(raw)} (${configPath})`);
  }
  return raw.trim();
}

export function loadDaemonConfig(path: string): DaemonConfig {
  if (!existsSync(path)) {
    throw new Error(
      `Daemon config not found at ${path}. Copy watchtower.example.toml to get started.`,
    );
  }
  const raw = parse(readFileSync(path, "utf8")) as RawToml;

  const privkeyPath = raw.identity?.privkey_path;
  if (!privkeyPath) {
    throw new Error(`Config missing required [identity] privkey_path (${path})`);
  }

  const urls = relayList(raw.relays?.urls, path);
  const hearingStatePath = optionalPath(raw.log?.hearing_state_path, "log", "hearing_state_path", path);
  const drillStatePath = raw.log?.drill_state_path ?? DEFAULTS.drillStatePath;
  const logPath = raw.log?.path ?? DEFAULTS.logPath;
  const handledPath = optionalPath(raw.log?.handled_path, "log", "handled_path", path) ?? DEFAULTS.handledPath;
  /*
   * Rewritten as it goes: pointed at the log, the drill file or the executor's hearing file, it would
   * write over one of them.
   */
  for (const [name, other] of [["[log] path", logPath], ["[log] drill_state_path", drillStatePath], ["[log] hearing_state_path", hearingStatePath]] as const) {
    if (other !== undefined && resolve(other) === resolve(handledPath)) {
      throw new Error(`Config [log] handled_path is the same file as ${name} (${path}). It is a file of its own, rewritten as it goes.`);
    }
  }
  /*
   * Read as where the executor hears, the drill file or this daemon's own log is a file in no shape
   * this version reads, and the watch reads Dark for a reason nobody would look for. The executor's
   * config refuses the same slip on its side, where it would overwrite the file.
   */
  if (hearingStatePath !== undefined) {
    for (const [name, other] of [["[log] drill_state_path", drillStatePath], ["[log] path", logPath]] as const) {
      if (resolve(other) === resolve(hearingStatePath)) {
        throw new Error(
          `Config [log] hearing_state_path is the same file as ${name} (${path}). It names the file the escalation ` +
            "executor writes where it hears: its own [escalation] hearing_state_path, beside the drill file.",
        );
      }
    }
  }

  return {
    identity: { privkeyPath },
    relays: { urls },
    watch: {
      routineIntervalDefault: positiveNumber(raw.watch?.routine_interval_default, "routine_interval_default", DEFAULTS.routineIntervalDefault, path),
      overdueGrace: positiveNumber(raw.watch?.overdue_grace, "overdue_grace", DEFAULTS.overdueGrace, path),
      hardExpiry: positiveNumber(raw.watch?.hard_expiry, "hard_expiry", DEFAULTS.hardExpiry, path),
      heartbeatIntervalSeconds: positiveNumber(raw.watch?.heartbeat_interval_seconds, "heartbeat_interval_seconds", DEFAULTS.heartbeatIntervalSeconds, path),
      sweepIntervalSeconds: positiveNumber(raw.watch?.sweep_interval_seconds, "sweep_interval_seconds", DEFAULTS.sweepIntervalSeconds, path),
      queryTimeoutSeconds: positiveNumber(raw.watch?.query_timeout_seconds, "query_timeout_seconds", DEFAULTS.queryTimeoutSeconds, path),
      maxEventAgeSeconds: eventAgeWindow(raw.watch?.max_event_age_seconds, path),
    },
    authorization: parseAuthorization(raw.authorization, path),
    log: {
      path: logPath,
      // Same fail-loud rule as every other timing value: a quoted number in TOML is a
      // string, and a string retention would make every age comparison nonsense.
      retentionDays: positiveNumber(raw.log?.retention_days, "retention_days", DEFAULTS.logRetentionDays, path),
      drillStatePath,
      escalationLogPath: raw.log?.escalation_log_path ?? null,
      handledPath,
      ...(hearingStatePath !== undefined ? { hearingStatePath } : {}),
    },
  };
}
