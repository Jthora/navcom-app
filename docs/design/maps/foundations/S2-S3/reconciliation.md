# S2 and S3: reconciliation of the twelve perspectives

**Written 2026-12-22** by the reconciler ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md)
§3). It merges the twelve audits in this folder (`01-rendering` … `12-release`, with
[`02-gis-spikes/`](02-gis-spikes/) and [`07-privacy-spikes/`](07-privacy-spikes/)) into consensus and
dissent. **Dissent is kept, not averaged.**

**What else was read.**
- Program §1 (tiers, memo contents), §3 and §4A.
- The research sheets that landed during this pass:
  - [`S3-position.md`](../../research/S3-position.md);
  - [`S4-storage-kit.md`](../../research/S4-storage-kit.md), for the WebView and Chrome 138 facts.
- **`S2-freshness.md` does not exist yet.** §6 marks what waits on it.

**How the claims were checked.**
- The audits read `relay/integration` at `0e52c0bf`.
- Where an audit says a fix-lane fix is incomplete, this pass read `maps/fix-lane` at `ccd44daf`.
  Those rows say **fix lane:**.
- Nothing was built, run, committed or edited.

**How rows cite.**
- `02 F3` means audit 02, finding F3. `07 §3.2` means a section.
- file:line is given where it decides the row.
- Every finding the audits made carries file:line, a spike or a source, so **none was returned
  unread**. The LIKELY items that would move a tier are in §3.4, with the measurement that settles
  each.

---

## 0. What this pass found

1. **Wide agreement on the shape.** One dating kernel and one state table in core. Two ages per
   person. Stored relay copies never count as contact. The raw fix stays local behind a type. The
   Distress alarm never fades. No "exact" without accuracy. Location asked only on a press. The bare
   15 m "moved" goes, and so does the grid with no hysteresis.
2. **Five dissents carry the decisions** (§2):
   - the coarsening scheme: 02 against 07, and the S3 research sides with 07's direction;
   - constant-rate against motion-gated sending: 07 against 02, 06 and 12;
   - the "moved" formula, in five variants;
   - the reader's dating rule: a learned offset (05, 09) against an interval and anchor (08);
   - what "last-known" means, in five definitions.
3. **New defects:** 17 at Tier 1 and 30 at Tier 2 that the original audit does not list. Four existing
   findings should move up a tier (§3).
4. **The fix lane is incomplete in four places, verified on `ccd44daf`:**
   - the radar still dims a stale Distress's alarm, and the LF5 fix made that commoner (RC4);
   - a fast phone's stored heartbeat still reads as just heard (RC9);
   - the board still dates fixes in the sender's frame (RC7);
   - `freshness()` still reads a non-finite time as fresh (RC42).
5. **The in-progress measured clock cannot measure inside the Android shell as the clock is briefed.**
   - The relative `/version.json` there is the bundled file (12 E2).
   - A cross-origin read of navcom.app needs `Access-Control-Expose-Headers: Date` (08 F14) and an
     owner ruling (12 §6).
   - Android's network and GNSS clocks need API 33 and 29 (04 §4.2). An Android 8 phone (API 26–27)
     has neither, so in the shell there it has only the relay-refusal ladder's bound (08 S-3).
6. **LC6's launch dialog is unconfirmed on `827a58f`.** Today's device capture showed none.
   - The unasked call paths are still real (04 P1).
   - The WebView has **no Permissions API** (S3 research A14). So the fix lane's gate never calls
     geolocation in the shell, which is the safe direction.
   - It also means the shell needs 04's native door to place anybody without a press.
7. **The root has 945 B of headroom by the live receipt (12 §4), not 1.5 kB.** Every root-touching
   proposal (03's *Near me*, 04's gate) has to be measured together.
8. **S2 and S3 are coupled at one number.** If S3 sends coarse positions on a clock slower than 240 s
   (07, S3 research), S2's fixed 300 s line hollows every coarse sharer by design. A declared cadence
   (03, 12) is the joint (D8).

---

## 1. Consensus: recommendations two or more perspectives support

| # | Recommendation | Supported by | Evidence | Mark |
|---|---|---|---|---|
| C1 | One pure dating function and one state table in `packages/core`. The grid, streets, radar, list, panel, Status, board and Distress card all read it. **It deletes cutoffs, it does not add one**, and the root never imports it | 01 §1.1, 03 §2.1, 04 §4.2, 05 §1.2, 08 §2.2, 09 §2a, 11 §3.1, 12 §4 | Eight or more thresholds today: `blips.ts:48-50`, `presence.svelte.ts:29,38,72`, core `presence.ts:227`, `floor.ts:93`, `last-known.ts:181-187`, `watch-state.ts:225`, daemon `config.ts:129`, field-native `send-fix.ts:41`, `Radar.svelte:8` (01 R16, 05 F12, 08 F15) | VERIFIED |
| C2 | **Two ages per person**: when the fix was taken, and when the phone was last heard. Shown apart, worded about the fix or the phone, never about the person | 03 I3-1, 05 §1.2, 08 R-4, 09 §2a, 11 §2 | The board's "heard 20s ago" beside the map's "HEARD 25 MIN AGO" for one person (03 spike B2; `blips.ts:84,147`; `floor.ts:28`) | VERIFIED |
| C3 | A copy a relay stored before end-of-stored-events never counts as contact and never teaches a clock | 05 F6, 08 F1-F2, 09 P2, 11 A1, 12 X7 | `presence.svelte.ts:109,129,154-156` drops `how.stored`; the nudge fires up to 299 s late (05 spike B part 2; 08 S2) | VERIFIED |
| C4 | On the strfry commons the misleading skew is a **fast** clock. A phone more than 60 s slow is refused outright, not shown stale | 05 F1-F2, 08 F6, 09 P6 and D7, 11 N1 and N6 | strfry `rejectEphemeralEventsOlderThanSeconds = 60`, `rejectEventsNewerThanSeconds = 900` (verified from `strfry.conf` and `src/events.cpp`); 05 spike B 1b; 08 S6 and S7a; 11 P3 | VERIFIED |
| C5 | Classify every time-based relay refusal, and say it once in plain words on Distress and Status ("this phone's clock is about N min behind"). Never an alarm | 05 E1, 08 E1 and R-6, 09 §4c, 11 N6 | No code handles `expired` (08 F7); `refusing.svelte.ts:46-53` classifies volume only | VERIFIED; in progress for Distress |
| C6 | Put a fix's time on the device's own clock at the edge, clamped to [0, `maximumAge`] and never in the future. GNSS time can differ from the phone's clock | 04 §4.2, 08 F13 and R-2, 09 §2a, 11 N4 and E1, 12 X4 | Android `Location.getTime()` reference; Chromium `LocationProviderAdapter`; field-native `AndroidFixSource.java:125,130` | VERIFIED in source; LIKELY on the device (DM9) |
| C7 | Re-derive every state from the clock on `visibilitychange`, `pageshow` and resume, before the first frame | 01 X-b, 05 X2 and §1.4, 06 §2.1 and §3, 09 T2 | Hidden-page timers are throttled or frozen | LIKELY (06 §3: the test hides the page 6 min, shows it, and asserts stale) |
| C8 | Freshness changes **shape and words**, never opacity. No continuous decay | 01 §1.1, 03 §2 (rejected), 06 §2.1 (rejected), 10 §1c.2. 09 dissents (D13) | In Low signature an aging *out* blip and a fresh *overdue* one are 1.36:1 apart (01 E; 10 A4) | VERIFIED |
| C9 | The Distress alarm is an overlay that no freshness rule touches, on both renderers | 01 R3, 03 §2.2, 09 D6, 10 F4 | `Radar.svelte:91,111,115`; `streets.ts:243-246`; unchanged on the fix lane (RC4) | VERIFIED |
| C10 | Overdue and Assist carry a shape, not hue alone | 01 R2, 03 I3-8, 10 F3 | Out against overdue is 1.06:1 standard and 1.40:1 Low (`contrast.mjs` on `tokens.css`) | VERIFIED |
| C11 | The list is the map's complete text twin: <ul><li>everybody, including people with no position;</li><li>Distress first;</li><li>a stable order;</li><li>words, not border colour;</li><li>`data-fresh` on every row</li></ul> | 03 I3-3, 09 D5 and T5, 10 F6-F8, 11 §3.1 | `blips.ts:75,91`; map `+page.svelte:97,490-491` | VERIFIED |
| C12 | The raw fix lives in memory only, for the operator's own mark, distance and arrow. Only a coarsened value goes into a payload, **enforced by a type**. Core refuses a position labelled coarse that is not on the lattice | 01 §1.4, 02 §2.1, 04 §4.3, 05 §1.3, 07 §3.1, 09 §2c; S3 research S3-a ("supported unanimously") | Six send paths (07 F8); `validate.ts:76-90` accepts any `precision_m` | VERIFIED |
| C13 | One coarsening function in core for every path. Accuracy chooses the grid, not the permission | 02 F4, 04 V1, 07 §3.5 | `internal/api.ts:42-47`; field-native `native/fix.ts:20-28`; `position-once.ts:18-25` | VERIFIED |
| C14 | "Exact" stops meaning precise: <ul><li>accuracy travels with the fix;</li><li>the ring is a 95% radius, about 1.6× the 68% figure;</li><li>the decimals follow it</li></ul> | 02 F3, 03 I3-11, 04 A6, 08 §2.1, 09 D8, 10 §1c.9; S3 research finding 8 | `gridFor('exact', ≤ 500)` returns 0 (`position.svelte.ts:50-53`); `fix.ts:20-27`; W3C §6.6 and Android `getAccuracy()` both define accuracy at 68% | VERIFIED |
| C15 | Coarse cells get hysteresis, and its margin must keep the label true | 01 §1.4, 02 §2.3, 03 I3-12, 06 §2.3, 07 §3.3, 09 §2c, 11 A7, 12 §1.4 | 02 spike 1; 03 C4; 09 `position.out` | VERIFIED. The form is D1 and D2 |
| C16 | No random offset redrawn at each sign-on | 02 R-A, 07 F2, 09 P8; S3 research finding 2 | 02 spike 2a (77 m box after 10 nights); 07 dwell (56 m after 30 nights); 09 (one reported centre fixes the phase); Dhondt et al. CCS 2022 | VERIFIED. 04 dissents (D1) |
| C17 | "Moved" scales with the fix's accuracy; the bare 15 m goes | 02, 04, 06, 08, 09, 11, 12; S3 research S3-d | 02 spike 3 (35–98 moved sends an hour standing still); 09 (72% of beats at 20 m accuracy) | VERIFIED. The formula is D4 |
| C18 | Trails only from fixes good to 25 m. No tweening or smoothing of anybody's position, on the wire or the map. A still re-send repeats the point already sent | 01 §1.2 and §1.4, 02 §2.8, 06 §2.3 (Kalman rejected); S3 research S3-d | `board.svelte.ts:197-203` | VERIFIED |
| C19 | Location is asked only on a person's press: <ul><li>nothing at launch;</li><li>never inside the Distress flow;</li><li>a pre-ask line that never says "Choose Allow";</li><li>not asked, refused, blocked, off and no fix each in its own words</li></ul> | 03 §2.5, 04 §0, 06 §6, 07 §3.5, 09 §2c, 10 §1c.10, 11 F6; S3 research S3-g | The untapped call paths: `+page.svelte:445`, `session.svelte.ts:1255`, `distress/+page.svelte:22` (04 P1). Every e2e pre-grants location (04 P1-T) | VERIFIED in code |
| C20 | Freshness never changes order, status or the tone of a name, and never alerts. Nothing about peers' freshness is announced or vibrated. Escalation stays position-blind | 03 §2.1, 08 E3, 09 D11, 10 §5, 11 A5 | `escalation/executor.ts` never reads `position` (09 D11) | VERIFIED |
| C21 | No new persistence: <ul><li>raw fixes, hysteresis and offsets stay in memory;</li><li>the held check-in is coarsened and sealed;</li><li>Live state is cleared on wipe and burn</li></ul> | 02 §2.3, 05 §1.3, F4 and F9, 07 §7, 08 §6, 09 T7 | `session.svelte.ts:341` writes a coordinate in plain text; `presence.seen` has no `onWipe` | VERIFIED. `presence.forget` is in progress (`maps/fix-wipe-still` `3fa235e2`) |
| C22 | Streets update one feature by id (`promoteId`, `updateData`), not four whole sources on every tick or fix | 01 §1.2, 06 §2.1, 08 §4 | `streets.ts:333-363`; map `+page.svelte:57,65-71`: 2,880 `setData` an hour on an idle map | VERIFIED |
| C23 | The radar under the compass rotates one group, once an animation frame, with a dead-band | 01 §1.3, 06 C5-C6 | `Radar.svelte:34-45`; Chromium pumps orientation at 60 Hz | VERIFIED in code |
| C24 | The precision ring is visible: at least 1.5 px, at least 3:1, a neutral colour. Its invisible fill goes, and it is not a tap target | 01 R4-R5, 10 F5 | `Radar.svelte:85,112`; `streets.ts:226` | VERIFIED |
| C25 | Streets read their tokens from inside `.terminal`, and re-read them on a signature change | 01 R17, 10 F1 | `streets.ts:133` (`:123` on the fix lane) | VERIFIED |
| C26 | Presence wraps are spread across the beat, not sent as one burst | 06 §0, 07 §3.4, 12 §1.4 | `presence.svelte.ts:178` (`Promise.allSettled`); `session.svelte.ts:586-590` | VERIFIED in code. Radio cost (06 R3): the 29 s pings keep the radio connected 94–100% of the time anyway |
| C27 | The holder's download gets a byte budget. The KEM ciphertext costs 2,177 B a wrap, not the 1,088 that `presence.ts:90` states | 06 B2 and §1.4, 12 §4 | `sizes.mts`; `event-sizes.mjs` | VERIFIED |
| C28 | Every S2 and S3 wire field is additive and sealed, and readers ship before writers | 02 §2.5, 08 §4, 09 §2c, 12 §1.1 | 12 X1–X3 | VERIFIED |
| C29 | An optional, sealed, sender-declared cadence, so a reader can tell "on a slow cadence" from "lost" | 03 §2.1, 12 X5 | `SharingSchedule.java` (minutes apart); 03 C1 | LIKELY |
| C30 | **The test design:** <ul><li>property tests on the kernel;</li><li>a built-artifact spec that the same blip is in the same state on every surface;</li><li>clock-skew and strfry-window fixtures;</li><li>a fake geolocation that can fail, go silent and stamp its own time;</li><li>open defects kept as named witnesses, never skips</li></ul> | 03 §5, 04 §7, 05 §6, 08 §5, 09 §5, 11 §3, 12 §5 | 0 `data-fresh` assertions in `e2e/` (03 I3-16; 11 §1) | VERIFIED (the gap) |
| C31 | Distance and direction say their uncertainty: <ul><li>in space, a compass point only past 2.61 u (02);</li><li>in time, "to where they were" (03)</li></ul> | 02 §2.7, 03 I3-6 | `AreaPanel.svelte:109`; map `+page.svelte:428-433` | VERIFIED |
| C32 | Wrap and clamp after snapping at 180° and the poles, and unwrap `middle()` | 02 F8, 07 §4, 11 §5 | 02 spike 4d | VERIFIED |

---

## 2. Dissent

Each row gives the positions, what each rests on, what would settle it, and a recommendation with its
reason. **Nothing here is averaged:** where a perspective stands alone and is right, the
recommendation says so.

| # | Question | Positions | Evidence each rests on | Settled by | Recommendation and reason |
|---|---|---|---|---|---|
| **D1** | **Coarsening scheme for a coarse share** (LF13) | <ul><li>**02:** fixed public grid with held-cell hysteresis of 0.2 s (100 m). The first fix is a plain snap, so the same spot gives the same cell every night. A secret offset only as a later upgrade (§2.2–2.3, §2.11)</li><li>**07:** secret per-device keyed edges (HMAC, B = 100 m, key K in Accruing), plus hysteresis drawn at random from 50–150 m at each switch and never stored. A Distress takes the fresh keyed cell (§3.2–3.3)</li><li>**04:** a random offset per session (Wipeable), then the snap, then hysteresis (§3)</li><li>**06 and 09:** public grid with an accuracy-scaled margin, `max(50, acc)` or `max(r95, 50)`</li><li>**S3 research:** secret per-device offset, σ = cell/4, drifting slowly, Wipeable; a randomised trigger of 0.5–1.5× the half-cell; a time quantum; never redrawn per session (B2, S3-b)</li></ul> | <ul><li>02 spike 1: 0 flips at 0.2 s, and the one-night leak of ±2–9 m is gone</li><li>07 dwell-600, 30 nights near an edge: the line comes back to **4 m** under 02's scheme and **44 m** keyed. The share placed on a line within 10 m is 30% against 14% (12% is the face-value baseline). Walked hour: 168 against 191 m</li><li>Per-session offsets are worst over nights: 07 S2 (56 m), 02 R-A, 09 `position.out`</li><li>Dhondt et al. 2022: re-randomised zones "may actually improve our attack's efficacy" (research A8)</li><li>The IETF hidden trigger is the only privacy design of hysteresis, and it is randomised (A2)</li></ul> | A spike in 07's harness that adds: <ul><li>AOSP's drift (σ = 125 m, 3% an hour);</li><li>the research's trigger;</li><li>a weekly rotation;</li><li>a map-matching observer (07 §8: the generic observer flatters every scheme).</li></ul> Score it on 07 §6.1's gate **and** on the label bound (D2). Then owner Q1 | <ul><li>**Decline 04's per-session offset now.** Three seats and the literature measure it worst</li><li>**Ship 02's fixed-margin hysteresis as the interim.** It is the cheapest step both seats measure as better than today within one night (07: the line goes from 2 m to 110 m)</li><li>**Target a secret per-device component** (07 and the research), with parameters from the spike</li></ul> *Reason:* 02's case across nights rests on X2 ("a strip 200 m wide"), and 07's dwell measurement refutes it |
| **D2** | **What the label promises under coarsening** | <ul><li>**02 and 03:** `precision_m` is a promise, \|shared − raw\| ≤ 0.99 s, which needs a box margin ≤ 0.207 s</li><li>**01:** any hysteresis ≤ 146 m keeps the ring true</li><li>**07:** draw the ring from measured percentiles under keyed edges (p90 372 m, p99.9 about 790 m)</li><li>**09:** radius = s/√2 + 1.621a</li></ul> | <ul><li>03 C4: 125 m of margin gives 530 m</li><li>**Arithmetic, this pass:** 01's 146 m is a linear sum, true only for a Euclidean margin. With 02's box margin the bound is √2(250 + h) ≤ 500, so h ≤ 103.6 m</li><li>09's formula leaves out its own hysteresis margin</li><li>Under 07's parameters the worst case is √2(250 + 100 + 150) ≈ 707 m</li></ul> | Arithmetic, then D1's spike | r95 = B<sub>scheme</sub> + 1.62a (02 §2.6), where B<sub>scheme</sub> is the chosen scheme's own worst-case distance. Reject accuracy-scaled margins (06, 09) unless `precision_m` grows with them (03 §2.6). *Reason:* the label then cannot drift from the scheme |
| **D3** | **Send on a clock or on motion** | <ul><li>**07:** constant cadence, each send at a random moment: coarse every 120 s, exact every 15 s</li><li>**S3 research:** a coarse time quantum of 5–10 min</li><li>**02, 06, 08, 09, 12:** send when moved past an accuracy gate</li></ul> | <ul><li>07 `cadence-200`: LF14's fix alone raises an outside observer's moving-or-still call from 0.71 to **0.85**. A constant cadence leaves the base rate, 0.70</li><li>07 F3: `t=position` is a cleartext tag (`signal.ts:358`) on a kind any subscriber reads</li><li>The cost: 06 §1.4 (a holder with 20 out takes 69 MB/h, about 153 kbps); 12 §4 (430 MB a night); 07 §5 (+85 KB/h a relay for coarse at 120 s, +0.5–0.7 MB/h a relay for exact at 15 s)</li><li>Android, Apple and Location Guard all slow coarse down (research finding 3)</li></ul> | Owner Q2 and Q3, with 06 measurement H (a Distress under a holder's load at 128 kbps) and 07 §6.4 (a relay-log KS test) | **Coarse on a clock.** It is cheap, and coarse is the choice made because where somebody is matters. **Exact is the owner's** (Q2). The gate in D4 then matters for exact only |
| **D4** | **"Moved"** (LF14) | <ul><li>**02:** d ≥ max(15, 2a), or d ≥ 15 with speed ≥ 1 m/s</li><li>**06:** d > max(15, a<sub>sent</sub> + a<sub>now</sub>)</li><li>**04:** d > max(15, 2√(a₁² + a₂²))</li><li>**09:** d > max(15, 1.62a)</li><li>**08, 12, 11's A7:** max(15, a), the audit's rule</li></ul> | <ul><li>06 §2.3: the audit's rule leaves 73 sends an hour still in a canyon; the circles leave 21–24; a walker in a canyon is 13–27 m further off</li><li>02 spike 3: 2a with the speed term sends 8.4, 5.2 and 2.7 an hour still, and a walker's lag p95 stays at 34 against 32 m urban</li><li>02 F6: max(15, a) does nothing at urban accuracy (12.9 m)</li><li>09: 72% of beats fall to 23%</li><li>12 assumes 720 → 45 an hour; 02 and 06 measure today at 35–98 moved sends plus 15 still</li></ul> | One replay of real Redmi wander through all five rules (06 measurement B, logged as 02 §5.3 keeps it), including whether the WebView reports `coords.speed` (DM12) | **06's two-circles form as the base, plus 02's speed term** if the replay shows a usable speed. Reject 08 and 12's rule. *Reason:* only 02's variant was measured holding a walker's picture, which would remove 06's owner question; the audit's rule is inert in the commonest case |
| **D5** | **The reader's dating rule** (05, 08, 09, 11) | <ul><li>**05:** a learned offset per sender, m = min(receipt − `created_at`) over the last 8 live events; a stamp is read as min(s + m, receipt) (§1.2)</li><li>**08:** no learned offset. Intervals inside the payload are added to an anchor: live = min(receipt, stamp + relay window + 15); stored = min(receipt, stamp), marked *about*, **never fresh** (§2.2)</li><li>**09:** the sender normalises `at`; the reader takes the lower envelope over live messages, capped at 120 s; a stored offset ≤ 0; *clock not yet checked* until two live messages (§2a)</li><li>**11:** one kernel with branded clock types, and the rule decided only after E1 and E2 (§3.1, §7.5)</li><li>**Fix lane:** peers already use 08's interval (`blips.ts:207-210`); stored presence uses one earlier skew sample (`presence.svelte.ts:155`); the board is in the sender's frame</li></ul> | <ul><li>09's 142,296-case model: 0 cases younger than the phone said, worst 5 s while checked. Its residual is a hostile first replay, which reads fresh but *unchecked*</li><li>08's 13 timelines: no relay makes anybody fresher than 75 s past their stamp; a stored copy is never fresh; the residual X7 is bounded by the cadence</li><li>05 `dating_model.py`: m cancels a fast sender</li></ul> | A bake-off spike: the three rules through 09's enumeration, 08's timelines and 11's six properties. Score shown-younger, stored-only-fresh and false-stale. Run DM9 and DM10 first | **08's interval and anchor as the reader**, with: <ul><li>09's sender normalisation and qualifier words;</li><li>11's branded clock types;</li><li>05 and 09's learned offset only to word "their clock is about N min ahead".</li></ul> *Reason:* equal guarantees on the live path, no state per sender, the shape the fix lane's peer code already has, and it closes 09's one residual in the safe direction |
| **D6** | **The reader's clock for ages** | <ul><li>**01 X-a:** monotonic</li><li>**05 and 08:** the wall clock; `performance.now()` only to detect a step</li><li>**09:** max(wall elapsed, monotonic elapsed) on both ends</li><li>**04:** `elapsedRealtimeNanos` in the app</li></ul> | 05 §1.6 (High Resolution Time says nothing about sleep; `uptimeMillis` stops); 08 R3 (`CLOCK_MONOTONIC` excludes suspend); 09 §2a | Arithmetic; DM9 confirms it cheaply | **09's max().** It undercounts only if both clocks do, which takes in 05 and 08's step detection. 01's X-a is withdrawn on this evidence |
| **D7** | **The corrected sender clock: scope and source** | <ul><li>**In progress:** Distress only</li><li>**05 and 08:** every stamp. 05 applies an offset between 5 s and a day; 08 needs two reads a minute apart that agree within 10 s, over 30 s, capped at 900 s</li><li>**05:** a relay refusal sets a flag, not the offset. **08:** the retry step that worked becomes a provisional offset</li><li>**04:** measure in the app and warn at the point of writing, never correct (`declined.md`, "clock unverified")</li></ul> | <ul><li>strfry's windows (C4)</li><li>08 F14 and 12 E2: the shell's sources</li><li>Android's network and GNSS clocks need API 33 and 29 (04 §4.2), which an Android 8 phone (API 26–27) lacks</li><li>08 F18: a corrected clock removes a skew fingerprint shared by the throwaway wraps</li></ul> | Owner Q8 | **Every stamp**, with 08's agreement rule and retry ladder, and the correction dropped on "created_at too late". *Reason:* one corrected clock keeps the sender's intervals coherent (08 S-2). In the shell, the source is the owner's call |
| **D8** | **Thresholds, and the aging line** | <ul><li>**01, 05, 08, 09:** keep 60 and 300 s. 09 adds 900 s for last-known</li><li>**03:** drop the 60 s line. *Live* while the fix is no older than the cadence plus 30 s</li><li>**12 X5:** a reader's stale line must exceed the slowest still cadence in the fleet; declare the cadence</li><li>**02 §2.9:** thresholds in time, never per precision</li><li>**11:** sweep 180, 300 and 600 s</li><li>**S3 research:** a 5–10 min coarse quantum</li></ul> | <ul><li>03 C1: a still sharer on the 4-minute beat reads aging 74% of the time</li><li>03 C2: 6% of minutes flicker on the heartbeat</li><li>05 F3: a 60 s margin</li><li>12 X5: native fixes come 15–240 min apart</li></ul> | 11's threshold sweep, with 03's cadence-relative rule as variant B, scored on false-stale against false-fresh. And Q3 | <ul><li>Keep the fix-age bands in time. The 300 s hollow is decided (map.md)</li><li>Judge the **heard** axis against the declared or observed cadence (03 and 12)</li><li>The sweep decides the 60 s line</li><li>**If Q3 picks a coarse cadence over 240 s**, coarse fix bands also take the cadence as an input, in one table</li></ul> *Reason:* this keeps 02's one clock for the fix, and stops screen-off and slow coarse sharers reading as lost |
| **D9** | **What "last-known" means** | <ul><li>**01:** presence or the board lost them; held until stand-down or the close</li><li>**03:** fix ≥ 300 and heard ≥ 300. A stand-down or a stop to sharing takes the mark away, and the panel keeps the cause. On a peer's phone, no</li><li>**05:** the source stopped on purpose</li><li>**08:** heard ≥ 300, or stored-only past the cadence, on both maps, until stand-down, the close or a wipe</li><li>**09:** fix ≥ 900 or sharing stopped; removed at stand-down; a peer's fix stays</li><li>**Fix lane** (LC4): peers' last-heard kept for the tab</li></ul> | <ul><li>Doctrine: `presence.svelte.ts`, "never where you were"; map.md §9 bent that for the watch alone (03 §6)</li><li>08 S1</li><li>09 T6–T8</li></ul> | Owner Q7 for peers; the sweep for any time | <ul><li>**Last-known is the heard axis**: silence past the cadence. Never a fix-age threshold, so drop 09's 900 s, since fix age already has bands (02 §2.9)</li><li>**Stand-down, wipe, burn and the close remove** (03; 09 T7)</li><li>**A stop to sharing removes the mark**, and the name stays with "stopped sharing 21:04" (03), because the operator's own act withdrew it</li></ul> |
| **D10** | **Accuracy on the wire** | <ul><li>**02:** `accuracy_m`, bucketed up, sent on a gridded fix only above 0.1 s</li><li>**08:** `acc_m` on exact fixes only, never replacing `precision_m: 0`</li><li>**09:** the 68% figure as given</li><li>**03:** exact's `precision_m` becomes the accuracy band</li><li>**01:** one radius, max(cell, bucket)</li></ul> | <ul><li>08 §2.1: `fixDue`'s exact branch reads `precision_m` (`session.svelte.ts:304-305`)</li><li>12 §1.1: additive fields keep old readers as they are</li></ul> | The wire contract (12), with 07 ruling on whether buckets fingerprint | **02's additive, bucketed, gated field**, not 03's reuse of `precision_m`. *Reason:* changing what `precision_m` means breaks `fixDue` and every old reader at once |
| **D11** | **The scheduler** | <ul><li>**01:** a 1–5 s tick that re-derives and diffs. It rejects a scheduler with no tick: a missed boundary, such as overdue (`board.svelte.ts:439-449`), fails silently</li><li>**06:** deadlines and `feature-state`, no tick</li></ul> | <ul><li>01 B: a still board goes from 3,780 to 136 `setData` an hour</li><li>06 §1.2: 32,400 → 135–180</li><li>`feature-state` cannot drive `icon-image` or `text-field` (06 C8, 01 §1.2)</li></ul> | 01 M-a and M-b, 06 D, and the hidden-page test (C7) | **Deadlines for drawing (06), plus a slow re-derive-and-diff tick (01)** that sends nothing when nothing changed. Glyph changes go through `updateData`. *Reason:* each seat's guarantee survives |
| **D12** | **Ages printed on the map** | <ul><li>**01:** from stale only, rounded up</li><li>**03:** a second line only for old, last-known, Distress and the selected blip</li><li>**10:** from 60 s</li><li>**06:** by the minute, through `updateData`, if wanted</li></ul> | 01 R12: 240 repaints an hour against 6; 03 R3: labels pile up | Instrument W at the Redmi's size; 01 M-a | **01 and 03.** 10's words for aging live in the list twin and the accessible name, which is where 10 itself puts text equivalents |
| **D13** | **How aging is drawn** | <ul><li>**09:** filled at 70%, with a ring that empties (the audit's C5)</li><li>**01:** an annulus. **03:** a thin outer ring</li><li>**06:** at most five steps, if at all</li><li>**10:** full opacity, with the age printed</li></ul> | 01 R1 and 10 A4 (1.36:1 in Low signature); `Elapsed.svelte:9-12` forbids a draining bar on a Distress (03); 06 (continuous render cost) | — | **No opacity and no draining.** Four seats measure against it, and 09's own D6 points the same way. S6 picks the glyph |
| **D14** | **The tone of stale** | <ul><li>**10:** cold</li><li>**03:** warn, as `+page.svelte:438` does today</li></ul> | 10 §5: silence styled as a warning edges toward inferring from silence | Owner Q9 | **Cold.** Keep *call first* |
| **D15** | **The word for precision** | <ul><li>**10:** "within" everywhere</li><li>**03:** "about" for a 68% radius</li><li>**02:** "within ~R" of r95</li></ul> | 03 I3-11; W3C §6.6 | — | **Draw r95 and say "within ~R m".** 03's objection is to a 68% ring, which r95 removes |
| **D16** | **The permission door in the app** | <ul><li>**04:** override `onGeolocationPermissionsShowPrompt` so the WebView never launches a dialog, and add `askLocation` and `locationState` for presses</li><li>**07, 09, 10, the fix lane:** gate on `permissions.query`</li><li>**07:** in the shell, never place anybody without a press. **04:** place silently where the grant is held</li></ul> | <ul><li>S3 research A14 and A17: the WebView has no Permissions API, and Capacitor turns any call into a native request</li><li>04 P1: `resume()`, the map page and the Distress route can still raise the dialog</li><li>04 P2 (LIKELY)</li><li>Today's capture: no dialog</li></ul> | DM2 (read-only), DM16 | **04's door.** The research's `checkPermissions()` is its state read. *Reason:* it is the only proposal that closes P1 and P2, and it does not depend on a LIKELY |
| **D17** | **The root's headroom** | <ul><li>**03 and 04:** 1.5 kB (CLAUDE.md: 58.5 of 60 kB)</li><li>**12:** 60,495 of 61,440 B gzipped on the live receipt, so 945 B</li></ul> | `navcom-health.json` `root_tiers.first_paint`, build `273b3cc` | `budget.mjs` on the candidate | **Plan to 945 B** until it is measured |
| **D18** | **The tier of a secret offset**, if D1 takes one | <ul><li>**07:** Accruing. A panic wipe keeps it and a burn destroys it, since "not a location"</li><li>**S3 research:** Wipeable, with a weekly rotation as a candidate</li></ul> | 07 dwell: one extra sample of a regular stop is negligible | D1's spike, run with rotation; the decided-record seat | **Wipeable.** 07's own measurement says the sample after a wipe costs nothing, and a wipe should end what can place tonight's operator |
| **D19** | **Where a session starts** | <ul><li>**02:** the first fix is deliberately the same cell every night</li><li>**S3 research S3-e:** hold the first coarse release for one quantum. Where a session starts is the home signal (Krumm)</li></ul> | Krumm 2007; Strava's 200 m (claim) | Owner Q4 | Owner's call. Holding it costs the watch the first minutes |
| **D20** | **The self marker** | <ul><li>**01:** a GL bullseye with a 3 px dead-band, matched across surfaces</li><li>**06:** a DOM marker, as MapLibre's GeolocateControl draws it</li></ul> | 01 rejects N markers (`marker.ts:402-406`), not one | 06 D | **Either,** as long as it takes S2's state (06 §3) |

---

## 3. New defects the audits found

These are **not** in the original audit's tier tables. Each gets an RC number. "In progress" means
another branch is on it today.

### 3.1 Tier 1: a person, a Distress or a saved night is affected (17)

| ID | Defect | Found by | Evidence | Mark |
|---|---|---|---|---|
| RC1 | The watch's Distress card dates the fix by **receipt**, ignoring `position.at`: a fix lost underground 30 min ago reads "40 s ago" | 09 D1 (03 X2) | `watch/+page.svelte:307-308` (still so on the fix lane); `board.svelte.ts:1688`; 09 model: 59,216 cases shown fresher | VERIFIED; in progress |
| RC2 | Each retry of an unanswered Distress is its own card, re-signed now, so the newest card is never more than about 80 s old | 09 D2 | `transport.ts:386-397, 954-955`; `board.svelte.ts:1667-1693` | VERIFIED. Must land with RC1 |
| RC3 | The card shows the Distress's starting fix over a newer position beat, labelled newer than it is | 09 D3 | `session.svelte.ts:1148-1151`; `board.svelte.ts:1606,1622` | VERIFIED |
| RC4 | **Freshness dims the alarm.** On the radar a stale Distress's ring drops to 2.55:1 and its mark goes hollow grey. On the streets, stale is tested before Distress | 01 R3, 09 D6, 10 F4 | **Fix lane:** `Radar.svelte:107-109`; `blip-layers.ts:43-46`. The LF5 fix (`51f23adf`) makes every off-board Distress age, so this is now commoner | VERIFIED |
| RC5 | A Distress with no fix is absent from the map screen, and an operator with no position is dropped rather than listed as unknown | 09 D5, 10 F8 | `blips.ts:75,91` | VERIFIED |
| RC6 | A Distress is not in text on the accessible path, and the list re-sorts every 5 s with Distress not first | 03 I3-3, 10 F7 | `Radar.svelte:81`; map `+page.svelte:97,490-491` | VERIFIED in code; LIKELY with TalkBack |
| RC7 | **A fast sender clock understates a frozen fix by its skew, and a fast holder's phone hollows the whole board.** LF12 names only the slow direction | 05 F2, 08 F5, 09 P6, 11 N1 | **Fix lane:** `board.svelte.ts:1489,1504`, and `blips.ts:187-188` for off-board Distress. Spikes: 05 B 1b, 08 S6/S7a, 11 P3 | VERIFIED |
| RC8 | A phone 61–120 s slow reads its watch as *On station* while every `20910`, `20911` and `20913` it sends is refused, and nothing names the clock | 08 F7 (05 F1, 09 D7, 11 N6) | `watch-state.ts:239` (120 s) against strfry's 60 s | VERIFIED. In progress for Distress only |
| RC9 | strfry keeps ephemeral events by their own stamp, so a **fast** phone's stored heartbeat is replayed as "just heard" for up to 15–20 min | 08 F8 | strfry `RelayCron.cpp`. **Fix lane:** `presence.svelte.ts:155` reads `min(stamp + earlier skew, now)`, which is *now* for a stamp ahead with no earlier sample | VERIFIED. **LF11's fix is incomplete** |
| RC10 | A box-held watch drops any event stamped more than 300 s from its own clock, Distress included, saying so only in the box's console. A phone 5–15 min fast reaches strfry but not the box | 08 F10 | `watchtower.ts:934-941`; `config.ts:129` | VERIFIED in code; the effect on a Distress is LIKELY |
| RC11 | **Build skew:** the board on navcom.app (main) reads field-native's kept fix as fresh | 12 X1 | field-native `send-fix.ts:64-75`; main `board.svelte.ts:1440,1484` | VERIFIED in code; LIKELY live |
| RC12 | **Build skew:** an older board takes an automatic restate as a sign-on and resets an overdue check-in clock; an older box refuses it | 12 X2 | main `board.svelte.ts:1479-1482`; main `validate.ts:110`; `signals.spec.md:215-218` | VERIFIED in code |
| RC13 | **Build skew:** a spot report moves its reporter's blip onto the spotted place on an older board, and queues it as an ask | 12 X3 | main `board.svelte.ts:1157-1162, 1442, 1514-1516` | VERIFIED in code; LIKELY to occur |
| RC14 | A presence beat to six or more peers is one burst, which matches relay.damus.io's rate-limit trigger. An address ban takes out reads too, Distress included | 12 R2 | `presence.svelte.ts:178`; `groups.md:534-538` (one measurement, 2026-10-29) | LIKELY |
| RC15 | Android's location dialog can open over the Distress screen when a one-time grant has lapsed | 04 P2 | `distress/+page.svelte:22` → `resume()` → `watchPosition`. Not on the Android 8–10 floor, which has no one-time grant (research A13) | LIKELY (DM16). 04 asks the owner to confirm Tier 1 |
| RC16 | Raw fixes reach logcat in debug builds, outside both panic wipe and burn | 04 B4 | No `loggingBehavior` set; `NavcomSharingPlugin.java:253-269`; the Redmi runs a debuggable build | Chain VERIFIED; in the log LIKELY (DM17) |
| RC17 | After a burn the tab keeps showing peers' callsigns and positions | 05 F4 | `presence.svelte.ts:64` has no `onWipe`; `wipe/+page.svelte:64-94` | VERIFIED. In progress (`3fa235e2`) |

### 3.2 Tier 2: handling that makes the map feel broken, or misleads (30)

| ID | Defect | Found by | Evidence | Mark |
|---|---|---|---|---|
| RC18 | One key, `Heard`, means the fix's age on the watch and the receipt time on a peer's phone | 03 I3-1 | `blips.ts:84,147`; `floor.ts:28` | VERIFIED |
| RC19 | Selection and Follow vanish silently when a blip leaves. Follow stays armed out of sight, the hub jumps, and the camera snaps back later | 03 I3-4 | map `+page.svelte:89-95, 225-227` | VERIFIED |
| RC20 | Following somebody moves the radar's hub, so its rings no longer mean *from me* | 03 I3-5 | map `+page.svelte:92` | VERIFIED |
| RC21 | Distance and Directions are offered unqualified on a 25-minute-old fix | 03 I3-6 | map `+page.svelte:428-433, 449-451` | VERIFIED |
| RC22 | A Distress inserts a row that moves Follow and Directions under the thumb | 03 I3-7 | map `+page.svelte:426-434`; panel.md rule 4 | VERIFIED |
| RC23 | Sharing can be stopped mid-patrol but not started | 03 I3-13 | Status `+page.svelte:827`; `session.svelte.ts:1027` | VERIFIED |
| RC24 | An operator who shares nothing gets no distance or arrow to their own destination | 03 I3-15 | `blips.ts:133`; `position.svelte.ts:131-133` | VERIFIED |
| RC25 | The hourly wake and the native path coarsen by permission, not accuracy, so a 1.5 km fix goes out as "exact" or "500 m" | 02 F4, 04 V1 and A5, 07 F10 | `internal/api.ts:42-47`; field-native `native/fix.ts:20-28` | VERIFIED |
| RC26 | `coarsen()` can output past ±180° or 90°; `isValidPosition` then refuses it and the fix drops silently. `middle()` crosses 180° wrongly | 02 F8 | `validate.ts:76-89`; `geometry.ts:51-56`; spike 4d | VERIFIED |
| RC27 | **Capacitor's permission handling:** <ul><li>Back reads as granted, then fails as "unavailable" (P5);</li><li>the plugin says Android "will ask" after it has stopped asking (P6);</li><li>`openAppSettings` has no caller (P7)</li></ul> | 04 P5–P7 | `BridgeWebChromeClient.java:61-65`; `Bridge.java:1167-1194`; `native-sharing.svelte.ts:270-272` | P6 and P7 VERIFIED; P5 LIKELY |
| RC28 | The plugin compares GNSS and wall-clock times to choose and to keep fixes | 04 A3, 12 X4 | `AndroidFixSource.java:125,130`; `SharingSchedule.java:89-91` | VERIFIED |
| RC29 | **A still, healthy operator can read stale.** <ul><li>The 60 s margin between the 240 s still beat and 300 s is eaten by `maximumAge` and skew;</li><li>honest dating hollows a still phone whose callbacks stop</li></ul> | 05 F3; 03 I3-10, 01 X-c, 11 N5 | `session.svelte.ts:295`; `position.svelte.ts:162`; `fix-due.test.ts:26`; 03 C1: 83% hollow | VERIFIED by arithmetic; the callbacks are LIKELY (DM10). The still-beat fix is in progress |
| RC30 | Twenty minutes without signal reads as everybody else going silent: `presence.connected` is true before any relay answers | 05 F5 | `presence.svelte.ts:135`; `subscribe.ts:82` | VERIFIED |
| RC31 | A service-worker update in the night forces a full navigation that loses Live state, and a Distress push can trigger it | 05 F8 | `service-worker.ts:233-236, 322-340`; SvelteKit `client.js:1353-1359` | VERIFIED in code |
| RC32 | The held check-in writes a coordinate in plain text, and after S3 that would be the raw fix | 05 F9, 07 F8 | `session.svelte.ts:341, 866`; `last-known.ts:9` states the rule | VERIFIED |
| RC33 | A cleartext `t=position` plus a motion-driven send rule gives any relay subscriber moving-or-still telemetry. `what-leaves.md:47` omits the type | 07 F3 | `signal.ts:358`; `session.svelte.ts:298-307`; `cadence-200` | VERIFIED (measured) |
| RC34 | The position beat runs in phase with the presence beat, which links an operational key to its peers | 07 F4, 06 §6 | `session.svelte.ts:586-590` | Mechanism VERIFIED; exploit LIKELY |
| RC35 | `readPresence` never checks the inner `p`, so a paired peer can forward or replay a heartbeat and fake *watching* | 07 F5 | `presence.ts:158-160` | VERIFIED |
| RC36 | The landing page's one fix decides what the first search fetches, so the host logs an IP beside a GPS region. The comment says it "fetches nothing" | 07 F7 | `+page.svelte:280,295,321-322,438-444`. The fix lane's gate leaves it wherever the grant is held | VERIFIED |
| RC37 | The phone-held board does not clamp a sign-on time, so a fast sender is marked overdue late | 08 F9 | `board.svelte.ts:1487-1620`; the box clamps (`watchtower.ts:658`) | VERIFIED |
| RC38 | "Refused" and "not shared" read the same on the watch | 09 P11 | `session.svelte.ts:492` | VERIFIED |
| RC39 | `ago()` rounds to as much as 1,799 s younger | 09 P14 | `heard-copy.ts:52-57` | VERIFIED |
| RC40 | The streets never read the terminal's tokens: Low signature draws white, and the alarm is not `--t-alarm` | 10 F1 (01 R17) | `streets.ts:133`; `tokens.css:20-64`; unchanged on the fix lane (`:123`) | VERIFIED |
| RC41 | The radar's precision disc is the blip's tap target | 10 F5 | `Radar.svelte:71-92`; SVG 2 §16 | VERIFIED |
| RC42 | `freshness()` reads a non-finite time as fresh | 11 N2 | **Fix lane:** `blips.ts:64-68` handles `null` only. Its readers guard `fix.at` (`:187-210`); the self path and any new reader do not | VERIFIED; latent |
| RC43 | After LF3's fix, a destination and a stale person share the hollow-circle shape | 01 R7 | **Fix lane:** `blip-layers.ts:51-52` | VERIFIED |
| RC44 | Overdue is hue alone (the audit's catalog noted this, untiered) | 01 R2, 10 F3 | C10 | VERIFIED |
| RC45 | **The APK cannot tell builds apart:** <ul><li>`versionCode` falls back to 1;</li><li>the app reads its own bundled `/version.json`;</li><li>the board tells an app operator to "reload"</li></ul> | 12 §1.2, E1–E2 | `build.gradle:31`; `update.svelte.ts:215`; `Board.svelte:72` | VERIFIED in code; LIKELY on the device |
| RC46 | A holder's download at today's cadence (53–69 MB/h) exceeds a 128 kbps prepaid link, and a Distress shares those sockets | 06 §1.4, 12 §4 | `sizes.mts`; `volume.mjs` | LIKELY. Tier 1 if 06 measurement H shows a delay |
| RC47 | Integration's manifest declares no location permission, so an APK built from it alone never gets a fix | 04 §1.2 | `AndroidManifest.xml:65-69` on integration | LIKELY (no build). Merging field-native first removes it (12 §1.2) |

### 3.3 Existing findings that should move up a tier

| Finding | From → to | Why | Evidence |
|---|---|---|---|
| **LF13** | 3 → **1** | Flapping locates a still person to ±2–9 m of a line within the hour, and puts 38% of regular stops on a line within 10 m over 30 nights. Regular stops are where the people served are (07 F12) | 02 F1-F2, 07 F1, 09 P8, 11 N3; Telegram's transitions were binary-searched to 10 m (research A9) |
| **"Exact" up to 500 m** (LC claim 11) | untiered → **1** in a Distress | The watch is handed a point labelled exact that can be 649–809 m off | 09 D8 (severity 4), 02 F3, 03 I3-11 |
| **LF6** | 3 → **2** | From the cell, the compass point is wrong 32% of the time at 500 m; the border readout can put somebody on the wrong side | 02 F5 (spike 4b); `AreaPanel.svelte:109` |
| **LF14** | 3 → **2**, with a warning | Fixing it alone re-opens motion telemetry to relay subscribers (0.71 → 0.85) | 02 F6, 07 F3, 09 P9 |

### 3.4 LIKELY items that would move a tier, and what settles each

| Item | Settles it |
|---|---|
| RC10 (box drops a Distress) | A local box and a phone 6 min fast: 08 §5, journey R-7 |
| RC14 (ban) | Count rate-limit replies to a 6-peer beat on a test relay modelled on damus; never against the commons |
| RC15 (dialog over Distress) | DM16 |
| RC16 (logcat) | DM17 |
| RC29 (callbacks stop) | DM10 |
| RC46 (Distress queued behind traffic) | 06 measurement H |
| LC6 at launch on `827a58f` | DM2 |

### 3.5 What the fix lane and the in-progress branches must also do

- **LF5 (`51f23adf`) landed without the radar half of LF3.** More Distresses now age into the dimmed
  alarm (RC4). 09 §6 put it plainly: never land LF5 without LF3, and take the alarm off freshness
  opacity on the radar.
- **LF11 (`c0a708ab`)** needs `min(receipt, stamp)` with no added skew for a stored copy, and stored
  copies marked *about* and never fresh (RC9; 08 §6).
- **LC4 (`44f60e59`)** keeps peers for the tab. It needs `presence.forget` on wipe and burn
  (`3fa235e2`, in progress), and Q7.
- **LC6 (`121b2b47`)** is safe in the shell because the WebView has no Permissions API. It leaves 04
  P1's other three untapped paths, and the shell's silent placement, to 04's door (D16).
- **The Distress clock** (`wt/fix-e`, no changes yet) has three gaps:
  - **its source in the shell:** the bundled `/version.json`, a cross-origin read with no exposed
    `Date`, and native clocks the floor lacks (§0.5);
  - **its scope:** RC8 refuses `20910` and `20913` too, and `watch-state.ts:239`'s 120 s tolerance
    still reads *On station*;
  - **its ladder:** 08 S-3 is a bound to copy: +120, +300, +600 and +840 s.
- **The still beat** (in progress): 06 §2.2 asks that a planned switch never sets `unavailable`, and 03
  §4 that a fix is requested only when no callback came during the beat.

### 3.6 Corrections to individual audits

| Audit | Says | Correction | Source |
|---|---|---|---|
| 01 §1.4 | Hysteresis up to 146 m keeps the 500 m ring true | 103.6 m for a box margin | D2 |
| 04 §1.3 | "The audit saw the dialog on the device" | Unconfirmed: today's capture on `827a58f` showed none | Device observation |
| 04 P8 | `permissions.query` in the app does not reflect Android's grant (LIKELY) | It does not exist there | S3 research A14 (browser-compat data) |
| 03 §4, 04 §6 | The root has 1.5 kB of headroom | 945 B on the live receipt | 12 §4 |
| 09 §2c | Radius = s/√2 + 1.621a | It leaves out 09's own hysteresis margin | D2 |
| 10 §1a | Fill means "heard recently" | That is one clock. Use the two ages (C2) | 03 I3-1 |
| 12 X4 | `getElapsedRealtimeAgeMillis()` at API 17 | API 33. Use `getElapsedRealtimeNanos()` (API 17) as 04 does | 04 §4.2 |
| 12 §0 | A still city phone sends 240 → 15 an hour | Today 35–98 moved sends plus 15 still; 240 is the ceiling | 02 §7, 06 §2.3 |

---

## 4. Owner questions

Each is one question, with the options and what each costs. Doctrine outranks every vote here
(program §0).

| # | Question | Options and consequences |
|---|---|---|
| **Q1** | **How is a coarse position coarsened?** | <ul><li>**A. Fixed public grid with 100 m hysteresis** (02). "Within 500 m" stays true, and one night's edge leak is gone. Regular stops still come to a line of about 4 m over 30 nights (07)</li><li>**B. A secret per-device component and a randomised trigger** (07, S3 research). Over 30 nights the line is 44 m, and 14% of stops sit on a line within 10 m (12% baseline). The label must widen to about 700 m at 07's parameters, and a secret lives on the phone (D18)</li><li>**C. B with B + M ≤ about 104 m**, so the label stays true. Unmeasured: D1's spike decides whether it passes 07's gate</li></ul> |
| **Q2** | **The exact cadence**, "about every fifteen seconds" (2026-11-03) | <ul><li>**A. Keep 15 s with an accuracy gate.** Fewer sends. In a canyon a walker is sent about every 51 s and drawn 13–27 m further off (06), unless 02's speed term holds it. Relay subscribers still read moving or still (0.85, 07)</li><li>**B. 15 s on a clock, whatever the motion.** No motion signal. +0.5–0.7 MB/h a relay, about 1.9 MB/h at three holders, and more holder load (RC46)</li><li>**C. 30 s on a clock.** Half of B's bytes; the picture can be 30 s old</li></ul> |
| **Q3** | **The coarse cadence** | <ul><li>**A. As today:** checked every 60 s, sent on a cell change or after 240 s. A cell change's minute leaks</li><li>**B. A constant 120 s at a random moment** (07). +11 events an hour, about +85 KB/h a relay; a cell change reaches the watch up to 2 min late</li><li>**C. A 5–10 min quantum** (research; Android 10 min, Apple about 15). A crossing is hidden to about 420 m of walking. Coarse blips then pass S2's 300 s by design, so S2 needs the declared cadence (D8)</li></ul> |
| **Q4** | **Hold the first coarse release of a session?** (research S3-e) | <ul><li>**A. No:** the watch sees the start cell at once. Signing on at home sends home's cell, as 02 intends</li><li>**B. Hold it for one quantum, or until the first trigger:** the start is hidden, and the watch sees no position for those minutes</li></ul> |
| **Q5** | **Drop the word "exact"?** | <ul><li>**A. Readouts say "within ~R m"; the sign-on choice keeps *Exactly*, meaning "not rounded"** (02, 03, 09). Needs accuracy on the wire (D10)</li><li>**B. Keep "exact":** a 499 m fix stays printed to six decimals as exact</li><li>**C. Also rename the choice**, to *Not rounded*. Copy only; 02 says it is the owner's only if panel.md treats the word as vocabulary</li></ul> |
| **Q6** | **"In a Distress, send my exact position"**, chosen at sign-on (07, 09) | <ul><li>**A. No.** A Distress goes at the chosen precision: about 350 m a side under keyed edges</li><li>**B. Offered at sign-on, visible, off by default, and never prompted at the press.** Exact then exists on the wire for coarse sharers in a Distress</li></ul> |
| **Q7** | **A peer's last-known mark on an operator's phone** | <ul><li>**A. Keep the fix lane's per-tab mark** (`44f60e59`). A buddy's dead phone stays drawn, hollow, with its time. It is a second bend of "never where you were", and it needs the wipe fix</li><li>**B. The mark goes when the presence window ends** (03). Status keeps "nothing heard since 21:06"</li></ul> |
| **Q8** | **The corrected clock: where, and from what** | <ul><li>**A. Distress only**, as in progress</li><li>**B. Every stamp** (05, 08). It fixes LF12's fast direction at the source, removes a skew fingerprint (08 F18), and answers the question `clock.ts` left open</li><li>**C. Measure and warn, never correct** (04; `declined.md`'s *what is built instead*)</li></ul> **And in the shell:** may the APK fetch `navcom.app/version.json`? 12 recommends no, because it tells the host that the app is in use and from where. Without that fetch, the shell on an Android 8 phone has no measured source, only the bound the relay-refusal ladder gives (08 S-3). In the browser, `/version.json` is same-origin and its `Date` header can be read |
| **Q9** | **The tone of a stale fix** | <ul><li>**A. Cold** (10): a hollow disc, because silence is not a warning</li><li>**B. Warn**, as today (`+page.svelte:438`)</li></ul> |
| **Q10** | **A shape for overdue** (10 §5) | <ul><li>**A. Add one**, a bar or a hollow triangle. It repeats an existing board state for equal access</li><li>**B. Colour only:** 1.06:1, unreadable without hue and in Low signature</li></ul> |
| **Q11** | **Two ages on the watch** (09 Q2) | <ul><li>**A. "Phone heard 20 s ago" beside "position 30 min old".** A spec change, so a position never refreshes `last_contact`</li><li>**B. Fix age only:** a living, still operator looks gone</li></ul> |
| **Q12** | **The release line** (12) | <ul><li>**A. Move M16 to Phase 1, and accept X2 only until a named date.** RC11–RC13 then close by shipping</li><li>**B. Keep it in Phase 2:** RC11–RC13 stay live while the Redmi shares</li></ul> |
| **Q13** | **Ask the OS for COARSE only when the operator chose coarse?** (research S3-c) | <ul><li>**A. No**</li><li>**B. Yes.** Android's own fudger then sits beneath the page, which a compromised page cannot undo. Coarse becomes about 2 km, and exact needs a FINE upgrade from a press</li></ul> |
| **Q14** | **Signed positions as transferable proof** (07 F13) | <ul><li>**A. Keep them signed**, the attestation primitive</li><li>**B. Unsigned inner events for positions**, as NIP-17 does. The protocol seat costs it first</li></ul> |
| **Q15** | **Should the relay runner run `test:browser` on every push to integration and publish a receipt?** (11) | <ul><li>**A. Yes:** the built-artifact half runs before `main`, without reopening CI (9.9)</li><li>**B. No:** it stays pre-push only</li></ul> |

---

## 5. Device measurements, merged

Merged from 02 §5.3, 03 §5, 04 §7, 05 M-05d, 06 §5, 08 §5, 09 §5c, 10 §4.3, 11 E1–E4, 12 §5 and the S3
research §D.

**Read-only** reads or launches without changing a setting or a grant. **State-changing** grants or
revokes a permission, changes the clock or a setting, writes an identity, or resets statistics, so it
needs the owner. Most state-changing runs also need the candidate build installed (12 §1.2).

**Nothing below prints a coordinate.** 06 B, as written, copies raw fixes to the Mac; it must not.
Keep the log on the phone, as offsets from a local origin, and delete it after (02 §5.3; 04 appendix).

| # | Measurement | Asked by | Settles | Kind |
|---|---|---|---|---|
| DM1 | Permission flags, WebView version, SDK | 04 D1 | Present state (partly read today) | Read-only |
| DM2 | Cold launch with nothing tapped: count `onGeolocationPermissionsShowPrompt` lines and `GrantPermissionsActivity`. Leave any dialog alone and force-stop | 04 D2 (first step), 11 E4, 09 T12, research §D | LC6 on `827a58f`; why today's capture showed no dialog | Read-only, if nothing is tapped. Count lines only, because of RC16 |
| DM3 | Xiaomi background state: the idle whitelist and `RUN_IN_BACKGROUND` | 04 D11 | B3 | Read-only |
| DM4 | Is there a magnetometer? Orientation events per second on the landing page | 06 E | Whether the compass costs matter on the floor | Read-only |
| DM5 | Pull `power_profile.xml` | 06 C | Replaces AOSP's example values | Read-only |
| DM6 | Release-line check: `versionName` against `version.json` and `origin/main` | 12 §5.2 | Stage L | Read-only |
| DM7 | `typeof navigator.permissions` in the app's console | replaces 04 D5 | Research A14 on this WebView | Read-only |
| DM8 | Dialogs per launch with *Don't allow* two or three times; `USER_SET`/`USER_FIXED`; per navigation | 04 D2 | P3, P4 | State-changing |
| DM9 | **The fix's clock:** `fix.timestamp − Date.now()` with GPS only and network only, then with automatic time off and the clock ±5–10 min; a cached fix under `maximumAge` | 04 D4, 08 §5, 09 P5, 11 E1 | C6, D5, D6. **Run before S2's rule is decided** (11 §7.5) | State-changing |
| DM10 | **Callbacks per minute** for a phone still 10 min, indoors and out, high accuracy on and off, with a walking baseline | 03 §5.4, 05 M-05d, 06 A, 11 E2 | RC29, the still beat. **Run before S2's rule** | State-changing |
| DM11 | What the request becomes: provider, quality and interval in `dumpsys location`, in Chrome and in the app, exact and coarse, and with the screen off 2 min | 06 A, 04 D6 | 06 G2–G4; A8 | State-changing |
| DM12 | **Real wander:** 1 Hz accuracy, speed and time, plus offsets from a local origin. 1 h indoors still, 1 h outdoors still, 30–60 min walking, including 2 km along a computed cell line | 02 §5.3, 06 B, research §D.3 | D1, D4 and the margin; whether `coords.speed` exists | State-changing |
| DM13 | Location switched off mid-watch: which errors arrive, and when | 04 D7 | A8, LC3 | State-changing |
| DM14 | A low-accuracy one-shot with FINE held | 04 D10 | A2, X4 | State-changing |
| DM15 | Back on the dialog: the JavaScript error code | 04 D3 | RC27 (P5) | State-changing |
| DM16 | A one-time grant, the phone locked 3 min, then the Distress tile. **Never press Distress** | 04 D8 | RC15 | State-changing |
| DM17 | Raw fixes in logcat: counts only, then clear the log | 04 D9 | RC16 | State-changing |
| DM18 | Clock −90 s, then +600 s: a Distress to a watch on a **local test relay with strfry's rules**, never the commons or on-call. Refusals name the clock; the flags appear | 05 M-05a, 08 §5, 09 §5c | RC8, D7 | State-changing |
| DM19 | 20 min in a basement without GPS, then a Distress to the test watch: the card reads about 20 min | 09 §5c | RC1, RC2 | State-changing |
| DM20 | 20 min in airplane mode, screen on and then off: hidden sends, freeze and resume, `wasDiscarded`, and what the map says at reconnect | 05 M-05d | RC30; the deaf state | State-changing |
| DM21 | Battery: reset `batterystats`, then a 30–60 min screen-on patrol, exact against roughly, today's build against the tier switch | 04 D12, 06 C, 12 §4 | 06 §2.2 | State-changing |
| DM22 | Frames and `setData` on the operator's map: idle, panning, following nobody moving, compass on, with the casing layers; and a stale blip's contrast on the real GPU | 01 M-a–M-c, 06 D, 10 §4.4, 11 E3 | D11, D20, C24 | State-changing (identity and peers on the phone) |
| DM23 | The presence beat as a long task with three hybrid peers | 06 F | C26 | State-changing |
| DM24 | TalkBack on: a `uiautomator` dump of `/terminal/map/` with a seeded board; rows of at least 24 dp; the vibrator after a press | 10 §4.3 | RC6, C11 | State-changing |
| DM25 | Volume through `device-relay.mjs` | 12 §5.3 | The byte budget | State-changing |

**Order.**
1. DM1–DM7 now: read-only.
2. Then DM9, DM10 and DM12, before S2's dating rule and S3's parameters are fixed.
3. Then 04's first set: DM8, DM15, DM16 and DM17.
4. The rest follow stage L.

07's "fresh install" check is replaced by DM2, because a reinstall wipes app data.

---

## 6. Outline of the two decision memos

Each memo must carry everything program §1 requires: acceptance criteria, the tests, the spec change,
budget lines with bytes, the reach path, and what would change the decision.

**Waiting on research.**
- **`S2-freshness.md` does not exist yet.** Parts marked **[R-S2]** wait for it.
- **`S3-position.md` has landed.** Parts marked **[R-S3 ✓]** can be written from it now. Parts marked
  **[spike]** wait on D1's spike.

### S2: freshness and dating

**1. The dating function** (core `dating.ts`, branded clock types: C1, D5, D6).
- **Sender:**
  - `created_at` is the moment of signing, on the corrected clock (scope per Q8);
  - `at` is normalised at the edge (C6, 09 §2a);
  - refusals are classified and the event re-signed on the ladder (C5, 08 S-3).
- **Reader:**
  - live anchor = min(receipt, stamp + window + 15); stored = min(receipt, stamp), marked *about*;
  - fixAt = anchor − clamp(`created_at` − `fix.at`, 0, 86,400);
  - deadlines are carried as time remaining (08 R-3);
  - ages use max(wall, monotonic).

**2. The state table.**

| Axis | States | Rule |
|---|---|---|
| Fix age | fresh, aging, stale | 300 s hollow is fixed; the aging line comes from the sweep (D8) **[R-S2]** |
| Heard | live, last-known | Silence past the declared or observed cadence (D9, C29) |
| Qualifiers | clock checked or not; *about*; precision; self's no fix, refused, not sharing | Said on the readout, never folded into the state |
| Overlays | Distress, overdue, Assist | Never touched by freshness (C9, C10) |
| Removed | — | At stand-down, wipe, burn or the close |

**3. The transitions** are 09 T1–T8, as amended by D9.

**4. Encodings.**
- Shape and words per state (C8, D12–D15);
- glyphs from S6;
- **the copy deck from 03 §2.2, re-cut for D9 [R-S2]** (the conventions other systems use).

**5. Drawing.** Deadlines plus a re-derive-and-diff tick (D11), and a recompute on wake (C7).

**6. Acceptance criteria.**
- 0 cases over 09's enumeration shown younger than the evidence, by more than 5 s of transit.
- 0 stored-only copies drawn fresh.
- No blip leaves before last-known.
- Every surface imports one `band()`.
- The card's age is within 5 s of the map's.
- The alarm's computed opacity is 1 in every band.
- A Distress under a −90 s clock reaches the test watch: 100%, in 3 s or less.
- The false-stale rate for living, still operators is ≤ X%, with X from the sweep **[R-S2]**.

**7. Tests.**
- 09 S2-P1, P1b, P2/P3/P6, bands and ago;
- 11 A1–A6 and A8, and the mutant list;
- 11 F1–F5 and 09 T1–T9 and T11, on the built artifact;
- 08's chaos-relay journeys;
- 05 M-05a and M-05e;
- 12's compatibility matrix;
- devices DM9, DM10, DM18 and DM19.

**8. Spec changes.**
- `signals.spec.md`: the reader rule, and the additive sentence at `:229`;
- `watch-state.spec.md:185-188`;
- map.md §9: "three minutes" becomes 300 s;
- `data-tiers.md` (05 F11);
- `what-leaves.md`.

**9. Budget.**
- Terminal: about 1.2–3 kB gzipped, net of what it deletes.
- Root: 0 (C1).
- Wire: 0 required; `every` and `build` are optional.

**10. Reach path.** Landing → `/terminal/map/` (operator); the watch's board → the card and the map.

**11. What would change it.**
- DM9 shows the fix's clock is not the phone's;
- DM10 shows still phones keep calling back;
- the bake-off reverses D5;
- the sweep moves 300 s.

### S3: position

**1. Layers** (C12, 02 §2.1):
- raw (`RawFix`, whose `toJSON` throws);
- shared (`SentFix` from `forSend`, the one core function, C13);
- drawn.

**2. Coarsening.**
- The scheme follows Q1 and D1 **[spike] [R-S3 ✓]**.
- Hysteresis at 0.2 s as the interim.
- Wrap and clamp at 180° and the poles (C32).
- Rough grids nest by index (07 F6).
- The grid level comes from the worst accuracy over 300 s (02 §2.4).

**3. Accuracy.**
- `accuracy_m`: additive, bucketed, gated (D10).
- r95 = B<sub>scheme</sub> + 1.62a (D2).
- "Within ~R m" (D15), with Q5 for the word *exact*.
- Decimals and the hand-off link's zoom follow r95.
- The trail gate is 25 m (C18). **[R-S3 ✓]**

**4. Sending.**
- Coarse cadence per Q3 and Q4; exact per Q2.
- "Moved" per D4.
- A still re-send repeats the point already sent.
- `at` is the latest fix's time (07 F9).
- Presence is spread across the beat (C26).

**5. The ask.**
- The acts table (03 §2.5);
- 04's door in the shell (D16), with its state read from `checkPermissions()` **[R-S3 ✓]**;
- the browser gate (fix lane);
- never in the Distress flow;
- the state vocabulary (C19);
- `<geolocation>` as an enhancement where it exists, which is never on the floor **[R-S3 ✓]**.

**6. At rest.**
- The held check-in is a `SentFix`, sealed (RC32).
- Nothing raw is stored.
- A secret's tier follows D18.

**7. Acceptance criteria.**
- \|shared − raw\| ≤ B<sub>scheme</sub> over 10⁶ property cases, with 0 refused outputs.
- 07 §6.1's reconstruction gate passes: ≥ 0.85× face value; a line ≥ 40 m; 30 nights ≤ baseline + 5.
- Or, under Q1 A, at most one cell change an hour at an edge.
- S3-radius passes 18 of 18 rows (09).
- Standing exact on a bench gives ≤ N sends an hour, with N per Q2.
- 0 geolocation calls without a user activation on `/`, `/terminal/`, `/terminal/map/` and
  `/terminal/distress/`.
- P2-T: no permission window within 10 s of a launch or of the Distress intent.
- No coordinate at rest finer than the grid (M-05b).
- No "exact" in the DOM for a 300 m fix.

**8. Tests.**
- 02 §5.1–5.2;
- 07 §6.1–6.7;
- 04 P1-T, P2-T, S3-T and B4-T;
- 09 S3-radius, S3-hysteresis and S3-boundary;
- 05 M-05b; 11 A7; 12's volume test;
- devices DM2, DM8, DM12 and DM16.

**9. Spec changes.**
- `signals.spec.md`: `accuracy_m`, and the coarse cadence;
- `visibility.md:130`;
- `what-leaves.md`: the `position` type, the region fetch and the OS provider (07);
- map.md's header line on one-shot position.

**10. Budget.**
- Terminal: about 1–2 kB gzipped.
- Root: **under 945 B in all, measured** (D17).
- Wire: about 16 B, absorbed by padding.
- Bytes per hour, per Q2 and Q3.

**11. Reach path.**
- Sign-on's precision choice;
- *Share where I am* on Status (RC23);
- *Which way* on the map (RC24);
- *Near me* on the landing page.

**12. What would change it.**
- D1's spike under a map-matching observer;
- DM12's measured σ indoors over 33 m (02 §5.3);
- DM2 showing a launch dialog that the door does not stop.
