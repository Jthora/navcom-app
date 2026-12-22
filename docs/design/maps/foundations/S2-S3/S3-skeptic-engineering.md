# S3 decision memo: engineering skeptic

Reviewed: `S3-decision.md` (P2, D1) against the plan's "Every decision memo must carry" (program §1), the
sibling audits, and `maps/fix-lane` at `e5122ec4` (the memo cites `3c3eb618`; the files I traced are
unchanged in the parts quoted). Read-only; no builds, runs or devices. **VERIFIED** = traced to file:line.
**LIKELY** = argued from the code or arithmetic, not observed. The privacy skeptic has the other half;
nothing here rules on whether keyed edges leak less.

## Verdict: **accept with changes**

The structure is sound: the label-as-bound derivation, the RawFix/SentFix split, the writer-only guard and
the order of work all hold up. Three claims, though, are false as written against this code (the guard's
scope, the `111_320` test, the A12 threshold). The `accuracy_m` bucketing also breaks the cadence
numbers. Fix the changes in §6 before this goes to the owner.

---

## 1. Does the memo carry what the plan requires?

| Requirement | Present? | Gap |
|---|---|---|
| Acceptance thresholds | Yes, A1–A23 | A1, A12 and A13 are weak or flaky (§2). Nothing asserts the coarse event size or the 16 B `accuracy_m` claim |
| Tests named, against the built artifact | **Partly.** Names given; most are logic tests | A1–A5, A8, A10, A12 and A13 import core or session **source** under vitest. Only A9 (and A11's Playwright half) read `web/build/`. CLAUDE.md and the plan want the built artifact. A6's "against core's export" is the source export, not the bundled chunk the phone runs. Say which are logic-only and add one built-chunk test: run the bundled `forSend` (as `budget.test.ts` does, `BUILD` at `:720`) on the A1 corner fixtures |
| Spec change | Mostly | `panel.md` is missing. "within ~R m" and the ring are readout vocabulary the plan names (§1: "map.md, panel.md"). The spec for `Distress`/`Assist`/`Query` carrying the *held* `SentFix` (§1.2, §4.4) is also absent. Only `position` is covered |
| Budget lines, with bytes | Yes (§6.4) | The root headroom disagrees with CLAUDE.md: 945 B in the memo, against 60 kB with 58.5 used there. Reconcile at measurement time (LIKELY: one is stale). The terminal's "1–2 kB" estimate equals the A21 ceiling of ≤ 2 kB, so there is no slack |
| Reach path | Yes (§6.3) | The new *Near me* and the *Share where I am* door are listed, but the app reach for *Near me* depends on `locationState()`, which is plugin work. State it as a dependency |
| What would change it | Yes (§7) | Adds nothing about the guard's scope (§3.1) |

## 2. Is each criterion falsifiable, and does each named test exist or can it be written?

None of the named test files exist on `fix-lane` (expected, they are new). Existing neighbours: `fix-due.test.ts`, `outside.test.ts`
(web/src/lib), `budget.test.ts`, `landing-locate.spec.ts`. Findings:

1. **A1 (|sent − raw| ≤ 495 over 10⁶ AR(1) walks) cannot find the corner. VERIFIED by reasoning.** The 495 m worst case needs the raw
   point at c/2 + M past the centre on *both* axes at once, with the hold not yet released. A random walk almost never reaches it, so a scheme with a 700 m bound
   would pass 10⁶ random walks. Add adversarial fixtures: raw pinned at each of the four held-cell corners
   at M_max, at the equator, at ±89.9° and at ±180°. Better, assert the closed-form bound over the constants.
   Also fix the metric. `111_320` m/° gives true lengths of 496.6 m (equator) to 501.6 m (poles) per
   "500 m" of latitude against WGS84. That is about 1.6 m on 495, so 5 m of margin holds, but the test must
   say whether it measures haversine or equirectangular, or A1 is not reproducible.
2. **A12's threshold is flaky. VERIFIED, derived.** "Bench at 12.9 m, 10 min still: ≤ 2 moved sends beyond still beats."
   With a 12.9 m 68% figure, σ per axis is 8.5 m. The distance between two samples is Rayleigh with σ = 12.0
   m. The gate is 25.8 m, which is 2.15σ, so about 10% per look over 40 looks (15 s each, correlated by
   τ = 30 s). 02's own spike gives 21–24 an hour, so about 1.5 extra sends per 10 minutes. A Poisson with mean 1.5 exceeds 2 about 19% of the time. Assert a
   mean over seeds, or a percentile, not a hard cap on one bench.
3. **A12's "walking lag p95 ≤ today's + 5 m" contradicts 06.** 06 §2.3 says the cost lands on walkers and the picture is "about 13 m
   further off on average", which is why 06 made it an owner question. Either the criterion is wrong or 06's
   number is. They cannot both hold. See also §3.4, where bucketing makes this much worse.
4. **A13's "KS p > 0.05" fails 5% of the time on an unseeded run.** It must be seeded and deterministic, or
   it is a gate that flakes. State this.
5. **A4's "≤ 1 cell change in an hour at r68 = 30"** is Gaussian only. The real indoor tail (multipath
   steps of 100 m or more) is DM12's job. Mark the test a witness until DM12 fits the noise.
6. **A6/§1.4's "≤ baseline + 5 points (12% + 5)"** is defined in 07 (face-value baseline) but not in the memo. Say it is 17% absolute.
   Add an absolute floor: observer median error ≥ today's 134 m. 07's lines are relative to face value, and
   face value shrinks with c. A 400 m lattice passes a relative line while giving the observer a finer position than
   today's 500 m label does. LIKELY.
7. **A16 (0 geolocation calls without user activation)** is testable, but §4.2 names `navigator.userActivation.isActive` as the
   runtime guard form. Chrome does not require activation for a geolocation prompt, and transient activation
   expires after about 5 s. A sign-on press followed by `await tell(...)` and key work could exceed that, so a runtime
   `isActive` check would drop legitimate asks. Use the test form for tests. At runtime, gate on "called from the handler", not on `isActive`. LIKELY.
8. **A9's "`111_320` only in `packages/core`" fails today, and fixing it needs more than the position files. VERIFIED.** The string also appears
   in `web/src/lib/grid/layers/streets.ts:112` and `zone-missions.ts:95`, and three more times in tests.
   Core itself has it in `zones/geometry.ts:77` and `zones/lookup.ts:37`. Rewrite the test as "no *position-rounding*
   use outside core", or move a shared constant. As written it is red for unrelated code.
9. **A10 (18 of 18 rows)** refers to 09's table. 09 line 422 says the test currently "fails 15 of 18 rows", so the 18 are defined. Cite the row set
   and make sure the new rough grids (2.5, 5.5 and 10.5 km) change the row count.

## 3. Can it be built as written? Change points and breakage

### 3.1 The writer guard would refuse real senders. VERIFIED, highest risk

§2.1 puts `isSendablePosition` "inside `buildSignal` and `buildPresence`" and refuses any coarse
(`precision_m > 0`) point off its lattice. `buildSignal` (`signal.ts:342`) serves every type, and not every
position it carries is a rounded phone fix:

- **The watchtower CLI.** `packages/watchtower/src/client/index.ts:81,123` takes `--lat`, `--lon` and
  `--precision` (default **1000**) and sends them as given. Every such point is off lattice.
- **Dropped points sent as spot reports.** `team-area.ts:66` copies `p.at`, and `areas/points.ts:80-85`
  rounds to 3–4 decimals with precision ≥ 10 m. That is neither 500 m nor on a lattice. These are places on public record, a
  different category from an operator's position (map decision D3).
- Test fixtures with arbitrary `precision_m` (e2e journey and watch-map specs).

Scope the guard to the senders of the operator's *own* position: `position`, presence, the on-station
position and an operator's Distress/Assist/routine. Do not put it in `buildSignal`. Put it in the one `forSend`-fed builder, or accept a
`SentFix` brand there and nowhere else. The memo's "Distress sends its area instead if the guard trips" then
applies only on that branch. Add the CLI and `spotOfPoint` to A2's compatibility fixtures.

### 3.2 "Every fleet writer's coarse points are already on the 500 m lattice (derived)" is wrong. VERIFIED

`coarsen()` (`position.svelte.ts:73-91`) computes `lonStep` from the rounded latitude *of the grid in use*. A
2,000 m grid's `cellLat` is a multiple of 2,000/111,320, not necessarily a row of the 500 m lattice at
the same latitude, so its longitudes are not multiples of the 500 m grid's `lonStep`. Nothing breaks, because
the reader stays unchanged, but the sentence is false. It is used as the reason mixed fleets are safe. Delete it and rest the argument on "the reader accepts any point". The new odd-n rough grids (2.5, 5.5, 10.5 km) also change `ROUGH_GRIDS` (`:41`) and `gridFor`'s
final branch (`ceil(acc/10000)*10000`), which have tests. List them.

### 3.3 The refactor reaches more sites than "six send paths"

`position.current` is the single object used for display and for sending. Today's consumers in `lib/terminal`:
`session.svelte.ts:268` (`here()`, used at 911, 950, 954, 959 and 986), `:457`, `:537-538`, `:727-728`,
`:772`, `:1041` (`shareFix(given)`), `:1196`, `spot.ts:23`, `api.ts:41-46` (`rounded()`), the held-check-in
payload (`:344,400`), plus `blips.ts:269` and the routes. The memo says "six" in §0 and lists nine in §2.1's
table. Pick one count and enumerate the sites in the plan. The `RawFix` split is the right move, but
`here()` feeds `Query`/`Assist`/`Distress`, so those three need `SentFix`, not just the beats.

### 3.4 `accuracy_m` bucketing is not specified for the moved gate. VERIFIED from §2.2 and §3.2

§2.2 buckets accuracy **up** into {10, 25, 50, 100, …}. §3.2's gate is `d > max(15, a_sent + a_now)`. If `a`
is the bucketed wire value, a 12.9 m fix becomes 25 and the threshold doubles to 50 m. A 30 m canyon fix becomes 50, so the threshold is 100 m. The
modelled 24 and 71 sends an hour were computed on raw accuracy, and a walker would be placed up to 100 m
stale (A12's +5 m fails by an order of magnitude). Say that the gate uses the **raw** accuracy and that only
the wire and the ring use the bucket. This also needs `speed` and raw accuracy to reach `fixDue`, whose signature
(`session.svelte.ts:304`) takes only `lat, lon, precision_m`. `Position` must not carry `speed`, so they come from the `RawFix`.

### 3.5 `accuracy_m` will be dropped by existing copies. VERIFIED

`last-known.ts:101-102` (`clean()`), `team-area.ts:66`, `blips.ts` (copies only `precision_m`) and
`asPressed()` build new `Position` objects from named fields. The last-known fix is what a helper reads in a Distress, and it would lose
`accuracy_m`. A 499 m fix would then show "accuracy not given" with no ring, exactly the case §2.4 sets out
to fix. Add these sites to the reader stage, with a test per site (`accuracy_m` survives to the card).

### 3.6 Hold state does not cover the native wake path or a reload

`api.ts:41-46` `rounded()` snaps with a plain `coarsen(…, 500)`. It ignores `gridFor`, so a 2 km native
fix is labelled 500 m. That already exists as RC25. The hold state is memory only, and the hourly tick
may run in a freshly loaded page, so every tick is a fresh plain snap. For the **stopgap** that means the 100 m
margin does not apply on the wake path, and the 4 m regular-stop line stays open there. For the **keyed target** it is fine, because the partition is deterministic.
State this. It makes "stopgap closes flapping" true for a foreground page only.

### 3.7 The board and the daemon are safe; old clients are safe except where noted

- The board (`board.svelte.ts:1514-1618`) keeps `position` by `position_at`, so a re-sent point with a newer `at` is accepted, and `noteTrail` gates on
  `precision_m === 0` only (`:199`). A widened-accuracy still re-send adds a duplicate trail point at the same location
  every beat. The new ≤ 25 m gate makes it rarer, but a bench in the open sky still gets one dot per beat.
  Dedupe by position in `noteTrail`. VERIFIED.
- The daemon (`packages/watchtower/src/daemon/board.ts:17,38`) passes `Position` through, and `isValidPosition` only
  checks `lat`, `lon` and `precision_m`, so a sealed optional `accuracy_m` is ignored by old readers, as claimed.
  The daemon's pager, escalation and `check.ts` do not read positions.
- Old readers draw `precision_m` as a disc (`Radar.svelte:72`) and as a **ring polygon** (`streets.ts:110-119`: a 32-gon of radius `precision_m`). A 400 m lattice under a 500 label stays
  covered. The memo's "circle, never a square" is also what `streets.ts` already draws. The change is to the radius formula, not the shape.
- Nested rough grids: `precision_m` becomes 2,500 / 5,500 / 10,500. An old reader `fixDue` compares
  `precision_m` for equality only, so that is safe.

### 3.8 The Android shell

- The shell bundles `www` (`apps/android/capacitor.config.json`: `webDir: "www"`), so web and shell
  ship together. "New web on an old shell" does not occur for the APK, which retires the worry about
  a missing `locationState()`. But §6.2's "writers ship one night later on every APK in use" cannot be enforced for sideloaded APKs. The rule can
  only mean the owner's devices. Say so. LIKELY.
- `resume()` runs on module load (`session.svelte.ts:1300`). In the browser, the memo makes it call geolocation only when `query` says `granted`.
  **In the app, `query` says `prompt` while Android holds the grant (DM7)**, so unless `resume()` consults
  `locationState()` an app user is silently dropped from sharing at every reload and OS kill. §4.2 does say the app
  never consults `query`, so this is covered. It must also be a named test (an app-mode fake with `query=prompt`, `locationState=precise`, expecting `watchPosition` called once).
  The memo's A16 runs in `prompt` and `denied` only, and the app/`precise` row is missing.
- The Safari rule (`prompt` treated as unknown, nothing called) means an iOS PWA operator who reloads while signed on stops
  sharing until a press. This is covered by the "Location not allowed now · Share where I am" slot, but it is a regression to sharing
  continuity for a signed-on operator, and it should be listed under what changes for people, not only §4.3.
- `onGeolocationPermissionsShowPrompt` answered `false` with no launch: the page's `watchPosition` then errors with
  code 1 at once, which the code treats as `denied = true` (`position.svelte.ts:200-203`). Status will read
  *denied* for an app user who simply has not been asked. §4.3 gives the states but the page has no way
  to tell code 1 from "not asked" without `locationState()`. State that `denied` is derived from it in the app.

### 3.9 Timers and the coarse clock

- `startFixBeat` is a `setInterval` (`session.svelte.ts:414`). A random-moment-per-window clock needs a
  `setTimeout` chain. Hidden pages are throttled (Chrome intensive throttling to once a minute after 5 minutes hidden; WebView
  similar), so the 60 s option (O3 A) bunches. §9's mitigation "re-derive on wake (C7)" has no test. Add one (fake clock plus visibility).
- Gaps are uniform draws per window, so consecutive sends can be 2W apart: **240 s at W = 120**. A failed send sets `fixSent = null` and waits a whole window
  (`:458-461`), so a single miss gives up to 360 s, past the 300 s stale line (12 X5). "Never reaches
  300 s by design" holds only with no failed sends. Retry within the window, or choose gaps from a stratified draw, not independent windows.
- §3.1 says "+85 KB an hour per relay against today", but the table has 117 → 233 KB (+116) for a still sharer
  and 150 → 233 (+83) for a walker. Say which.

## 4. Bytes, battery and CPU against 06's model

**Consistent** (I recomputed): 7,773 B × counts gives every row of §3.5's table (233 KB, 466 KB, 93 KB, 47 KB, 1.34 MB, 187 KB, 552 KB, 1.83 MB, 1.87 MB, 0.93 MB). The holder
downloads of 13, 21, 26, 52 and 104 MB an hour are right for 20 × 5,413 B × 4 relays. The 128 kbps line (57.6 MB an hour) is right. GNSS 50 mAh against 06's 48 mAh saved, CPU
13.5, 1.9 and 18.7 s at 78 ms, all agree with 06.

**Inconsistent or unsupported:**
- The "exact as built = 69 MB/h" row: with 173/h still and 201/h walking, 20 × 5,413 × 4 × 187 = 81 MB, not 69. 06 reaches 69 by its own mix, but
  the memo's table puts it beside its other rows without saying the mix. Give the mix.
- The walking lag: see §2 item 3, and §3.4 above.
- "`accuracy_m` ≈ 16 B absorbed by NIP-44 padding, usually 0 B" is LIKELY and has no test. 06 has `sizes.json`. Assert the
  position event sizes are unchanged (876/1,059/1,242 classical; 3,053/5,413/7,773 hybrid) with `accuracy_m` present, or state the delta.
- The step-down saving (≈ 48 mAh) is LIKELY (AOSP example), gated on DM5/DM21. The memo says so. Fine. But it **ships in this stage as part of the plan's step 5 or later**,
  so nothing in §0's stage 1–4 depends on it. Good.

## 5. Which owner questions are genuinely the owner's?

| Q | Verdict |
|---|---|
| O1 silent placement from a held grant | **Owner's** (permission doctrine; the Phase 1 gate). Evidence can inform but not settle |
| O2 exact cadence | **Owner's**: they set 15 s / 15 m / 4 min on 2026-11-03. But **half is evidence**: whether `coords.speed` works (DM12) and the lag (A12) decide whether A is workable. Re-ask after §3.4 and the lag number are fixed. The memo should hold its recommendation until then |
| O3 coarse cadence | **Mostly evidence.** With a random moment per window, the crossing minute is hidden at any W, so W trades bytes against lateness only. Settle by the 300 s stale line and bytes (W = 120 passes both; fix §3.9's miss case). The owner's part is only the 5–10 min quantum (C) |
| O4 the word "exact" | A (drop it from readouts) is already decided in §2.4. The rename (C) is copy and can be settled by persona instrument W, not the owner |
| O5 widen the label | **Owner's**, and conditional on S3-K. Correct as framed |
| O6 hold first release | **Owner's** (a promise about what the watch sees at the start) |
| O7 exact in a Distress | **Owner's**, and doctrine-adjacent (invariants 2 and 1). Default A is right |
| O8 ask the OS for COARSE | **Settleable by evidence.** The memo itself says Chrome 138 on the floor cannot match it, so the two platforms would disagree. Decline it with a cost line in `declined.md` and drop the question |
| O9 devices | **Owner's** (state-changing, and the grant change needs explaining) |

## 6. Required changes (before the owner sitting)

1. **Scope the guard** (§3.1): not in `buildSignal`; apply only to `SentFix`-fed operator-position builders; add the CLI and `spotOfPoint` fixtures to A2.
2. **State that the moved gate uses raw accuracy and speed** (§3.4), and where they live (the `RawFix`). Re-derive A12's numbers on that basis.
3. **Replace A12's hard cap** with a seeded mean or percentile, and reconcile its +5 m lag with 06's 13 m.
4. **Make A1 adversarial** (corner fixtures, named metric) and add one test of the *bundled* `forSend` from `web/build/`.
5. **Fix A9** (`111_320` appears in `streets.ts`, `zone-missions.ts` and core's zones).
6. **Delete the false "already on the 500 m lattice" derivation** (§3.2).
7. **Carry `accuracy_m` through the existing copies** (`last-known.ts`, `team-area.ts`, `blips.ts`, `asPressed`) with a test each (§3.5).
8. **Cover the app's `precise` + `query=prompt` case in A16** and say how `denied` is derived in the app (§3.8).
9. **Handle the missed-send gap** in the coarse clock (§3.9), and give the hidden-page bunching a test.
10. **Add `panel.md` and the Distress/Assist/Query spec rows** to §6.1.
11. **Drop O8; downgrade O3 and O4 to evidence-settled** (§5). Re-ask O2 after items 2–3.
12. **Dedupe `noteTrail`** for still re-sends (§3.7), and assert event sizes unchanged with `accuracy_m` (§4).

## 7. What I could not check

- Whether the root's 945 B headroom or CLAUDE.md's 1.5 kB is current (needs a build).
- Whether `@navcom/core`'s root export tree-shakes `snap()` alone for the root. `package.json` has no `sideEffects` field and no `./position`
  subpath. The root already imports `isSeeded` from core (`figures.ts:11`), so it probably works, and A9's built-chunk check would catch a miss. Add a subpath export to make it certain. LIKELY.
- Any device behaviour (DM2, DM11, DM12, DM21), Android 8 behaviour, and the keyed partition's privacy (the other skeptic's).
