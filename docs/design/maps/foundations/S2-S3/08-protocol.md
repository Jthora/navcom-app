# S2/S3 audit, perspective 08: protocol and distributed systems

**Seat:** the end-to-end dating model. That covers:
- `created_at` (when it was signed) against fix time and receipt;
- what strfry accepts and keeps;
- stored events against live ones;
- clock skew in both directions;
- mixed fleets;
- the box against the phone;
- what "last heard" means when relays hand old copies over again.

**Code read:** `relay/integration` at `0e52c0bf` (the `maps/program` worktree), read-only. Every
file:line below is at that commit unless it says otherwise. `main` (`273b3cc4`) has the older lines
that the audit cites.

**Spike:** `/private/tmp/claude-501/s/156788833184/scratchpad/audit-08/dating-spike.mjs`, run with
`node dating-spike.mjs`. Its full output is `spike-output.txt` beside it, and the scratchpad does
not survive a reboot. The script:
- re-implements today's rules, citing each line it copies;
- runs thirteen timelines through them and through the proposal;
- prints what each surface would show.

It is pure arithmetic, with no build, browser or device.

**Purpose:** the dating model that the fix agents on `maps/fix-freshness` should build into (LF11,
and the peer side of LF4). §6 gives them the interface.

---

## 0. The answer in one paragraph

**Ages travel as intervals, never as instants.** A sender measures every interval on its own clock:
- how long ago the fix was taken (`created_at − fix.at`);
- how long ago the check-in was pressed (`created_at − checked_in_at`);
- how long until they are due back.

Skew cancels inside each interval. The receiver adds each interval to one anchor on its own clock:
**when the signal was sent, as this phone can bound it.**

That anchor is set like this:
- **A live event:** the time this phone received it, but never later than the relay's own window
  allows that stamp to have arrived (strfry takes no ephemeral event more than 60 s behind its
  clock). So no relay can make anybody fresher than their own signature allows, and no sender's
  clock can make them fresher than receipt.
- **A stored event (sent before end-of-stored-events):** its own stamp, never later than receipt,
  marked *about*. **It is never fresh.** If no live event from that sender follows within their
  cadence, they are last-known.

Each person then has **two ages**:
- **heard**: when the phone last spoke;
- **fix**: when the position was taken.

One state table reads both ages: fresh, aging, stale (still on, but the fix is old), and last-known
(silent). Every surface uses that one table: grid, streets, radar, board and the Status rows.

On the sending side, **stamps are written on a corrected clock**. The phone learns its own offset
from the `Date` header of the `/version.json` it already fetches. Where it has no offset, a refusal
that says "ephemeral event expired" re-signs the event with its stamp moved later. Without that, a
phone more than a minute slow cannot get a `Distress` through any relay in the commons.

---

## 1. Findings

Each finding carries a file:line, a spike row or a source. **V** marks VERIFIED and **L** marks
LIKELY.

| # | Finding | Evidence | |
|---|---|---|---|
| F1 | **LF11 confirmed.** Presence ignores whether an event was stored and sets `heard = now` on every event. A phone that died 4 minutes before the screen opened reads *fresh "1s ago"* and stays "out" for 3 more minutes | `presence.svelte.ts:109,129` drops `how.stored`, which `subscribe.ts:56-61,266` supplies. Spike S2 | V |
| F2 | **The buddy nudge's skew is poisoned by stored delivery.** `skewSeconds = heard − at` counts the relay's holding time as clock skew, so the nudge fires 240 s late (T+2640 against T+2400) | `presence.svelte.ts:154-156`, core `presence.ts:247-249`. Spike S2 `nudge@` | V |
| F3 | **LF4, peer side.** The peer map and the Status row date a peer's fix by receipt, so a fix 20 minutes old reads *fresh "29s ago"*. The board side already reads `fix.at` | `blips.ts:147` (`at: p.heard`), `routes/terminal/+page.svelte:334` (`fixAge(p.heard, …)`); board: `board.svelte.ts:1504`. Spike S5a | V |
| F4 | **LC4.** A peer leaves `presence.out` at 180 s and the map draws only `out`, so a dead phone's last position disappears before it can read stale | `presence.svelte.ts:29,38,72`, map `+page.svelte:70`. Spike S1, T+200: *not drawn* | V |
| F5 | **The watch's blips mix two clocks.** `position_at` is on the sender's clock (`said = min(created_at, now)`), while `blips.ts:26` documents it as "in this device's seconds". Two results: <ul><li>a holder whose phone is 10 min fast sees the **whole board hollow**;</li><li>a sender whose phone is 10 min fast understates a frozen fix by 10 min</li></ul> | `board.svelte.ts:1489,1504`, `blips.ts:26,84`. Spike S7a: *stale "630s ago"* for a beat 29 s old. Spike S6: 630 s against a true 1,230 s | V |
| F6 | **LF12 is a different failure on the commons.** <ul><li>Every relay in the commons runs strfry, which refuses an ephemeral event stamped more than 60 s behind its own clock. A phone more than a minute slow is therefore **refused outright**, `Distress` included, not shown stale.</li><li>"Slow phone reads stale" happens only on a relay with no time rules (S4b).</li><li>On the commons the skew that misleads is a **fast** clock, which strfry accepts up to +900 s</li></ul> | strfry `strfry.conf` (`rejectEphemeralEventsOlderThanSeconds = 60`, `rejectEventsNewerThanSeconds = 900`); `src/events.cpp` `verifyEventTimestamp` (`"ephemeral event expired"`, `"created_at too late"`), read 2026-12-22. Commons software: `relay-lists.md:54-61`. Spike S4a/S4b | V |
| F7 | **A phone 61–120 s slow sees a watch that cannot hear it.** <ul><li>The watch state reads *On station*, because the future tolerance is 120 s.</li><li>Meanwhile every `20910` and `20911` it sends is refused with "ephemeral event expired".</li><li>The reason text is kept, but nothing reads it as a clock problem</li></ul> | `watch-state.ts:239` against strfry's 60 s. Spike S11. A grep for `expired` or `too early` in `web/src/lib`, `packages/core/src` and `packages/watchtower/src` finds no handling. `transport.ts:24-58` keeps the reason text | V |
| F7a | The `Distress` screen then says no relay took it (fail-loud holds), but it gives the relay's words and not *"this phone's clock is behind"* | not read end to end | L |
| F8 | **strfry keeps an ephemeral event by its own stamp, not by when it arrived.** A stored copy from a phone 10 min fast is served to new subscriptions until T+900 s (up to T+1200 s at +900). A peer opening at T+840 reads a phone dead 14 minutes as *fresh "1s ago"* | strfry `src/apps/relay/RelayCron.cpp` (`ephemeralCutoff`, `created <= ephemeralCutoff`, every 9 s), read 2026-12-22. The repo's test relay models the same rule: `web/e2e/relay-server.ts:217-221`. Spike S12, S3b | V |
| F9 | **The phone-held board does not clamp the sign-on time; the box does.** `now = event.created_at` feeds `expected_until`, `signed_on`, `routine_due` and `last_contact`. On a phone-held watch, a sender 15 min fast is marked overdue 15 min late. The box clamps to `min(saidAt, now())` | `board.svelte.ts:1487,1551,1553,1561,1569,1573,1620`; box: `watchtower.ts:658`. Spike S13 | V |
| F10 | **The box and the phone board accept different events.** <ul><li>The box drops anything stamped more than 300 s either way.</li><li>The phone board applies everything.</li><li>A sender 10 min fast is fresh on a phone-held board and absent from a box's</li></ul> | `watchtower.ts:934-941`, `config.ts:129`; `board.svelte.ts:1471-1695` has no window. Spike S3a, S6 | V |
| F11 | **LF5.** Waiting items carry a position with no time, so a `Distress` from somebody not on the board gets `at: null`, and `freshness()` returns *fresh* for null: still fresh an hour later | `board.svelte.ts:1678`, `blips.ts:101,53`. Spike S9 | V |
| F12 | **LC3.** Your own blip is always dated now, although `position.current` carries the fix's own `at` | `blips.ts:134`, `position.svelte.ts:145-146`. Spike S10 | V |
| F13 | **`fix.at` and `created_at` may run on different clocks.** <ul><li>Chromium on Android passes `Location.getTime()` through.</li><li>For `GPS_PROVIDER` that time comes from the satellites; other providers usually use the system clock, "which may be incorrect".</li><li>So `created_at − fix.at` can be negative on a phone whose system clock is slow, and old chipsets after a GPS week rollover can report a fix about 19.6 years old</li></ul> | Chromium `services/device/geolocation/android/.../LocationProviderAdapter.java` (`location.getTime() / 1000.0`); Android `Location#getTime()` reference; both read 2026-12-22. Not measured on a device | L |
| F14 | **This phone's own offset can be read with no new request in the browser.** <ul><li>`/version.json` is fetched `no-store`, at most every 5 min, and the service worker never caches it.</li><li>Vercel sends `Date`: measured within about 3 s of this Mac's clock, on two reads 2026-12-22.</li></ul> **In the Android shell** the page is served from the bundle (`webDir: www`), so the read must go to navcom.app cross-origin. That needs `Access-Control-Expose-Headers: Date`, which is absent | `update.svelte.ts:208-215`, `service-worker.ts:82-83`; `vercel.json:30-37` and `curl -sI` show only `access-control-allow-origin: *`; `apps/android/capacitor.config.json` | V (browser), L (shell) |
| F15 | **Seven freshness rules here, and an eighth on the other branch.** <ul><li>`blips.ts:48-50` (60/300)</li><li>`presence.svelte.ts:29,38` (180)</li><li>core `presence.ts:227` (180)</li><li>`internal/last-known.ts:181-187` (one check-in interval)</li><li>`Radar.svelte:8` ("three minutes", in prose)</li><li>`watch-state.ts:225` (300)</li><li>daemon `config.ts:129` (300)</li><li>on `android-field-native` only, `web/src/lib/native/send-fix.ts:41` (`FRESH_SECONDS = 120`)</li></ul> | as listed | V |
| F16 | **A reload, not a reconnect, hands every stored copy over again as new.** <ul><li>A reconnect reuses the same filter with no `since`, and repeats within one subscription are dropped, so reconnects are safe.</li><li>A reload opens a new subscription.</li><li>The board survives this because it dates by stamp; presence does not (F1)</li></ul> | `subscribe.ts:168-177,310-311` | V |
| F17 | **The `Distress` loop's clock can already be injected,** so the corrected clock is a one-line change at the call site | `transport.ts:959` (`opts.clock ?? (() => Date.now())`) | V |
| F18 | **A phone's own clock skew links its throwaway-key wraps.** A relay sees arrival time against `created_at`, and a distinctive offset (say −87 s) is the same on every wrap. Correcting the clock removes that fingerprint | reasoning on `signals.spec.md` §20913 (*"every wrap in one heartbeat carries the same `created_at`"*) | L |

**How the box and the phone date the same events today:**

| | Phone-held board | Box daemon |
|---|---|---|
| Age window | none (F10) | ±300 s, silent drop (`watchtower.ts:934-941`) |
| Stored copies | applied as history, dated by stamp (`board.svelte.ts:1192-1193`) | treated like live; `since = start − window` (`watchtower.ts:992`); repeats dropped across restarts (`watchtower.ts:952-958`) |
| Sign-on time | `created_at`, **unclamped** (F9) | `min(created_at, now)` (`watchtower.ts:658`) |
| Check-in | the press, never later than `min(created_at, now)` (`board.svelte.ts:1495`) | the same (`watchtower.ts:705-708`) |
| Fix | `min(fix.at, press)`, on the sender's clock (`board.svelte.ts:1504`) | kept with no time (`daemon/board.ts:17,38`); the box has no map |

---

## 2. The best approach: "two ages, one axis"

### 2.1 Sender rules (S2 and S3 together)

**S-1. `created_at` is always the moment of signing**, on the corrected clock. This is already the
rule for kept check-ins and fixes (`session.svelte.ts:351-381`; `827a58f6` on
`android-field-native`). Every earlier moment goes inside the sealed payload:
- `position.at`;
- `checked_in_at`;
- `expected_until`.

**S-2. A corrected clock** (`signedNow()` in core) is used for every stamp the phone writes: the
same correction for `created_at`, `fix.at` and `checked_in_at`, so the intervals hold.
- **The offset:** from the `Date` header of `/version.json` (F14). Take the mid-point of the request
  and keep it only if the round trip is under 5 s.
- **When it is applied:** only when two reads at least a minute apart agree within 10 s and the
  offset is over 30 s. Never more than 900 s.
- **Ground truth beats it:** the relay's own reason. Drop the correction at once on any
  `created_at too late`.

**S-3. Retry on refusal**, where there is no offset yet. A publish refused with `ephemeral event
expired` or `created_at too early` is signed again at once with the stamp moved later by +120 s,
then +300, +600 and +840. **Spike S11 shows the bound:**
- every slow clock from 61 to 900 s gets through;
- the stamp ends at most 239 s ahead of true, inside the box's 300 s window and strfry's 900 s;
- the step that worked becomes the phone's provisional offset, so the next send needs no retry;
- the phone says so: *"this phone's clock is about N minutes behind; set automatic time"*.

The direction `clock.ts:23-27` calls undetectable (a clock running ahead) becomes detectable both
by `Date` and by a relay's `created_at too late`.

**S-4. Fixes keep their own time** through coarsening and every re-send. Today that holds at
`position.svelte.ts:145-146` and `session.svelte.ts:379-380`.
- The Android path falls back to `Date.now()` when a native fix has no time
  (`internal/api.ts:46`). That makes a time-less native fix read fresh, so the native producer must
  always give one. **L**
- **S3:** the threshold for having moved should be `max(15 m, accuracy)`, decided on the sending
  side.
- **S3:** the ring's accuracy should travel as an additive, bucketed `acc_m` (10, 25, 50, 100 or
  250 m) on exact fixes. It should not replace `precision_m: 0`, because `fixDue`'s exact branch
  depends on that value (`session.svelte.ts:304-305`).
- **S3:** hysteresis at cell edges is decided on the sending side. On the wire it means fewer
  `position` sends while a coarse cell flaps, because coarse fixes are compared by equality
  (`session.svelte.ts:306`).

### 2.2 Receiver rules (one pure core module, used by presence, the board, blips and Status)

**R-1. The anchor** (`sentAt`):
- **Live:** `min(recv, stamp + back + 15)`.
- **Stored:** `min(recv, stamp)`, marked *about*.

Where:
- `stamp = created_at + self`, and `self` is this phone's offset: measured (S-2); otherwise the
  fleet bound (R-5); otherwise 0.
- `back` is the relay's acceptance window. For strfry it is 60. For an unknown relay it is `∞`,
  which means receipt.

**R-2. A fix's time** (`fixAt`): `anchor − clamp(created_at − fix.at, 0, 86 400)`.
- Without `fix.at` (an older build), use the anchor and mark it *sent*, not *taken*. The spike's S5b
  is the residual: an older client's frozen fix still reads fresh, labelled *sent*.
- Past the 86 400 s floor, say *"fix time unknown"* (invariant 7: blank reads unknown).

**R-3. Deadlines as what is left:**
- `until`: `anchor + (until − created_at)`;
- `expected_until`: `anchor + expected_duration`;
- `routine_due`: `press + interval`, with the press dated as in R-2.

This removes F9 and F2, and `buddyState`'s separate `skewSeconds` with them.

**R-4. Two ages per person, one table** (the numbers belong to the S2 reconciler):

| | heard < 300 s, **live** heard since this screen opened | heard ≥ 300 s, or only stored copies past the cadence |
|---|---|---|
| fix < 60 s | **fresh** | **last-known** (hollow, with its time) |
| fix 60–300 s, or only stored | **aging** | last-known |
| fix ≥ 300 s | **stale**: *still on; position from N min ago* (LF4) | last-known |

- The cadence is 90 s for peers (a 60 s beat) and 270 s for the watch (`FIX_STILL_SECONDS` 240,
  plus 30).
- A person stays last-known until they stand down, the watch closes or the phone wipes, never past
  that (C27). This gives LC4 its home.
- Your own blip uses the same table: heard is always now, fix comes from `position.current.at`,
  plus the denied and unavailable states (`position.svelte.ts:110-123`).

**R-5. The fleet bound, optional.** Where this phone has no measured offset and the relay window is
known: if two live beats keep their gap (Δstamp ≈ Δreceipt, ≥ 30 s apart) and still sit more than
`back + 15` s behind this clock, then **this phone is fast** by at least that much. That stands in
as `self`, and the phone says so.
- A relay's burst of old copies squeezes the gaps, so a burst cannot fake it.
- S7b shows it rescuing a holder 10 min fast who is offline.
- S8b shows it refusing to be fooled by a single replayed copy.

**R-6. Flags, once per person, never per tick** (the anti-pattern table on notifications):
- *"their clock is ~N min ahead"*, from a live sample with `self` known;
- *"a copy a relay held, signed N min before it arrived"*, which on strfry cannot be a slow clock;
- *"this phone's clock is at least N s fast or slow"*.

**R-7. One acceptance window for the box and the phone board.**
- The phone board takes the box's `max_event_age_seconds` rule (±300 against the anchor, not the
  raw stamp).
- It drops what the box drops, and says so in the night log, as the box's log does.
- Both read sign-on times by R-3. The box's `min(saidAt, now)` already is R-1 for a live event with
  `back = ∞`.

**R-8. Waiting items** (`Distress`, `Assist`) carry `position_at` by R-2. LF5's null goes away.

### 2.3 What the spike shows

The output is condensed. *Today* is the re-implementation at `0e52c0bf`.

| Scenario (T = sender's last word) | Peer map today | Watch map today | Box today | Proposed (both maps) |
|---|---|---|---|---|
| S1 live, the phone dies; T+200 | **not drawn** | aging 200 s | accepted | aging · heard 199 s |
| S1, T+400 | not drawn | stale 400 s | — | **last-known** · 399 s |
| S2 the screen opens at T+240 (stored copy); at T+241 | **fresh "1s ago"**, nudge T+2640 | aging 241 s | — | aging · heard *about* 241 s, nudge T+2400 |
| S3a sender +600 s, live | fresh | fresh | **dropped (−599 s)** | fresh, *"their clock ~10 min ahead"* |
| S3b sender +600 s; the screen opens at T+840 | **fresh "1s ago"** | aging 241 s (truly 841) | — | aging *about* 241 s, then **last-known at T+935 by cadence** (residual, §3 X7) |
| S4a sender −600 s, strfry | **nothing: refused** | nothing | nothing | (S4c) signs on the corrected clock: fresh |
| S4b sender −600 s, a relay with no rules | fresh | **stale 630 s** (LF12) | dropped | fresh, *"their clock ~10 min behind"* |
| S5a fix 20 min old, phone alive | **fresh "29s ago"** | stale 1,230 s | accepted | **stale (on, old fix)** · heard 29 s · fix 1,229 s |
| S6 fix 20 min old, sender +600 s | fresh | stale **630 s** | dropped | stale (on) · fix **1,229 s** |
| S7a holder's clock +600 s, offset measured | — | **stale 630 s (whole board)** | — | fresh · 29 s |
| S7b the same, never measured | fresh | stale 630 s | — | fresh, *"this phone's clock is at least 526 s fast"* |
| S8 reload at T+200; a syncing relay forwards the copy at T+240 | **fresh "1s ago"** | aging 241 s | accepted | aging 166 s, last-known at T+375; *"a copy a relay held"* |
| S9 a `Distress` off the board, fix 30 s old, at T+3600 | — | **fresh (at null, forever)** | — | last-known · fix 3,629 s |
| S10 self, GPS lost, at T+600 | **fresh "0s ago"** | | | stale · your fix 600 s |
| S13 sign-on from a phone +900 s; due back | | **T+8100** (phone-held board) | T+7201 | T+7201 |

**The bounds the proposal keeps:**
- **No relay can make anybody fresher** than 75 s after their own stamp.
- **No sender can make themselves fresher** than this phone's receipt.
- **A stored copy is never fresh.**
- What remains unknowable is named and bounded in §3 X7.

---

## 3. Risks

### R: robustness

- **R1. A wrong `Date`** from a captive portal, a proxy or an edge with a bad clock would put a
  wrong offset into every stamp. Guarded by the agreement rule and the 900 s cap in S-2, and by the
  relay's own reason, which beats `Date`: a `created_at too late` removes the correction at once.
- **R2. A relay's window changes.** A commons relay could change software or settings, leaving
  `back` wrong.
  - An unknown relay gets `∞` (receipt), which is today's behaviour.
  - The conformance check (`packages/watchtower/src/relay/conformance.ts`) gains two probes: an
    ephemeral event at −70 s must be refused and one at +600 s accepted.
  - The commons table already records each relay's software (`relay-lists.md:54-61`).
- **R3. The phone's own clock steps backward** in the middle of a session (an NTP correction, or a
  person changing it). Every anchor on the old axis then reads too fresh, the dangerous direction.
  - Detect it on the existing tick: wall-clock progress more than 2 s behind monotonic progress
    means the clock stepped back, so shift the anchors by the step.
  - Never measure ages with `performance.now()`. On Linux and Android, `CLOCK_MONOTONIC` does not
    count suspended time, so a phone asleep for 10 minutes would read 10 minutes fresher. **L**
    (`clock_gettime(2)`; Chromium's TimeTicks on Android).
- **R4. The fleet bound** (R-5) can be fooled by a steady stream of replays from a single sender,
  each one forwarded at its own beat. That stream can be built, but only by a relay replaying a
  whole minute-paced history. R-5 is optional; leave it out if the reconciler judges the residual
  worse than S7b.

### E: errors and reporting

- **E1. Classify refusal reasons** in `transport.ts` beside `whatFailed`:
  - `ephemeral event expired` or `created_at too early` means this phone is behind;
  - `created_at too late` means it is ahead.

  It reaches the `Distress` screen and Setup in plain words, once.
- **E2. Close the F7 gap with S-3, not by tightening the tolerance alone.** Dropping the future
  tolerance to 60 s would make a 61–120 s slow phone read Dark, which is safe, but it would leave
  that person without a watch for a reason fixable in thirty seconds (`watch-state.spec.md:53-65`
  says the same). The retry keeps the `Distress` moving, and the words say why.
- **E3.** Every flag is said once per person per holding, and none of them is an alarm. A clock
  disagreement never changes anybody's status, and never makes anyone overdue or in distress.

### X: edge cases

- **X1. GNSS time against system time** (F13). The receiver clamps `Δ ≥ 0` and uses an 86 400 s
  floor. A device run should log `fix.timestamp − Date.now()` on the Redmi, with GPS and with
  network location (§5).
- **X2. A mixed fleet.**
  - An older build's fix has no `at` (S5b). The watch already marks older builds by name, from
    `build` on the sign-on.
  - Peers cannot: the `20913` payload carries no build. Adding `build` there (additive, sealed,
    about 60 B) lets a peer say *"time taken unknown (older NavCom)"*.
  - **The two branches differ in two places.**
    - In the shared files, only `board.svelte.ts`'s private-team copy differs between
      `integration` and `android-field-native`, and both read `fix.at` by `min`.
    - The native path that sends fixes (`web/src/lib/native/`) exists **only** on
      `android-field-native`. It clamps `at ≤ now` (`native/fix.ts:44` there) and adds its own
      120 s threshold.
    - When the branches merge, that path must use `signedNow()` and R-2's floor, as the page does.
- **X3. Handover.** A new holder's board takes the stored history, and restated sign-ons arrive
  live within seconds. The 270 s cadence covers the position beat.
- **X4. Several relays.** The first receipt is the anchor. A repeat from another relay adds where
  the event was heard and never refreshes heard (`subscribe.ts:171-173`, correct today).
- **X5. A watch on a box.** The box keeps no fix time (`daemon/board.ts:17,38`). Leave it that way
  while it has no map. If a box ever hands over its board, it must carry `position_at` by R-2.
- **X6. Ordering against dating.** `created_at` still orders one sender's own events (that sender's
  clock is consistent with itself), and orders watch-state claims (`board.svelte.ts:1222`).
  Ordering is not dating, and the model leaves it alone.
- **X7. The residual nobody can close.** A stored copy from a sender whose clock runs fast, with no
  live beat from them, has no datable send time (S3b). It is bounded:
  - it reads *about*;
  - it is never fresh;
  - it falls to last-known within the cadence (90 s for peers, 270 s for the watch).

  The test relay already reproduces it (`relay-server.ts:217-221`, `skew=`).

---

## 4. Cost

| | |
|---|---|
| **Code** | <ul><li>One core module (`dating.ts`: `sentAt`, `fixTakenAt`, `remaining`, `freshnessOf`, the one threshold table, relay windows): about 2.5–3.5 kB minified, about 1.2 kB gzip. **L**, to be measured with `npm run verify`'s `budget.mjs`.</li><li>It deletes about 0.3 kB: `buddyState`'s skew, the presence cutoffs, and `blips.ts`'s `freshness`.</li><li>**It must stay out of the root console's 60 kB bundle** (58.5 kB used): import it only where the terminal needs it</li></ul> |
| **Sender** | <ul><li>About 0.6 kB: `signedNow()`, the `Date` read inside `readDeployed` (`update.svelte.ts:215`), and the retry ladder.</li><li>The `Distress` loop's clock is already injectable (F17)</li></ul> |
| **Wire** | <ul><li>Zero required: `position.at` already exists.</li><li>Optional, both additive and sealed: `acc_m` at about 12 B; `build` on `20913` at about 60 B</li></ul> |
| **Requests** | <ul><li>None new in the PWA.</li><li>The Android shell: one cross-origin read of navcom.app `/version.json`, at most every 5 min while online.</li><li>Plus one header in `vercel.json`: `Access-Control-Expose-Headers: Date`</li></ul> |
| **Floor-device time** | O(people) arithmetic per tick, with at most a few hundred entries: microseconds against the Redmi's 17 ms frame (M5) |
| **Battery** | No new timers. The model allows a further saving: schedule the next state change (the minimum over people of `heard + 300`, `fix + 60`, `fix + 300` and `listening + cadence`) instead of re-sending every source every 5 s (LF23) |
| **Hosting** | $0 |
| **Time** | About 1.5 days for core and property tests; about 1 day to wire presence, the board, blips and Status; about 0.5 day for the sender's corrected clock and reason classifier; about 1 day of chaos-relay journeys |

---

## 5. The measurement that proves it

### On the logic: the spike becomes a core property test

Sample:
- sender skew from −60 to +900 s;
- receiver skew from −900 to +900 s, measured or not;
- fix age;
- live or stored delivery;
- replay and sync.

Assert:
1. **Never fresh** when the true age is 135 s or more on a live path, nor on any stored path.
2. **Fix-age error** of at most latency plus 2 s when `fix.at` is present.
3. **Nobody disappears** before last-known (LC4).
4. **One table:** every surface's state comes from `freshnessOf`, checked by importing each surface's
   mapper.

### On the built artifact: chaos-relay journeys

These run with `web/e2e/relay-server.ts` (`strfry`, `skew=`, `replay=`; `25af707d`):
- **LF11:** a peer whose phone stopped 4 minutes before the page opened reads aging or last-known,
  never *fresh*.
- **LF4, peer side:** a frozen fix reads *still on; position from 20 min ago* on the peer map **and**
  the Status row.
- **F7:** a page whose clock is set 90 s behind (through the page's clock override) gets a
  `Distress` to the seeded watch through strfry's rules within 3 s, and says its clock is behind.
- **S7a:** a holder whose clock is set 10 min ahead sees the board fresh and is told the clock is
  fast.
- **LF5:** a `Distress` from off the board carries its fix's age.
- **R-7:** a sender 6 min ahead is dropped by the phone board and by a local box alike, and both
  logs say so.

### On the device

- **The Redmi A3,** with automatic time off and the clock set −90 s, then +600 s:
  - a `Distress` reaches a watch on the test relay with strfry's rules;
  - the flags appear.
- **Where the fix's time comes from** (X1): log `fix.timestamp − Date.now()` on the Redmi with GPS
  only and with network location only.

**Thresholds to pass:**
- 0 property violations;
- 6 of 6 journeys;
- `Distress` delivery under a −90 s clock: 100%, in 3 s or less.

---

## 6. The model the fix agents should build into

**For LF11 and the peer side of LF4 on `maps/fix-freshness`.**

The full module can come later. The minimum fix must already **be** the model, so it is not
rewritten:

```ts
// presence.svelte.ts onevent: take the third argument subscribe.ts already passes.
onevent: (event, url, how) => {
  const recv = Math.floor(Date.now() / 1000);
  // R-1. Strfry commons: back = 60. Until `self` exists, 0.
  const sent = how.stored ? Math.min(recv, read.at) : Math.min(recv, read.at + 60 + 15);
  // keep { at: read.at (ordering only), heard: sent, live: !how.stored, fixAt, untilLeft }
  //   fixAt     = sent - clamp(read.at - payload.position?.at, 0, 86400), or sent marked 'sent'  (R-2)
  //   untilLeft = payload.until - read.at                                                       (R-3)
}
```

**What the fix must do:**
- `blips.ts:147` and `+page.svelte:334` read `fixAt`, not `heard`.
- `presence.stateOf` reads `untilLeft` and drops `skewSeconds`.
- A stored-only peer is **never fresh**.
- `out` stops cutting at 180. A peer stays drawn through last-known, and the S2 reconciler owns the
  numbers.

**What the fix must not do:**
- **Learn skew from a stored copy.**
- **Set `heard` to a stored stamp without `min(recv, …)`.** A fast sender's stamp would then be in
  the future, which is F8.
- **Persist `heard`, offsets or fixes.** Presence is never persisted (`signals.spec.md` §20913, C27).

---

## 7. The two alternatives rejected

1. **Receipt only:** date everything by when this phone received it, and use `created_at` only to
   order. This is what presence does today.
   - Rejected: a stored copy reads *just heard* (F1, S2), and a syncing relay can re-date anybody
     (S8).
   - A frozen fix needs a time from the sender anyway (F3).
   - The spec has already moved held check-ins off receipt (`signals.spec.md` §`routine`).
2. **Sender instants, clamped, plus a skew tolerance:** this is the board today
   (`min(created_at, now)`, `min(fix.at, said)`).
   - Rejected: a fast holder hollows the whole board (S7a).
   - A fast sender understates a frozen fix by their skew (S6), and moves deadlines later by up to
     15 min (F9).
   - It cannot tell *still on, old fix* from *silent*.
   - The fixes that clamp keep multiplying (`min` at `board.svelte.ts:1489,1495,1504,1553`;
     `watchtower.ts:658,706`), which the anti-pattern table calls *one idea restated many times*.

**Considered and dropped:**
- **A receipt time stamped by the relay.** No NIP carries one, and it would need a NavCom relay to
  carry operator traffic, which doctrine excludes (`relay-lists.md`, 2026-10-08).
- **Keeping each peer's clock offset between sessions.** It costs storage of something about each
  person and buys nothing: a stored copy from a fast sender is undatable without a live beat either
  way (X7).

---

## 8. Doctrine notes

- **Invariant 7 is the whole subject.** *Blank reads unknown* becomes *"fix time unknown"* (R-2's
  floor), never fresh (F11).
- **`attestation.md:30` already covers this.** Weight is *"derived from method and age — never
  asserted by the author"*. A fix is a claim about position whose weight is its age, and the model
  is that rule in seconds. It adds no rule. It **deletes** four:
  - presence's 180 s;
  - `buddyState`'s skew;
  - `at: null` reading as fresh;
  - the private clamps.
- **Invariant 3.**
  - The map's *heard* axis means **the phone is on**. It must never feed `last_contact`, a check-in
    or anything overdue; `signals.spec.md` §`position` already says a position is not contact.
  - Label it *"phone last heard"*, never *"last contact"*.
  - Silence reads last-known, never in trouble.
- **Invariant 2.**
  - F7 fails loudly today, but with the wrong reason.
  - The retry ladder (S-3) must never become a silent loop. Each step is reported in the attempt's
    *why*, and the existing *"no relay took it"* remains the last word.
  - Nothing here borrows the `Distress` channel.
- **Invariant 1.** Dating records concern operators only, in memory with the board. Nothing about
  the people being served is involved.
- **C27 and "Persist the board" (anti-pattern).** A last-known mark lives exactly as long as the
  board or presence does, and is gone at stand-down, at the close or at a wipe. It is never written.
- **Privacy.**
  - The `Date` read rides a request the app already makes, and leaves nothing new on any server.
  - A corrected clock **removes** a device-specific skew fingerprint from the throwaway-key wraps
    (F18).
  - `acc_m` is bucketed so it fingerprints nothing.
- **Alarm fatigue.** Clock flags are said once and never escalate (E3).

---

## 9. Confidence

| Part | Confidence | Why |
|---|---|---|
| Findings F1–F12, F14–F17 | **High** | Code read at the line, with strfry's source and the spike |
| The model (S-1–S-4, R-1–R-4, R-7, R-8) | **High** | Every scenario in the spike improves or stays the same, and the residual is named (X7) |
| F13 and X1 (where the fix's time comes from on a device) | **Medium** | Source-cited, not measured |
| F14 in the Android shell | **Medium** | The CORS header is inferred from the curl and the Capacitor configuration |
| R-5, the fleet bound | **Medium-low** | It works in the spike but has a constructible fool (R4). Optional; the reconciler should weigh it against S7b |
| Cost in bytes | **Medium** | Estimated, not built |
