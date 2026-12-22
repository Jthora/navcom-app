# S2 and S3: perspective 09, safety-critical systems

**Written 2026-12-22.** One of twelve perspectives in the technical audit of foundations S2 (freshness
and dating) and S3 (position) ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3, §4A).

**This seat covers:**
- a failure-mode and effects analysis (FMEA) of the pipeline from GPS to the watch's screen, with the
  Distress path first;
- the S2 state table, with exact transitions;
- the property tests and built-artifact tests that hold it.

**Ref read:** `origin/relay/integration` = `maps/program` = `0e52c0bf` (2026-12-18). Lines are cited at that
commit. Where `origin/relay/android-field-native` (`827a58f6`) differs, it is named.

**Conventions.**
- Every finding carries file:line, a measurement with its script, or a cited primary source.
- Each is marked **VERIFIED** or **LIKELY**.
- Nothing here was built, deployed or run on a device. The spike is two pure scripts run with
  `node --experimental-strip-types`: 0.8 s and 0.4 s on this Mac.
- The scripts are in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-09/`. They are reproduced
  in the appendix, because that folder will not last.

**Severity scale (this seat's):**

| Sev | Means |
|---|---|
| **4** | A Distress is mislocated, misdated, or missing from a surface the watch uses |
| **3** | An operator's position or its age is misread by the watch or a peer, or a Distress is left with no position |
| **2** | Noise that erodes trust in the picture: the alarm-fatigue class |
| **1** | Wording |

---

## 0. Three recommendations

1. **Fix the watch's Distress card before anything else in S2. It is a Tier 1 defect the audit did not
   list.**
   - The card dates the fix a Distress carries by when the watch *received* it, not when the phone took it.
     `fixOf()` reads `w.position` with `w.before ?? w.at` (`watch/+page.svelte:307-308`), which is
     receipt (`board.svelte.ts:1688`). It ignores `Position.at`, which the sender already fills from
     `fix.timestamp` (`position.svelte.ts:145`) and sends in the Distress (`session.svelte.ts:1151`).
   - Each retry is re-signed now (`transport.ts:386-397`). Each one becomes its own card
     (`board.svelte.ts:1667-1693`, `watch/+page.svelte:580`). An unanswered Distress retries every 80 s at
     most (`transport.ts:954-955`).
   - **So while a Distress is unanswered, its newest card always says the fix is at most about 80 s old,
     whatever its real age.** A phone that lost GPS underground 30 minutes ago reads "40 s ago" on the
     card. The map screen beside it reads 30 min, because the board's entry honours `at`
     (`board.svelte.ts:1504`). The audit's LF4 note "board side fixed" is true of the board and not of
     the card. VERIFIED.
2. **Make S2 one pure dating function and one five-state table, used by every surface.** Today four
   surfaces date the same fix four ways, and the exhaustive model (§3) shows what each costs.
   - **The rule.** The sender puts the fix's time on its own system clock. The reader translates it with
     the lower envelope of observed clock offsets from that sender's *live* messages, capped at the
     project's own 120 s tolerance. Stored copies teach the reader nothing about the clock. No fix is
     ever dated later than it arrived.
   - **What it holds** across 142,296 clock, transit and age cases:
     - nothing is shown younger than its own phone said it was (0 cases);
     - nothing is shown more than 5 s (the transit time) younger than its truth while the clock reads as
       checked (0 cases);
     - where the clock cannot be checked, the screen says so.
   - Today's card fails the first in 87,868 of the same cases, and shows a fix that is 300 s or older in a
     fresher band in 59,216.
   - **The table** is: unknown, fresh, aging, stale and last-known. The alarm sits on its own channel and
     never takes the fix's fading.
3. **Make "exact" mean "not rounded", not "precise", and say the radius honestly.**
   - `gridFor('exact', accuracy ≤ 500)` returns 0 (`position.svelte.ts:50-53`). The card then prints the
     fix to six decimals as "exact" (`fix.ts:20-27`), and no ring is drawn (`Radar.svelte:85`).
   - In a Distress sent from indoors with 400 m accuracy, the watch is handed a point labelled exact that
     is up to 649 m off at 95%.
   - Both the W3C spec (CRD 2026-12-22, §6.6) and Android give `accuracy` as a 68% radius. The honest
     radius is the grid's half-diagonal plus 1.621 × accuracy.
   - Carry `accuracy_m` as an additive field, so old readers are no worse than today. VERIFIED (code,
     measured).

---

## 1. FMEA: from GPS to the watch's screen

Each row gives:
- **Failure**, and **mechanism** (file:line);
- **Belief**: what the watch, or a peer, then believes;
- **Det.**: what lets a person notice today;
- **Sev**;
- **Occ.**: how often it occurs;
- **Inv.**: the invariant at stake;
- **Mark**.

### 1a. The Distress path

| ID | Failure and mechanism | Belief | Det. | Sev | Occ. | Inv. | Mark |
|---|---|---|---|---|---|---|---|
| **D1** | **A stale fix in a Distress is shown as current on the card.** `fixOf` dates `w.position` by receipt (`watch/+page.svelte:307-308`, `board.svelte.ts:1688`) and ignores `position.at` (sent: `position.svelte.ts:145`, `session.svelte.ts:1151`). Card: `fixAge(f.at, nowS)` at `:968` | "Raven at 40.7506, −73.9935, 0s ago" for a fix taken when GPS was lost | None. The map screen shows the true age, and nothing compares the two | 4 | Common: indoors, underground, a locked phone | 7, 2 | VERIFIED. Model §3: 59,216 of 142,296 cases show a fix ≥ 300 s old fresher; worst 11,000 s |
| **D2** | **Retries reset the card's age.** Each attempt is re-signed (`transport.ts:386-397, 1623`). Each is its own `Waiting` (`board.svelte.ts:1667-1693`) and card (`watch/+page.svelte:580`). Retry every ≤ 20 s + 60 s (`transport.ts:954-955`) | The newest card always says the fix is ≤ ~80 s old | None | 4 | Every unanswered Distress | 7, 2 | VERIFIED |
| **D3** | **The card prefers the Distress's starting fix over a newer one.** The payload is built once (`session.svelte.ts:1148-1151`). Position beats continue (`session.svelte.ts:393-414`) and move the board entry (`board.svelte.ts:1606, 1622`). `fixOf` takes `w.position` first | Card and map disagree on *where*. The card's older place is labelled newer | Only by comparing screens | 4 | A person moving, or moved, during a Distress | 7 | VERIFIED |
| **D4** | **A Distress from somebody not on the board reads fresh forever** (LF5). `at: null` (`blips.ts:101`). `freshness()` returns fresh for null (`blips.ts:53`). The readout says "a place on record" (`map/+page.svelte:437`) | A person in Distress is described as a directory place, always fresh | None | 4 | A Distress heard before the sign-on: a new watch, a reload | 7 | VERIFIED. Model: `offBoard` worst 97,200 s |
| **D5** | **A Distress with no fix is absent from the map screen.** `watchBlips` skips it (`blips.ts:91`). The list is built from blips (`map/+page.svelte:65-70, 97`). Only the Watch screen shows its area (`watch/+page.svelte:964`) | The map holds no Distress | The Watch screen, if open | 3 | Whenever sharing is off or no fix was taken | 2 | VERIFIED |
| **D6** | **The alarm fades with the fix.** On the radar the whole blip group goes to 0.6 opacity when stale (`Radar.svelte:115`), alarm ring included (`:91`). On the streets, stale is tested before distress, so the dot takes the ground colour (`streets.ts:243-246`). The red ring layer survives (`streets.ts:229-233`) | A Distress looks as if it is winding down: the very thing `watch/+page.svelte:972-978` forbids a bar to imply | Partial: the ring stays on the streets | 3 | Every Distress older than 300 s | 2 | VERIFIED |
| **D7** | **A slow sender clock, 61–120 s.** strfry's defaults refuse an ephemeral event stamped more than 60 s before the relay's clock (`rejectEphemeralEventsOlderThanSeconds = 60`, [strfry.conf](https://raw.githubusercontent.com/hoytech/strfry/master/strfry.conf), read 2026-12-22). The phone's own check tolerates 120 s (`CLOCK_TOLERANCE_SECONDS`, `watch-state.ts:239`), so it reads the watch as heard. Every 20910/20911/20913 it sends is refused at strfry relays, and the project names `relay.damus.io` and `nos.lol` as such (`session.svelte.ts:318-321`) | The watch never hears the Distress from those relays | Each attempt reports its refusals (inv. 2 holds), but not as *your clock* | 4 where all of a list is strfry | Uncommon | 2 | LIKELY: needs perspective 8's relay trace |
| **D8** | **An exact fix with poor accuracy is labelled exact.** `gridFor('exact', ≤ 500 m)` is 0 (`position.svelte.ts:50-53`). Six decimals (`fix.ts:21`), "exact" (`fix.ts:26`), no ring (`Radar.svelte:85`) | A doorway, for a fix up to 809 m wide at 95% | None | 4 in a Distress | Common indoors and on cell fixes | 7 | VERIFIED. `position.out` §2 |
| **D9** | **The watch's own clock jumps** (an NTP correction, or a person setting it). Every age is `Date.now()` minus a stored wall time (`board.svelte.ts:1489, 1688`; `map/+page.svelte:37, 57`) | A jump back of N makes every age N younger | None | 3 | Rare | 7 | LIKELY |
| **D10** | **A relay replays an old Distress after end-of-stored-events.** It is read as raised now (`board.svelte.ts:1688`). The phone's board has no age window, unlike the node's (`signals.spec.md:654-661`) | A new Distress (fix age right: dated in the sender's frame) | It fails loud: a false alarm, not a silent one | 2 | Rare, adversarial | 2 (fails loud) | VERIFIED |
| **D11** | Escalation is position-blind. `escalation/executor.ts` never reads `position`, and the pager holds no key (`pager/index.ts:18-23`) | — | — | — | — | 2 | VERIFIED. **A boundary to keep:** nothing in S2 or S3 can impair the ladder while this holds |

### 1b. Operators and peers

| ID | Failure and mechanism | Belief | Sev | Inv. | Mark |
|---|---|---|---|---|---|
| **P1** | **Peers date a fix by receipt** (LF4, the peer side). The heartbeat carries `position.current` with its `at` (`session.svelte.ts:726-735`, every 60 s per `presence.svelte.ts:182-188`). The reader uses `at: p.heard` (`blips.ts:147`) | A buddy sees a 30-minute-old fix as under a minute old | 3 | 7 | VERIFIED. Model `peerToday` |
| **P2** | **Stored presence is read as just heard** (LF11). `onevent` drops `how.stored` (`presence.svelte.ts:109`, `subscribe.ts` `LiveParams.onevent`), and `heard = now` (`:129`). strfry keeps ephemerals 300 s (`ephemeralEventsLifetimeSeconds`, ibid.) | On opening, up to 5 minutes of silence reads as now. The skew estimate `heard - at` (`:156`) is inflated by the same amount | 3 | 7, 3 | VERIFIED. The audit had this as LIKELY; the mechanism is in the code |
| **P3** | **A peer vanishes at 180 s** (`presence.svelte.ts:72-75`), before stale at 300 s (`blips.ts:48`) (LC4) | A dead phone's last place is gone: the most important point for whoever goes looking | 3 | 7 | VERIFIED |
| **P4** | **Self is always 0 s** (`blips.ts:134`). A later good fix never clears `unavailable` or `denied` (`position.svelte.ts:140-146`) (LC3) | The operator believes they are followed live. The module's own header calls that "misled about the one thing that would matter" (`:17-20`) | 3 | 7 | VERIFIED |
| **P5** | **Two clocks in one age.** A GPS-provider fix carries satellite time, and other providers "most commonly the device's Unix epoch time system clock (which may be incorrect)" ([Android `Location.getTime()`](https://developer.android.com/reference/android/location/Location), read 2026-12-22). `created_at` is the system clock | On a phone whose clock is wrong, `created_at − fix.at` is off by the clock's error. The model's raw sender understates by 320 s even with a checked clock | 3 | 7 | LIKELY that Chromium passes `getTime()` as `timestamp` |
| **P6** | **The board dates by the sender's clock** (`board.svelte.ts:1489, 1504`) (LF12) | Slow sender: stale on arrival, and today invisible on the streets (LF3). Fast sender: silently younger, by up to 1,100 s within the skews strfry accepts | 3 | 7 | VERIFIED. Model `boardToday` |
| **P7** | **The coarse label under-claims** for accuracy of 150–499 m. The label says 500 m; the honest 95% radius is 597–1,163 m | A ring smaller than the truth | 3 | 7 | VERIFIED. `position.out` §2 |
| **P8** | **Coarse cells flap at their edge** (LF13). Somebody standing still on a line makes 30 jumps of 500 m an hour. The share of fixes in each cell gives their distance to the line to metres. A per-sign-on grid offset (the audit's C10 owner option) does not hide the line: one cell centre fixes the grid's phase | Movement that did not happen, and "coarse" leaking to ~10 m along one axis | 3 | 7; the operator's own choice of precision | VERIFIED. `position.out` §3, §5 |
| **P9** | **"Moved" at 15 m sits inside GPS wander** (`session.svelte.ts:289`) (LF14). At 20 m accuracy (68%), 72% of the 15 s beats of a still phone are sent as moves | A trail nobody walked (`board.svelte.ts:197-203`) | 2 | 7 | VERIFIED. `position.out` §4 |
| **P10** | **Location is asked for at launch, unasked** (`routes/+page.svelte:445`) (LC6). Android: deny twice, and "the user will no longer see the system permissions dialog … considered a permanent denial" ([requesting permissions](https://developer.android.com/training/permissions/requesting), read 2026-12-22) | Sharing chosen later at sign-on gets no fix, and a later Distress carries an area only | 3 | 9, 2 | LIKELY: the chain is documented and was not run on a device |
| **P11** | **Denied and not shared look the same on the watch.** `share_position: position.current !== null` (`session.svelte.ts:492`) | "Not shared" when the phone refused | 2 | 7 | VERIFIED |
| **P12** | **Killed app or frozen page.** The board ages correctly to hollow. But there are only three states (`blips.ts:52-56`), so 6 minutes and 6 hours look the same | No last-known | 2 | 7 | VERIFIED |
| **P13** | **The wrong extract under a Distress** (LF1). The blip is right and the streets are blank or wrong | Context missing | 2 | — | VERIFIED by the audit. Belongs to S4 |
| **P14** | **`ago()` rounds** (`heard-copy.ts:52-57`). 2 h 29 min 59 s reads "2 h": up to 1,799 s younger. It never crosses a band | A last-known fix looks newer than it is | 2 | 7 | VERIFIED. Model §3 |
| **P15** | **"Three minutes" in the docs** (`map.md:1061`, `Radar.svelte:7-8`, test name `map.test.ts:53`) against 300 s in code (`blips.ts:48`) | — | 1 | — | VERIFIED |

---

## 2. The S2 state table, and S3's rules

### 2a. The dating rule: one function, used by every surface

**Sender** (S3's side of S2):
- At the `watchPosition` callback, the page records three things:
  - `wall0 = Date.now()`;
  - `mono0 = performance.now()`;
  - `age0 = clamp(wall0 − fix.timestamp, 0, maximumAge)`.
- When it sends, it computes `age = age0 + max(Date.now() − wall0, performance.now() − mono0)` and sends
  `at = floor(created_at − age)`.
- **Why the larger of two clocks:**
  - The wall clock can jump back.
  - `performance.now()` on Android likely stops during deep sleep. It derives from `base::TimeTicks`, on
    `CLOCK_MONOTONIC`, per Chromium's `time_android.cc`; LIKELY.
  - Each can undercount; their maximum undercounts only if both do at once.
- **Why clamp to `maximumAge`:** `fix.timestamp` may sit on the satellites' clock (P5). This puts `at`
  on the same clock as `created_at`, which is what makes the age-at-send free of skew.
- **No wire change.** `at` already exists ([core `Position.at`](../../../../../packages/core/src/events/signal.ts)).
  Field-native's `positionFromFix` takes the same min with `now` (`web/src/lib/native/fix.ts`, `827a58f6`).

**Reader** (the board, the card, the map, the radar, peers, and self):

```
a       = min(fix.at, created_at)                 the fix is never after its own message, in the sender's frame
d       = arrival − created_at                    transit + (reader clock − sender clock)
book    = per sender: dmin = min d over LIVE messages (never stored ones); count of live messages
offset  = live   ? min(book.dmin, C)              C = CLOCK_TOLERANCE_SECONDS = 120 (watch-state.ts:239)
          stored ? min(book.dmin ?? 0, d, 0, C)   a stored copy is never moved later than its own frame
fixAt   = min(a + offset, arrival)                the receipt bound
checked = book has ≥ 2 live messages
```

**Why each piece:**
- **The lower envelope** is the NTP idea, one-way. Transit only ever *adds* to `d`, so the smallest `d`
  seen is the clock offset plus the smallest transit. A replayed message has a large `d` and cannot pull
  the envelope down.
- **The cap C** bounds what a relay delivering replays at a steady delay can achieve: no more than 120 s of
  false freshness. A sender slower than C past that is shown *older* than the truth, which is the safe
  direction, and the readout says so: "their phone's clock is about N min behind".
- **Stored copies** (`how.stored`, `subscribe.ts`) teach nothing about the clock, because their transit
  includes the relay's keeping.
- **The function is pure.** It is recomputed on every read from the raw `(fix.at, created_at, arrival,
  stored)` the entry keeps. As the book learns, `dmin` only falls, so a fix's date only moves earlier (P2
  in §3).
- **Liveness stays receipt-dated.** `heard`, and a board entry's `last_contact`, measure "how long since I
  heard from them", which receipt answers honestly (`presence.svelte.ts:45-61` is right about *that*). A
  fix's age is a different question.

### 2b. The states

Per source: an operator on the board, a peer, self, or somebody asking who is not on the board.

| State | Condition (age = reader now − `fixAt`) | Drawn | Said |
|---|---|---|---|
| **removed** | Stood down, wiped, burned, board closed | nothing | nothing |
| **unknown** | On the board or asking, with no valid fix this session | no dot. On the watch's map, an edge row *Distress · position unknown · last area: X* (closes D5) | "position unknown", or "not shared", or "the phone could not get a fix" (P11) |
| **fresh** | 0 ≤ age < 60 | filled | "Ns ago" |
| **aging** | 60 ≤ age < 300 | filled at 70%, with a ring that empties (audit C5) | "N min ago" |
| **stale** | 300 ≤ age < 900 | hollow, with a muted stroke of at least 2 px (LF3) | "N min ago · call first" (inv. 7's own words) |
| **last-known** | age ≥ 900, or the sender stopped sharing | a distinct mark, kept until *removed* | "last put here at 21:42 (2 h 29 min)", as a clock time, never a rounded hour (P14) |

**Qualifiers, said on the readout and never folded into the state:**
- **Clock:** *checked*, *not yet checked* (fewer than two live messages, or only stored ones), or *their
  clock is ~N min behind or ahead* (when the cap binds).
- **Precision:** within R m (95%).
- **Origin:** *sent before you opened this*.
- **Self:** *GPS live*, *no fix since 21:40*, or *location refused*.

**The alarm is an overlay, not a state.** *asking = distress* is set by a Distress and cleared only by a
person's answer (existing rule). It never takes the fix's opacity and never expires. A Distress whose fix is
last-known is drawn as a full-strength alarm around a last-known mark.

**Thresholds.** 60 and 300 are today's (`blips.ts:48-50`). **900 is a placeholder for the 2.3 sweep**; the
plan already makes it a sweep (§5).

**Transitions, exactly:**

| # | From | Event | To |
|---|---|---|---|
| T1 | unknown | a valid fix dated `F` | `band(now − F)`. It **may enter at any band**: a Distress carrying an hour-old fix enters at last-known, never at fresh |
| T2 | fresh, aging or stale | time reaches `F + 60`, `F + 300` or `F + 900` | the next band (lower bound inclusive, as `>=` today). The next change is known, so the redraw can be scheduled for it (audit C5, *Responsiveness*) |
| T3 | any band | a fix dated `F' > F` | `band(now − F')` |
| T4 | any band | a fix dated `F' ≤ F` (out of order, a replay, a repeat) | **no change**. Where it was heard is noted, nothing else |
| T5 | any band | the clock book learns (`dmin` falls) | `F` recomputed. It **only moves earlier**, so the band only moves older |
| T6 | any | the sender's own restate after sharing stops (`session.svelte.ts:1018-1031`) | last-known, "stopped sharing at …" |
| T7 | any | stood down, wipe, burn, board closed | removed. **Never on silence** (inv. 3) |
| T8 | peer, any | unheard at 180 s (liveness, a separate axis) | the fix **stays**, aging through T2 to last-known. The row says "unheard" beside it (closes LC4) |

### 2c. S3's rules, as this seat would hold them

- **Raw stays local.** The raw fix is kept in memory for the operator's own dot, distance and arrow (LF6).
  It is cleared by `stop()`, wipe and burn, and never persisted. The wire carries only the rounded point.
  Make that a type: a branded `RawFix` that `signal()` and `buildPresence()` cannot accept.
- **An honest radius.** Add the additive field `accuracy_m` (68%, as given). A reader draws
  `grid/√2 + 1.621 × accuracy_m`.
  - "Exact" is said as "within N m", and coordinates are printed to the radius: four decimals at 11 m or
    more, never six for a fix 400 m wide.
  - Old readers ignore the field and are exactly as wrong as today; no reader is made worse.
- **Hysteresis.** A coarse cell changes only when the raw fix is at least `max(r95, 50 m)` inside the new
  cell, a Schmitt trigger.
  - Measured: 30 jumps an hour drop to at most 0.34 for somebody standing on the line.
  - The edge leak becomes "crossed about now".
  - It is local state per sign-on; nothing goes on the wire.
- **Moved** means more than `max(15 m, r95)`. Measured: 72% of a still phone's beats drop to 23%. The exact
  factor is for the sweep.
- **Location is asked for only on a person's act.**
  - The landing page calls `locateOnce()` only when `navigator.permissions.query` reports `granted`. In the
    app, never at launch (LC6, P10).
  - **Never inside the Distress flow.** A system dialog over a held Distress is a blocker at the worst
    moment. A Distress goes with what the phone already has, or the area.

---

## 3. The spike: an exhaustive model of the dating rules

**What it runs.** `model.ts` enumerates every combination of:

| Dimension | Values |
|---|---|
| Sender clock error | 11 values, −3,600 to +3,600 s |
| The fix's clock | system or satellite |
| Reader clock error | 3 values |
| The fix's true age at send | 7 values, 0 to 7,200 s |
| Transit | live at 0, 1 and 5 s; stored at 60 and 299 s; a hostile replay at 3,600 s after end-of-stored-events and at 86,400 s stored |
| Earlier live messages | none, or with a smallest transit of 0, 1 or 5 s |
| How long the reader has held it | 11 values, 0 to 3,600 s |
| Sender | today's (`at = fix.timestamp`) or normalised (§2a) |

That is 142,296 cases per rule. It applies five rules to each:
- today's card (`fixOf`);
- today's peers (`heard`);
- today's board (sender frame);
- today's off-board Distress (`at: null`);
- the rule proposed in §2a.

**Results, all skews** (`model.out`):

| Rule / sender | ≥ 300 s fix shown fresher | Fresher by > 5 s, clock "checked" | Worst understatement (s) | Worst while "checked" | Shown younger than its own phone said | Worst overstatement (s) |
|---|---|---|---|---|---|---|
| card today | 59,216 | 64,264 | 11,000 | 11,000 | 87,868 | 3,800 |
| peers today | 86,592 | 93,192 | 93,600 | 93,600 | 114,576 | 0 |
| board today | 8,740 | 10,540 | 3,800 | 3,800 | 36,300 | 3,800 |
| off-board today | 123,816 | 138,600 | 97,200 | 97,200 | 139,776 | 0 |
| **proposed, today's sender** | 1,970 | 569 | 3,800 | **320** | 0 | 3,800 |
| **proposed, normalised sender** | 2,136 | **0** | 3,800 | **5** | **0** | 3,800 |

**Within the skews strfry's defaults let through** (ephemeral ≤ 60 s behind, any event ≤ 900 s ahead;
`STRFRY=1`, `model-strfry.out`):

| Rule | Worst understatement (s) | Worst while "checked" | Shown younger than reported |
|---|---|---|---|
| card today | 10,800 | 10,800 | 72,072 |
| board today | 1,100 | 1,100 | 35,728 |
| **proposed, normalised** | 1,220, only when unchecked | **5** | **0** |

**The proposed rule's worst understatement by class** (normalised sender):

| Class | Worst |
|---|---|
| Live, checked or not | 5 s (the transit) |
| Stored, with earlier live messages | 5 s |
| Stored, none earlier, unchecked | 299 s (the relay's keeping) |
| A hostile replay as the first message ever heard, unchecked | `C` plus the sender's fast skew |

The last of these is irreducible. An hour-old message from a phone an hour fast is the same bytes as a fresh
message from a correct phone. **This is why "clock not yet checked" must be on the screen. It is invariant 2's
shape: the rule may fail, but never silently.**

**State machine.** Every delivery order of length 1–3 over 18 messages was checked: 6,174 sequences, mixing
fix ages, send times, live, stored and replayed. Three properties were checked:
- **P2:** a fix on show is never re-dated later;
- **P3:** an older or equal fix never replaces a newer one;
- **P6:** what is shown is the newest dated fix.

Each has **0 violations**. A variant that let a stored copy take a positive offset (`min(dmin ?? 0, d)`)
fails P2 in **930** sequences (`model-oldstored.ts`): learning a clock moved a stored copy *later*. That
is why §2a caps a stored copy's offset at 0.

**Display.** `ago()` can read 1,799 s younger than the truth (8,999 s says "2 h"). It never reads a fresher
band, in 86,401 seconds checked.

**What the spike does not prove:**
- It is a model of the rule, not the code. The tests in §5 must run the same enumeration against the real
  module.
- It does not cover the watch's own clock jumping (D9). That is §2a's `max(wall, monotonic)` again, on the
  reader, and needs its own test.
- It takes transit as given; perspective 8 owns measuring real relay transit.

---

## 4. The template

### 4a. The best approach

The rules of §2:
- one pure dating function in `packages/core`, used by the board, the card, the map, the radar, peers and
  self;
- the sender's `at` normalised onto its own clock;
- one five-state table, with the alarm as an orthogonal overlay;
- S3's honest radius, hysteresis and permission rule.

**Order of work:**
1. **The card first** (D1–D3). Use the newest of the Distress's own fix and the board entry's fix, dated by
   the function, and label which it is. About 15 lines, and it needs no clock book to beat today: even
   `min(fix.at, created_at, arrival)` fixes D1 and D2.
2. **LF3 together with LF5**, never LF5 alone (§6).
3. The function and the table.
4. The sender normalisation.
5. S3.

### 4b. The two alternatives rejected

**A. Date every fix by receipt, as presence does.**
- `presence.svelte.ts:45-61` argues that receipt is "the only honest answer to how long since I heard". It
  is right for *contact*. A fix's age is not observable at receipt.
- This is exactly what the card does now, and the model scores it:
  - 59,216 cases where a stale fix is shown fresher;
  - worst 11,000 s;
  - it is also why retries reset the age (D2).
- Moving the board to receipt time to cure LF12 would bring LF4 back onto the board. **Rejected.**

**B. Date every fix by the sender's clock, as the board does: `min(fix.at, created_at, arrival)`.**
- Honest about frozen fixes only when the sender's clock is right.
- A slow sender reads stale on arrival (LF12).
- A fast sender reads silently younger, by up to 1,100 s inside strfry's accepted range.
- It breaks again when `fix.at` is on the satellites' clock (P5).
- **Rejected as the end state.** Kept as step 1 for the card, because it is strictly better than receipt.

**Considered and deferred: a two-way time exchange.**
- What it is: NTP-style round trips with the watch, or each phone stamping the offset it measured against
  the watch's own state events.
- What it costs: more wire, more state, and a new surface for a hostile relay.
- What it buys: at most C (120 s) over the lower envelope.
- **Revisit only if** field nights show "clock not yet checked" often.

### 4c. Risks

**R: robustness.**
- **Poisoning the clock book.** Replays push `d` up, never down. A relay replaying at a steady delay gains at
  most C = 120 s (§3).
- **Memory.** The book is per sender and bounded by the board's caps: `DISTRESS_MAX` and `ROUTINE_MAX`, and
  the 500 cap on `unplaced` (`board.svelte.ts:1613`).
- **The reader's clock jumping** (D9). Hold arrival as both wall time and monotonic time, and use the larger
  elapsed.
- **strfry's −60 s window against the 120 s tolerance** (D7). If the client stamped its signals with the
  watch's clock as it estimates it (it already reads `ahead`, `heard-copy.ts:66`), the window would close.
  Perspective 8 should decide; this seat ranks it with the Distress path.

**E: error handling and reporting.** Every case the rule cannot bound to transit says so on the readout,
never silently:
- *clock not yet checked*;
- *their clock is about N min behind*;
- *sent before you opened this*.

The states *unknown*, *not shared* and *could not get a fix* are three different readouts (P11). A relay
refusing a signal for a skewed clock should be named as the clock, not as a generic refusal (D7).

**X: edge cases.**
- `fix.at > created_at`: clamped by `a`.
- `at` absent (an older build): dated `min(created_at, arrival)` and said as "time of fix not given (older
  build)". The board already marks builds (`signal.ts` `build`).
- `at` absurdly old: honoured, so it reads last-known. It is not refused: an old fix is evidence of age.
- Negative ages: impossible after the receipt bound, except when the reader's clock jumps. Clamp to 0 only
  after the rule.
- Multiple attempts of one Distress: one fix, from the newest dated source, on every card.
- A Distress plus newer position beats: the card shows the newer fix, labelled *from their phone since*.
- A stand-down followed by a new sign-on: the book is kept; the clock did not change.
- The antimeridian: `metresApart` wraps it (`position-once.ts`).
- Coarse cells above 89.4°: the cosine clamp of 0.01 (`position.svelte.ts:84`) makes cells huge, which is
  harmless.

### 4d. Cost

| | Estimate | Mark |
|---|---|---|
| Code, terminal budget line | ~1.5 kB min+gz in all: the function and band ~0.6 kB, card, map and radar wording ~0.5 kB, sender normalisation ~0.2 kB, hysteresis ~0.2 kB. It deletes three age computations (`fixAge` by receipt, `ageOf`, `freshness` of null). The root console's line (58.5 of 60 kB) is untouched, since the console does not import it | LIKELY, from line counts; not built |
| Wire | `accuracy_m`, about 16 B inside a sealed payload per fix. Nothing else; `at` exists | VERIFIED by schema |
| Floor device | One `min` per message and a pure function per render over at most a few hundred entries; negligible against the 17 ms frame (M5) | LIKELY |
| Battery and relay volume | Fewer sends: "moved" falls from 72% to 23% of beats at 20 m accuracy, and coarse flapping from 30 to 0.34 per hour | VERIFIED, simulated (`position.out`) |
| Hosting | 0 | — |
| Tests | The enumeration runs in under 1 s and adds no dependency (no `fast-check`; the repo has none) | VERIFIED (timed) |

---

## 5. The measurements that will prove it

### 5a. Property tests (vitest, against the real module, by enumeration as in §3)

| Test | Asserts | Today |
|---|---|---|
| `S2-P1 never younger than its own phone said` | for every case, shown age ≥ (`created_at − fix.at`) + time held | card 87,868 failures; board 36,300 |
| `S2-P1b never silently younger` | understatement ≤ 5 s, or the readout carries an unchecked or skewed clock | card 116,424 failures |
| `S2-P2/P3/P6 monotone` | over all delivery orders of length ≤ 3: a fix never re-dated later; an older one never replaces; the newest is shown | — (no table today) |
| `S2-bands` | `band()` is monotone; the next change is at `F + threshold`; all four surfaces call this one `band()` | three bands; card has none |
| `S2-ago` | the words never read a fresher band, and never more than 59 s younger. Last-known uses a clock time | 1,799 s |
| `S3-radius` | for every (choice, accuracy) pair, the stated radius ≥ the honest 95% radius | fails 15 of 18 rows (`position.out` §2) |
| `S3-hysteresis` | a still phone x m from a line, at 10 or 30 m accuracy, emits ≤ 1 cell change an hour | 30 per hour at x = 0 |
| `S3-boundary` | `packages/watchtower/src/escalation` imports nothing from the dating or position modules, and no wire builder accepts a `RawFix` | holds today for escalation |

### 5b. Built-artifact tests (Playwright)

In the style of `web/e2e/watch-map.spec.ts`, whose `signal()` helper already sets `created_at`.

| Test | Steps and assertion | Fails today because |
|---|---|---|
| **T1** a Distress with a 30-minute fix | sign-on at −3,600 s; a Distress now carrying `position.at = now − 1,800`. `[data-ask-fix]` reads **30 min**. The map's *Heard* reads 30 min. The radar's `data-fresh` is last-known. The streets feature has `fresh = last-known`. The alarm ring has computed opacity **1** | D1, D6 |
| **T2** retries do not reset | the same Distress re-sent three times, 20 s apart: every card reads ≥ 30 min | D2 |
| **T3** a newer fix wins | a Distress at A, then a `position` at B 2 min later: the card shows B, "from their phone since", and agrees with the map | D3 |
| **T4** off the board | a Distress with no sign-on and a fix 10 min old: the map does not say "a place on record", reads 10 min and is stale; with LF3, the dot is visible | D4, LF3 |
| **T5** no fix | a Distress without a position: the map screen shows an edge row "Distress · position unknown · last area: X" | D5 |
| **T6** a slow sender | three live signals with `created_at = now − 90`, fix 10 s before each: the third reads ≈ 10 s, and the first reads "clock not yet checked" | LF12 |
| **T7** stored presence | presence sent 4 minutes before the peer screen opens, held by the local relay (`real-relay.spec.ts`'s harness): reads ≥ 4 min, not just now | P2 |
| **T8** a frozen fix to a peer | heartbeats each carrying `position.at = now − 1,800`: the peer's blip is last-known | P1 |
| **T9** self after GPS loss | fake `navigator.geolocation` by `addInitScript`: one fix, then `POSITION_UNAVAILABLE`. Self reads "no fix since HH:MM" and ages; the next good fix clears it | P4 |
| **T10** exact is not precise | a fake fix of `accuracy: 400` with exact chosen: the card says "within ~650 m", four decimals, and a ring is drawn | D8 |
| **T11** one age everywhere | for a seeded board, the card, the *Heard* readout, the radar's `data-fresh` and the streets property give the same band for every blip | today they disagree (D1, D4) |
| **T12** asked only on an act | landing page with permission `prompt`: no geolocation call before a tap (the app twin: `dumpsys` shows no request at launch, on the Redmi) | P10, LC6 |

### 5c. On the device (this machine's lane, after L)

| Run | Pass condition |
|---|---|
| The Redmi with its clock set 90 s slow, a Distress sent | Each attempt's refusals name the clock (D7) |
| A Distress sent from a basement after 20 minutes without GPS | The watch's card reads ~20 min |

---

## 6. For the fix lane (`maps/fix-freshness`) and the reconciler

- **Add D1, D2 and D3 to Tier 1.** They are not in the audit's table. The card is board-side, and the
  audit's LF4 note says "board side fixed".
- **Never land LF5 without LF3.**
  - Giving an off-board Distress a real age (LF5) makes its dot the ground colour after 300 s, because
    stale is tested before distress (`streets.ts:243-246`).
  - Fix LF3's stale styling in the same change, and take the alarm off freshness opacity on the radar
    (`Radar.svelte:115`) (D6).
- **Do not cure LF12 by switching the board to receipt time** (alternative A). That moves LF4 onto the
  board.
- **LC4 and LF4 (the peers' side) close with T8 of §2b.** Keep the fix, and age it through the table; do not
  lengthen the 180 s liveness window. "Unheard" and "the fix is old" are different facts.
- **The "three minutes" wording** (P15) changes with the table, not before. The test name in `map.test.ts:53`
  should change with it.

---

## 7. Doctrine notes

- **Invariant 7 is the target, made structural.** `blips.ts:8-9` already says it: "a dot reads as *here,
  now* and is only ever *there, then*". S2 makes every surface compute *then* the same way, and say when it
  cannot.
- **Invariant 3 bounds the words.** A fix's band describes the dot, never the person.
  - Use "position 12 min old" and "last put here at 21:42". **Never** "last seen", "lost", "missing" or
    "inactive".
  - Nothing notifies, pages or escalates on a stale fix (the anti-pattern *escalate on a missed check-in*).
  - Position signals stay not-contact (`signals.spec.md:283`). The liveness axis (T8) for peers is
    presence's existing "unheard", unchanged.
- **Invariant 2.**
  - The alarm never fades with its fix (D6). The Watch screen's own comment forbids a Distress that
    "appears to resolve itself".
  - The ladder is position-blind (D11). Keep it so with the boundary test.
  - "Clock not yet checked" is this seat's application of *may fail, never silently*.
- **Invariant 9 and the install-prompt doctrine.** Location is asked for only on a person's act (P10). An
  unasked system dialog can permanently cost the position a later Distress would carry.
- **Invariant 1** is untouched. Every change concerns operators' own fixes, and none makes anything more
  precise than its sender chose. The radius change only ever widens the ring.
- **It is not a new rule.**
  - "Volatile data shows its age" already is one. S2 deletes three divergent age computations into one.
  - `docs/attestation.md` was not re-read for this seat, so the reconciler's thirteenth seat should confirm
    it already covers "say when you cannot date it".
- **Spec.** `watch-state.spec.md:185-188` already says "a watch shows a position with its age" and dates it
  "when the phone took it". The card is a bug against the spec, not a gap in it. The spec gains:
  - the reader rule (offset, cap, stored);
  - `accuracy_m`;
  - the five states.

**Owner questions** (doctrine outranks any vote here):

| # | Question |
|---|---|
| Q1 | May an operator choose, at sign-on and visibly (inv. 9), *"In a Distress, send my exact position"* when they share coarse otherwise? This seat recommends offering the choice. It does **not** recommend overriding coarse by default |
| Q2 | May the watch see *"phone heard 20 s ago"* beside *"position 30 min old"*? It is a fact about the phone, never the person. It needs a spec change, since a `position` must not refresh `last_contact` |
| Q3 | The last-known threshold (900 s placeholder), and that last-known stays until stand-down or the board closes (sweep 2.3) |

---

## 8. Confidence

| Claim | Confidence |
|---|---|
| D1–D6, D8, D10, D11, P1–P4, P6–P9, P11–P15 | **High** (VERIFIED at file:line, several also measured) |
| The proposed rule's properties | **High within the model**: exhaustive over the stated grid, with a proof sketch in §2a. **Medium for the code** until §5a runs against the real module |
| D7 (strfry window against the 120 s tolerance) | **Medium**: the config is cited, but no relay trace was taken |
| P5 (satellite time in `timestamp`) and `performance.now()` pausing in sleep | **Medium** (LIKELY); the normalisation is cheap and safe either way |
| D9 (the reader's clock jumping) | **Medium** |
| The thresholds | **Low by design.** They are the sweep's to set |
| Cost in bytes | **Medium**, until a build measures it |

---

## Appendix: the spike, reproduced

**Run:** `node --experimental-strip-types model.ts`, then `STRFRY=1 node --experimental-strip-types model.ts`
for the strfry range, then `node --experimental-strip-types position.ts` (Node 22.23).

**SHA-256 at writing:**
- `model.ts` 39e8d8b3…6a4456d
- `position.ts` 72a5b1a8…f84990086d

`model-oldstored.ts` is `model.ts` with one change: `Math.min(learned ?? 0, d, 0)` → `Math.min(learned ?? 0, d)` (the
variant §3 rejects).

### `model.ts`

```ts
/**
 * Audit 09 (safety-critical) spike: S2 freshness and dating, as a pure model, checked exhaustively.
 *
 * Run: node --experimental-strip-types model.ts   (Node 22.6+; no build, no browser, no device)
 *
 * It models one source (an operator's phone) sending a fix to one reader (the watch, or a peer), with:
 *   s  the sender's system-clock error (seconds; + is fast)
 *   g  the clock the fix's own time is on: the sender's system clock ('sys') or GNSS/true time ('gnss')
 *      [Android Location.getTime(): a GPS_PROVIDER fix carries satellite time, others "most commonly" the
 *      system clock, "which may be incorrect"]
 *   w  the reader's system-clock error
 *   A  the fix's true age when the message is signed (a frozen fix is old here)
 *   L  transit: live delivery, a relay's stored copy (strfry keeps ephemerals ~5 min), or a hostile replay
 *   prior  the smallest transit among earlier LIVE messages from the same sender, or none
 *   D  seconds the reader has had it when it looks
 *
 * Dating rules compared (each returns the fix time in the reader's frame, or null = "fresh forever"):
 *   cardToday   watch/+page.svelte:307-308  fixOf(w): w.position dated w.before ?? w.at (receipt)
 *   peerToday   blips.ts:147 + presence.svelte.ts:129  at = heard = receipt; `stored` ignored
 *   boardToday  board.svelte.ts:1489,1504  min(fix.at, created_at, now)
 *   offBoard    blips.ts:101  at: null (LF5)
 *   proposed    S2 as this audit proposes it (below)
 */

type Rule = 'cardToday' | 'peerToday' | 'boardToday' | 'offBoard' | 'proposed';
const RULES: Rule[] = ['cardToday', 'peerToday', 'boardToday', 'offBoard', 'proposed'];

/** The project's own clock tolerance: CLAIM_READABLE_SECONDS = STALE_AFTER (300) + this = 420 [board.svelte.ts:114-121]. */
const C = 120;

export type Band = 'fresh' | 'aging' | 'stale' | 'last-known';
/** Thresholds: 60 and 300 are today's [blips.ts:48-50]; 900 for last-known is this audit's placeholder for the 2.3 sweep. */
export const T = { aging: 60, stale: 300, lastKnown: 900 } as const;
export function band(age: number): Band {
  return age >= T.lastKnown ? 'last-known' : age >= T.stale ? 'stale' : age >= T.aging ? 'aging' : 'fresh';
}
const RANK: Record<Band, number> = { fresh: 0, aging: 1, stale: 2, 'last-known': 3 };

interface Raw {
  fixAt: number; // the fix's own time as sent, on clock g
  createdAt: number; // the message's signature time, sender system clock
  arrival: number; // reader's clock when it arrived
  stored: boolean; // handed over before EOSE (subscribe.ts `how.stored`)
}

/** Per-sender clock knowledge the reader keeps: the lower envelope of (arrival - created_at) over live messages. */
interface ClockBook {
  dmin: number | null;
  live: number;
}

/** The proposed S2 rule. Pure; recomputed on every read, so a later, smaller dmin can only make a fix older. */
export function proposedFixAt(r: Raw, book: ClockBook): { at: number; checked: boolean } {
  const a = Math.min(r.fixAt, r.createdAt); // never after its own message, in the sender's frame
  const d = r.arrival - r.createdAt; // transit + (reader clock - sender clock)
  const learned = book.dmin;
  // A stored copy teaches nothing about the clock (its transit includes the relay's keeping), and is never moved
  // later than its sender's own frame says: learning a clock can only make a fix older, never fresher (P2).
  const offset = Math.min(r.stored ? Math.min(learned ?? 0, d, 0) : Math.min(learned ?? d, d), C);
  return { at: Math.min(a + offset, r.arrival), checked: learned !== null && book.live >= 2 };
}

/** Sender side today: at = floor(fix.timestamp) [position.svelte.ts:145]. Proposed: the fix's age is put on the
 *  sender's system clock when the callback fires (clamped to [0, maximumAge]) and grown while held by the larger
 *  of wall and monotonic elapsed, so the fix time is on the same clock as created_at. */
function sentFixAt(senderMode: 'raw' | 'normalised', g: 'sys' | 'gnss', s: number, tf: number, t0: number): number {
  if (senderMode === 'raw') return g === 'sys' ? tf + s : tf;
  // normalised: callback at true time tc (fresh fix, tc - tf <= 30 for a live watchPosition callback, or the
  // fix was frozen since then); the sender only needs ageAtSend in its own frame: (t0 + s) - (t0 - tf) = tf + s
  return tf + s;
}

const S = process.env.STRFRY ? [-60, -5, 0, 5, 60, 200, 600, 900] : [-3600, -600, -200, -60, -5, 0, 5, 60, 200, 600, 3600]; // STRFRY: the skews strfry's defaults let through (ephemeral <= 60 s behind, <= 900 s ahead)
const G: ('sys' | 'gnss')[] = ['sys', 'gnss'];
const W = [-200, 0, 200];
const A = [0, 20, 59, 240, 299, 1800, 7200];
const TRANSIT: { L: number; stored: boolean; kind: 'live' | 'stored' | 'replay' }[] = [
  { L: 0, stored: false, kind: 'live' },
  { L: 1, stored: false, kind: 'live' },
  { L: 5, stored: false, kind: 'live' },
  { L: 60, stored: true, kind: 'stored' },
  { L: 299, stored: true, kind: 'stored' },
  { L: 3600, stored: false, kind: 'replay' }, // a relay handing an hour-old copy after EOSE
  { L: 86400, stored: true, kind: 'replay' }
];
const PRIOR: (number | null)[] = [null, 0, 1, 5];
const DELTA = [0, 30, 59, 60, 61, 299, 300, 600, 899, 900, 3600];
const SENDER: ('raw' | 'normalised')[] = ['raw', 'normalised'];

interface Tally {
  cases: number;
  fresherBand: number; // shown band fresher than the true band
  fresherBandDistress: number; // ... with the fix's true age >= 300 (a stale fix shown as fresh/aging)
  fresherBeyondTransit: number; // shown band fresher AND understated by more than 5 s (beyond live transit)
  fresherBeyondTransitChecked: number; // ... where the screen would not say the clock is unchecked
  worstUnder: number; // max (trueAge - shownAge), seconds
  worstUnderChecked: number; // ... among cases the reader would call clock-checked
  silentUnder: number; // understatement > 5 s with no "clock not checked" on screen
  worstOver: number; // max (shownAge - trueAge): LF12's direction, noise rather than danger
  belowReported: number; // shown age < the age its own phone reported + time held (P1)
  afterArrival: number; // fix dated after it arrived (P5)
}

const tallies: Record<string, Tally> = {};
const key = (rule: Rule, sender: string) => `${rule}/${sender}`;
for (const r of RULES) for (const m of SENDER) tallies[key(r, m)] = { cases: 0, fresherBand: 0, fresherBandDistress: 0, fresherBeyondTransit: 0, fresherBeyondTransitChecked: 0, worstUnder: 0, worstUnderChecked: 0, silentUnder: 0, worstOver: 0, belowReported: 0, afterArrival: 0 };
const examples: Record<string, string> = {};

const t0 = 1_800_000_000; // true signing time
for (const s of S) for (const g of G) for (const w of W) for (const age of A) for (const tr of TRANSIT) for (const prior of PRIOR) for (const D of DELTA) for (const mode of SENDER) {
  const tf = t0 - age;
  const fixAt = sentFixAt(mode, g, s, tf, t0);
  const createdAt = t0 + s;
  const arrival = t0 + tr.L + w;
  const raw: Raw = { fixAt, createdAt, arrival, stored: tr.stored };
  const nowW = arrival + D;
  const trueAge = nowW - w - tf;
  // Reader's clock book: earlier live messages from this sender, then this one if it is live.
  const priorD = prior === null ? null : prior + w - s;
  const thisD = arrival - createdAt;
  const dmin = tr.stored ? priorD : priorD === null ? thisD : Math.min(priorD, thisD);
  const live = (prior === null ? 0 : 3) + (tr.stored ? 0 : 1);
  const book: ClockBook = { dmin, live };
  const reportedAge = Math.max(0, createdAt - Math.min(fixAt, createdAt)) + D;

  for (const rule of RULES) {
    let at: number | null;
    let checked = true;
    switch (rule) {
      case 'cardToday': at = tr.stored ? Math.min(createdAt, arrival) : arrival; break;
      case 'peerToday': at = arrival; break;
      case 'boardToday': at = Math.min(fixAt, createdAt, arrival); break;
      case 'offBoard': at = null; break;
      case 'proposed': { const p = proposedFixAt(raw, book); at = p.at; checked = p.checked; break; }
    }
    const shown = at === null ? 0 : Math.max(0, nowW - at); // the map clamps at 0 [map +page.svelte:103]
    const t = tallies[key(rule, mode)]!;
    t.cases++;
    const under = trueAge - shown;
    if (RANK[band(shown)] < RANK[band(trueAge)]) {
      t.fresherBand++;
      if (under > 5) { t.fresherBeyondTransit++; if (checked) t.fresherBeyondTransitChecked++; }
      if (trueAge >= T.stale) {
        t.fresherBandDistress++;
        const ex = `${rule}/${mode}`;
        if (!examples[ex]) examples[ex] = `s=${s} g=${g} w=${w} fixAgeAtSend=${age} transit=${tr.L}(${tr.kind}) prior=${prior} held=${D}: true ${trueAge}s (${band(trueAge)}), shown ${shown}s (${band(shown)})`;
      }
    }
    t.worstUnder = Math.max(t.worstUnder, under);
    if (checked) t.worstUnderChecked = Math.max(t.worstUnderChecked, under);
    if (under > 5 && checked) t.silentUnder++;
    t.worstOver = Math.max(t.worstOver, -under);
    if (shown < reportedAge) t.belowReported++;
    if (at !== null && at > arrival) t.afterArrival++;
  }
}

console.log(`C (clock tolerance) = ${C}s; bands: aging ${T.aging}, stale ${T.stale}, last-known ${T.lastKnown}`);
console.log('rule/sender'.padEnd(26), 'cases', 'fresherBand', 'staleShownFresher', 'fresherBeyond5s', 'fresherBeyond5sChecked', 'worstUnder', 'worstUnderChecked', 'silentUnder>5s', 'worstOver', 'belowReported', 'afterArrival');
for (const [k, t] of Object.entries(tallies)) {
  console.log(k.padEnd(26), t.cases, t.fresherBand, t.fresherBandDistress, t.fresherBeyondTransit, t.fresherBeyondTransitChecked, t.worstUnder, t.worstUnderChecked, t.silentUnder, t.worstOver, t.belowReported, t.afterArrival);
}
console.log('\nFirst counterexample per rule (a fix >= 300 s old shown in a fresher band):');
for (const [k, v] of Object.entries(examples)) console.log(' ', k, '::', v);

// ---------------------------------------------------------------------------------------------
// The proposed rule's worst understatement, by transit class, with a GNSS-timed fix on a raw sender
// vs a normalised one: the case that says the sender must put `at` on its own system clock.
const byClass: Record<string, number> = {};
for (const s of S) for (const g of G) for (const w of W) for (const age of A) for (const tr of TRANSIT) for (const prior of PRIOR) for (const mode of SENDER) {
  const tf = t0 - age;
  const raw: Raw = { fixAt: sentFixAt(mode, g, s, tf, t0), createdAt: t0 + s, arrival: t0 + tr.L + w, stored: tr.stored };
  const priorD = prior === null ? null : prior + w - s;
  const thisD = raw.arrival - raw.createdAt;
  const dmin = tr.stored ? priorD : priorD === null ? thisD : Math.min(priorD, thisD);
  const p = proposedFixAt(raw, { dmin, live: (prior === null ? 0 : 3) + (tr.stored ? 0 : 1) });
  const under = raw.arrival - w - tf - (raw.arrival - p.at);
  const k = `${mode} g=${g} ${tr.kind} ${prior === null ? 'no-prior' : 'prior'} ${p.checked ? 'checked' : 'unchecked'}`;
  byClass[k] = Math.max(byClass[k] ?? -Infinity, under);
}
console.log('\nproposed: worst understatement (s) by class');
for (const [k, v] of Object.entries(byClass).sort()) console.log(' ', k.padEnd(44), v);

// ---------------------------------------------------------------------------------------------
// P2 and P3 on the state machine: exhaustive event sequences (length <= 4) over a small alphabet of
// messages from one sender, each with a fix time, delivered in any order, some stored, some replayed.
interface Entry { fixAt: number; raw: Raw }
function step(entry: Entry | null, m: Raw, book: ClockBook): { entry: Entry | null; book: ClockBook } {
  const d = m.arrival - m.createdAt;
  const nb = m.stored ? book : { dmin: book.dmin === null ? d : Math.min(book.dmin, d), live: book.live + 1 };
  const cand = proposedFixAt(m, nb).at;
  // Newest by its own dated fix time; an equal or older one never replaces [board.svelte.ts:1606 today].
  const cur = entry ? proposedFixAt(entry.raw, nb).at : -Infinity;
  return { entry: cand > cur ? { fixAt: cand, raw: m } : entry, book: nb };
}
let seqs = 0, p2 = 0, p3 = 0, p6 = 0;
const base = 1_800_000_000;
const alphabet: Raw[] = [];
for (const fixAge of [0, 300, 1800]) for (const sent of [0, 240]) for (const L of [1, 299, 3600]) {
  const createdAt = base + sent;
  alphabet.push({ fixAt: createdAt - fixAge, createdAt, arrival: createdAt + L, stored: L === 299 });
}
function* seq(n: number, prefix: Raw[] = []): Generator<Raw[]> {
  if (prefix.length === n) { yield prefix; return; }
  for (const m of alphabet) yield* seq(n, [...prefix, m]);
}
for (let n = 1; n <= 3; n++) for (const s of seq(n)) {
  // deliveries in arrival order on one reader
  const ordered = [...s].sort((x, y) => x.arrival - y.arrival);
  let entry: Entry | null = null;
  let book: ClockBook = { dmin: null, live: 0 };
  for (const m of ordered) {
    const prev = entry;
    const prevAt = prev ? proposedFixAt(prev.raw, book).at : null;
    ({ entry, book } = step(entry, m, book));
    const prevAtNow = prev ? proposedFixAt(prev.raw, book).at : null; // the old fix, re-dated with what the book now knows
    const after = entry ? proposedFixAt(entry.raw, book).at : null;
    const cand = proposedFixAt(m, book).at;
    // P2: the fix on show, if not replaced, is never dated later than before (learning only ages it)
    if (prev && entry === prev && prevAt !== null && after! > prevAt) p2++;
    // P3: a message whose own dated fix is not strictly newer than the one on show never replaces it
    if (prev && entry !== prev && prevAtNow !== null && cand <= prevAtNow) p3++;
    // P6: whatever is on show is the newest dated fix delivered so far
    if (after !== null && cand > after) p6++;
  }
  seqs++;
}
console.log(`\nstate machine: ${seqs} delivery sequences; P2 (a fix on show is never re-dated later) violations ${p2}; P3 (older/equal never freshens) violations ${p3}; P6 (newest shown) violations ${p6}`);

// ---------------------------------------------------------------------------------------------
// Display: `ago()` [heard-copy.ts:52-57] rounds. How much younger can the words be than the seconds?
function ago(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (s < 120) return `${s}s`;
  if (s < 120 * 60) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 3600)} h`;
}
const parse = (txt: string) => { const [n, u] = txt.replace(/s$/, ' s').split(' '); return Number(n) * (u === 'min' ? 60 : u === 'h' ? 3600 : 1); };
let worst = 0, at = 0, bandLies = 0;
for (let s = 0; s <= 86_400; s++) {
  const shown = parse(ago(s));
  if (s - shown > worst) { worst = s - shown; at = s; }
  if (RANK[band(shown)] < RANK[band(s)]) bandLies++;
}
console.log(`\nago(): worst understatement ${worst}s at ${at}s ("${ago(at)}" for ${(at / 3600).toFixed(2)} h); seconds whose words read a fresher band: ${bandLies}`);
```

### `model.out` (all skews)

```
C (clock tolerance) = 120s; bands: aging 60, stale 300, last-known 900
rule/sender                cases fresherBand staleShownFresher fresherBeyond5s fresherBeyond5sChecked worstUnder worstUnderChecked silentUnder>5s worstOver belowReported afterArrival
cardToday/raw              142296 65856 59216 64264 64264 11000 11000 116424 3800 87868 0
cardToday/normalised       142296 65856 59216 64264 64264 11000 11000 116424 3800 91256 0
peerToday/raw              142296 94776 86592 93192 93192 93600 93600 133584 0 114576 0
peerToday/normalised       142296 94776 86592 93192 93192 93600 93600 133584 0 121968 0
boardToday/raw             142296 11152 8740 10540 10540 3800 3800 47300 3800 36300 0
boardToday/normalised      142296 15536 12392 14696 14696 3800 3800 56672 3800 34320 0
offBoard/raw               142296 138600 123816 138600 138600 97200 97200 141504 0 139776 0
offBoard/normalised        142296 138600 123816 138600 138600 97200 97200 141504 0 140448 0
proposed/raw               142296 2515 1970 1529 569 3800 320 6501 3800 0 0
proposed/normalised        142296 2782 2136 1196 0 3800 5 0 3800 0 0

First counterexample per rule (a fix >= 300 s old shown in a fresher band):
  offBoard/raw :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=0(live) prior=null held=300: true 300s (stale), shown 0s (fresh)
  offBoard/normalised :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=0(live) prior=null held=300: true 300s (stale), shown 0s (fresh)
  cardToday/raw :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)
  peerToday/raw :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)
  cardToday/normalised :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)
  peerToday/normalised :: s=-3600 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)
  proposed/raw :: s=-600 g=gnss w=-200 fixAgeAtSend=299 transit=1(live) prior=null held=0: true 300s (stale), shown 281s (aging)
  proposed/normalised :: s=-200 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)
  boardToday/raw :: s=-200 g=gnss w=-200 fixAgeAtSend=20 transit=0(live) prior=null held=299: true 319s (stale), shown 299s (aging)
  boardToday/normalised :: s=-60 g=sys w=-200 fixAgeAtSend=0 transit=1(live) prior=null held=299: true 300s (stale), shown 299s (aging)

proposed: worst understatement (s) by class
  normalised g=gnss live no-prior unchecked    5
  normalised g=gnss live prior checked         5
  normalised g=gnss replay no-prior unchecked  3800
  normalised g=gnss replay prior checked       5
  normalised g=gnss stored no-prior unchecked  299
  normalised g=gnss stored prior checked       5
  normalised g=sys live no-prior unchecked     5
  normalised g=sys live prior checked          5
  normalised g=sys replay no-prior unchecked   3800
  normalised g=sys replay prior checked        5
  normalised g=sys stored no-prior unchecked   299
  normalised g=sys stored prior checked        5
  raw g=gnss live no-prior unchecked           320
  raw g=gnss live prior checked                320
  raw g=gnss replay no-prior unchecked         320
  raw g=gnss replay prior checked              320
  raw g=gnss stored no-prior unchecked         200
  raw g=gnss stored prior checked              200
  raw g=sys live no-prior unchecked            5
  raw g=sys live prior checked                 5
  raw g=sys replay no-prior unchecked          3800
  raw g=sys replay prior checked               5
  raw g=sys stored no-prior unchecked          299
  raw g=sys stored prior checked               5

state machine: 6174 delivery sequences; P2 (a fix on show is never re-dated later) violations 0; P3 (older/equal never freshens) violations 0; P6 (newest shown) violations 0

ago(): worst understatement 1799s at 8999s ("2 h" for 2.50 h); seconds whose words read a fresher band: 0
```

### `model-strfry.out` (STRFRY=1), the table rows

```
C (clock tolerance) = 120s; bands: aging 60, stale 300, last-known 900
rule/sender                cases fresherBand staleShownFresher fresherBeyond5s fresherBeyond5sChecked worstUnder worstUnderChecked silentUnder>5s worstOver belowReported afterArrival
cardToday/raw              103488 50960 45832 49800 49800 10800 10800 91080 260 72072 0
cardToday/normalised       103488 50960 45832 49800 49800 10800 10800 91080 260 69344 0
peerToday/raw              103488 68928 62976 67776 67776 93600 93600 97152 0 91476 0
peerToday/normalised       103488 68928 62976 67776 67776 93600 93600 97152 0 88704 0
boardToday/raw             103488 9988 7616 9376 9376 1100 1100 44528 260 35728 0
boardToday/normalised      103488 13640 10496 12800 12800 1100 1100 56672 260 33792 0
offBoard/raw               103488 100800 90048 100800 100800 97200 97200 102912 0 102396 0
offBoard/normalised        103488 100800 90048 100800 100800 97200 97200 102912 0 102144 0
proposed/raw               103488 1987 1507 1051 305 1220 65 3366 900 0 0
proposed/normalised        103488 2472 1846 956 0 1220 5 0 260 0 0
```

### `position.ts`

```ts
/**
 * Audit 09 spike, S3 (position): how honest the drawn ring is, and how a coarse cell flaps at its edge.
 * Run: node --experimental-strip-types position.ts   (pure; seeded; no network)
 *
 * coarsen() and gridFor() are copied verbatim from web/src/lib/terminal/position.svelte.ts:34-91 at 0e52c0bf.
 */

const METRES = { coarse: 500, exact: 0 } as const;
const ROUGH_GRIDS = [2_000, 5_000, 10_000] as const;
function gridFor(choice: 'coarse' | 'exact', accuracy: number | null | undefined): number {
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= METRES.coarse) return METRES[choice];
  return ROUGH_GRIDS.find((g) => g >= accuracy) ?? Math.ceil(accuracy / 10_000) * 10_000;
}
function coarsen(lat: number, lon: number, metres: number) {
  if (metres <= 0) return { lat, lon, precision_m: 0 };
  const latStep = metres / 111_320;
  const cellLat = Math.round(lat / latStep) * latStep;
  const lonStep = metres / (111_320 * Math.max(Math.cos((cellLat * Math.PI) / 180), 0.01));
  return { lat: cellLat, lon: Math.round(lon / lonStep) * lonStep, precision_m: metres };
}
function metresApart(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6_371_000, rad = Math.PI / 180;
  const dLon = ((b.lon - a.lon + 540) % 360) - 180;
  const x = dLon * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * R;
}
// mulberry32
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(9);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

// 1. Rounding error alone: how far the drawn cell centre is from the raw fix, against the label.
for (const g of [500, 2000]) {
  let worst = 0;
  for (let i = 0; i < 200_000; i++) {
    const lat = -60 + 120 * rand(), lon = -180 + 360 * rand();
    const c = coarsen(lat, lon, g);
    worst = Math.max(worst, metresApart({ lat, lon }, c));
  }
  console.log(`grid ${g} m: worst raw->drawn ${worst.toFixed(0)} m (half-diagonal ${(g / Math.SQRT2).toFixed(0)} m), label says "within ${g} m"`);
}

// 2. The label against an honest radius: rounding + the fix's own accuracy. Both the W3C (CRD 2026-12-22, §6.6)
//    and Android (Location.getAccuracy) give accuracy as a 68% radius (1 sigma); 95% is 1.621x that (Rayleigh).
const K95 = Math.sqrt(-2 * Math.log(0.05)) / Math.sqrt(-2 * Math.log(0.32));
console.log(`\n68%->95% radius factor ${K95.toFixed(3)}`);
console.log('choice  accuracy68  grid  label(precision_m)  honest68  honest95  label covers 95%?');
for (const choice of ['exact', 'coarse'] as const) for (const acc of [5, 20, 65, 150, 400, 499, 501, 1800, 4900]) {
  const g = gridFor(choice, acc);
  const half = g / Math.SQRT2;
  const h68 = half + acc, h95 = half + acc * K95;
  console.log(`${choice.padEnd(7)} ${String(acc).padStart(9)} ${String(g).padStart(6)} ${String(g).padStart(12)} ${h68.toFixed(0).padStart(14)} ${h95.toFixed(0).padStart(9)}   ${g >= h95 ? 'yes' : 'NO'}${g === 0 ? '  (drawn and printed as "exact", 6 decimal places)' : ''}`);
}

// 3. A coarse cell at its edge. Somebody standing still x metres from a cell line, GPS noise of 68% radius r,
//    one fix sent a minute [session.svelte.ts FIX_EVERY_SECONDS = 60 for coarse; peers' heartbeat is 60 s too].
//    Count the 500 m jumps the watch sees in an hour, with today's rounding and with a hysteresis margin.
console.log('\nstanding still near a 500 m cell line, 60 fixes an hour: jumps the watch sees');
console.log('x(m)  r68(m)  today  hysteresis(max(r95,50m))  fraction-in-cell-A (what the flapping reveals)');
const latStep = 500 / 111_320;
const line = 40.75 + latStep / 2 - ((40.75 / latStep) % 1) * 0; // any line; we work in metres from it
for (const r of [10, 30]) for (const x of [0, 5, 20, 50, 100]) {
  const sigma = r / Math.sqrt(-2 * Math.log(0.32));
  let jumps = 0, jumpsH = 0, inA = 0;
  let cell = 0, cellH = 0;
  const hours = 50;
  for (let h = 0; h < hours; h++) for (let i = 0; i < 60; i++) {
    const y = x + sigma * gauss(); // metres north of the line
    const c = y >= 0 ? 1 : 0;
    if (h + i > 0 && c !== cell) jumps++;
    cell = c;
    if (c === 1) inA++;
    const margin = Math.max(r * K95, 50);
    const cH = cellH === 1 ? (y < -margin ? 0 : 1) : y > margin ? 1 : 0;
    if (h + i > 0 && cH !== cellH) jumpsH++;
    cellH = cH;
  }
  console.log(`${String(x).padStart(4)} ${String(r).padStart(6)} ${(jumps / hours).toFixed(1).padStart(7)} ${(jumpsH / hours).toFixed(2).padStart(12)} ${(inA / (hours * 60)).toFixed(2).padStart(22)}`);
}
void line;

// 4. "Moved" for an exact fix is 15 m [session.svelte.ts FIX_MOVED_METRES]. How often does a still phone "move"?
console.log('\nstill phone, exact, fix beat 15 s: share of beats sent as "moved" (threshold 15 m vs max(15, r95))');
for (const r of [5, 10, 20, 40]) {
  const sigma = r / Math.sqrt(-2 * Math.log(0.32));
  let moved = 0, movedA = 0, n = 0;
  let sent = { x: sigma * gauss(), y: sigma * gauss() };
  let sentA = { ...sent };
  for (let i = 0; i < 20_000; i++) {
    const p = { x: sigma * gauss(), y: sigma * gauss() };
    if (Math.hypot(p.x - sent.x, p.y - sent.y) >= 15) { moved++; sent = p; }
    if (Math.hypot(p.x - sentA.x, p.y - sentA.y) >= Math.max(15, r * K95)) { movedA++; sentA = p; }
    n++;
  }
  console.log(`  r68 ${String(r).padStart(2)} m: today ${((100 * moved) / n).toFixed(0)}% of beats, with max(15 m, r95) ${((100 * movedA) / n).toFixed(0)}%`);
}

// 5. A per-sign-on random grid offset (audit C10's owner option) does not hide the line from whoever receives
//    the cell: one cell centre fixes the grid's phase, and the lines sit half a step either side of it.
const off = 0.37 * latStep;
const centre = Math.round((40.7506 - off) / latStep) * latStep + off;
const inferredLine = centre + latStep / 2;
const trueLine = Math.ceil((40.7506 - off) / latStep - 0.5) * latStep + off + latStep / 2;
console.log(`\noffset grid: receiver infers the northern line at ${inferredLine.toFixed(6)}, true ${trueLine.toFixed(6)}: ${Math.abs(inferredLine - trueLine) < 1e-9 ? 'identical' : 'differs'}`);
```

### `position.out`

```
grid 500 m: worst raw->drawn 352 m (half-diagonal 354 m), label says "within 500 m"
grid 2000 m: worst raw->drawn 1409 m (half-diagonal 1414 m), label says "within 2000 m"

68%->95% radius factor 1.621
choice  accuracy68  grid  label(precision_m)  honest68  honest95  label covers 95%?
exact           5      0            0              5         8   NO  (drawn and printed as "exact", 6 decimal places)
exact          20      0            0             20        32   NO  (drawn and printed as "exact", 6 decimal places)
exact          65      0            0             65       105   NO  (drawn and printed as "exact", 6 decimal places)
exact         150      0            0            150       243   NO  (drawn and printed as "exact", 6 decimal places)
exact         400      0            0            400       649   NO  (drawn and printed as "exact", 6 decimal places)
exact         499      0            0            499       809   NO  (drawn and printed as "exact", 6 decimal places)
exact         501   2000         2000           1915      2227   NO
exact        1800   2000         2000           3214      4333   NO
exact        4900   5000         5000           8436     11481   NO
coarse          5    500          500            359       362   yes
coarse         20    500          500            374       386   yes
coarse         65    500          500            419       459   yes
coarse        150    500          500            504       597   NO
coarse        400    500          500            754      1002   NO
coarse        499    500          500            853      1163   NO
coarse        501   2000         2000           1915      2227   NO
coarse       1800   2000         2000           3214      4333   NO
coarse       4900   5000         5000           8436     11481   NO

standing still near a 500 m cell line, 60 fixes an hour: jumps the watch sees
x(m)  r68(m)  today  hysteresis(max(r95,50m))  fraction-in-cell-A (what the flapping reveals)
   0     10    30.2         0.00                   0.50
   5     10    20.2         0.00                   0.79
  20     10     0.2         0.00                   1.00
  50     10     0.0         0.00                   1.00
 100     10     0.0         0.00                   1.00
   0     30    30.1         0.34                   0.49
   5     30    29.6         0.22                   0.59
  20     30    16.6         0.02                   0.84
  50     30     0.6         0.00                   0.99
 100     30     0.0         0.00                   1.00

still phone, exact, fix beat 15 s: share of beats sent as "moved" (threshold 15 m vs max(15, r95))
  r68  5 m: today 0% of beats, with max(15 m, r95) 0%
  r68 10 m: today 28% of beats, with max(15 m, r95) 22%
  r68 20 m: today 72% of beats, with max(15 m, r95) 23%
  r68 40 m: today 92% of beats, with max(15 m, r95) 22%

offset grid: receiver infers the northern line at 40.751303, true 40.751303: identical
```
