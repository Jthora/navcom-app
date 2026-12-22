# S2 decision: engineering skeptic

**Reviewer:** the engineering skeptic, working alone. **Memo:** [`S2-decision.md`](S2-decision.md).
**Read:** the memo, the program's memo requirements (§1), `reconciliation.md`, `12-release.md`, and the code on
`maps/fix-lane` (`~/relay-work/wt/fix-a`, HEAD `e5122ec4`) and `maps/fix-distress-clock` (`~/relay-work/wt/fix-e`,
HEAD `fdeda16b`). Nothing was built, run or edited. **VERIFIED** means traced to a file and line, or to the memo's
own text. **LIKELY** means reasoned and not traced.

## Verdict: accept with changes

The model is sound: ages as intervals, an anchor that is never later than receipt, one function, and a state
table that never touches the board or the ladder. Section 1 of the plan is mostly met. But **one decision in it
is unsafe as written** (the box stops dropping events for their stamp), **two acceptance criteria contradict the
memo's own residuals**, and **the box change is under-specified**. These are fixable in the memo.

### Changes required (in order of weight)

1. **Rewrite the box change (§2.4, AC11).** See B1. Either keep a replay defence for live events or say what
   replaces it, and name the executor.
2. **Fix AC1's S2-P1b and AC12 so they can pass** against R1 and R3. See F1, F2.
3. **Say how the box learns *stored*.** See B2.
4. **Add the missing daemon lines** and the `checked_in_at` clock fix. See B3, B4.
5. **Correct the stale commit and line citations**, and rebase the fix-e composition on `fdeda16b`. See C1.
6. **Name the test file for every gate test**, and move at least one built-artifact test into the gate. See A2.
7. **Decide what an unknown cadence reads as** for field-native writers. See M2.

---

## 1. Does the memo carry what the plan requires?

| Plan requirement | Present? | Gap |
|---|---|---|
| Acceptance criteria, as thresholds | Mostly | AC1 (F1), AC12 (F2) and AC20 (the thresholds live in §3.4, not in the row) are not satisfiable or not stated in the row |
| Tests, named, against the built artifact | **Partly** | See A2: nine gate rows name an ID from another audit, not a file. Most gate rows are logic tests, which the repo's own rule ("prefer a test against the built artifact") ranks below the built artifact. The built-artifact tests (`freshness.spec.ts`) run only in Verify, which is pre-push |
| Spec change, with narrative fixed | Yes | `map.md` §9's change is an owner question (S2-Q4). Until it is answered the spec edit is unwritable, and AC8 depends on it |
| Budget lines with bytes | Mostly | Terminal is a range, +1,200 to +3,000 B, and AC13's ceiling is the top of it. No bytes for the `relays.ts` window table, for the `every` field in the built bundle, or for the watchtower package. Root +0 is well handled (945 B headroom, chunk-graph assertion) |
| Reach path | Yes | §5.1 and AC17. One gap: *Distress with no position* reaches the operator's phone only as their own screen, and AC17 does not cover it |
| What would change it | Yes | Good table. Missing: the executor and replay finding (B1) would change §2.4, and is not in it |

---

## 2. Is each criterion falsifiable, and each test precise enough to write?

**F1. AC1's S2-P1b cannot pass against the memo's own bound.** VERIFIED (memo text).
- P1b says: *shown age ≥ the true age − 5 s on every live path from a normalised sender within 30 s of true
  time.*
- §1.1's table says a live event is *shown younger by at most this delivery's transit, which the window bounds
  to 75 s*. The anchor is `min(recv, s + 75)`. With a sender whose clock is exactly right and a relay that holds
  the event 60 s, the anchor is receipt and the age is understated by 60 s. That is 12× the P1b tolerance, at
  zero skew.
- A second source breaks it too: S-2's `age0 = clamp(wall0 − fix.timestamp, 0, maximumAge)`. If DM9 shows
  `fix.timestamp` on the GNSS clock, `age0` is wrong by the phone's own skew, clamped to 30 s
  (`position.svelte.ts:184`, `maximumAge`). A phone 30 s off shows its fix up to 30 s younger or older than
  true. The memo's DM9 row considers only the re-stamping case.
- **Fix:** state P1b as *shown age ≥ true age − (delivery delay ≤ 75 s) − (age0 error ≤ 30 s)*, or drop the
  property and keep P1 plus the bound table. As written, the first run of the enumeration fails.

**F2. AC12 contradicts R3.** VERIFIED (memo text). AC12 says *no reader dates a fix later than its true taken-at*.
R3 admits an older writer's fix with a slow system clock reads up to 60 s younger. Main and field-native send
`at` unnormalised (main: `position.svelte.ts:124` sets `at` from `fix.timestamp`, the provider's clock). The
memo cannot tell old writers from new ones: `build` on 20913 is *not added* (§4.2). So the clause is false for
every old writer in the fleet, for as long as they exist. AC12 says *every pairing that cannot pass is named as
accepted*, but R3 is not named in §4.3's accepted list (RC11–13 and the old box only).

**F3. AC1's S2-P1 is a tautology.** VERIFIED. `dateEvent` computes age as (`created_at − at`) + (now − receipt)
by construction (§1.3), so asserting shown age ≥ that sum tests the function against its own definition. It
catches a regression, not a wrong model. The real oracle is P1b and the bake-off. Say so, and do not count P1
as evidence for the decision.

**F4. AC3's count is right but the oracle is unwritten.** `6,174` = 18 + 18² + 18³ (sequences with repeats).
"A fix is never re-dated later" needs a stated truth model per sequence; the memo names S2-P2, P3, P6 and A6
from other audits without restating them.

**F5. AC5 and AC11 conflict.** VERIFIED. AC5 says `escalation/` imports nothing from `dating.ts`. AC11 says a
live 20911 stamped +600 reaches the ladder. The executor drops it today (B1). So the executor must change
behaviour without importing the function. That is possible, but the memo does not say it.

**F6. AC7's guard is under-defined.** "0 age computations on `.at`, `position_at`, `heard` or `created_at`
outside `dating.ts`" needs a stated grep or AST rule. `board.svelte.ts` alone holds many (`said`, `restatedDue`,
`fixAt`, `pressed`, lines 1474–1514). Name the rule and its allow-list, or it is either vacuous or fails on
day one.

**F7. AC20 and the sweep are falsifiable but the pass thresholds are not in the criterion row** (they are in
§3.4). Move them. Also *"stale in ≤ 2% of minutes"* against *"today's 6%"* is a seeded-model number (03 C2),
not a measurement; AC20 runs in M on a simulator the memo has not described, so its oracle is the model's own
beat schedule.

### A2. Which tests are named well enough to write

| Row | Test as named | Verdict |
|---|---|---|
| AC1 | `core/test/dating.enumeration.test.ts` | Writable. Axes listed. Needs F1 fixed |
| AC2 | "A1 (11 §3.2); F3" | **No file.** Letter IDs from 11 and the e2e |
| AC3 | "S2-P2, P3, P6 (09); A6" | **No file** |
| AC4, AC5 | "A1, A5" | **No file** |
| AC6 | "A4, P6 (11); fix-f RC42" | **No file**; 9 values listed, which is good |
| AC7 | `web/src/lib/map/one-reading.test.ts` | Writable once F6 is fixed |
| AC8 | "A8 (11), extending the LC4 doc-sync test (`44f60e59`)" | Half-named |
| AC9 | `web/src/lib/map/blip-layers.test.ts` | Writable. It is a logic test over a style-spec evaluator, not the built artifact |
| AC10, AC11 | `packages/watchtower/test/intake-dating.test.ts` | Writable. See B1, B2 for what it must drive |
| AC12 | `web/scripts/compat-matrix.test.mjs` | Writable. The matrix rows need the writers' builds checked out, which the gate cannot do offline. State how |
| AC13 | `budget.mjs` plus a chunk-graph assertion | Writable |
| AC14–AC18 | `web/e2e/freshness.spec.ts` F0–F5, T8, T9, T11 | Writable. Verify only |

Seven of eighteen gate or verify rows give no file. A skeptic cannot tell whether the named property tests exist.
Put a one-line table of ID → file in the memo.

---

## 3. Trace of the change points

### 3.1 What it replaces in the fix lane

| Memo claim | What the code does at `e5122ec4` | Verdict |
|---|---|---|
| LF11 fix: presence reads `min(read.at + skewOf(existing), now)` for stored (RC9) | `presence.svelte.ts` `onevent`: `how.stored ? Math.min(read.at + (existing ? skewOf(existing) : 0), now) : now`. `skewOf = heard − at` (about line 80). For a first stored copy `existing` is undefined, so the offset is 0 and a fast sender reads `min(at, now)` = now: *just heard*. | VERIFIED. The memo's replacement (`min(recv, s)`, *about*) is right, and the reason is the same one RC9 gave |
| Presence order key `at` (cited `presence.svelte.ts:49`) | Line 49 is a doc comment on `at`. The order test is `if (existing && existing.at >= read.at) return;` at about line 147 | **LIKELY stale cite.** The memo's change (order by anchor) is correct; the cited line is not |
| Board claim order (cited `board.svelte.ts:1222`) | At `3c3eb618` and `e5122ec4` that line is in `listen()`'s close path. The newest-wins comparison is near line 1230 | **LIKELY stale cite** |
| LF4-peer's learned skew (`blips.ts:202-210`) | `peerFixTime` is `p.heard − max(0, p.at − fix.at)` (`blips.ts` about 235–243 at HEAD). It already uses an interval, not a learned offset. Only `skewOf` in presence is a learned offset | VERIFIED. The memo's description of what to delete is accurate: the `skewOf` path goes, `peerFixTime` becomes the interval rule with the anchor |
| Board `fixAt = min(fix.at, pressed)` (`board.svelte.ts:1514`) | Present. `pressed` and `said` are `min(created_at, Date.now())` or the `checked_in_at` clamp | VERIFIED. A slow sender gets a *stamp-dated* `said`; a fast one gets receipt |
| `restatedDue`, `until = min(told, left)` (1474, 1563) | Present, and they use `now = event.created_at` raw for `left = now + duration` (about 1560) | VERIFIED: this is the RC7-class deadline error. A fast sender sets `left` later than true by the skew. The memo's *deadlines are what was left* closes it |

### 3.2 How it composes with fix-e's measured clock

- Core `signing-clock.ts` holds `stampOffset` and `CLOCK_APPLY_FROM_SECONDS = 30` (VERIFIED). `measured-clock.ts`
  holds `MOVED_AFTER_MS = 2000` and drops the offset when wall and monotonic time drift (`:101`). VERIFIED. So
  the memo's claim that a corrected stamp **steps** is accurate, and the reason for rejecting a per-sender
  envelope is sound. This is the memo's best argument.
- **Composition gap (LIKELY, important):** S-2 computes the age on the **uncorrected** `Date.now()`
  (`age0 = clamp(wall0 − fix.timestamp, …)`; `age = age0 + max(Date.now() − wall0, …)`) but writes
  `at = created_at − ⌈age⌉` where `created_at` is on the **corrected** stamp clock. The *interval* is clock-free
  only if both ends are on one clock. The elapsed term is (it is a difference). The `age0` term compares a
  provider timestamp with the phone's wall clock, so it carries the skew (F1). Say which clock `wall0` is on
  when a correction applies.
- **`checked_in_at` has the same mismatch.** Today it is wall time (`session.svelte.ts:400`,
  `asPressed`; `checked_in_at: at`). Under S2-Q1 B, `created_at` is corrected and `checked_in_at` is not, so
  `created_at − checked_in_at` (the memo's *pressed = sent − clamp(…)*) is wrong by the correction, 30–900 s.
  S-2 says `checked_in_at` is "measured the same way from the press", but names no change to `asPressed`, and
  the held-check-in path (`holdCheckIn`, `heldCheckIn`) persists a wall-clock `at`. Name it.
- **fix-e's own rule** (a Distress fix moves with the stamp only when the stamp moves earlier) and
  `distress-card.ts` `taken()` (confirmed present, `:35`) are both replaced. The memo says so (§1.4, §4.1). Good.
  But `cardFix` takes the **newer** of the signal's fix and the board's (`:41-47`): under normalised `at` that
  comparison is on the dated anchor, which the memo's `dateEvent` supplies. Check `shared.at > own.at` stays a
  comparison of two `LocalInstant`s and not of a raw stamp.
- **Moving target:** the memo cites fix-e at `ff595bba` plus uncommitted card work. fix-e is now at `fdeda16b`
  (the card commit landed; `git status` is clean). `ff595bba` still exists as an object but is not on the
  branch's log. `fix-a` is at `e5122ec4`, not `3c3eb618` (9 files, +663/−63 since). **Rebase every cite**
  before stage V closes (C1).

### 3.3 How the watchtower daemon must change

The memo's §2.4 row and AC10/AC11 are the only daemon content. **Traced, this is incomplete and one part is
unsafe.**

**B1. The box's age window is also a replay defence, and the memo removes it without a replacement.** VERIFIED.
- `watchtower.ts:934-941` (`onEvent`) drops anything stamped more than `maxEventAgeSeconds` (300) away.
- Its doc comment (`:920-932`) says why: *a signed event is valid for ever* and a relay can serve a captured
  one; the `handled` set remembers ids for `2 × window + 60` so *an event cannot outlive its own memory and come
  back inside it*.
- The memo says (§2.4): *a live event is never dropped for its stamp; the 300 s window … applies only to stored
  copies.* A hostile or buggy relay serves a captured Distress **after** EOSE. The box sees it as live. With the
  window gone for live events, the only defence is the `handled` set, which expires after about 660 s. After
  that, a captured Distress re-opens a ladder, which pages the roster (the executor comment, `executor.ts:1505-1517`,
  describes exactly this).
- So "never dropped for its stamp" turns a loud failure (a dropped Distress the box logs) into a quiet,
  repeatable false alarm. The memo's own principle is *loud, never silent*; this one is loud in the wrong
  direction.
- **Required:** state a bound for live events that keeps the replay defence (for example, a live event whose
  stamp is **older** than the window is still refused, because strfry refuses it at 60 s; only the **future**
  side, where a fast phone lives, is widened to strfry's 900 s). That closes RC10 for the phones the memo
  cares about (fast, +300 to +900) and keeps the old-replay defence. Also keep a capped `handled` TTL.

**B2. The box cannot tell stored from live.** VERIFIED.
- `relay-listener.ts` calls `this.opts.onevent(event, url)` (`:414`) with no `stored` flag. `oneose` exists
  (`:320`) but is not threaded to the event. The web client's `subscribe.ts` does carry
  `how: { stored }` (`:57-61`, `:169-177`).
- The memo's `Evidence.stored` for the box therefore needs a listener change: track EOSE per relay and per
  subscription, and mark events delivered before it. The listener also handles reconnects with a fixed `since`
  (`:276-290`): EOSE semantics on a reconnect need a stated rule. The memo does not list
  `relay-listener.ts` as a change point or size the change.
- Without it AC11's "applies only to stored copies" cannot be written.

**B3. The executor is a second, separate drop and the memo does not name it.** VERIFIED.
- `executor.ts:1518-1524` drops any 20911 outside `ageWindowSeconds` = `max(pagingWindow, STALE_AFTER)` (both
  directions). It is a separate process by doctrine (CLAUDE.md: *escalation executor is a separate process from
  the agent*).
- AC11 says a live 20911 at +600 reaches the ladder. It will reach `onEvent` after B1's fix and then be dropped
  again at the executor. The memo's "fails loud, not silent" assumes it gets that far.
- Either change `ageWindowSeconds` to match B1's rule (a safety-critical edit, so it needs the failure-path tests
  CLAUDE.md demands), or name it as accepted and say the +600 Distress is lost at the executor. Also AC5's
  "`escalation/` imports nothing from `dating.ts`" holds, but F5 stands.

**B4. Deadlines on the box.** VERIFIED.
- `handleOnStation` receives raw `event.created_at` as `saidAt` (`watchtower.ts:696`) and computes
  `checkedInAt: Math.min(payload.checked_in_at, saidAt)` (`:662`). Both are in the **sender's** frame. A sender
  at +900 gets a press 900 s later than true, so `routine_due` is later by up to 900 s: the box under-alarms an
  overdue operator. (The `now:` field at `:658` is capped by `now()`, but `checkedInAt` is not.)
- `routine` (`:706`) caps `said` by `heard`, so that path is correct.
- AC10 (*a sign-on from a sender +900 s is due back at its true time ± 5 s*) targets this, which is good, but
  the memo names no line. Cite `:662` and require the property to cover `checked_in_at`.
- The daemon `board.ts` holds a position and its time; the memo says nothing about whether the box dates a fix.
  If it does, `dateEvent` has a second consumer; if not, say so. (`position` appears in `daemon/board.ts`;
  not read in detail.)

**B5. The watch state `10910`** unchanged is correct (`watch-state.spec.md:46-65`, as memo). Not re-traced.

### 3.4 The mixed-fleet path (RC11–RC13)

- **Readers first** is the right order and correct for the dating rules, since they are one-sided and only make a
  reading older.
- **Sender normalisation as step 2** is where the claim *no old reader is made worse* needs a test. Main
  ignores `at`: VERIFIED by RC11's own citation (`board.svelte.ts:1440,1484`). Integration reads
  `min(at, pressed)`: with normalised `at ≤ created_at` it is unchanged. OK.
- **The ambiguity that cannot close:** a new reader cannot tell a normalised `at` from a GNSS or system `at`,
  because `build` is not added to 20913. So `created_at − at` is an *interval* for new writers and a
  *clock-difference-plus-age* for old ones. For a fast old writer the interval reads older (safe). For a slow
  old writer, younger by ≤ 60 s (R3). The memo accepts R3 but its AC12 and §0 do not.
- **M2: cadence for old writers.** VERIFIED in `12-release.md` X5 (screen-off cadence is *whole minutes*,
  `SharingSchedule.java:67-68`; still cadence 240 s on main). Under the memo, an unknown `every` means
  `e = 240`, so the stored floor (`open + b + G` = 270 s on the watch) makes a **living** screen-off native
  phone read last-known on every watch open if its schedule exceeds about four minutes. `every` ships one
  release after its reader (§4.3 step 3), so for that whole period every native writer is on the default.
  12 X5's constraint (*a new reader's stale threshold must exceed the largest still-cadence of any writer in the
  fleet*) is not carried into AC12. Add a matrix row: a native writer at its slowest schedule, read by the new
  watch.
- **RC12/RC13** are accepted and named. Good. RC11 closes only by shipping the reader to main, so the Redmi's
  field-native build (`827a58f`) is read as fresh by the site (`273b3cc`) until then (DM6 shows the mismatch).
  The memo says so; Q5 is the lever.

---

## 4. Is the state table complete and consistent with the wording rules?

**Complete enough.** Six states, a precedence order, nine transitions, an overlay rule, and a copy deck. Gaps:

- **S1. `last-known` has no end for a watch, by design,** until stand-down, close or wipe (§5.1). A mark for
  someone who left a map hours ago, with no timer, sits close to "a record of where they were" and needs the
  invariant 5 cross-check (it is memory only, and cleared by wipe: stated, OK). It is a stated decision, so it
  is not a defect, but it is exactly Q3's point and the memo recommends no answer to S2-Q3.
- **S2. The longest `L`** is `3 × e`, and `e` can be a peer's declared `every` clamped to 900. So a hostile or
  buggy peer holds a dead mark undashed for up to 45 minutes (`L = 2,700 s`). The hollow line (S0 = 300 s) still
  holds, so the position is flagged *call first*. The memo's X test covers `every = 900` "to stay live (the cap
  and S0 hold)" but not the 45-minute undashed hollow mark. Say it is accepted, or cap `b` lower.
- **S3. The overdue overlay's shape is deferred to Q10** (§2.2). C10 (overdue and Assist carry a shape) is
  cited, but the table's AC9 says "every visible state" and overdue is not one of the six. State that AC9
  excludes it until Q10, or the criterion is incomplete.
- **S4. T4 and T5 order edge:** a stored copy replaces the fix "only if its dated fix is later", and its dated
  fix is `sent − interval` with `sent = min(recv, s)`. For a fast sender `s > recv`, so the stored copy gets
  `recv` as its anchor, which may be **later** than a live fix the board already holds. Then the stored copy
  wins and replaces a live fix, while setting no `liveAt`. That conflicts with *stored copies never overwrite a
  live one* (§2.3). Needs a rule or a test row. LIKELY.
- **S5. §2.3's order key by `created_at` within `window + 15`** assumes the sender's clock does not step inside
  that gap. A fix-e correction can step by up to 900 s between two beats 60 s apart, so the rule orders two
  events of one phone by a stamp that stepped. The memo says "stamps stepping is not an order" and then uses the
  stamp for ordering inside the window. LIKELY.

**Wording.** Against *nothing marks an operator late or absent* (CLAUDE.md) and the lexicon:
- The words *last fix 21:04 · nothing heard since 21:06*, *call first*, *position unknown · not shared*,
  *stopped sharing 21:04*, *Phone last heard 20 s ago* describe **a reading**, not an operator, and none says
  late, missing, absent, lost or offline. Consistent. VERIFIED against the memo's copy deck rule (§2.8).
- **W1.** *stopped sharing 21:04* (T6) is applied when presence arrives without a position. That is their own
  act in the sign-on case, but a presence beat that omits position can also come from a phone that **could not
  get a fix** (indoors, `refix` failed). The memo labels a no-fix beat *no fix* separately (`cause`), so confirm
  the sender writes a cause. If it does not, the words attribute an act to someone who did not do it. LIKELY.
- **W2.** *this phone's clock looks about N min ahead; ages here read older* and *their clock is about N min
  ahead* are claims about a **person's** device. They are inferred (`s − recv > 60`), and *their clock* appears
  on the panel per person. It names nothing about the person, so it is allowed, but it is a third-party device
  fingerprint shown to a watch. Confirm it passes invariant 6 (nobody named except by choice) by showing it only
  in the panel, not the list. LIKELY.
- **W3.** *Distress · position unknown* is never softened. Good.

---

## 5. Which owner questions could be settled by evidence instead?

| Q | Evidence that settles it | Verdict |
|---|---|---|
| **S2-Q4 C** (keep fade) | The memo's own numbers: a faded Distress reaches 2.83:1 in low signature (harness.md), so AC9 (≥ 3:1) cannot pass; and 74% aging noise (03 C1). **C is already refuted by a measurement**, so it is not a choice. Reduce to A or B | VERIFIED (memo text). Leaves one genuine owner call, the stale tone |
| **S2-Q8** (probe the commons relays' windows) | NIP-11 relay information documents carry `limitation.created_at_lower_limit` and `created_at_upper_limit` for relays that implement them. A read-only `GET` with `Accept: application/nostr+json` outward-facing in the same way as `/version.json` but sends no event. Relay source defaults cover the rest | LIKELY. This may remove the need for the outward probe; at least ask for it first |
| **S2-Q6** (relay runner runs `test:browser` per push) | Time the suite once. The memo's +2–4 min is LIKELY; a measurement is one local run on this machine | LIKELY. It is a cost question, not a values one |
| **S2-Q1 shell clause** (APK reads `version.json`) | fix-e already does so on terminal open, show, online (`+layout.svelte`, `update.svelte.ts`), and the memo says landing fix-e answers it. So the owner already decided by merging | VERIFIED (memo text). Fold into S2-Q1 rather than ask twice |
| **S2-Q7** (DM9, DM10) | Needs the device, so it is an owner gate. But **DM9's GNSS-versus-system question has a source answer**: Chromium's geolocation on Android takes `Location.getTime()`, documented as UTC from the provider, and re-stamping is a read of the Chromium source. The memo calls the former "VERIFIED in source, unmeasured". Read the source for the re-stamp case before spending the owner's device time | LIKELY |
| **S2-Q2** (two ages on the watch) | Not evidence. A product call, but fixed by the program's doctrine that a living operator must not read gone (AC20). B contradicts AC20, so it is a recommendation, not a question | LIKELY |
| **S2-Q3, Q5** | Values and sequencing. Genuine owner calls | — |

---

## 6. Other findings

- **C1. Stale pins.** The memo cites `fix-lane 3c3eb618`, `fix-e ff595bba` plus uncommitted work, and
  `blips.ts:202-210`, `presence.svelte.ts:49`, `board.svelte.ts:1222`. At HEAD: `e5122ec4`, `fdeda16b` (clean),
  `blips.ts` about 235–243, and the two board and presence lines point at comments or unrelated code. VERIFIED
  for the commits, LIKELY for the lines. The memo's own rule is *VERIFIED means read at file:line*, so re-pin.
- **C2. The deletions list** (§4.1: `BLIP_*`, `freshness()`, `buddyState`'s skew, `min(fix.at, pressed)`,
  `taken()`, `fixTime`, `Radar.svelte`'s prose number, field-native's `FRESH_SECONDS = 120`) cuts across core, web
  and field-native in one change. Neither the order of work (§8) nor AC12 says which deletions ride with which
  release; `buddyState`'s skew is in `@navcom/core`, which the watchtower also imports. Check the daemon does not
  call `buddyState`.
- **C3. `dating.ts` imports "types only" and is "pure",** but takes `self` and `window` from callers. State
  the one place `self` and `window` are read, so that the box, which has no measured clock, passes `null` and
  gets receipt-anchored reads (the memo implies it; say it).
- **C4. Gate time.** +10 s of properties and under 5 s for the matrix; the 10,000-run nightly for 7 nights runs
  outside the gate. Fine, but AC1's enumeration at 142,296 cases plus stamp steps may be larger than the gate's
  budget. Name its size.

## 7. Verdict, again

**Accept with changes.** The decision (intervals plus one anchor, one function, no per-sender envelope) is
well argued and the sender-step argument against the envelope holds on the fix-e code. Do not send it to stage
L until B1–B4 are answered, F1 and F2 are corrected, and the commit pins are refreshed.

*Top three:* (1) removing the box's stamp window for live events removes the replay defence, and the executor
has its own second window (B1, B3); (2) AC1/P1b and AC12 are falsified by R1/R3 (F1, F2); (3) the box cannot
tell stored from live and mishandles a fast sender's `checked_in_at` today (B2, B4).
