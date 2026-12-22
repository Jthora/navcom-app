# S3 decision memo: position — coarsening, accuracy, cadence and the location ask

**Stage P2 of foundation S3, tier D1** ([program](../../../map-program-2026-12-22.md) §1, §4A). Written
2026-12-22 by the S3 planner. **Revision 2**, the same day, answers the two stage-V skeptics: the
[Locator](S3-skeptic-locator.md) and [engineering](S3-skeptic-engineering.md).

**What it rests on:**
- the [reconciliation](reconciliation.md): consensus C12–C32, dissents D1–D4, D10, D15–D19, defects
  RC15–RC36, owner questions Q1–Q6 and Q13, and §6's S3 outline;
- the audits [02](02-gis.md) (with `02-gis-spikes/`), [07](07-privacy.md) (with `07-privacy-spikes/`),
  [04](04-android.md) and [06](06-performance.md), plus [03](03-interaction.md) §2.5–2.6,
  [09](09-safety.md) §2c and §5, [11](11-verification.md) A7 and [12](12-release.md) §1 and §4;
- the research sheet [S3-position.md](../../research/S3-position.md);
- the device rows in the [decision log](../../decision-log.md) (DM1, DM3, DM4, DM6, DM7);
- the two skeptics' reviews, and the Locator's simulations;
- **a rerun of the Locator's model for the departure rule** (§R.2, §1.5);
- **code on `maps/fix-lane` at `e7add04d`**, read only. Revision 1 cited `3c3eb618`; every file:line
  below was re-read at `e7add04d`. The Android plugin (`NavcomSharingPlugin.java`) is **not** on the fix
  lane. It is on `relay/android-field-native` at `827a58f6`, which is the Redmi's build (DM6).

**How claims are cited.**
- `07 F1` means audit 07, finding F1. `L1` means the Locator's finding L1. `E §3.1` means the
  engineering skeptic's §3.1.
- File:line refers to `maps/fix-lane` at `e7add04d` unless another ref is named.
- Arithmetic done here is marked **derived**. Simulated figures are marked **simulated**. Anything that
  rests on a device behaviour nobody has measured is marked **LIKELY**.

**Not done:** nothing was built, run, committed or edited apart from this file. The rerun is a
simulation in the session scratchpad (§R.2).

---

## Revision 2

### R.1 What changed

- **A departure rule, made a rule (§1.5).** Nothing leaves the phone — not the on-station, not presence,
  not a position — until it is a hidden distance from where it signed on. Inside that distance on the way
  back, nothing position-bearing leaves either. This answers L1.
  - It holds the sign-on too, because the sign-on's *time* is the anchor. Holding positions alone (O6 as
    written) was measured and does almost nothing.
- **The stopgap now claims only what it does (§1.3), and it ships only with the departure rule.**
  *"One night's leak is gone"* is withdrawn (L2).
- **The trigger is specified per axis, and the bound is proved (§1.1, §1.2).** M becomes a fixed public
  constant. Rows are judged at the held column (L4, L5, L10).
- **The five leaks that could return each fail a criterion now (§5, A24–A30).** A1 and A9 can fail
  (L3, E §2).
- **Engineering corrections:**
  - the guard lives inside `forSend`;
  - the moved gate reads raw accuracy;
  - `accuracy_m` is set per grid;
  - `accuracy_m` survives every copy;
  - the coarse clock has a retry and a proven gap;
  - new spec rows (E §1, §2, §3).
- **Owner questions:**
  - O4 and O8 are removed, because evidence settles them;
  - O3 is narrowed to the quantum;
  - O6 is rewritten;
  - O2 is re-asked with corrected numbers (E §5).

### R.2 The departure rerun

**What was run.** `departure.mjs` in
`/private/tmp/claude-501/s/156788833184/scratchpad/s3-rev2/`. It imports the Locator's `lib.mjs` from
`../skeptic-s3-locator/`. That is a scratchpad, so copy both directories beside this file if they are
to be kept.

**The model** is the Locator's, unchanged:
- the same operator, route, waits, noise, schemes and seeds;
- one hostile recipient that holds the watch and is a paired peer, knows every distribution, and does
  not know the key.

**What it adds:**
- **four rules:** today's order, positions held alone, the departure rule, and two variants;
- **a second scheme on the target side,** c 400, B 100, M 50 fixed, which is L5's expected leader;
- **three observers:**
  - one anchored on the stand-down;
  - one that uses every switch, not only the first;
  - one that dates the moment releases stop on the way home.

The observer takes the best estimator per scheme, as 07 did.

**Scale.** 300 homes × 30 nights, door behaviour (signs on and leaves within 30 s), about 20 s a run.

**The check.** The `none` row reproduces the Locator's departure figures on the same seeds: 34, 22 and
17 m against its 34, 22 and 18 m.

**Results.** In §1.5. Outputs are `out-dep-*.txt` and `out-line-*.txt`.

### R.3 New findings this revision makes

1. **The stand-down is a second anchor. Neither review measured it.** On the walking axis the last
   switch before home, read against the stand-down time, places the home:
   - stopgap: 74, 37 and **20 m** after 1, 10 and 30 nights;
   - target c 400, B 100: 89, 63 and 60 m.

   Simulated. A departure rule that ignored the return would move the leak there. §1.5 covers both ends.
2. **Holding positions alone (O6 B as written) leaves the anchor in place.** Stopgap, strongest observer:
   44, 27 and 18 m, against 34, 20 and 16 m with no hold. Simulated.
3. **L7's fix as proposed would understate the ring by up to 810 m.**
   - L7 proposed no `accuracy_m` on the base grid, keeping §2.3's 81 m.
   - But the 81 m assumed `accuracy_m` *was* sent above 50 m.
   - With none sent, a base-grid fix up to the 500 m rough-grid threshold is drawn 1.62 × 500 = 810 m
     short (derived), and A10 fails.
   - §2.2 replaces it.
4. **The guard cannot live in `buildSignal` or in `sendSignal`.** It lives in `forSend`.
   - `buildSignal` (`packages/core/src/events/signal.ts:342`) has one caller outside tests, `wake-others`.
   - Real traffic goes through core `sendSignal` (`packages/core/src/transport.ts:346`), which seals
     inline. That includes spot reports and the CLI.
   - Distress goes through `sealDistress` (`:396`).
5. **One moment, four events.** The sign-on already goes with no position:
   - `signOn` calls `followFix()` first (`session.svelte.ts:722-723`, under the comment *"Only while
     signed on, so nobody broadcasts from their kitchen"*), and that clears the last fix;
   - the on-station follows at `:737`;
   - then the peers' presence (`goOut`, `:638`);
   - then the first fix as soon as it comes (`whenFirstFix`, `:624-629`);
   - **and, for an operator who chose to be listed, the public `20914` "out tonight"** (`beatListed`,
     `:653`), which anyone can read.

   The anchor is the moment, not any one payload. The departure rule holds all four.
6. **Inside the 500 m label, the best set measured still puts the home on a line after 30 nights.**
   - c 400, B 100, M 50 with the departure rule gives a median of 37 m, with 17% under 10 m. Face value
     gives 8–11% (Locator `nights.mjs`).
   - c 350, B 125, M 50 does no better: 35 m and 16%.
   - Simulated. The two-axis line is the smaller error of the walking axis and 07's first-cell flap
     across it. So O5 is likely to be asked (§1.4).
7. **The bound in true metres holds only to 85° of latitude** (derived, §1.1). Poleward, the 500 m grid
   refuses.
8. **Citations corrected:**
   - the plugin's branch;
   - the no-fix words are in `map/blips.ts:148-153` (`ownFix`), not `position.svelte.ts`;
   - `111_320` also appears in `console/position-once.ts:21, 23`;
   - `asPressed` spreads the position, so it already carries `accuracy_m` (`session.svelte.ts:406`);
   - `noteTrail` is at `board.svelte.ts:256-257`;
   - the session lines moved by about six.

### R.4 The Locator's findings, one line each

| # | Disposition | Where |
|---|---|---|
| **L1** departure timing | **Adopted as the departure rule.** Residual, measured: stopgap + rule 51, 30 and 21 m; target + rule 84, 65 and 62 m. S3-K observer and pass line; witness A29; named in `what-leaves.md` | §1.5, §1.4, A28–A29, §6.1 |
| **L2** the walk-in ruler | **Adopted.** §1.3 and O5 A no longer claim it. S3-K gets a walk-in observer; witness A30 (47% to 6 m in one night near the line; 35% of corners under 10 m over 30 nights) | §1.3, §1.4, A30, §8 |
| **L3** five leaks that could return | **Adopted.** Each now fails a criterion. K's lifetime: A24. One cell per moment: A7, A15. Walk-in: A30. Departure: A28, A29. `accuracy_m`: A26. Also Distress = held cell (A25), and A13 gets a positive control | §5 |
| **L4** the trigger breaks the bound | **Adopted.** Per-axis rule with rows judged at the held column; a lemma proves c/2 + B + M per axis. S3-K uses it and re-runs S6. A1 has corner and diagonal fixtures | §1.1, §1.2, §1.4, A1 |
| **L5** the floor is B/2; prefer B over a drawn M | **Adopted.** Floor stated. M is a fixed public constant (a drawn M only as a spike row). c 400, B 100, M 50 is the expected leader, and even it misses the two-axis home line (R.3, item 6) | §1.1, §1.2, §1.4, O5 |
| **L6** more keys at one stop | **Adopted.** *"Negligible"* is corrected with L6's figures. S3-K gets a k-key observer: pass lines must hold at k = 2, and k = 4 is reported. The team case goes in `what-leaves.md`. The wipe line in `tierSummary` is worded as a cost | §1.2, §1.4, §6.1 |
| **L7** `accuracy_m` as an indoor marker | **Taken in another form.** The proposed fix breaks the ring (R.3, item 3). Instead the base grid always carries `accuracy_m` of 100 or 500, and rough grids carry none. The departure rule removes the marker's effect at the home | §2.2, §2.3, A26 |
| **L8** O6 B | **Figures placed.** O6 as written was measured and helps little. It is replaced by the departure rule, which also holds the sign-on | §1.5, §8 |
| **L9** exact in a Distress is an anchor | **Named in O7 B.** A25 asserts that a Distress carries the held cell | §8, A25 |
| **L10** the public column picks the row segment | **Adopted.** Held rows are judged at the held column. A fresh snap, now only at the rule's release and after a reload, keeps the public column (about 2% of spots) | §1.2 |
| **L10** a reload adds a sample | **Named** as a residual. It counts as one more sample in S3-K's k-key observer | §1.2 |
| **L10** `at` lag as a stillness channel | **Deferred to DM10, with the rule ready.** If fixes thin below one a minute when still, a coarse `at` is floored to the minute. A5 then allows up to 60 s, never later than the fix | §7 |
| **L10** peers comparing notes | **Agreed, no change.** One hostile recipient is the threat | — |
| **L10** the IP address | **Named in `what-leaves.md`.** The rule moves the on-station off the home network (LIKELY). But the sign-on page opens the watch's subscription from home (`watch.start()`), and relays see that | §6.1 |
| **L10** signed positions (07 F13) | **Carried to perspective 8**, beside the `t=position` note | §6.2 |

### R.5 The engineering skeptic's findings, one line each

| § | Disposition | Where |
|---|---|---|
| §1 the built artifact | **Adopted.** Each criterion now says whether it tests logic or the built artifact. A1b runs the **bundled** `forSend` from `web/build/` on A1's corner fixtures | §5 |
| §1 `panel.md` and the Distress, Assist and Query spec rows | **Added** | §6.1 |
| §1 the root's 945 B against CLAUDE.md | **Already settled** by D17 from the live receipt (12 §4): plan to 945 B. CLAUDE.md's "58.5 kB" is stale. Flagged for its owner, not edited here | §6.4 |
| §1 the terminal's 1–2 kB equals its ceiling | **Adopted.** A21's terminal ceiling is 2.5 kB, with the departure rule's code counted (about 0.3–0.5 kB, LIKELY) | §6.4 |
| §1 *Near me* in the app depends on `locationState()` | **Stated as a dependency**, on the plugin on `relay/android-field-native` | §6.3 |
| §2.1 A1 cannot find the corner | **Adopted.** Adversarial corner fixtures, the closed form asserted at module load, and the metric named | A1, A1b |
| §2.1 the metric (`111_320` against WGS84) | **Adopted.** ≤ 495 m in the lattice metric; ≤ 497 m true for \|lat\| ≤ 85°; refused poleward | §1.1, A1 |
| §2.2 A12 flakes | **Adopted.** A seeded mean over 50 seeds | A12 |
| §2.3 A12's lag against 06 | **Reconciled.** +2 m p95 with the speed term (02 spike 3); +10, +26 and +48 m without it. 06's +13 to +27 m mean is the circles *without* speed | §3.2, A12, O2 |
| §2.4 A13 | **Adopted.** Seeded, with n stated and a positive control | A13 |
| §2.5 A4 is Gaussian only | **Adopted.** A witness until DM12 fits the indoor tail | A4 |
| §2.6 A6's baseline | **Adopted.** 17% absolute, and the walked hour also ≥ 134 m absolute (07 S0) | §1.4 |
| §2.7 `isActive` at runtime | **Adopted.** At runtime the call is made synchronously from the press handler; `isActive` is for tests | §4.2 |
| §2.8 A9 is red today | **Adopted.** One core constant, `METRES_PER_DEGREE`, imported at every site. That includes `position-once.ts:21, 23`, which both reviews missed. A9 counts the literal | §2.1, A9 |
| §2.9 A10's rows | **Adopted.** 09's `S3-radius` rows (`position.out` §2), plus the nested rough grids and the base grid's two `accuracy_m` values | A10 |
| §3.1 the guard's scope | **Adopted, and stronger.** The guard lives inside `forSend`, the only maker of a `SentFix`. `sendSignal`, which carries spot reports and the CLI, is untouched (R.3, item 4) | §2.1 |
| §3.2 the false lattice derivation | **Deleted.** Mixed fleets rest on the reader accepting any point. The `ROUGH_GRIDS` and `gridFor` tests are listed | §2.1 |
| §3.3 the count of sites | **Enumerated from code** | §2.1 |
| §3.4 the bucketed accuracy in the gate | **Adopted.** The gate reads raw accuracy and speed from the `RawFix`, and `fixDue`'s signature changes | §3.2 |
| §3.5 `accuracy_m` dropped by copies | **Adopted.** Sites listed, with a test each (A27). `asPressed` already spreads, so its test pins it rather than changes it | §2.3, A27 |
| §3.6 the wake path | **Re-scoped from code.** `internal/api.ts:42-47` `rounded()` has no caller outside `member.test.ts`. The screen-off path is on `relay/android-field-native`, and it must take `forSend`'s held state and the rule's disc, or send nothing | §1.3, §1.5 |
| §3.7 `noteTrail` | **Adopted.** It dedupes by place (`board.svelte.ts:256-257`); A32 | §3.2 |
| §3.8 sideloaded APKs | **Adopted.** The rule means the owner's devices | §6.2 |
| §3.8 `resume()` in the app | **Adopted.** A16 gains the app case | A16 |
| §3.8 the Safari reload regression | **Listed** under what changes for people | §4.5 |
| §3.8 *denied* in the app | **Adopted.** It is derived from `locationState()` | §4.2 |
| §3.9 `setInterval`, and bunching | **Adopted.** A `setTimeout` chain at a random moment, re-derived on wake; A14 | §3.1 |
| §3.9 the 360 s gap | **Adopted.** A retry after 5–30 s; the worst gap is 270 s | §3.1, A14 |
| §3.9 "+85 KB" | **Corrected.** +116 KB still, +83 KB walking | §3.1 |
| §4 the 69 MB mix | **Stated.** 06's mix is 112 still and 195 walking an hour. With this memo's canyon counts it is 81 MB | §3.5 |
| §4 the `accuracy_m` bytes | **Adopted.** A31 asserts 06's sizes | A31 |
| §5 the owner questions | **Adopted.** O8 removed (to `declined.md`); O3 narrowed to the quantum; O4 removed (to W3); O2 re-asked | §8 |
| §7 the core subpath | **Adopted.** A `./position` subpath export, so the root takes `snap()` alone | §6.4 |

---

## 0. The decisions on one page

| # | Question | Decision | Gated on |
|---|---|---|---|
| 1 | **Coarsening scheme** (D1, LF13) | **Target:** secret per-device keyed cell edges, with a **per-axis** trigger M that is a fixed public constant (§1.2). The label bounds the parameters, so "within 500 m" stays a hard promise, proved for \|lat\| ≤ 85°. **Stopgap:** today's public 500 m grid with a fixed 100 m held-cell margin (02 §2.3). It ships **only with the departure rule**. **Declined:** a per-sign-on offset, per-report noise, and a global drifting offset as the main mechanism | Spike S3-K sets B, M and the lattice step. If no set within the label passes, the owner chooses (O5), and the rerun says that is likely |
| 1a | **The departure rule** (L1) | **A rule.** Nothing leaves until the phone is H past its start, with H drawn each night from 100–400 m: no on-station, presence, position or listed `20914`. On the way back, nothing position-bearing within H of the start. The operator's own act ends the hold at once; a Distress goes first. Coarse sharers always | Exact sharers: O6 |
| 2 | **Raw against sent** (LF6, C12) | The raw fix stays in memory as a `RawFix`, which cannot be serialised. Only core's `forSend` makes a `SentFix`, and **the lattice guard runs inside it**. Each operator-position payload takes only a `SentFix`. `sendSignal`, the CLI and spot reports are untouched | — |
| 2a | **Accuracy** (D10, C14, L7) | Optional, sealed `accuracy_m`. **Exact:** the 68% figure bucketed up. **Base grid:** always present, 100 or 500 by the 300 s worst rule. **Rough grids:** none. The moved gate reads the **raw** accuracy, never the wire value | Readers ship one night before writers (12 §1.1) |
| 2b | **The ring** (D2, D15, C24) | **One ring per drawn position.** r95 = `precision_m` + 1.62 × `accuracy_m`; for a rough grid, 2.62 × `precision_m`. Worded "within ~R m" | — |
| 2c | **"Exact"** (claim 11) | The word leaves every readout. The sign-on choice keeps *Exactly*, meaning "not rounded". Whether to rename it goes to persona instrument W3, not to the owner | — |
| 3 | **Cadence** (D3, D4, LF14) | **Coarse:** a clock with W = 120 s, sent at a random moment in each window, never on motion; a failed send retries within 5–30 s. **Exact:** "moved" means the two raw accuracy circles no longer overlap, plus 02's speed term where a speed exists. A still re-send repeats the sent point with honest accuracy. The position and presence beats are taken out of phase. GNSS steps down to balanced after two minutes still | Exact rule: O2. A coarse quantum: O3. Speed term: DM12. Tier switch: DM11 and DM21 |
| 4 | **The ask** (LC6, C19, D16) | Only a person's press may raise a dialog, in the browser and the app alike. A held grant may place somebody silently, but **a position may decide a fetch only after a press that says so**. In the app, 04's door: the WebView never raises a dialog, `locationState()` is the source of truth, and *denied* is derived from it. After a refusal, a reachable Settings door is shown, never used to persuade | Silent placement: O1 (the Phase 1 permission gate) |

**What ships first, in order** (stage L each time; nothing here waits on research):
1. **The stopgap and the departure rule, together.** Each item alone leaves something worse, or claims
   more than it does:
   - raw-local display (LF6);
   - `RawFix` and `SentFix`;
   - `forSend` as the one coarsening function, holding the lattice guard, for every operator-position
     payload (§2.1);
   - the public-grid 100 m margin;
   - **the departure rule (§1.5);**
   - **the coarse clock at W = 120 s with its retry (§3.1);**
   - wrap and clamp (RC26), with the 500 m grid refused poleward of 85°;
   - the 300 s worst-accuracy grid level (02 §2.4);
   - rough grids nested by index (07 F6);
   - `at` is always the latest fix's time (07 F9);
   - the held check-in stored as a `SentFix` (RC32);
   - the two beats out of phase (RC34);
   - `loggingBehavior: "none"` (RC16);
   - one `METRES_PER_DEGREE` in core (A9).
2. **The ask:**
   - the browser gate on every ambient caller, not only the landing page;
   - the app's door (Java and plugin), the Settings door, and the acts table;
   - no position-derived fetch before a press (RC36).
3. **Readers:**
   - `accuracy_m` and r95;
   - "within ~R m";
   - decimals and zoom that follow r95;
   - the trail gate (≤ 25 m) and the trail's dedupe;
   - `accuracy_m` carried through every copy (A27).
4. **One night later:** writers send `accuracy_m`.
5. **After the Phase 1 owner sitting:** the exact rule (O2); the departure rule for exact sharers (O6).
6. **After spike S3-K and DM12:** keyed edges replace the public-grid margin.

---

## 1. Coarsening: the scheme

### 1.1 The label is a hard bound, and it decides the parameter space

"Within 500 m" (`fix.ts:25-27`), "Roughly — about 500m" (`sign-on/+page.svelte:203`) and "to about
500 m" (`running-a-night.md:83`) are promises to a helper who may be looking for somebody in a
Distress. **This memo keeps them true as a worst case, not a percentile.**

**What the promise covers.** The promise is that the sent point is within `precision_m` of the fix the
phone gave. The phone's own error is a separate term. The ring draws it (§2.3).

**The bound, derived.**
- The scheme reports a public lattice point.
- A lattice step c, keyed edges that move by up to B, and a per-axis trigger M (§1.2) allow a per-axis
  error of c/2 + B + M. **§1.2 proves this for the trigger as specified**; 07's harness rule breaks it
  (L4).
- The 2-D worst case is √2 times that.
- Keeping it at or under 495 m (5 m of margin under the label) gives the room below.

**The floor a secret leaves** (L5, simulated).
- On an axis the observer can pin, what remains is the secret offset |e| of the one edge segment
  involved. That covers a walk-in stop over many nights, or the walking axis from home.
- |e| is uniform on [0, B], so its median is B/2.
- So **B buys privacy, and M buys flap-proofing and nothing more.** L5's table shows a drawn M gaining
  nothing over a fixed one.
- Within the room, M takes the smallest flap-proof value, 50 m (02 §2.3), and B takes the rest.

| Lattice step c | Room for B + M | B at M = 50 | Floor per pinned axis (median B/2) |
|---|---|---|---|
| 500 m (today) | ≤ 100 m | 50 m | 25 m |
| 450 m | ≤ 125 m | 75 m | 37.5 m |
| 400 m | ≤ 150 m | 100 m | 50 m |
| 350 m | ≤ 175 m | 125 m | 62.5 m |

**What this rules in and out:**
- **02's stopgap fits:** c = 500, B = 0, a 100 m margin: √2 × 350 = 495 m.
- **The expected leader fits:** c = 400, B = 100, M = 50: √2 × 350 = 494.97 m.
- **07's S6 does not:** B = 100 with M up to 150 gives about 707 m. That is reconciliation D2 and Q1 B.
- **No runtime "leash" in place of the bound.**
  - A leash would release a held cell on reaching 495 m.
  - But the circle it releases on is centred on a public lattice point, so a walker who reaches it is
    placed on a public curve. That is LF13 again, in a new shape.
  - The bound must hold **by construction**. `forSend` keeps an assertion that the property test proves
    unreachable. It counts a breach and never logs a coordinate.

**What two axes leave.** The home is put on a *line* by the smaller of two axis errors. That is the
walking axis (§1.5), or 07's first-cell flap across it. The smaller of two draws of |e| has a median
near 0.29 B (derived).
- At c 400, B 100 with the departure rule, the line comes to 37 m after 30 nights, 17% under 10 m.
- At c 350, B 125 it comes to 35 m, 16%.

Simulated (§1.5). That is why §1.4 expects O5 to be asked.

**In true metres.**
- The lattice metric is `111_320` m per degree of latitude, with longitude scaled by the cosine of the
  row's latitude.
- On WGS84 a true length is at most 1.0034 times the lattice length: the largest radius of curvature,
  6,399,594 m, against the 6,378,166 m that `111_320` implies.
- The cosine of a raw point 350 m from its row's centre differs by at most tan φ × 5.5 × 10⁻⁵:
  1.0006 at 85°.
- So **495 m in the lattice metric is at most 497 m true for |lat| ≤ 85°** (derived), and the label
  holds with 3 m to spare.
- At 89.9° the cosine term alone is 3%, so the bound fails (503 m).
- **So poleward of 85° the 500 m grid refuses, as the guard does** (§2.1): *couldn't round your
  position; nothing was sent*. A Distress there sends its area. Nobody operates there. A1 pins the
  refusal.

**Decoupling the label from the step.** `precision_m` is the promise, not the cell size. A lattice step
under 500 m with a 500 m label is honest, and it gives room for the secret. Old readers draw a 500 m
ring, which is true.

### 1.2 Target: keyed per-device edges, a per-axis trigger, held until a wipe

This is 07 §3 parts 2–3 as structure, with the trigger written out (L4). Its parameters come from
spike S3-K, within §1.1.

**The partition.**
- **Each edge segment** between two adjacent cells moves by HMAC-SHA256(K, `"navcom-cell-edge-v1"`,
  axis, i, j), mapped uniformly into [−B, +B].
  - e_row(i, j) is the edge between rows j and j + 1 within column i.
  - e_col(i, j) is the edge between columns i and i + 1 within row j.
  - B < c/2, so rows and columns never cross.
- **Indices use the wrapped longitude index** (07 §4 X).
  - Both edges of the narrow seam column at the antimeridian have offset 0. It is narrower than c, so
    its bound is smaller, not larger, and a keyed edge can never cross it. A public edge there costs
    little.
- **On the sphere** the column index is taken in the resolved row's own longitude step.
- **The reported point is the public lattice point**, so nothing on the wire changes shape.

**The trigger, per axis** (this replaces 07's `update()`, `sim.mjs:62-72`, which L4 measured at 666 m
against a 350 m bound).
- **A fresh snap** (no held cell):
  - the row j is the one containing y at the public column i₀ = round(x / c);
  - then the column i is the one containing x within row j.
- **An update of a held cell (hi, hj), the row first:**
  1. **The row is judged at the held column hi.** If
     y ≥ c(hj + ½) + e_row(hi, hj) + M, or y < c(hj − ½) + e_row(hi, hj − 1) − M, then hj becomes
     the row containing y at column hi.
  2. **The column is judged within the row just held.** If
     x ≥ c(hi + ½) + e_col(hi, hj) + M, or x < c(hi − ½) + e_col(hi − 1, hj) − M, then hi becomes the
     column containing x in row hj.
- Each axis switches on its own. A diagonal crossing switches both in one update.
- Judging the row at the held column means a public meridian no longer chooses between two secret
  row edges for a held cell. That answers L10.

**Lemma: after every update, |y − c·hj| ≤ c/2 + B + M and |x − c·hi| ≤ c/2 + B + M.**
- *Row.* If it switched, y lies inside the new row's keyed extent at column hi, between
  c(hj − ½) + e and c(hj + ½) + e′ with |e|, |e′| ≤ B. So |y − c·hj| ≤ c/2 + B.
  If it did not switch, y lies between c(hj − ½) + e_row(hi, hj − 1) − M and
  c(hj + ½) + e_row(hi, hj) + M. So |y − c·hj| ≤ c/2 + B + M.
- *Column.* The same argument, within row hj.
- Neither bound depends on which column's or row's segment was used, because every segment's offset is
  in [−B, B]. So the order of the axes, and a change on the other axis, cannot break it. ∎
- The 2-D bound √2(c/2 + B + M) follows in the lattice metric. Converting to true metres is §1.1.

**M** is a **fixed public constant**, 50 m unless S3-K shows otherwise. The threshold stays secret,
because the edge it is measured from is. A drawn M is a spike row only (L5).

**Resets.** The held state resets to a fresh keyed snap on:
- stop, stand-down and wipe;
- a precision change and a grid-level change;
- a reload, which keyed edges bound to ±B (07 X).

**Where the first snap happens.** It is at the departure rule's release point (§1.5), not at the
start.

**The key, K.**
- 32 bytes from `crypto.getRandomValues`, held in the **Wipeable** tier (D18).
- Panic wipe and burn destroy it. It is never in a payload, a log or a backup kit (`backup.ts` carries
  Accruing only).
- **No scheduled rotation.** Redrawing dithers the quantiser across nights, which is why a per-session
  key is the worst scheme measured (07 F2: 56 m; S5n 12 m).
- A weekly rotation is a spike row, adopted only if it beats no rotation on every observer (§1.4).
- **If `crypto.getRandomValues` is missing,** coarse sharing refuses and says so. It never falls back
  to `Math.random` (07 E).
- **K must survive** a reload, `stop()` followed by signing on again, an app restart and `resume()`.
  It changes only on a wipe or a burn. A24 asserts this (L3).

**What every path sends.**
- **One released cell per moment** for the watch (`position`), peers (presence), spot reports, check-ins
  and sign-on. Two recipients never get two samples of the same instant. A7 and A15 assert it (L3).
- **A `Distress` takes the held cell, not a fresh snap.** A25 asserts it.
  - Under §1.1 both are within the label.
  - The held cell matches what the watch's map already shows.
  - It gives no extra edge sample at the worst moment.
- **The rough grids** (worst 68% accuracy over 300 s above the label) are cells of n × c, with n odd,
  over the keyed base indices (07 §3.5). They inherit the keying and the trigger.
  - `gridFor` takes the smallest n·c at or above that accuracy.
  - At c = 500 they are 2.5, 5.5 and 10.5 km. At c = 400 they are 2.0, 5.2 and 10.0 km.
  - Each satisfies the bound with room to spare (derived: at c 500, √2(1,250 + 100) = 1,909 ≤ 2,500; at
    c 400, √2(1,000 + 150) = 1,626 ≤ 2,000).
- **The root's one-shot** (`position-once.ts`) is display only and never sent. It imports core's plain
  `snap()` through a `./position` subpath, never `forSend`. That keeps the HMAC out of the root's 945 B
  (D17).

**Why this, and not the other two seats' positions:**
- **Against 02's public grid:**
  - Its first fix each night is a fresh public snap. Over 30 nights a regular stop comes back to a
    **4 m** line (07 dwell, S1). Regular stops are where the people served are (07 F12; invariant 1).
  - Its walk-in threshold is a public ruler (L2).
  - 02's cross-night case rests on X2, "a strip 200 m wide", which 07's dwell measurement refutes
    (reconciliation D1).
- **Against the research's global drifting offset** (the AOSP form):
  - Paired peers walk together. A recipient who watches two cell changes at known places learns a
    global offset, and with it every edge everywhere. Keyed edges lose only the edges that were seen
    (07 §3.2).
  - Drift is a slow redraw, so it dithers across nights the way a per-session offset does.
- **Against 04's per-session offset:** three seats and the literature measure it worst (C16; Dhondt et
  al., research A8).

**Residuals, named rather than hidden:**
- **Each extra key at one stop adds a sample. That is not negligible** (L6, simulated; c 400, B 75, 30
  nights at a walk-in stop):

  | Who stands there | Stops pinned | All stops within 25 m |
  |---|---|---|
  | one key | 22% | 6.9% |
  | one operator with one wipe, or browser and app on alternate nights | 32% | 10.4% |
  | two operators | 34% | 11.3% |
  | four operators | 47% | 14.6% |
  | a nightly wiper | 47% | 12.1% |

  - With B 100 and M 50, four operators give 9.6% within 25 m.
  - **A watch holding a team is the many-key observer by construction**, because a team's shared stop
    is sampled by every member's key. `what-leaves.md` names this.
  - **The wipe line in `tierSummary()`** is worded as a cost: *your hidden cell edges; wiping moves
    them, and each set adds a sample of where you stood.*
  - A browser in private mode behaves like a nightly wiper.
- **A reload at a regular stop** is a fresh keyed snap there, so it adds an edge sample (L10). Android
  reloads are routine (07 F2). LIKELY.
- **A seized phone gives up its own K**, together with whatever a hostile recipient logged. That is
  `declined.md`'s "unlocked phone" case, consistently (07 §7).

### 1.3 Stopgap: the public grid with a fixed 100 m margin, shipped with the departure rule

This is 02 §2.3 exactly:
- c = 500, with a 100 m box margin;
- the first fix is a plain snap, now at the departure rule's release point;
- the held cell lives in memory only.

**It ships only with the departure rule (§1.5)**, and in the same release. Three reasons:
- **The rule is small** and touches the same files (`signOn`, `goOut`, `whenFirstFix`).
- **Alone, the stopgap leaves its commonest case open.** That case is signing on at home. One night puts
  the home on its walking axis to 34 m, 19% under 10 m.
- **The stopgap is where "sharing roughly" starts being described as a protection.** It must not ship
  that description without the rule.

The rule may ship first. The stopgap does not ship without it.

**What the stopgap with the rule protects** (measured):

| | Before | After | Source |
|---|---|---|---|
| The label | — | within 495 m by construction | A1 |
| Flips at an edge, an hour | 10–22 | **0** outdoors, 0.1 indoors | 02 spike 1 |
| A still phone, the stop where its night starts: the line within one night | 2 m | **110 m** | 07 dwell, S1 |
| The home on its walking axis after one night (median, under 10 m) | 34 m (19%) | **51 m (10%)** | §1.5, simulated |
| The home on a line after one night | 30 m (22%) | **41 m (13%)** | §1.5, simulated |
| A stop reached on foot: corners pinned in one night | 26% today | **7%** | L2 |

**What it does not protect.** "One night's leak is gone" is withdrawn.
- **A regular stop reached on foot.**
  - The margin moves the ruler from the edge to **edge + 61 m**, a public line.
  - **47% of stops within ±30 m of that line are pinned in one night, to a median 6 m** (p90 14 m).
  - Over 30 nights, **35% of all corners sit on a line under 10 m**. Face value gives 11%, and today 43%.
  - Simulated (L2).
- **A regular stop where the night starts:** a **4 m** line over 30 nights, 30% under 10 m (07 dwell).
  The rule hides the start; a stop where a later night begins is not the start.
- **The home over many nights:**
  - its walking axis to **30 m after 10 nights and 21 m after 30**, with 22% under 10 m;
  - on a line, to 22 m and **15 m (37% under 10 m)**.
  - Simulated (§1.5).
- **The screen-off path until it takes the held state.**
  - `internal/api.ts:42-47` `rounded()` is a plain snap that ignores `gridFor`. It has no caller at
    `e7add04d`.
  - The screen-off share path lives on `relay/android-field-native`.
  - Wherever it lands, it must call `forSend` with the held state and honour the rule's disc, or send
    nothing (E §3.6).

**Why it is safe to ship first:**
- **No measure run is worse than today** (Locator §4 *What holds*; the rerun).
- No secret, no tier and no wire change. The label stays true: 495 m.
- It must ship **with raw-local display**. Otherwise your own error grows from 354 m to 495 m (02 R1).

**Witnesses** (§5 A6, A29, A30). Each asserts today's measured value, so it bites when someone fixes it.
- the 30-night starting-stop line at 4 m, 30%;
- walk-in stops: 47% to 6 m near the line, and 35% of corners under 10 m at 30 nights;
- the home with the rule: 51, 30 and 21 m on the axis, and 41, 22 and 15 m on a line.

### 1.4 Spike S3-K: what sets the secret's parameters

**Where.** `foundations/S2-S3/S3-spike/`, built on 07's harness (`sim.mjs`, `dwell.mjs`, `cadence.mjs`)
**with §1.2's per-axis trigger in place of 07's `update()`**. The Locator's `lib.mjs` `keyed` branch
(with the row judged at the held column) is the starting point.

**The rule that turns the spike into a test.**
- The candidate partition and trigger are written once as a module.
- The spike imports it, and the same file is then lifted verbatim into `packages/core`.
- The deploy-gate test (§5) re-runs the spike's seeds against **core's export**, and A1b against the
  **bundled** chunk, and both must reproduce its numbers.
- This is 07 §6.1: "against the exported `forSend`, not a copy".

| Axis | Values |
|---|---|
| Lattice step c | 500, 450, 400 and 350 m, each with B + M at its §1.1 ceiling |
| B | 0, 25, 50, 75, 100 and 125 m, where it fits |
| M | **fixed at 50 and at 75**; uniform [M/2, M] only as a row |
| Key lifetime | until a wipe; nightly (the operator who wipes every night); weekly rotation |
| Departure rule H | [100, 400] m each night (decided); [200, 600] m; a keyed H_K ∈ [100, 250] plus [0, 150] each night |
| Send window | 60 s (peers), 120 s (watch); 300 and 600 s only as O3 rows |
| Streets | aligned with the lattice (07's worst case); Manhattan's 29° rotation; an irregular plan |
| Noise | 07's σ 15 m, τ 30 s; then DM12's fitted σ, τ and speed noise (parameters only, never a trace) |
| Routes | one route a night (the Locator's L); **three or more directions from the same home** (a circle-centre attack, research A8: Hassan et al. 95% with ≥ 3 activities; Dhondt et al. 85% at 200 m against randomised zones) |
| Observers | <ul><li>07's particle filter;</li><li>a map-matching observer (07 §8);</li><li>Dhondt-style voting over 30 nights;</li><li>a walking peer, scored on edges learned per shared hour;</li><li>**the home observer:** departure-anchored and stand-down-anchored, using every switch, plus 07's first-cell flap across the walking axis (L1; §1.5);</li><li>**walk-in-and-stand** at a regular stop (L2);</li><li>**k keys at one stop**, k = 1, 2, 4 (L6)</li></ul> |

**The pass lines** (07 §6.1, made absolute where a relative line flatters a finer lattice, E §2.6):
- **walked hour:** observer median ≥ 0.85× face value, ≥ 0.75× with the start known, **and ≥ 134 m
  absolute**, today's figure (07 S0);
- **standing still within 30 m of an edge:** the line to a median of **≥ 40 m** within the hour;
- **30 nights at a stop where the night starts:** share on a < 10 m line **≤ 17% absolute** (07's 12%
  baseline + 5);
- **30 nights at a walk-in stop:** share under 10 m ≤ 17%; pinned stops' line median ≥ 40 m;
- **the home after 30 nights, with the departure rule:** the two-axis line has a median ≥ 40 m, and a
  share under 10 m ≤ face value + 5 points from the same run;
- **k = 2:** every line above holds; k = 4 is reported;
- **the bound:** **0** cases over 10⁶ walks and every A1 corner fixture with |sent − raw| > 495 m in
  the lattice metric;
- **flapping:** ≤ 1 cell change an hour for a still phone at an edge (09 S3-hysteresis; 11 A7).

**The decision rule.**
- Among sets that pass every line on every observer and all three street plans, take the one with the
  largest 30-night two-axis home line. Break ties on the walk-in stop line.
- Rotation and a keyed H are adopted only if they do at least as well everywhere, including the
  multi-direction routes.
- **If nothing passes inside the label,** it goes to the owner (O5) with two rows: the best set inside
  the label, and the best set outside it (S6, re-run on the per-axis trigger).

**What it predicts** (simulated on the Locator's model; S3-K's observers are stronger, so this is a
ceiling):
- **c 400, B 100, M 50 fixed leads.** Walk-in stops: 49 m pinned line, 5.3% within 25 m (L5).
- The home with the rule: 62 m on the walking axis after 30 nights, but **37 m on a line, 17% under
  10 m**.
- That **misses the home line** by 3 m and 2 points. c 350, B 125, M 50 does no better (35 m, 16%).
- **So O5 is likely to be asked.**

**Cost.** One pass of reduced runs (8 walks, 500 particles; 60 homes for the new observers). Then the
full 40 × 2,000 and 300 homes × 30 nights on the top five. About 2–3 hours of this machine, serial. No
device time and no owner gate.

### 1.5 The departure rule: nothing leaves near where you signed on

**The rule** (decided; L1):
1. **At sign-on** the phone keeps the start fix, as a `RawFix` in memory only. It draws H uniformly
   from **[100, 400] m** with `crypto.getRandomValues`. H is never stored.
2. **Until the phone is H past the start, nothing leaves.** "Past" means the distance from the start
   fix, less both fixes' 68% accuracies, exceeds H. Held are:
   - the on-station;
   - presence;
   - a position;
   - for a listed operator, the public `20914` "out tonight".
3. **Then the on-station goes,** and each beat starts on its own clock from that moment. The coarsener's
   first snap is taken there.
4. **On the way back,** while the phone is within H of the start:
   - nothing position-bearing leaves;
   - presence goes without a cell, which every reader already accepts (`readPresence`, `presence.ts`;
     `blips.ts:273`);
   - the watch keeps the last released cell, showing its age (invariant 7).
5. **The operator's own act ends the hold at once.** That is Distress, Assist, Query, a check-in, or
   *Share where I am*.
   - **A Distress goes first, and never waits** for the on-station or anything else (invariant 2).
   - The act carries the held `SentFix` (A25).
6. **No fix within 10 min of the press:** the on-station goes without a position. The disc then
   centres on the first fix.
7. **The stand-down goes at the press.**
8. **Scope:** every coarse sharer. Exact sharers are O6.

**What the operator sees, before they commit** (invariant 9):
- the sign-on screen says *Your watch sees you once you're a short way from here. Distress goes at
  once.*;
- during the hold, Status reads *Signed on · your watch sees you a short way from here*.

It makes `signOn`'s own comment true: *"so nobody broadcasts from their kitchen"*
(`session.svelte.ts:722`).

**Why the sign-on is held too.** The Locator's anchor is the moment of signing on, not the cell it
carries.
- The code already sends the on-station with no position (R.3, item 5). Presence (`:638`), the first fix
  (`:624-629`) and the listed `20914` (`:653`) all share its moment.
- Holding positions alone (O6 B as written) leaves that moment public. It measures 44, 27 and 18 m
  against 34, 20 and 16 m without (below).

**Why the return is covered.** The stand-down is a second anchor (R.3, item 1).
- The return half hides the last switches near home, which are the stand-down's best evidence. Under
  the stopgap, the stand-down observer goes from 74, 37 and 20 m to 77, 37 and **28 m**.
- It does not hide the stand-down's own moment. That is why the residual table's strongest observer
  averages departure and return.

**Why H is drawn each night, not keyed** (the table below):
- A drawn H is better on the first night: 51 against 46 m (stopgap), 84 against 73 m (target).
- It needs no key, so it ships with the stopgap.
- A persistent radius is what a circle-centre attack fits (research A8).
- A keyed H wins only after 30 nights on one route under the stopgap, 29 against 21 m. That is a
  spike row (§1.4).

**Why the stand-down is not delayed** (declined, with its cost line):
- Publishing it at a random 0–5 min after the press buys 14 m on night one and 4 m by night thirty
  (stopgap). It buys nothing under the target.
- Its costs: a watch that learns late you are home, and a held stand-down that is lost if the app is
  closed first.

**The residual, measured.** The rerun (§R.2) gives the median error on the walking axis, with the
share under 10 m in brackets. The observer is the strongest of departure, every switch, stand-down,
disc entry, and departure with return averaged.

| Scheme | Rule | 1 night | 10 nights | 30 nights |
|---|---|---|---|---|
| Stopgap | none (today's order) | 34 m (19%) | 20 m (24%) | 16 m (35%) |
| Stopgap | positions held, sign-on at the press (O6 as written) | 44 m (9%) | 27 m (18%) | 18 m (29%) |
| **Stopgap** | **the departure rule** | **51 m (10%)** | **30 m (19%)** | **21 m (22%)** |
| Stopgap | the rule with a keyed H | 46 m (13%) | 31 m (17%) | 29 m (18%) |
| Stopgap | the rule + a stand-down delayed 0–300 s | 65 m (10%) | 38 m (12%) | 25 m (20%) |
| Target c 400, B 75, M 50–75 | none | 52 m (11%) | 41 m (14%) | 42 m (13%) |
| Target c 400, B 75, M 50–75 | the departure rule | 73 m (6%) | 54 m (11%) | 51 m (9%) |
| Target c 400, B 100, M 50 | none | 62 m (9%) | 58 m (8%) | 57 m (10%) |
| **Target c 400, B 100, M 50** | **the departure rule** | **84 m (5%)** | **65 m (10%)** | **62 m (10%)** |
| Target c 400, B 100, M 50 | the rule with a keyed H | 73 m (7%) | 59 m (7%) | 60 m (9%) |

**The home on a line.** This is the smaller of the walking-axis error and 07's first-cell flap across it.
Face value gives 8–11% under 10 m.

| Scheme | Rule | 1 night | 10 nights | 30 nights |
|---|---|---|---|---|
| Stopgap | none | 30 m (22%) | 15 m (37%) | 11 m (47%) |
| **Stopgap** | **the departure rule** | **41 m (13%)** | **22 m (30%)** | **15 m (37%)** |
| Target c 400, B 100, M 50 | none | 45 m (12%) | 38 m (14%) | 37 m (15%) |
| **Target c 400, B 100, M 50** | **the departure rule** | **56 m (10%)** | **39 m (17%)** | **37 m (17%)** |
| Target c 350, B 125, M 50 | the departure rule | 52 m (11%) | 39 m (15%) | 35 m (16%) |

**Reading it:**
- **The rule is a first-nights measure.** It lifts the first night by 17–22 m on every scheme.
- Per-night randomness averages out over many nights. Dhondt et al. found the same: "noisy distances
  get averaged out".
- **The 30-night figure is the secret's to hold.** It sits near the |e| floor (§1.1), with or without
  the rule.
- The rule does not touch walk-in stops (L2), which are far from the start.

**What it costs:**
- **Unseen at first.** The watch and peers do not see the operator for the first 100–400 m: about 1.3
  to 5 min at walking pace (derived).
- **A patrol that stays inside its own disc** shows no position all night. The watch sees the
  on-station only through the 10 min rule, with the words *not placed yet*.
- **A reload loses the start fix,** which is held in memory only.
  - If the on-station has not gone yet, the hold restarts at the reload point.
  - If it has gone, the return half is lost for that night.
  - Storing the start fix would put a raw coordinate at rest (A18), so it is not stored.
- **The screen-off path** must take the disc's centre and H over the bridge, in memory, or send nothing.

**Not measured:**
- the accuracy term in rule 2. The rerun released on raw distance alone. Subtracting both 68% radii
  delays release by about 45 m on 07's noise (derived). An observer who knows the rule allows for it,
  so the residual should not move; S3-K confirms;
- multi-direction routes, which S3-K covers;
- lingering behaviour, which the rule makes irrelevant, because its release is spatial;
- whether the on-station really leaves on a cellular address. LIKELY.

**Where it is built:**
- `signOn` (`session.svelte.ts:713-737`), `followFix` and `whenFirstFix` (`:621-629`), and `goOut`
  (`:633-653`);
- `presencePayload` (`:776-788`) and `sendFix`;
- `beatListed` (`public.svelte.ts`);
- the screen-off service on `relay/android-field-native`.

---

## 2. Raw, sent, accuracy and the ring

### 2.1 Three layers, and a type at each boundary

This follows C12, 02 §2.1, 07 §3.1 and 04 §4.3.

| Layer | Held where | Type | Read by |
|---|---|---|---|
| **raw** | memory only, in `position.svelte.ts` | `RawFix` (with raw accuracy and speed) | your own mark and its ring; Distance and Way; the area panel; the radar's centre (LF6, RC24); the moved gate (§3.2); the departure rule's disc |
| **sent** | the wire, and the held check-in sealed in Wipeable | `SentFix` | every operator-position payload (listed below) |
| **drawn** | each screen | `Position` as received | others' blips, `nearestTo`, peers' distances. **Anything computed for someone else's screen uses `sent`** (research B1, A9) |

**The operator-position payloads, from code** (E §3.3). Each takes a `SentFix` and nothing else:
- **the on-station:**
  - at sign-on (`session.svelte.ts:713-737`);
  - its restates (`onStationPayload`, `:533-551`), sent on handover (`:668`) and on `stopSharing` (`:1087`);
- **presence:** `presencePayload` (`:776-788`), built by core `buildPresence` (`events/presence.ts:74`);
- **the watch's `position`:** `sendFix` (`:458-470`);
- **acts that use `here()`** (`:273`):
  - the check-in, `routine` (`:921`);
  - `askAgain` (`:960`), Query (`:964`), the query at `:969`, and Assist (`:996`);
- **the held check-in:** `heldCheckIn` (`:350`) through `asPressed` (`:403-407`);
- **a Distress:** `position: position.current` (`:1209`), sealed by `sealDistress`
  (`transport.ts:396`). It becomes the held `SentFix`;
- **spot reports of your own position:** `internal/spot.ts:22-29`;
- **the screen-off tick** on `relay/android-field-native`.

**Not operator positions, and untouched:**
- core `sendSignal` (`transport.ts:346`), which carries everything above as payload;
- the watchtower CLI, `--precision` defaulting to 1000 (`client/index.ts:81`, sent at `:123`);
- dropped points sent as spot reports (`spotOfPoint`, `team-area.ts:61-69`), which are places, not
  positions (map decision D3);
- `buildSignal` (`signal.ts:342`), whose one caller outside tests is `wake-others`.

**What `RawFix` is.**
- A class whose coordinates live in `#private` fields, read through methods.
- `toJSON()` throws, so `JSON.stringify` and every localStorage write fail loudly.
- `structuredClone` of it yields no coordinates, because private fields are not cloned. That covers
  IndexedDB and `postMessage`.
- The native tick is parsed into a `RawFix` the moment it crosses the bridge.

**What `SentFix` is.**
- A nominal brand that only core's `forSend(raw, choice, state)` can produce.
- The payload parameters above accept `SentFix` alone. A file of `// @ts-expect-error` cases makes
  passing a `RawFix` a compile failure in `npm run check`, which is in the deploy gate.

**The lattice guard lives inside `forSend`** (E §3.1; R.3, item 4).
- `forSend` checks its own coarse output with `isSendablePosition`: on its lattice to 1e-9°, and
  \|lat\| ≤ 85° for the 500 m grid. Only then does it brand the output.
- A `SentFix` is therefore on its lattice by construction, and no builder needs a second check.
- 07's example `{40.7302, −73.9921, 500}` cannot be made a `SentFix`.
- **If the guard trips,** nothing is sent and the phone says *couldn't round your position; nothing was
  sent*. **A Distress sends its area instead, and says so** (invariant 2; 07 E).
- The CLI, spot reports and test fixtures with arbitrary `precision_m` never meet it.

**The reader's `isValidPosition` (`validate.ts:76-89`) is unchanged.**
- A reader that refused off-lattice points would drop a peer's fix silently: RC26's class of failure.
- Mixed fleets are safe because **the reader accepts any point**. That includes the CLI's precision
  1000, and legacy rough grids whose longitudes are not on the 500 m lattice (E §3.2).
- Revision 1's claim that every writer's points were already on the 500 m lattice was false, and it is
  deleted.

**One constant and one source** (A9; E §2.8).
- Core exports `METRES_PER_DEGREE = 111_320`. Every source site imports it:
  - `position.svelte.ts:74, 84`;
  - `console/position-once.ts:21, 23`;
  - `grid/layers/streets.ts:112`;
  - `grid/layers/zone-missions.ts:95`;
  - core `zones/geometry.ts:77` and `zones/lookup.ts:37`.
- `snap()`, `forSend()`, `gridFor` and `ROUGH_GRIDS` are defined in core only.
- The existing tests of `ROUGH_GRIDS` and `gridFor` (`position.svelte.ts:42, 50-53`) move with them,
  and change for the nested grids.

### 2.2 `accuracy_m` on the wire

02 §2.5 is chosen over 08 and 03 (D10). It is amended for L7 and R.3, item 3.

**The field.** Optional, sealed and additive, on `Position`.

**When it is sent, and as what:**
- **Exact (`precision_m` 0):**
  - on every fix whose accuracy is finite and above 0;
  - as the 68% figure the platform gives (W3C §6.6; Android `getAccuracy()`), rounded **up** to one of
    {10, 25, 50, 100, 250, 500} m.
- **The base grid (`precision_m` = the label):** **always**, as one of two values:
  - **100** while the worst 68% accuracy over the last 300 s is ≤ 100 m;
  - **500** above that.

  Because it is always present, its presence says nothing. Its value changes only when the phone falls
  to fixes worse than 100 m: cell-only, or deep indoors. Within the departure rule's disc it leaves
  nothing at all. DM12 measures how often an outdoor/indoor step crosses 100 m.
- **Rough grids: never.**
  - `gridFor` puts a fix on a rough grid only when its accuracy exceeds the label, and then on the
    smallest grid at or above it (`position.svelte.ts:50-53`).
  - So `precision_m` already bounds the accuracy, and the reader draws from it (§2.3).
- **A missing, zero or non-finite accuracy means unknown,** never 0 (02 E1; 04 A7).

**What the wire value is for.** It is for the ring only. **The moved gate reads the raw accuracy from
the `RawFix`, never the bucket** (§3.2; E §3.4).

**`precision_m` keeps its meaning.**
- 0 for exact, the label for gridded.
- Reusing it for exact's accuracy band (03 §2.6) would break `fixDue` and every old reader at once
  (08 §2.1).

**Bytes.** The field is about 16 B of plaintext, absorbed by NIP-44 padding. A31 asserts that the
event sizes are unchanged: 876, 1,059 and 1,242 B classical; 3,053, 5,413 and 7,773 B hybrid (06 B3).

### 2.3 The one ring

**One ring per drawn position.** It is a circle, never a square. With hysteresis the raw point can lie
outside the cell square, and an exact fix's accuracy is already round (02 §2.6). `streets.ts:110-119`
already draws a circle, so the change is to the radius.

**Its radius:**
- **Exact:** r95 = 1.62 × `accuracy_m`. The factor is 2.448/1.510 for a circular Gaussian (02 §2.6;
  research finding 8).
- **The base grid:** r95 = `precision_m` + 1.62 × `accuracy_m`. That is **662 m** at 100, read as
  *within ~650 m*, and 1,310 m at 500.
  - The sign-on choice still says *about 500 m*, because it describes the rounding, as *Exactly* does
    (§2.4).
- **A rough grid:** r95 = 2.62 × `precision_m` (derived: the rounding plus 1.62 × an accuracy no
  greater than the grid).
- **A legacy gridded fix with no `accuracy_m`** draws r = `precision_m` and reads *the phone's own
  error not given*.
  - The spec says what that leaves out: up to 1.62 × 500 = 810 m on a legacy base grid.
  - Revision 1's "at most 81 m" was wrong.
- **A legacy exact fix with no `accuracy_m`** draws no ring and reads *accuracy not given*.
- **Your own mark:** r95 = 1.62 × your raw accuracy, around the raw point.

**What it looks like:** at least 1.5 px, at least 3:1, a neutral colour, no fill, and never a tap target
(C24, RC41).

**`accuracy_m` survives every copy** (E §3.5; A27). These sites rebuild a `Position` from named fields
and would drop it today:
- `internal/last-known.ts:101-103` (`clean()`). This is the fix a helper reads in a Distress;
- `internal/team-area.ts:66` (`spotOfPoint`), when the point has one;
- `map/blips.ts:188, 205, 269, 287`;
- core `readSpot` (`signal.ts:254-271`).

`asPressed` (`session.svelte.ts:406`) spreads the position and already carries it, so its test pins it.

**What is not this ring:**
- **"Could have walked ~X since"** (02 §2.9) is S2's to decide. If adopted, it is drawn dashed as an age
  state, never merged into r95.
- **"What the watch sees"** (03 §2.6), the shared cell shown on your own screen, is a second mark with
  its own ring, not a second ring on yours. Whether it always shows is W2 (§9).

**What follows from r95:**
- **Words:** "within ~R m", with R = r95 rounded to the step of 02 §2.7's table (D15).
- **Decimals:** six only when r95 ≤ 10 m. Otherwise as `areas/points.ts:80-85` already does: 4, 3 or 2
  decimals.
- **The hand-off zoom** (`fix.ts:41-45`): 17 under 50 m, 15 under 500 m, then 13 and 11.
- **The watch's trail** admits a fix only with `accuracy_m` ≤ 25. A legacy fix keeps today's behaviour
  (C18).
- **Distance and arrow** honour the combined uncertainty u.
  - A compass point shows only at ≥ 2.61 u.
  - The border readout says *which side is not certain* within u (02 §2.7; C31; LF6 raised to Tier 2).

### 2.4 "Exact"

**Decided:** the word leaves every readout.
- It is printed at `fix.ts:27`, `InternalMission.svelte:344, 466`, `internal/raise.ts:29` and the
  map's Heard sub-line.
- Today a 499 m fix reads *exact*, with six decimals, no ring and a street-level pin. That is 649–809 m
  at 95%, severity 4 in a Distress (09 D8, raised to Tier 1).
- `panel.md` does not treat *exact* as vocabulary, so this is copy (02 §6).

**Kept:** the sign-on choice *Exactly*, which describes the rounding, not the fix.

**The rename to *Not rounded*** is decided by persona instrument W3 (§9), not by the owner (E §5).
That was O4, which is removed.

---

## 3. Cadence

### 3.1 Coarse: on a clock, never on motion

**The decision** (W was O3. It is settled by evidence at 120 s, E §5; only a quantum remains, O3):
- A coarse `position` goes to the watch **once in every 120 s window, at a moment drawn uniformly inside
  the window** from `crypto.getRandomValues`, whether or not anything moved.
- It carries the current held cell, with `at` as the latest fix's time.
- A cell change no longer triggers a send. `FIX_STILL_SECONDS` (`session.svelte.ts:300`) and the
  cell-change branch of `fixDue` are deleted for coarse.
- **It is a `setTimeout` chain, not `setInterval`** (`:418-420` today). Each window's moment is drawn
  when the previous window ends, and re-derived on wake after a hidden page (C7).
- **A failed send is retried after a random 5–30 s,** and the next window's draw is unchanged. Today a
  miss waits a whole window (`:467-470`).

**The gaps, derived:**
- independent windows give gaps of 0 to 240 s;
- one failure gives at most 240 + 30 = **270 s**, under every reader's 300 s stale line (12 X5);
- two failures in a row read as stale, which is honest (invariant 7).

**Why.**
- Today any relay subscriber reads the minute of every cell change, because `t=position` is cleartext
  and the kind is ephemeral (07 F3; RC33).
- A constant cadence leaves the observer at the base rate, 0.70 (07 `cadence-200`).

**At 120 s:**
- **bytes:** **+116 KB an hour per relay for a still sharer, and +83 KB for a walker,** against today.
  Revision 1's "+85 KB" mixed the two;
- **lateness:** a cell change reaches the watch at most 2 min late, or 2.5 min after a failed send. That
  is up to 210 m of walking, inside the cell;
- **staleness:** it stays under S2's 240 s still cadence and 300 s hollow (D8; X5).

### 3.2 Exact: "moved" is the two circles, plus speed where there is one

**The rule** (D4: 06 §2.3 as the base, 02 §2.8's speed term as the addition). An exact fix is due
when:

  d(sent, now) > max(15 m, a_sent + a_now)
  **or** (d ≥ 15 m **and** the raw speed is finite and ≥ 1.0 m/s)
  **or** the 240 s still beat is due.

**What the terms are** (E §3.4):
- **a_sent** is the raw accuracy of the fix that was sent. It is kept locally beside the `SentFix`,
  never on the wire.
- **a_now** and **the speed** come from the current `RawFix`.
- **The bucketed wire value is never used.** Bucketing would double the threshold: a 12.9 m fix becomes
  25 m, so the gate goes from 25.8 to 50 m.
- **`fixDue`'s signature** (`session.svelte.ts:310-318`, today `fix, sent, now` with `lat, lon,
  precision_m` only) changes to take the `RawFix` and the sent record's raw accuracy.
- `Position` never carries speed.

**What stays:**
- the owner's 15 s look (`FIX_MOVING_SECONDS`, `session.svelte.ts:293`);
- the 15 m floor (`FIX_MOVED_METRES`, `:295`), whose own comment ("past what GPS wanders on its own")
  the first term makes true.

**Rejected:**
- the audit's max(15, a), which is inert at urban accuracy and leaves 73 sends an hour in a canyon
  (06 §2.3; 02 F6);
- smoothing before the gate (06 §2.3; C18).

**The speed term** stays only if DM12 shows that a speed arrives on the Redmi in Chrome and in the app,
**and** that it is quiet while still. Otherwise the circles alone apply (02 spike 3, the "2a alone" row).

**The lag it costs, reconciled** (E §2.3; 02 spike 3, 200 runs; 06 §2.3). These are the walking lag at
p95, urban, canyon and indoor:

| | Lag | Change |
|---|---|---|
| Today | 32 / 48 / 76 m | — |
| **With the speed term** | 34 / 50 / 78 m | **+2 m** |
| Circles alone | 42 / 74 / 124 m | +10 / +26 / +48 m |

06's "+13 to +27 m mean" is the circles-alone case. So A12's "+5 m" holds only with the speed term. If
DM12 drops it, A12 allows +50 m and O2 is re-asked with that cost.

**A still re-send.**
- The still beat asks for a fresh fix (fix lane `0a3eb77a`).
- If that fix is inside the gate, the beat re-sends **the point already sent**, with:
  - `at` = the fresh fix's time;
  - `accuracy_m` widened so its ring still covers the fresh fix: a′ = (|F − P| + 1.62·a_now)/1.62,
    bucketed up (derived). This is the wire value, for the ring only.
- This keeps C18's "no path nobody walked" without understating the ring. A fix is never re-dated
  (invariant 7).
- **The board dedupes the trail by place** (`noteTrail`, `board.svelte.ts:256-257`). A re-sent point
  at the same place adds no trail dot (E §3.7; A32).

**Whether this rule decides exact sends at all is O2.** Fixing LF14 alone raises a relay subscriber's
moving-or-still accuracy in a canyon from 0.71 to 0.85 (07 F3). Open sky is already 0.90 as built. So
the gate removes noise that hid the leak; it does not create a new leak.

### 3.3 Two beats, out of phase

The position beat and each presence wrap are each sent at their own uniformly random moment inside
their window. This closes RC34 and F4, and spreads RC14's burst (C26).
- It costs no bytes.
- It costs a second radio wake per beat, which the 29 s keepalives already mask while they exist (06 R1,
  R3; LIKELY).

Under the departure rule, both clocks start at the release, not at the press.

### 3.4 GNSS steps down when still

06 §2.2 is adopted, gated on DM11 and DM21.

**When to step down.** After 120 s with no fix past the gate, exact moves to a balanced watch. The new
watch starts before the old one is cleared, so a planned switch never sets `unavailable`.

**When to step back up** to high accuracy, on any of:
- a balanced fix outside max(50 m, a_sent + a_now);
- opening the map, Go or the radar;
- Distress or Assist;
- the person's own *Where am I*.

**Limits:**
- **A Distress never waits** for the switch.
- **"Still" is local:** never sent, never shown and never read by anything that alerts (invariant 3).

**Its price:**
- A still sharer's ring on the watch grows to Wi-Fi size, 30–60 m. That is honest under invariant 7.
- The start of a walk shows 35–70 s late unless the screen is opened (06 R).
- Both are listed under O2.

### 3.5 Bytes, battery and CPU per hour

**Bytes, per sender, per relay, per hour.**
- The basis is 3 holders with hybrid ML-KEM-768. Event sizes are 7,773 B (12 §4, 06 B3) before
  transport overhead.
- Multiply by the watch's relays, up to four for a phone-started watch (06 B4).
- Counts are from 07 `cadence-200`, 06 §2.3 (the 30 m canyon) and 02 spike 3. Bytes are derived.

| Mode and rule | Still | Walking | Note |
|---|---|---|---|
| Coarse, today (cell change or 240 s) | 15/h · 117 KB; at an edge up to 37.5/h · 291 KB | 19.3/h · 150 KB | the crossing minute is public |
| Coarse, stopgap (margin only) | 15/h · 117 KB | ≈19/h | same cadence, flaps gone |
| **Coarse, clock W = 120 s** (decided) | 30/h · **233 KB** | 30/h · 233 KB | no motion signal |
| Coarse, clock W = 60 s | 60/h · 466 KB | 60/h · 466 KB | keeps "its minute" exactly |
| Coarse, 300 / 600 s quantum (O3) | 12/h · 93 KB / 6/h · 47 KB | same | S2 must take a declared cadence |
| Exact, today (15 m), canyon | 173/h · 1.34 MB | 201/h · 1.56 MB | 07: 0.71 moving/still |
| **Exact, circles (+ speed)**, canyon | **24/h · 187 KB** | 71/h · 552 KB | about 0.85. LIKELY: 07 measured that for a similar accuracy gate, not this one. Open-sky walking stays 236/h · 1.83 MB |
| Exact, constant 15 s | 240/h · 1.87 MB | 240/h · 1.87 MB | 0.70, the base rate |
| Exact, constant 30 s | 120/h · 0.93 MB | 120/h · 0.93 MB | 0.70 |

**A holder's download** is the floor case: 20 people out, 2 holders (5,413 B), 4 relays, half walking.
Derived.

| Cadence | Download | Fits a throttled 128 kbps plan (57.6 MB an hour)? |
|---|---|---|
| Exact as built | **69 MB/h** on 06's mix (25 m accuracy, 60 s correlation: 112 still and 195 walking an hour, 06 §1.4); **81 MB/h** on this table's canyon counts (173 and 201) | **no** |
| Circles gate, half walking | 21 MB/h, 46 kbps | yes |
| Constant 30 s | 52 MB/h, 115 kbps | at the edge |
| Constant 15 s | 104 MB/h, 231 kbps | **no**; a Distress shares those sockets (RC46, 06 measurement H) |
| Coarse at 120 s | 13 MB/h | yes |
| Coarse at 60 s | 26 MB/h | yes |

**Battery and CPU** (06 §1.1–1.5):
- **GNSS:**
  - exact holds high accuracy for the whole hour today: 3,600 s, about **50 mAh** at AOSP's example
    `gps.on` (LIKELY until DM5 and DM21);
  - the step-down takes a still hour to about 120 s, about 2 mAh;
  - walking is unchanged;
  - coarse uses no GNSS.
- **Radio:** connected 94–100% of a foreground hour whatever S3 does, because of the 29 s keepalives
  (06 R3, LIKELY).
  - **So a constant rate costs bytes, not battery, today.**
  - If the keepalives go (06 §2.4(1)), a constant rate starts to cost radio time. Re-price O2 and O3
    then.
- **CPU:**
  - a 3-holder hybrid `position` build is 13 ms on an M2, about 78 ms at 6×: a long task (06 §1.3);
  - per hour that is 13.5 s today in a canyon, 1.9 s under the circles when still, and 18.7 s under a
    constant 15 s;
  - the keyed partition adds up to six HMACs per fix: microseconds (07 §5, LIKELY on the Redmi);
  - the departure rule adds one distance per fix.

---

## 4. The location ask

### 4.1 The rule

1. **Only a press may raise a permission dialog.** This holds in the browser and in the Android app,
   on every screen, and **never inside the Distress flow** (C19; 09 §2c).
2. **A grant already held may place somebody without a press, for drawing only.** Silent placement
   is O1, the Phase 1 permission gate; this rule is the recommendation.
3. **A position may decide what is fetched only after a press whose label says so.**
   - Today a fix picks the region, and the first keystroke then fetches
     `/console-index/<region>.json`. navcom.app's host logs an IP beside a GPS region (RC36; 07 F7).
   - Under this rule the fetch waits for *Near me · loads that area's list from navcom.app*, or for a
     region the person picked.

### 4.2 The two platforms disagree, so each asks its own source

**In the app, DM7 settles it** (2026-12-22): `navigator.permissions` exists in the WebView (159). It
reports `prompt` while Android holds the grant.
- This refutes the research sheet's A14 and the reconciliation's §0.6.
- The fix lane's gate (`position-once.ts:51-61`) therefore never places anybody in the app, which is the
  safe direction. It also never places anybody *silently*.
- **In the app the source of truth is native.** That is 04's door (D16), now for a different reason:
  the API exists but disagrees with Android.

**The door, in the app** (04 §4.1):
- **The WebView never raises a dialog.**
  - `MainActivity` installs a subclass of `BridgeWebChromeClient`.
  - Its `onGeolocationPermissionsShowPrompt` answers `invoke(origin, coarseOrFineHeld, false)` and
    never launches anything.
  - `retain` stays false (04 P4).
- **This one override closes:**
  - P1, the four unasked paths, including `resume()` on module load (`session.svelte.ts:1316`) and the
    Distress route's import (`distress/+page.svelte:22`);
  - P2 and RC15, a dialog over Distress;
  - P5, Back read as granted;
  - P9, the camera and location listeners colliding.
- **Two plugin methods**, in `NavcomSharingPlugin.java` on `relay/android-field-native` (`827a58f6`).
  The plugin is not on the fix lane, so this work lands where the plugin is:
  - `askLocation()`, called only from a press;
  - `locationState()` → `precise | approximate | ask | blocked | off`, built from native
    `checkPermissions()`, the asked-before flag and `shouldShowRequestPermissionRationale`.
  - Requests through the plugin keep `PluginPermStates` honest, which closes P6.
- **The page detects the app** through the `native/bridge.ts` pattern.

**Two rules that follow in the app** (E §3.8):
- **`permissions.query` is never consulted to decide anything.** `resume()` asks `locationState()`.
  With `precise` it starts the watch, so an app user is not dropped from sharing at every reload (A16).
- ***Denied* is derived from `locationState()`, not from the page's error.**
  - The chrome client answers `false`, so the page's `watchPosition` fails at once with
    `PERMISSION_DENIED` (`position.svelte.ts:181`). That happens even for a person never asked.
  - In the app that error is not read as *denied*.

**In the browser:**
- Ambient callers (the landing page, `resume()`, the map's `resume()`) call geolocation only when
  `permissions.query` returns `granted`.
- **A press calls it synchronously from its handler.** That is the runtime rule (E §2.7).
  `navigator.userActivation.isActive` is the testable form, used in tests only. At runtime it would drop
  an ask that follows an `await` longer than activation lasts (about 5 s).
- **Safari:** `prompt` is treated as unknown, and nothing is called (research S3-g).

### 4.3 States, words, and the way to Settings

The state model is one table for both platforms. Each state speaks for itself and never borrows another's
words (04 E; C19).

| State | Browser knows it by | App knows it by | An ambient caller | A press | Words (Position slot, and the act's result slot) |
|---|---|---|---|---|---|
| not asked | `prompt` | `ask` | draws nothing | asks once, under the pre-ask line *Your phone asks for its location next* | — |
| refused once | `PERMISSION_DENIED` after an ask | `ask` with rationale | nothing | asks again: the second and last ask Android gives | *No location given, so the order is unchanged* |
| blocked | `PERMISSION_DENIED` with no prompt (LIKELY) | `blocked` | nothing | does not ask. Shows the door | *Location is blocked for NavCom* + door |
| off | silence only (04 A8) | `off` | nothing | shows the door | *Location is off on this phone* + door |
| approximate | accuracy > 1 km (inferred) | `approximate` | draws, labelled honestly | uses it | *Approximate: within ~R km* |
| held | `granted` | `precise` | draws; fetches nothing | uses it | — |
| no fix | `POSITION_UNAVAILABLE`, `TIMEOUT` | `no-fix` | — | — | *No fix* (`map/blips.ts:148-153`, `ownFix`) |

**The door after a refusal.** This closes P7, a mechanism nobody can reach.
- **In the app:** a button to `openAppSettings`. It is at `NavcomSharingPlugin.java:202` on
  `relay/android-field-native`, and has no caller today.
- **In the browser:** one sentence naming where Chrome keeps a site's permissions: the icon beside the
  address, then Permissions, then Location. A page cannot open it.
- **The line it walks.** Android says "don't link to system settings to convince the user" (research
  A13). P7 says a person with no path is stranded. So the door:
  - appears only in the result of a press that needed location;
  - never says *Allow*;
  - is not repeated after the person moves on.
- That is information about a state the person asked about, not persuasion (03 §2.5).

### 4.4 The acts that may ask (03 §2.5), and Distress

| Act | Where | Status |
|---|---|---|
| Sign on with *Roughly* or *Exactly* | `sign-on/+page.svelte:200` | exists |
| Join and share | `join/+page.svelte:189` | exists |
| **Share where I am**, while out | Status, Position slot | new (RC23) |
| Nearest first | `directory/[region]/+page.svelte:383` | exists |
| Which Sector | `LookupScreen.svelte:46` | exists |
| **Which way**, for somebody not sharing; kept on this phone | map | new (RC24) |
| **Near me** | landing page | new, about 150 B against 945 B (D17) |

**Each act that carries a position also ends the departure rule's hold** (§1.5).

**`resume()` with no grant.** When `resume()` finds sharing chosen but no grant (a one-time grant
lapsed, or a revocation), it does not call geolocation. The Position slot reads *Location not allowed
now · Share where I am* (03 §2.5).

**Distress never asks.** It sends the held `SentFix` with its own `at`, or the area (invariant 2). It
never waits for the departure rule.

**`<geolocation>` and the Location Button: deferred, not rejected.**
- Neither exists on the floor (Chrome 138, no `<geolocation>`) or in the WebView, and the Redmi runs
  Android 16 (research A16; 04 §3).
- The root's 945 B is better spent on *Near me*.

### 4.5 What changes for people

These are listed for the Phase 1 sitting, so nobody finds them in the field.
- **Your watch sees you a short way from where you signed on,** 100–400 m (§1.5). A Distress or any
  act of yours goes at once.
- **A coarse blip's ring reads *within ~650 m*,** not 500. The rounding is still 500 m. The ring adds
  the phone's own error, honestly (§2.3).
- **Readouts never say *exact*** (§2.4).
- **An iPhone that reloads while signed on stops sharing until a press,** because Safari's `prompt` is
  treated as unknown (§4.2). The Position slot says so and offers *Share where I am* (E §3.8).
- **A coarse change reaches the watch up to 2 min late** (§3.1).
- **Exact, still:** under O2 A the ring grows to Wi-Fi size, and a walk shows 35–70 s late unless the
  screen is opened (§3.4).

---

## 5. Acceptance criteria, and the tests that prove them

**Where each test runs, stated honestly.**
- **The deploy gate** (`web/scripts/deploy-gate.mjs:43` → `verify:deploy`, `web/package.json:32`) runs `check`,
  `build`, **vitest** and `budget`.
  - vitest includes the tests that read `web/build/`, after the pattern of `outside.test.ts`,
    `distress-early.test.ts` and `budget.test.ts` (`BUILD`, `:720`).
- **It does not run Playwright.** `test:browser` is in `npm run verify` (pre-push) only, and CI is
  declined (9.9).
  - So the Playwright specs below run before every push, and on the relay runner only if the owner
    takes reconciliation Q15 A.
- **The androidTest and the device rows run in this machine's lane at stage L.**
- **M and X are the program's instruments,** run every phase. They are not part of either suite
  ([harness](../../harness.md)).

**What the *Against* column means:**
- **built:** the test reads or runs `web/build/`, or drives the built site;
- **logic:** it imports source;
- **both:** it does each.

Every logic-only test of `forSend` has a built twin in A1b.

| # | Criterion (threshold) | Test | Against | Runs in |
|---|---|---|---|---|
| A1 | **The bound, made to find the corner** (L4; E §2.1). <ul><li>The closed form √2(c/2 + B + M) ≤ 495 is asserted on the constants at module load.</li><li>**Corner fixtures:** a held cell with an injected partition whose segments near it are all +B, or all −B. Raw at each of the four corners at c/2 + B + M − 0.01 m on both axes: held, ≤ 495 m. At +0.01 m: switched.</li><li>Diagonal crossings, and a row that changes when the column does.</li><li>Latitudes 0, ±45, ±60 and ±85, and longitudes ±179.999 across the seam.</li><li>**Metric named:** lattice metric ≤ 495 m, and haversine at R = 6,399,594 m ≤ 500 m.</li><li>Poleward of 85° the 500 m grid refuses with its message.</li><li>Then 10⁶ AR(1) walks as a sweep, with **0** refusals for \|lat\| ≤ 85°</li></ul> | `core/forsend.bound.test.ts` | logic | deploy gate |
| A1b | The A1 corner fixtures, run through the **bundled** `forSend` loaded from `web/build/` | `web/src/lib/forsend-built.test.ts` | built | deploy gate |
| A2 | <ul><li>100% of `forSend` outputs are on their lattice.</li><li>07's off-lattice example cannot become a `SentFix`.</li><li>The reader accepts every fixture from all three fleet writers (`273b3cc`, `827a58f`, the candidate).</li><li>The CLI's precision-1000 point and a `spotOfPoint` pass `sendSignal` unrefused (E §3.1)</li></ul> | `core/forsend.lattice.test.ts`; 12's compatibility matrix, S3 rows | logic | deploy gate |
| A3 | A rough cell equals the rough cell of its base point; 0% cut | `core/forsend.nesting.test.ts` (07 §6.3) | logic | deploy gate |
| A4 | <ul><li>A still noisy track (σ 3–25 m, 0–100 m from an edge, 10 min): ≤ 1 cell change.</li><li>At x = 0 and r68 = 30 for an hour: ≤ 1.</li><li>After `stop()`, the next output is the fresh snap.</li><li>**A witness for the Gaussian case until DM12 fits the indoor tail** (E §2.5)</li></ul> | `core/forsend.hysteresis.property.test.ts` (11 A7; 09 S3-hysteresis; 02 R2) | logic | deploy gate |
| A5 | Every sent `at` is within 5 s of the latest fix's time, never the switch time. If DM10 triggers L10's rule, the limit becomes 60 s, never later than the fix | `core/forsend.at.test.ts` (07 §6.7) | logic | deploy gate |
| A6 | **Stopgap witnesses:** <ul><li>1 h still within 30 m of an edge gives a line ≥ 40 m;</li><li>the 30-night starting-stop line is 4 m, 30%.</li></ul>**Target:** every §1.4 pass line, reproduced from S3-K's seeds against **core's export**, including k = 2 | `core/position-leak.test.ts` (reduced and seeded, ≤ 60 s); the full run is `S3-spike/full.mjs` | logic | deploy gate (reduced); program lane (full) |
| A7 | <ul><li>`JSON.stringify(RawFix)` throws.</li><li>`structuredClone` carries no coordinates.</li><li>Passing a `RawFix` to any §2.1 payload fails to compile.</li><li>Escalation imports nothing from position.</li><li>**One `SentFix` per moment:** the presence and position builders receive the same object for a beat (L3)</li></ul> | `core/rawfix.test.ts`; `web/src/lib/terminal/sentfix.typecheck.ts` with `@ts-expect-error` (09 S3-boundary); `session/one-release.test.ts` | logic | deploy gate |
| A8 | <ul><li>No randomness source: coarse refuses, and a Distress sends its area.</li><li>K is never in a sealed plaintext, a backup kit or a log.</li><li>A wipe or a burn gives a new K</li></ul> | `core/forsend.key.test.ts`; `backup.test.ts` + 1 case | logic | deploy gate |
| A9 | <ul><li>The literal `111_320` or `111320` appears **exactly once** in non-test source under `packages/` and `web/src/`: core's `METRES_PER_DEGREE`.</li><li>`coarsen`, `snap`, `forSend`, `gridFor` and `ROUGH_GRIDS` are defined only in `packages/core`.</li><li>The root's built chunks contain no `navcom-cell-edge-v1`.</li><li>**Red today**, by the sites in §2.1</li></ul> | `web/src/lib/position-single-source.test.ts` | both | deploy gate |
| A10 | Drawn r95 ≥ the honest 95% radius on every row: <ul><li>09's `S3-radius` set (`position.out` §2, 18 rows; 3 pass today);</li><li>rows for the nested rough grids;</li><li>rows for the base grid's `accuracy_m` of 100 and 500, at raw accuracies 5, 30, 100, 300 and 500 m</li></ul> | `core/radius.property.test.ts` (09 S3-radius) | logic | deploy gate |
| A11 | <ul><li>`within()` never returns *exact*.</li><li>With accuracy 400 and exact chosen, your own card reads "within ~650 m" (1.62 × the raw 400) with four decimals and a ring.</li><li>**0** DOM nodes read *exact* for a 300 m fix</li></ul> | `fix.test.ts`; `e2e/exact-not-precise.spec.ts` (09 T10; 02 §5.2) | both | deploy gate; pre-push |
| A12 | **The moved gate, seeded, as a mean over 50 seeds** (E §2.2): <ul><li>exact on a bench at 12.9 m, 10 min still: mean ≤ 2.0 moved sends beyond still beats (02 spike 3: 8.4/h, so 1.4);</li><li>replayed DM12 canyon: mean ≤ 25 sends/h still;</li><li>walking lag p95 ≤ today's + 5 m with the speed term; ≤ today's + 50 m without it, and then O2 is re-asked;</li><li>**a fixture where the bucketed wire value would change the decision**, proving the gate reads raw accuracy</li></ul> | `session/moved.property.test.ts` (fitted AR(1); 02 spike 3; 06 B) | logic | deploy gate, once O2 = A |
| A13 | The coarse clock, seeded and deterministic (E §2.4): <ul><li>n = 2,000 gaps per arm; moving against still shows no difference (KS p > 0.05);</li><li>**positive control:** the same harness rejects the as-built rule (cell change or 240 s) at p < 10⁻⁶;</li><li>position and presence share a second no more than chance + 2 points</li></ul> | `session/cadence.property.test.ts` (fake clock; 07 §6.4) | logic | deploy gate |
| A14 | 30 scripted minutes at a fake relay: <ul><li>coarse gives 15 ± 1 position events per relay;</li><li>≤ 5 events to one relay in any 5 s;</li><li>**worst gap ≤ 240 s with no failure, and ≤ 270 s with one injected failure;**</li><li>after 10 min hidden (fake visibility, throttled timers), moments are re-derived on wake</li></ul> | `e2e/position-volume.spec.ts` (12 §5.3) | built | pre-push |
| A15 | Coarse sharer, 10 min of 1 Hz fixes 5 m inside an edge, σ 8.5 m: <ul><li>≤ 1 cell change in the payloads **the test watch and a test peer** decrypt, position events and presence wraps alike;</li><li>each presence cell equals the held cell the position stream carried at that moment (L3)</li></ul> | `e2e/position-edge.spec.ts` (02 §5.2) | built | pre-push |
| A16 | <ul><li>**0** geolocation calls without a press on `/`, `/terminal/`, `/terminal/map/` and `/terminal/distress/`, signed on with exact, in `prompt` and `denied`.</li><li>**Exactly 1** per labelled act.</li><li>**0** `/console-index/*.json` requests before a press that names it.</li><li>**App mode** (a bridge fake): with `query` = `prompt` and `locationState` = `precise`, `resume()` calls `watchPosition` once. With `ask`, *denied* is not shown (E §3.8)</li></ul> | extend `e2e/landing-locate.spec.ts` (04 P1-T; 09 T12; 07 §6.5) | built | pre-push |
| A17 | <ul><li>`blocked` and `off` show the door, reached in ≤ 2 taps from Status.</li><li>**0** strings *Choose Allow*.</li><li>The door never shows before a press</li></ul> | `e2e/location-door.spec.ts` | built | pre-push |
| A18 | <ul><li>Nothing at rest holds a coordinate finer than the chosen grid.</li><li>The held check-in is a `SentFix`.</li><li>**The departure rule's start fix is never at rest.**</li><li>A wipe or burn leaves none</li></ul> | `e2e/at-rest.spec.ts` (05 M-05b) | built | pre-push |
| A19 | App: **0** permission windows within 10 s of a cold launch and of the `DISTRESS` intent; exactly 1 per `askLocation()` tap | `InstalledAppTest` + P2-T (04 §7) | device | device lane |
| A20 | `loggingBehavior` is `"none"`; 0 raw-fix lines in logcat over a sharing session | `check-config.mjs` beside `check-manifest.mjs` (B4-T); DM17 counts only | built | APK build; device |
| A21 | Root ≤ 61,440 B gzipped, with every root-touching change measured together; terminal growth ≤ **2.5 kB** gzipped, the departure rule included | `budget.mjs` lines | built | deploy gate |
| A22 | M: `position-not-asked-unasked` holds on signed-on screens too; `requests.json` shows 0 position requests and 0 `/console-index/` requests before a press | M checks, extended | built | program lane |
| A23 | Device at stage L: DM2 0 dialogs; DM16 0 dialogs over Distress; DM21 GNSS time in a still hour ≤ 300 s with the step-down | DM2, DM16, DM21 | device | device lane |
| **A24** | **K's lifetime** (L3). 200 fixture points, each within B of a different public edge segment: their fresh keyed snaps are **identical** across a reload, `stop()` then sign-on, an app restart and `resume()`; **≥ 1 differs** after a wipe or a burn (each point keeps its side with probability ≤ 0.75 under a new key, so a false pass is < 10⁻²⁴, derived) | `core/forsend.key.test.ts` (stop, sign-on, resume); `e2e/key-lifetime.spec.ts` (reload, restart) | both | deploy gate; pre-push |
| **A25** | **A Distress carries the held cell** (L3, L9). <ul><li>Raw within the margin past an edge, so the held cell differs from the fresh snap: the Distress's lat, lon and `precision_m` equal the last held `SentFix`'s, never the fresh snap, never raw.</li><li>**Inside the departure rule's hold, it reaches the fake relay ≤ 1 s after the press, before the on-station**</li></ul> | `session/distress-held.test.ts`; extend `distress-early.test.ts` (reads `web/build/`) | both | deploy gate |
| **A26** | **`accuracy_m` by grid** (L7). <ul><li>Exact: bucketed up, present when finite and > 0.</li><li>Base grid: **always present**, and equal to 100 or 500 by the 300 s worst rule.</li><li>Rough grids: absent</li></ul> | `core/forsend.accuracy.test.ts` | logic | deploy gate |
| **A27** | **`accuracy_m` survives every copy** (E §3.5): `last-known.ts` `clean()`, `spotOfPoint`, `blips.ts` (four sites), core `readSpot` and `asPressed`. The card's ring uses it | one case per site | logic | deploy gate |
| **A28** | **The departure hold, end to end** (L1). Signed on coarse at an emulated start: <ul><li>the fake relay receives **0 events of any kind** from the operator before the track is 100 m away;</li><li>the on-station arrives by 400 m plus one window;</li><li>0 position-bearing events once the track is back within 100 m;</li><li>a listed operator's `20914` obeys the same;</li><li>a Distress at the start goes at once</li></ul> | `e2e/departure-hold.spec.ts` | built | pre-push |
| **A29** | **The departure leak, reduced and seeded** (L1). The home observer of §1.5 on 60 homes × 30 nights asserts its own seeded values to ±3 m, recorded when written. The 300-home values are 51, 30 and 21 m on the axis and 41, 22 and 15 m on a line. **It goes red if the on-station is sent at the press**, which gives 34, 20 and 16 m at 300 homes | `core/position-leak.test.ts` | logic | deploy gate |
| **A30** | **The walk-in stop** (L2). <ul><li>Stopgap witness: 47% of stops within ±30 m of edge + 61 m pinned in one night, to 6 m; 35% of corners under 10 m at 30 nights.</li><li>Target: §1.4's walk-in line</li></ul> | `core/position-leak.test.ts` | logic | deploy gate |
| **A31** | **Event sizes are unchanged with `accuracy_m` present:** 876, 1,059 and 1,242 B classical; 3,053, 5,413 and 7,773 B hybrid (06 B3) | `core/sizes.test.ts` | logic | deploy gate |
| **A32** | **The trail:** a still re-send at the same place adds no trail point | `board.test.ts` + 1 case | logic | deploy gate |

**Witnesses, not skips.** Each open residual is a named test that asserts today's measured value, so it
bites when someone fixes it (C30). For the stopgap they are:
- the 30-night starting-stop line, 4 m and 30% (A6);
- the walk-in stop, 47% to 6 m, and 35% (A30);
- the home with the rule, 21 m on the axis and 15 m on a line at 30 nights (A29).

---

## 6. Spec, wire, reach and budget

### 6.1 Spec changes, with the narrative fixed where it disagrees

| Document | Change |
|---|---|
| `signals.spec.md`, Position (around `:203`, and the "Additive" paragraph) | <ul><li>`accuracy_m`: optional, sealed, 68%; exact bucketed up; base grid 100 or 500, always present; never on rough grids;</li><li>`precision_m` is a promise: the sent point is within it of the fix the phone gave;</li><li>a writer MAY move its cell edges by a secret and MUST keep the promise;</li><li>a writer MUST NOT send an off-lattice coarse point;</li><li>a reader MUST NOT refuse a fix for being off its lattice;</li><li>`at` is the latest fix's time;</li><li>a coarse sharer sends on a 120 s clock at a random moment, retrying a failure within 30 s;</li><li>exact's moved rule;</li><li>the ring: `precision_m` + 1.62 × `accuracy_m`, and 2.62 × `precision_m` on a rough grid</li></ul> |
| `signals.spec.md`, `on-station`, `20913` presence (`:329`), `position` (`:279`) and `20914` (`:486`) | **The departure rule:** a writer MUST NOT publish any of them until the phone is a hidden distance past where it signed on; inside that distance on the way back it MUST NOT publish a position. It MAY publish at once on the operator's own act. Readers change nothing |
| `signals.spec.md`, `20911` Distress (`:530-543`), `routine` (`:242`), and Query and Assist (`:261-275`) | The position they carry is the operator's **held** `SentFix`: never a fresh snap, never raw. **A Distress never waits** for the departure rule or for the on-station (E §1) |
| `watch-state.spec.md:164` | `position {lat, lon, precision_m, accuracy_m?, at?}` |
| **`panel.md`** | Readout vocabulary (E §1): <ul><li>"within ~R m";</li><li>the ring as a readout mark, never a tap target;</li><li>*Signed on · your watch sees you a short way from here*;</li><li>*not placed yet*;</li><li>*the phone's own error not given*;</li><li>*exact* is not a readout word</li></ul> |
| `map.md` header (line 41) | "an operator's position (500 m, once, never sent)" → "asked for once, on a person's press, rounded to 500 m, and never sent" |
| `map.md` §9, *Tracking* | the moved rule; the coarse clock; the trail gate at ≤ 25 m and its dedupe; no *exact* in readouts |
| `visibility.md:130` | "per-op opt-in (never persistent)" → the choice is remembered and shown at every sign-on (07 F10) |
| `what-leaves.md` | <ul><li>`position` in the Signal row (`:47`), with its cadence per precision;</li><li>the region fetch only after a press (`:186`; RC36);</li><li>the OS's own location provider (07 F11);</li><li>K stays on the phone;</li><li>**the start and end of a night:** *"near where you sign on and stand down, nothing about where you are leaves; past that, the first cells you send, with their times, still say roughly how far you walked"* (L1);</li><li>**a team's shared stops are sampled by every member's key** (L6);</li><li>**IP addresses:** relays see the address a phone connects from, including the watch subscription opened on the sign-on page at home (L10)</li></ul> |
| `data-tiers.md` | K is Wipeable; a raw fix is never at rest; the departure rule's start fix is memory only |
| `running-a-night.md:83` | *Exactly* per O2's ruling. "Roughly is to about 500 m" stays true by A1. Adds: the watch sees you a short way from where you sign on, and a Distress goes at once |
| `session.svelte.ts:776` comment | "Coarse by construction" → *what they chose* (02 F10) |
| `declined.md` | <ul><li>a per-sign-on offset (cost line: a 77 m box in 10 nights, 02 R-A; a 56 m median in 30, 07 F2);</li><li>independent noise per report (68 m in an hour, 02 R-B);</li><li>a global drifting offset as the main mechanism (one shared walk reveals every edge);</li><li>**asking the OS for COARSE only** (was O8): Chrome 138 on the floor cannot match it, so the two platforms would say different sizes;</li><li>**holding positions but not the sign-on** (O6 as written): 44, 27 and 18 m against 34, 20 and 16 m;</li><li>**a delayed stand-down:** +14 m on night one, +4 m by thirty; the cost is a watch that learns late, and a lost stand-down</li></ul> |

### 6.2 The wire, and a mixed fleet

**Old readers are made no worse by any change here.**
- `accuracy_m` is additive and sealed (C28). Old readers ignore it and are exactly as wrong as today
  (09 §2c). The daemon passes `Position` through (`daemon/board.ts:17, 38`).
- Keyed edges still report public lattice points.
- A 400 m step under a 500 m label still has old readers draw a 500 m ring. That is true of the
  rounding, though not of the phone's error, which old readers never drew.
- Nested rough grids change only the `precision_m` values. "Within 2,500 m" reads correctly on an old
  board, and an old `fixDue` compares `precision_m` for equality only.
- The coarse clock's worst gap, 270 s, stays under every reader's 300 s stale line (12 X5).
- The departure rule changes when events arrive, not their shape.
- `t=position` is unchanged. Two things go to perspective 8 to cost:
  - removing it, or sending the position under a throwaway outer key, would close the timing leak
    without constant-rate bytes (O2);
  - **signed positions let a hostile recipient prove any of the above to a third party** (07 F13; L10).

**Order.**
1. Readers ship first.
2. Writers ship one night later on navcom.app **and** on the APK.
   - **"Every APK in use" can only mean the owner's devices.** A sideloaded APK cannot be reached
     (E §3.8).
   - The shell bundles `www` (`apps/android/capacitor.config.json`), so web and shell ship together.
3. The APK is rebuilt from the same commit (M16).

**Proof:** 12's compatibility matrix gains the S3 rows (§5 A2). The writers are frozen fixtures of
`273b3cc`, `827a58f` and the candidate.

**The skew live today.** The Redmi runs `827a58f` and navcom.app serves `273b3cc` (DM6). Until the
release line moves (reconciliation Q12), every S3 reader change reaches the phone only by reinstalling.

### 6.3 The reach path

Each row has a reach test from the landing page at stage L.

- **Sign-on:**
  - landing → the terminal → Sign on → *Share where you are* (`sign-on/+page.svelte:200-205`);
  - the coarse label is tested against A1;
  - the departure rule's line is on that screen, before the commit (A28).
- **While out:**
  - Status → Position slot → **Share where I am** (RC23);
  - the same slot is where the door appears after a refusal, and where the hold's line shows.
- **The map:**
  - landing → the terminal → Map (`/terminal/map/`);
  - your own mark comes from `RawFix`, with its ring;
  - **Which way** for somebody not sharing (RC24).
- **Directory and lookup:**
  - landing → **Near me**;
  - Directory → **Nearest first**;
  - Lookup → **Which Sector**.
  - **In the app, *Near me* depends on `locationState()`,** which is plugin work on
    `relay/android-field-native` (E §1).
- **The watch:** the board → a blip → its card shows "within ~R m" and the ring.

### 6.4 Budget lines

| Line | Moves by | Bound and source |
|---|---|---|
| Root, first paint | *Near me* ~150 B; the app check through `window.Capacitor` ~0.2–0.4 kB (04 §6); 0 B of coarsening (plain `snap()` only, through core's new `./position` subpath export, so tree-shaking does not rest on a missing `sideEffects` field) | **≤ 945 B in all**, measured together (D17; 12 §4, the live receipt). CLAUDE.md's "58.5 kB" is stale. Flagged for its owner |
| Terminal | <ul><li>`RawFix` and `SentFix`, `forSend` with its guard;</li><li>the keyed partition and the trigger;</li><li>r95 and the readout gates;</li><li>the clock scheduler and retry;</li><li>the step-down;</li><li>**the departure rule** (about 0.3–0.5 kB, LIKELY)</li></ul>About 1.5–2.5 kB gzipped in all. It deletes `FIX_MOVED_METRES`, the coarse branch of `fixDue`, and the copies of `coarsen` and `111_320` | **≤ 2.5 kB growth** (A21); 166,742 of 225,280 B (12 §4). HMAC is already bundled (`@noble/hashes` through core's `pq.js`, 07 §5) |
| `android-app` chunk | +0.2 kB (`askLocation`, `locationState`) | 04 §6 |
| Java | about 150 lines, on `relay/android-field-native`; **no new manifest permission** | `check-manifest.mjs` `ALLOWED` unchanged |
| Wire | `accuracy_m` about 16 B of plaintext, absorbed by NIP-44 padding | A31 |
| Bytes an hour | per O2 and §3.1; §3.5's tables | A14 |

---

## 7. What would change this, and what must be measured first

**What would change the decision:**
- **S3-K finds no set inside the label that passes.** The rerun predicts this for the home line. It goes
  to O5, and the stopgap with the departure rule stays until the owner rules.
- **The map-matching observer ranks keyed edges no better than the public margin:** ship the stopgap as
  the decision, and decline the key with its cost line.
- **S3-K's multi-direction routes recover the home through the departure rule's disc,** as Dhondt et
  al. did against randomised zones. Widen H, test the keyed H row, or keep the rule as a first-nights
  measure and say so in `what-leaves.md`.
- **Any test shows the departure rule delaying a Distress** (A25, A28): the rule is wrong, and it is
  reverted until fixed.
- **DM12 shows indoor σ above 33 m:** the margin must exceed 3σ, which eats the room for B. Re-run
  S3-K; the label may have to move (02 §5.3).
- **DM12 shows outdoor and indoor 68% accuracy straddling 100 m** often: the base grid's two values make
  a marker. Raise the line to 200 m (ring 824 m) and re-run A10.
- **DM12 shows the speed missing or noisy while still:** drop the speed term, keep the circles, and
  re-ask O2 with the +26–48 m lag.
- **DM10 shows fixes thinning below one a minute when still:** floor a coarse `at` to the minute
  (L10). A5 widens to 60 s.
- **DM11 shows the balanced request keeps GNSS or 1 s Wi-Fi scans,** or DM21 shows less than 20 mAh
  saved in a still hour: drop the step-down.
- **06 measurement H delays a Distress behind holder traffic at 128 kbps:** constant-rate exact (O2 B
  and C) is off the table, and W is re-examined.
- **DM2, DM8 or DM16 show a dialog the door does not stop,** or a Capacitor upgrade changes the chrome
  client: revisit §4.2. P2-T pins it.
- **The keepalives are removed:** re-price O2 and O3 in radio time (§3.5).
- **The owner rules O1, O2, O3, O5, O6 or O7 otherwise:** each ruling has a branch in §8.

**Device measurements**, in order. Nothing prints a coordinate. Logs stay on the phone as offsets from a
local origin and are deleted after (reconciliation §5).

| # | What | Settles | Kind |
|---|---|---|---|
| DM7 | `navigator.permissions` in the app | **Done:** it exists, and reports `prompt` with Android's grant held. §4.2 rests on it | read-only, done |
| DM2 | Cold launch, nothing tapped: count `onGeolocationPermissionsShowPrompt` and `GrantPermissionsActivity` | LC6 on `827a58f`; the before-state for P2-T | read-only |
| DM5 | `power_profile.xml` | replaces AOSP's example mA | read-only |
| **DM12** | 1 Hz accuracy, speed and time for 1 h still indoors, 1 h still outdoors, and 30–60 min walking, including 2 km along a computed cell line **and a step from indoors to outdoors** | S3-K's noise; the margin; the speed term; A12's fixture parameters; the base grid's 100 m line | **state-changing: the owner** |
| DM10 | Callbacks a minute while still | the still beat; the step-down trigger; L10's `at` rule | state-changing: the owner |
| DM11 | `dumpsys location` in Chrome and the app, exact and coarse, screen off | 06 G2–G4; whether the step-down saves anything | state-changing: the owner |
| DM8, DM15 | *Don't allow* two and three times; Back on the dialog | P3, P4, P5; the state table's rows | state-changing: the owner |
| DM16 | A one-time grant, locked 3 min, then the Distress tile; **never press Distress** | RC15 | state-changing: the owner |
| DM17 | Raw fixes in logcat: counts only, then clear | RC16, A20 | state-changing: the owner |
| DM21 | Battery for a still hour, exact, today's build against the step-down | §3.4 | state-changing: the owner |

**A gap no device here covers.** The Redmi is Android 16 with WebView 159 (DM1). The floor's behaviour
is documented, not measured: Android 8, Chrome and WebView 138 as the last version, no one-time grant,
no approximate dialog (research finding 4). Everything §4 says about Android 8 is LIKELY until a floor
phone is attached.

---

## 8. Owner questions S3 raises

These are batched for the Phase 1 sitting (program §6R). Doctrine outranks every option. Numbers are
kept stable.

**Removed, because evidence settles them:**
- **O4** ("exact"). A is decided (§2.4). The rename is copy, settled by persona instrument W3 (E §5).
- **O8** (ask the OS for COARSE only). Chrome 138 on the floor cannot match it, so the browser and the
  app would say different sizes. It is declined, with that cost line, in `declined.md` (E §5).

**Narrowed:**
- **O3** to the quantum alone. W = 120 s is settled by evidence (§3.1).
- **O6** to exact sharers. For coarse sharers the departure rule is decided (§1.5).

**O1. May a permission already granted place somebody without a press?** This is the Phase 1 "location
permission rule" gate.
- **A. Yes, in the browser and the app alike, for drawing only.** Fetches wait for a press (§4.1).
  Recommended. An Alone visitor who once allowed it is not made worse (04 §8).
- **B. Never without a press, anywhere** (07 for the shell). Every visit needs *Near me*. Nothing is
  placed silently, and the door's `locationState()` is used only to word the press.
- **C. The browser yes, the app never.** The two platforms differ in kind, which is the V-class drift S3
  exists to stop.

**O2. The exact cadence.** The owner decided on 2026-11-03: a look every 15 s, a send past 15 m, and a
still beat at 4 min. This is re-asked with the gate reading raw accuracy (§3.2).
- **A. Keep the 15 s look; "moved" becomes the two raw circles plus speed** (§3.2). Recommended.
  - A still exact sharer goes from 173 to 24 sends an hour in a canyon (8.4 from 35 on a bench).
  - A holder with 20 out downloads 21 MB an hour instead of 69–81.
  - Relay subscribers read moving or still at about 0.85 in a canyon (0.90 already in open sky).
  - **A walker's lag grows by 2 m at p95 with the speed term.** Without it (if DM12 drops it) the lag
    grows by 10 to 48 m, and this question comes back.
  - With the step-down, a still person's ring grows to 30–60 m, and a walk shows 35–70 s late unless
    the screen is opened.
- **B. A constant 15 s.** No motion signal (0.70).
  - +1.7 MB an hour per relay for a still sharer.
  - A holder with 20 out takes 104 MB an hour, past a 128 kbps plan, and a Distress shares those
    sockets.
  - 240 long tasks an hour at 6×.
- **C. A constant 30 s.** No motion signal, and half of B's bytes. The picture can be 30 s old. The
  holder at 52 MB an hour is at the plan's edge.

**O3. A coarse quantum** (narrowed). The 120 s clock is decided. The question left is only whether a
coarse sharer should go further.
- **A. No: 120 s.** Recommended.
- **C. A 5–10 min quantum** (research: Android 10 min, Apple about 15).
  - It hides a crossing to 420–840 m of path.
  - It would also blur the departure leak, if presence took the same quantum. Not measured.
  - Coarse blips then pass S2's 300 s by design, so S2 must take a declared cadence (D8; C29).
  - The watch's and peers' coarse picture can be 10 min old.

**O5. Only if S3-K finds nothing inside 500 m that passes its lines.** The rerun predicts that it will
not, for the home: 37 m and 17% after 30 nights, against ≥ 40 m and ≤ face value + 5 points (about
15%) (§1.4).
- **A. Keep the stopgap and the departure rule.** "Within 500 m" stays true. The first night is
  harder to read: the home goes from 34 to 51 m on its walking axis, 10% under 10 m (§1.3).
  **It does not protect:**
  - regular stops reached on foot: 47% of those near the ruler are pinned to 6 m in one night, and 35%
    of corners are under 10 m over 30 nights;
  - the home over many nights: 15 m on a line after 30;
  - a starting stop: 4 m after 30 nights.
- **B. Ship the best keyed set inside the label.** For example c 400, B 100, M 50:
  - home line 37 m, 17%;
  - walk-in stops 5.3% within 25 m;
  - it misses the home line narrowly, and says so in `what-leaves.md`.
- **C. Widen the label to about 700 m** (S6 re-run on the per-axis trigger; room for B up to about 200
  m).
  - Every readout and the sign-on choice say *about 700 m*.
  - S6 passed 07's gate on 07's trigger; it must pass again on the per-axis one.

**O6. The departure rule for exact sharers too?** (rewritten; was "hold the first coarse release").
An exact sharer who signs on at home sends their home, exactly, as the first fix today.
- **A. No.** Exact means the watch sees where you are from the press.
- **B. Yes, the same hold.** Recommended.
  - The first exact fix goes 100–400 m from the start.
  - Nothing exact is sent within that distance on the way back.
  - A Distress, Assist, Query or check-in goes at once with the exact fix.
  - It is weaker than for coarse: the track still points back along a street (Dhondt et al.: 85% at
    200 m with the road network). But it does not hand over the door.

**O7. "In a Distress, send my exact position,"** chosen at sign-on (07 §7; 09).
- **A. No.** A Distress goes at the chosen precision, within 495 m by A1. Recommended.
- **B. Offered at sign-on, visible, off by default, never prompted at the press.**
  - Exact then exists on the wire, to the watch only, for coarse sharers in a Distress.
  - **It is an anchor** (L9). An exact fix beside the held cell at the same instant is a labelled sample
    of the secret edges near that point. At a home or a regular stop, it gives a hostile holder both the
    place, which the operator chose to give, and the edges around it, which the operator did not.

**O9. The devices.**
- **Confirm whether the Redmi's location grant was intended.** It changed between 10:41 and 13:25 with
  nobody tapping on this machine (DM1).
- **Authorise the state-changing runs in §7,** DM12 first. DM12 now also settles the base grid's 100 m
  line.

---

## 9. What D1 adds: failure modes, instruments, skeptics

**New failure modes this decision introduces.** These add to 09 §1's FMEA, and each has a test.

| Failure | Effect | Caught by |
|---|---|---|
| A parameter change breaks the bound | The ring lies to a helper | A1, A1b; the constants sit in core, and the bound is asserted when the module loads |
| A trigger that holds until *every* changed axis is past M | 666 m against a 350 m bound (L4) | A1's diagonal and corner fixtures |
| Held state survives `stop()` | Nights differ: R-A in miniature | A4 (02 R2) |
| A cell recomputed only on change | `at` becomes the crossing second (07 F9) | A5 |
| No randomness source | Predictable edges, public again | A8 |
| K redrawn per session or per reload | A key per session (S5n: 12 m) | **A24** |
| Peers get a fresh snap while the watch gets the held cell | Today's flapping, to peers | **A7, A15** |
| A Distress takes a fresh snap or the raw fix | An extra edge sample at the worst moment | **A25** |
| `accuracy_m` appears and disappears on the base grid | An indoor/outdoor marker (L7) | **A26** |
| The departure rule's hold never ends | The watch never sees somebody out | the 10 min rule; A28 |
| **The departure rule delays a Distress** | Invariant 2 | **A25, A28** |
| The departure rule's start fix written to storage | A raw coordinate at rest | A18 |
| The screen-off path ignores the hold and the disc | The start leaves from the service | device lane, on `relay/android-field-native` |
| `accuracy_m` dropped by a copy | A last-known fix shows no ring in a Distress | **A27** |
| Nightly wipes, a private window, or a team at one stop | More keys, more samples (L6) | Named in `tierSummary` and `what-leaves.md`; S3-K's k-key rows |
| A reader refuses an off-lattice point | Silent drop (RC26's class) | A2: the reader stays unchanged |
| The guard's tolerance trips on a valid fix | Nothing sent | A1, A2 over 10⁶ cases, ±85° and the seam included |
| The guard placed in `sendSignal` | The CLI's and spot reports' points refused | A2's CLI and `spotOfPoint` fixtures |
| A Capacitor upgrade replaces the chrome client | A dialog at launch or over Distress | A19 (P2-T) |
| `permissions.query` read in the app | A false `prompt`, or a false `granted` | §4.2; A16's app case |
| The step-down leaves a gap | `unavailable` flaps on Status | Overlapping watches; a test with a fake geolocation (06 E) |
| Hidden-page timers bunch the random moments | Coincidence rises, which helps F4; ages drift | Re-derived on wake; A14 |
| A failed coarse send waits a window | A 360 s gap, past the stale line | Retry within 30 s; A14 |
| A raw fix in logcat | Outside wipe and burn | A20 |

**The persona instrument W.** All variants are behind a query flag, against the built artifact.
- **W1, the door.**
  - **Variants:** (A) words plus a Settings button after a press; (B) words only.
  - **Task:** *NavCom can't place you; make it able to.*
  - **Panel:** Convert, Ghost, Medic, Skeptic.
  - **Scored on:** reaching Settings in ≤ 2 taps, and the Skeptic not reading it as a nag.
- **W2, what they see.**
  - **Variants:** (A) the shared cell beside your own mark, always, while sharing roughly; (B) on
    Status only.
  - **Task:** *What does your watch see of you now, and how wide?*
  - **Panel:** Protest Medic, Public Face, Convert.
- **W3, the choice's name** (was O4 C).
  - **Variants:** (A) *Exactly*; (B) *Not rounded*.
  - **Task:** *Which choice lets your watch find the doorway you are in?*
  - **Panel:** Convert, Medic, Skeptic.
  - **Scored on:** the right answer, which depends on the phone's accuracy, and no one reading either
    as a promise about the fix.
- **W4, the hold's words** (new, §1.5).
  - **Variants:** (A) *Your watch sees you once you're a short way from here. Distress goes at once.*
    (B) the same with the distance range given.
  - **Task:** *You have just signed on at your door. Can your watch see you? What happens if you press
    Distress now?*
  - **Panel:** Convert, Ghost, Medic, Skeptic.
  - **Scored on:** both answers right, and nobody delaying a Distress.

**The adversary instrument X.**
- **The Locator** runs S3-K's observers, the home observer included, against the prototype's captured
  relay log and payloads.
- **The Absent Party** reviews exact sharing beside regular stops (07 F12), and O6 B.
- **Public Face** checks what a screenshot of the operator's map shows while sharing roughly.

**For the next skeptics.** Attack these first:
1. The lemma in §1.2, and the true-metre conversion in §1.1, at 85° and at the seam.
2. The departure rule against a multi-direction home and the road network.
3. The base grid's 100/500 line as a marker (DM12's premise).
4. Whether every operator-position site in §2.1 is found, against the screen-off path's branch.
5. The 10 min no-fix rule as a new anchor for a patrol that stays inside its disc.
6. Whether "drawing only" in O1 A truly fetches nothing, given what the root's search does on a
   keystroke.

**Corrections to the reconciliation this memo makes:**
- **§0.6 and D16's premise.** The WebView has a Permissions API that disagrees with Android (DM7). The
  door still wins, now because the API exists and is wrong.
- **D1's Distress rule.** The held cell, not 07's fresh keyed cell. Both are inside the label once
  §1.1 holds.
- **D2, made exact.** The bound is √2(c/2 + B + M) ≤ 495 under a per-axis trigger, and 07's trigger
  breaks it. Decoupling the lattice step from the label is the room the secret needs.
- **S3's scope gains the start and end of a night.** These are research S3-e, which the reconciliation
  left as an option. The rerun shows the sign-on's moment and the stand-down are anchors whatever cells
  they carry.
