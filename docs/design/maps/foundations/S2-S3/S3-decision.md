# S3 decision memo: position — coarsening, accuracy, cadence and the location ask

**Stage P2 of foundation S3, tier D1** ([program](../../../map-program-2026-12-22.md) §1, §4A). Written
2026-12-22 by the S3 planner.

**What it rests on:**
- the [reconciliation](reconciliation.md): consensus C12–C32, dissents D1–D4, D10, D15–D19, defects
  RC15–RC36, owner questions Q1–Q6 and Q13, and §6's S3 outline;
- the audits [02](02-gis.md) (with `02-gis-spikes/`), [07](07-privacy.md) (with `07-privacy-spikes/`),
  [04](04-android.md) and [06](06-performance.md), plus [03](03-interaction.md) §2.5–2.6,
  [09](09-safety.md) §2c and §5, [11](11-verification.md) A7 and [12](12-release.md) §1 and §4;
- the research sheet [S3-position.md](../../research/S3-position.md);
- the device rows in the [decision log](../../decision-log.md) (DM1, DM3, DM4, DM6, DM7);
- code on `maps/fix-lane` at `3c3eb618`, read only.

**How claims are cited.** `07 F1` means audit 07, finding F1. File:line refers to `maps/fix-lane` unless
another ref is named. Arithmetic done here is marked **derived**. Anything that rests on a device
behaviour nobody has measured is marked **LIKELY**.

**Not done:** nothing was built, run, committed or edited apart from this file.

---

## 0. The decisions on one page

| # | Question | Decision | Gated on |
|---|---|---|---|
| 1 | **Coarsening scheme** (D1, LF13) | **Target:** secret per-device keyed cell edges with a randomised hidden trigger (07's structure). Parameters are bounded by the label, so "within 500 m" stays a hard promise. **Stopgap, shipping first:** today's public 500 m grid with a fixed 100 m held-cell margin (02 §2.3). **Declined:** a per-sign-on offset, per-report noise, and a global drifting offset as the main mechanism | Spike S3-K sets B, M, the lattice step and the key's lifetime. If no set within the label passes 07's gate, the owner chooses (O5) |
| 2 | **Raw against sent** (LF6, C12) | The raw fix stays in memory as a `RawFix`, which cannot be serialised. Only core's `forSend` makes a `SentFix`, and every payload builder takes only that. The writer refuses an off-lattice coarse point; readers stay as they are | — |
| 2a | **Accuracy** (D10, C14) | Optional, sealed `accuracy_m`: the 68% figure, bucketed up. It goes on every exact fix, and on a gridded fix only above 0.1 × the label | Readers ship one night before writers (12 §1.1) |
| 2b | **The ring** (D2, D15, C24) | **One ring per drawn position.** It is a circle of radius r95 = `precision_m` + 1.62 × `accuracy_m`, worded "within ~R m" | — |
| 2c | **"Exact"** (claim 11) | The word leaves every readout. The sign-on choice keeps *Exactly*, meaning "not rounded" | O4, for renaming the choice |
| 3 | **Cadence** (D3, D4, LF14) | **Coarse:** sent on a clock, at a random moment in each window, never on motion. **Exact:** "moved" means the two accuracy circles no longer overlap, plus 02's speed term where a speed exists. A still re-send repeats the sent point with honest accuracy. The position and presence beats are taken out of phase. GNSS steps down to balanced after two minutes still | Coarse period: O3. Exact rule: O2. Speed term: DM12. Tier switch: DM11 and DM21 |
| 4 | **The ask** (LC6, C19, D16) | Only a person's press may raise a dialog, in the browser and the app alike. A held grant may place somebody silently, but **a position may decide a fetch only after a press that says so**. In the app, 04's door: the WebView never raises a dialog, and `locationState()` is the source of truth. After a refusal, a reachable Settings door is shown, never used to persuade | Silent placement: O1 (the Phase 1 permission gate) |

**What ships first, in order** (stage L each time; nothing here waits on research):
1. **Stopgap, together, because each one alone makes something worse:**
   - raw-local display (LF6);
   - `RawFix` and `SentFix`, and `forSend` as the one coarsening function for all six send paths (07 F8),
     the Android wake path (RC25) and spot reports;
   - the public-grid 100 m margin;
   - wrap and clamp (RC26);
   - the 300 s worst-accuracy grid level (02 §2.4);
   - rough grids nested by index (07 F6);
   - `at` is always the latest fix's time (07 F9);
   - the held check-in stored as a `SentFix` (RC32);
   - the two beats out of phase (RC34);
   - `loggingBehavior: "none"` (RC16).
2. **The ask:**
   - the browser gate on every ambient caller, not only the landing page;
   - the app's door (Java and plugin), the Settings door, and the acts table;
   - no position-derived fetch before a press (RC36).
3. **Readers:** `accuracy_m`, r95, "within ~R m", decimals and zoom that follow r95, and the trail gate
   (≤ 25 m).
4. **One night later:** writers send `accuracy_m`.
5. **After the Phase 1 owner sitting:** the coarse clock (O3) and the exact rule (O2).
6. **After spike S3-K and DM12:** keyed edges replace the public-grid margin.

---

## 1. Coarsening: the scheme

### 1.1 The label is a hard bound, and it decides the parameter space

"Within 500 m" (`fix.ts:25-27`), "Roughly — about 500m" (`sign-on/+page.svelte:203`) and "to about
500 m" (`running-a-night.md:83`) are promises to a helper who may be looking for somebody in a
Distress. **This memo keeps them true as a worst case, not a percentile.**

**What the promise covers.** The promise is that the sent point is within `precision_m` of the fix the
phone gave. The phone's own error is a separate term. It is drawn when `accuracy_m` is present, and the
spec states what it leaves out when it is not (§2.3).

**The bound, derived.** The scheme reports a public lattice point. A lattice step c, keyed edges that
move by up to B, and a hidden trigger of up to M_max together allow a per-axis error of
c/2 + B + M_max. The 2-D worst case is √2 times that. Keeping it at or under 495 m (5 m of margin
under the label) requires:

| Lattice step c | Room for B + M_max |
|---|---|
| 500 m (today) | ≤ 100 m |
| 450 m | ≤ 125 m |
| 400 m | ≤ 150 m |

**What this rules in and out:**
- **02's stopgap fits:** c = 500, B = 0, M = 100 gives √2 × 350 = 495 m.
- **07's S6 does not:** B = 100 with M up to 150 gives about 707 m. That is reconciliation D2 and Q1 B.
- **No runtime "leash" in place of the bound.** A leash would release a held cell on reaching 495 m.
  But the circle it releases on is centred on a public lattice point, so a walker who reaches it is
  placed on a public curve: LF13 again, in a new shape. The bound must hold **by construction**.
  `forSend` keeps an assertion that the property test proves unreachable. It counts a breach and never
  logs a coordinate.

**Decoupling the label from the step.** `precision_m` is the promise, not the cell size. A lattice step
under 500 m with a 500 m label is honest, and gives room for the secret. Old readers draw a 500 m
ring, which is true.

### 1.2 Target: keyed per-device edges, randomised trigger, held until a wipe

This is 07 §3 parts 2–3 as structure. Its parameters come from spike S3-K, within §1.1.

**The partition.**
- Each edge segment between two adjacent cells moves by HMAC-SHA256(K, `"navcom-cell-edge-v1"`,
  axis, i, j), mapped uniformly into [−B, +B].
- Cells are resolved exactly as `07-privacy-spikes/sim.mjs:34-58` resolves them (`cellOf`): the row
  first, then the column. On the sphere the column index is taken in the resolved row's own longitude
  step.
- Indices use the **wrapped** longitude index, so no meridian becomes a public edge (07 §4 X).
- The reported point is the **public** lattice point, so nothing on the wire changes shape and the core
  guard holds (§2.1).

**The key, K.**
- 32 bytes from `crypto.getRandomValues`, held in the **Wipeable** tier (D18). Panic wipe and burn
  destroy it. It is never in a payload, a log or a backup kit (`backup.ts` carries Accruing only).
- **No scheduled rotation.** Redrawing dithers the quantiser across nights, which is why a per-session
  key is the worst scheme measured (07 F2: 56 m; S5n 12 m).
- A weekly rotation is a spike row, adopted only if it beats no rotation on both observers (§1.4).
- **If `crypto.getRandomValues` is missing,** coarse sharing refuses and says so. It never falls back
  to `Math.random` (07 E).

**The hidden trigger, M.**
- A cell switches only once the raw fix is M past the shared keyed edge.
- M is drawn uniformly from [M_lo, M_hi] at each switch, from the same source, and never stored.
- It resets to a fresh keyed snap on stop, stand-down, wipe, a precision change and a grid-level change.
  It also resets on a reload, which keyed edges bound to ±B (07 X).

**What every path sends.**
- **One released cell per moment** for the watch (`position`), peers (presence), spot reports, check-ins
  and sign-on. Two recipients never get two samples of the same instant.
- **A `Distress` takes the held cell, not a fresh snap.** This differs from 07 §3.3.
  - Under §1.1 both are within the label.
  - The held cell matches what the watch's map already shows.
  - It gives no extra edge sample at the worst moment.
- **The rough grids** (worst 68% accuracy over 300 s above the label) are cells of n × c, with n odd,
  over the keyed base indices (07 §3.5). They inherit the keying and the trigger.
  - At c = 500 they are 2.5, 5.5 and 10.5 km.
  - Each `precision_m` = n·c satisfies the bound with room to spare (derived: √2(1,250 + 100) =
    1,909 ≤ 2,500).
- **The root's one-shot** (`position-once.ts`) is display only and never sent. It imports core's plain
  `snap()`, never `forSend`, so the HMAC stays out of the root's 945 B (D17).

**Why this, and not the other two seats' positions:**
- **Against 02's public grid:**
  - Its first fix each night is a fresh public snap. Over 30 nights a regular stop comes back to a
    **4 m** line (07 dwell, S1), and regular stops are where the people served are (07 F12;
    invariant 1).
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
- **An operator who panic-wipes every night** gets a new key each night. That is S5n's 12 m line over
  30 nights against today's 1 m: better than today, short of the target.
  - So `tierSummary()` names the key in words: *your hidden cell edges; wiping moves them*.
  - A browser in private mode behaves the same way.
- **The browser and the app on one phone hold two keys.** That is two samples of a regular stop, which
  is negligible (07 R).
- **A seized phone gives up its own K** together with whatever a hostile recipient logged. That is
  `declined.md`'s "unlocked phone" case, consistently (07 §7).

### 1.3 Stopgap: the public grid with a fixed 100 m margin

This is 02 §2.3 exactly: c = 500, a 100 m box margin, and a first fix that is a plain snap. The held
cell lives in memory only.

**What it buys, measured:**
- a still phone's line within one night goes from **2 m to 110 m** (07 dwell, S1);
- flips at an edge go from 10–22 an hour to **0** outdoors and 0.1 indoors (02 spike 1).

**What it does not fix:** the 30-night regular-stop line, **4 m**, or 30% of stops on a <10 m line.
The keyed target closes it.

**Why it is safe to ship first:**
- No secret, no tier and no wire change.
- The label stays true: 495 m.
- It must ship **with raw-local display**. Otherwise your own error grows from 354 m to 495 m (02 R1).

### 1.4 Spike S3-K: what sets the secret's parameters

**Where.** `foundations/S2-S3/S3-spike/`, built on 07's harness (`sim.mjs`, `dwell.mjs`, `cadence.mjs`).

**The rule that turns the spike into a test.** The candidate partition is written once as a module.
The spike imports it, and the same file is then lifted verbatim into `packages/core`. The deploy-gate
test (§5) re-runs the spike's seeds against **core's export** and must reproduce its numbers. This is
07 §6.1: "against the exported `forSend`, not a copy".

| Axis | Values |
|---|---|
| Lattice step c | 500, 450, 400 m, each with B + M_max at its §1.1 ceiling |
| B | 0, 25, 50, 75, 100 m, where it fits |
| M | uniform [M_hi/2, M_hi], and fixed at M_hi |
| Key lifetime | until a wipe; nightly (the operator who wipes every night); weekly rotation |
| Send window | 60 s (peers), 120 s (watch); 300 and 600 s only as O3 rows |
| Streets | aligned with the lattice (worst case, 07's); Manhattan's 29° rotation; an irregular plan |
| Noise | 07's σ 15 m, τ 30 s; then DM12's fitted σ, τ and speed noise (parameters only, never a trace) |
| Observers | <ul><li>07's particle filter;</li><li>**a map-matching observer** (07 §8: the generic one flatters every scheme);</li><li>Dhondt-style voting over 30 nights;</li><li>**a walking peer** who knows the true track on shared hours, scored on edges learned per shared hour and on the error that leaves at the operator's regular stops</li></ul> |

**The pass lines** (07 §6.1, plus the label and flapping):
- walked hour: observer median ≥ 0.85× face value, and ≥ 0.75× with the start known;
- standing still within 30 m of an edge: the line to a median of **≥ 40 m** within the hour;
- 30 nights at a stop: the share on a <10 m line **≤ baseline + 5 points** (12% + 5);
- **0** cases over 10⁶ with |sent − raw| > 495 m;
- **≤ 1** cell change an hour for a still phone at an edge (09 S3-hysteresis; 11 A7).

**The decision rule.**
- Among sets that pass every line on both observers and all three street plans, take the one with the
  largest 30-night regular-stop error. Break ties on the walked-hour observer error.
- Rotation is adopted only if it does at least as well on regular stops **and** on the walking peer.
- **If nothing passes inside the label,** it goes to the owner (O5) with two rows: the best set inside
  the label, and the best set outside it (S6).

**What it predicts** (LIKELY, from extrapolating 07's B = 100 and 125 rows):
- c = 400 with B ≈ 75 and M ∈ [50, 75] is the likeliest passer.
- At c = 500 the room left for B after a flap-proof M (≥ 50 m, 02 §2.3) is under 50 m. That is
  probably too little for the 30-night line.

**Cost.** One pass of reduced runs (8 walks, 500 particles), then the full 40 × 2,000 on the top five:
about 1–2 hours of this machine, serial. No device time and no owner gate.

---

## 2. Raw, sent, accuracy and the ring

### 2.1 Three layers, and a type at each boundary

This follows C12, 02 §2.1, 07 §3.1 and 04 §4.3.

| Layer | Held where | Type | Read by |
|---|---|---|---|
| **raw** | memory only, in `position.svelte.ts` | `RawFix` | your own mark and its ring, Distance, Way, the area panel, the radar's centre (LF6, RC24) |
| **sent** | the wire, and the held check-in sealed in Wipeable | `SentFix` | every payload builder: `presencePayload`, `sendFix`, `Distress`, `routine` and the held check-in, `onStationPayload`, spot, `internal/api.ts` and the native tick (07 F8) |
| **drawn** | each screen | `Position` as received | others' blips, `nearestTo`, peers' distances. **Anything computed for someone else's screen uses `sent`** (research B1, A9) |

**What `RawFix` is.**
- A class whose coordinates live in `#private` fields, read through methods.
- `toJSON()` throws, so `JSON.stringify` and every localStorage write fail loudly.
- `structuredClone` of it yields no coordinates, because private fields are not cloned. That covers
  IndexedDB and `postMessage`.
- The native tick is parsed into a `RawFix` the moment it crosses the bridge.

**What `SentFix` is.**
- A nominal brand that only core's `forSend(raw, choice, state)` can produce.
- The payload builders' parameter types accept `SentFix` alone. A file of `// @ts-expect-error` cases
  makes passing a `RawFix` a compile failure in `npm run check`, which is in the deploy gate.

**The lattice guard: writer-side only.**
- A new core `isSendablePosition` refuses a coarse point that is off its lattice, to 1e-9°. It runs at
  sealing, inside `buildSignal` and `buildPresence`.
- 07's example `{40.7302, −73.9921, 500}` is refused.
- If it ever trips, nothing is sent and the phone says *couldn't round your position; nothing was
  sent*. **A Distress sends its area instead, and says so** (invariant 2; 07 E).
- **The reader's `isValidPosition` (`validate.ts:76-89`) is unchanged.**
  - A reader that refused off-lattice points would drop a peer's fix silently: RC26's class of
    failure.
  - Every fleet writer's coarse points are already on the 500 m lattice (2, 5 and 10 km are whole
    multiples computed from the same row latitude; derived), so mixed fleets are unaffected.

**One function and one source.** `snap()` and `forSend()` live in `packages/core`. A test fails if
`111_320` appears anywhere else (02 R3).

### 2.2 `accuracy_m` on the wire

02 §2.5 is chosen over 08 and 03 (D10).

**The field.**
- Optional, sealed and additive, on `Position`.
- The 68% figure as the platform gives it (W3C §6.6; Android `getAccuracy()`), **rounded up** to one of
  {10, 25, 50, 100, 250, 500, 1,000, 2,000, 5,000, 10,000} m.

**When it is sent.**
- On every exact fix whose accuracy is finite and above 0.
- On a gridded fix only when it is over 0.1 × the label (50 m at 500 m). This keeps a coarse sharer's
  watch from telling indoors from out.
- **A missing, zero or non-finite accuracy means unknown,** never 0 (02 E1; 04 A7).

**`precision_m` keeps its meaning.**
- 0 for exact, the label for gridded.
- Reusing it for exact's accuracy band (03 §2.6) would break `fixDue` and every old reader at once
  (08 §2.1).

### 2.3 The one ring

**One ring per drawn position.** It is a circle, never a square: with hysteresis the raw point can lie
outside the cell square, and an exact fix's accuracy is already round (02 §2.6).

**Its radius:**
- **r95 = `precision_m` + 1.62 × `accuracy_m`.** The factor is 2.448/1.510 for a circular Gaussian
  (02 §2.6; research finding 8).
- **A gridded fix with no `accuracy_m`** draws r = `precision_m`. The spec says so: the phone's own
  error left out is at most 1.62 × 50 = 81 m on the 500 m label (02 §2.5).
- **A legacy exact fix with no `accuracy_m`** draws no ring and reads *accuracy not given*.
- **Your own mark** draws r95 = 1.62 × your raw accuracy around the raw point.

**What it looks like:** at least 1.5 px, at least 3:1, a neutral colour, no fill, and never a tap target
(C24, RC41).

**What is not this ring:**
- **"Could have walked ~X since"** (02 §2.9) is S2's to decide. If adopted, it is drawn dashed as an age
  state, never merged into r95.
- **"What the watch sees",** the shared cell shown on your own screen (03 §2.6), is a second mark with its
  own ring, not a second ring on yours. Whether it shows always or on request is W2 (§9).

**What follows from r95:**
- **Words:** "within ~R m", with R = r95 rounded to the step of §2.7's table (D15).
- **Decimals:** six only when r95 ≤ 10 m; otherwise as `areas/points.ts:80-85` already does.
- **The hand-off zoom** (`fix.ts:41-45`): 17 under 50 m, 15 under 500 m, then 13 and 11.
- **The watch's trail** admits a fix only with `accuracy_m` ≤ 25. A legacy fix keeps today's behaviour
  (C18).
- **Distance and arrow** honour the combined uncertainty u. A compass point shows only at ≥ 2.61 u. The
  border readout says *which side is not certain* within u (02 §2.7; C31; LF6 raised to Tier 2).

### 2.4 "Exact"

**Decided:** the word leaves every readout.
- It is printed at `fix.ts:27`, `InternalMission.svelte:344,466`, `internal/raise.ts:29` and the map's
  Heard sub-line.
- Today a 499 m fix reads *exact*, with six decimals, no ring and a street-level pin: 649–809 m at 95%,
  severity 4 in a Distress (09 D8, raised to Tier 1).
- panel.md does not treat *exact* as vocabulary, so this is copy (02 §6).

**Kept:** the sign-on choice *Exactly*, which describes the rounding, not the fix.

**The owner's question** (O4) is whether to rename that choice too.

---

## 3. Cadence

### 3.1 Coarse: on a clock, never on motion

**The decision.**
- A coarse `position` goes to the watch **once in every window W, at a moment drawn uniformly inside
  the window** from `crypto.getRandomValues`, whether or not anything moved.
- It carries the current held cell, with `at` as the latest fix's time.
- A cell change no longer triggers a send. `FIX_STILL_SECONDS` and the cell-change branch of `fixDue`
  are deleted for coarse.

**Why.**
- Today any relay subscriber reads the minute of every cell change, because `t=position` is cleartext
  and the kind is ephemeral (07 F3; RC33).
- A constant cadence leaves the observer at the base rate, 0.70 (07 `cadence-200`).

**W** is the owner's (O3). This memo recommends **120 s**:
- **+85 KB an hour per relay** against today;
- a cell change reaches the watch at most 2 min late, which is up to 168 m of walking, inside the cell;
- it stays under S2's 240 s still-cadence, so S2's 300 s hollow is never reached by design (D8; X5).

### 3.2 Exact: "moved" is the two circles, plus speed where there is one

**The rule** (D4: 06 §2.3 as the base, 02 §2.8's speed term as the addition). An exact fix is due
when:

  d(sent, now) > max(15 m, a_sent + a_now)
  **or** (d ≥ 15 m **and** `coords.speed` is finite and ≥ 1.0 m/s)
  **or** the 240 s still beat is due.

**What stays:**
- the owner's 15 s look (`FIX_MOVING_SECONDS`, `session.svelte.ts:287`);
- the 15 m floor, whose own comment ("past what GPS wanders on its own") the first term makes true.

**Rejected:**
- the audit's max(15, a), which is inert at urban accuracy and leaves 73 sends an hour in a canyon
  (06 §2.3; 02 F6);
- smoothing before the gate (06 §2.3; C18).

**The speed term** stays only if DM12 shows `coords.speed` arrives on the Redmi in Chrome and in the app
**and** is quiet while still. Otherwise the circles alone (02 spike 3, "2a alone" row).

**A still re-send.**
- The still beat asks for a fresh fix (fix lane `0a3eb77a`).
- If that fix is inside the gate, the beat re-sends **the point already sent**, with:
  - `at` = the fresh fix's time;
  - `accuracy_m` widened so its ring still covers the fresh fix: a′ = (|F − P| + 1.62·a_now)/1.62,
    bucketed up (derived).
- This keeps C18's "no path nobody walked" without understating the ring. A fix is never re-dated
  (invariant 7).

**Whether this rule decides exact sends at all is O2.** Fixing LF14 alone raises a relay subscriber's
moving-or-still accuracy in a canyon from 0.71 to 0.85 (07 F3). Open sky is already 0.90 as built. So
the gate removes noise that hid the leak; it does not create a new leak.

### 3.3 Two beats, out of phase

The position beat and each presence wrap are each sent at their own uniformly random moment inside
their window. This closes RC34 and F4, and spreads RC14's burst (C26). It costs no bytes. It costs a
second radio wake per beat, which the 29 s keepalives already mask while they exist (06 R1, R3;
LIKELY).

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

**Bytes, per sender, per relay, per hour.** 3 holders, hybrid ML-KEM-768. Event sizes are 7,773 B (12
§4, 06 B3) before transport overhead. Multiply by the watch's relays, up to four for a phone-started
watch (06 B4). Counts are from 07 `cadence-200`, 06 §2.3 (30 m canyon) and 02 spike 3. Bytes are
derived.

| Mode and rule | Still | Walking | Note |
|---|---|---|---|
| Coarse, today (cell change or 240 s) | 15/h · 117 KB; at an edge up to 37.5/h · 291 KB | 19.3/h · 150 KB | the crossing minute is public |
| Coarse, stopgap (margin only) | 15/h · 117 KB | ≈19/h | same cadence, flaps gone |
| **Coarse, clock W = 120 s** (recommended) | 30/h · **233 KB** | 30/h · 233 KB | no motion signal |
| Coarse, clock W = 60 s | 60/h · 466 KB | 60/h · 466 KB | keeps "its minute" exactly |
| Coarse, 300 / 600 s quantum | 12/h · 93 KB / 6/h · 47 KB | same | S2 must take a declared cadence |
| Exact, today (15 m), canyon | 173/h · 1.34 MB | 201/h · 1.56 MB | 07: 0.71 moving/still |
| **Exact, circles (+ speed)**, canyon | **24/h · 187 KB** | 71/h · 552 KB | about 0.85, LIKELY: 07 measured that for a similar accuracy gate, not this one; open-sky walking stays 236/h · 1.83 MB |
| Exact, constant 15 s | 240/h · 1.87 MB | 240/h · 1.87 MB | 0.70, the base rate |
| Exact, constant 30 s | 120/h · 0.93 MB | 120/h · 0.93 MB | 0.70 |

**A holder's download** is the floor case: 20 people out, 2 holders (5,413 B), 4 relays, derived.

| Cadence | Download | Fits a throttled 128 kbps plan (57.6 MB an hour)? |
|---|---|---|
| Exact as built (06) | 69 MB/h | **no** |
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
  - the keyed partition adds up to six HMACs per fix: microseconds (07 §5, LIKELY on the Redmi).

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
  - P1, the four unasked paths, including `resume()` on module load (`session.svelte.ts:1300`) and the
    Distress route's import (`distress/+page.svelte:22`);
  - P2 and RC15, a dialog over Distress;
  - P5, Back read as granted;
  - P9, the camera and location listeners colliding.
- **Two plugin methods:**
  - `askLocation()`, called only from a press;
  - `locationState()` → `precise | approximate | ask | blocked | off`, built from native
    `checkPermissions()`, the asked-before flag and `shouldShowRequestPermissionRationale`.
  - Requests through the plugin keep `PluginPermStates` honest, which closes P6.
- **The page detects the app** through the `native/bridge.ts` pattern. In the app,
  `permissions.query` is never consulted to decide anything.

**In the browser:**
- Ambient callers (the landing page, `resume()`, the map's `resume()`) call geolocation only when
  `permissions.query` returns `granted`.
- A press calls it from the handler: `navigator.userActivation.isActive` is the testable form (04 §4.1).
- **Safari:** `prompt` is treated as unknown, and nothing is called (research S3-g).

### 4.3 States, words, and the way to Settings

The state model, one table for both platforms. Each state speaks for itself and never borrows another's
words (04 E; C19).

| State | Browser knows it by | App knows it by | An ambient caller | A press | Words (Position slot, and the act's result slot) |
|---|---|---|---|---|---|
| not asked | `prompt` | `ask` | draws nothing | asks once, under the pre-ask line *Your phone asks for its location next* | — |
| refused once | code 1 after an ask | `ask` with rationale | nothing | asks again: the second and last ask Android gives | *No location given, so the order is unchanged* |
| blocked | code 1 with no prompt (LIKELY) | `blocked` | nothing | does not ask. Shows the door | *Location is blocked for NavCom* + door |
| off | silence only (04 A8) | `off` | nothing | shows the door | *Location is off on this phone* + door |
| approximate | accuracy > 1 km (inferred) | `approximate` | draws, labelled honestly | uses it | *Approximate: within ~R km* |
| held | `granted` | `precise` | draws; fetches nothing | uses it | — |
| no fix | codes 2 and 3 | `no-fix` | — | — | *No fix yet* (`position.svelte.ts:114-123`) |

**The door after a refusal.** This closes P7, a mechanism nobody can reach.
- **In the app:** a button to `openAppSettings` (`NavcomSharingPlugin.java:201-215`, which has no caller
  today).
- **In the browser:** one sentence naming where Chrome keeps a site's permissions (the icon beside the
  address, then Permissions, then Location). A page cannot open it.
- **The line it walks.** Android says "don't link to system settings to convince the user"
  (research A13); P7 says a person with no path is stranded. The door therefore:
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

**`resume()` with no grant.** When `resume()` finds sharing chosen but no grant (a one-time grant
lapsed, or a revocation), it does not call geolocation. The Position slot reads *Location not allowed
now · Share where I am* (03 §2.5).

**Distress never asks.** It sends the held `SentFix` with its own `at`, or the area (invariant 2).

**`<geolocation>` and the Location Button: deferred, not rejected.**
- Neither exists on the floor (Chrome 138, no `<geolocation>`) or in the WebView, and the Redmi runs
  Android 16 (research A16; 04 §3).
- The root's 945 B is better spent on *Near me*.

---

## 5. Acceptance criteria, and the tests that prove them

**Where each test runs, stated honestly.**
- **The deploy gate** (`deploy-gate.mjs` → `verify:deploy`) runs `check`, `build`, **vitest** and
  `budget`.
  - vitest includes the tests that read `web/build/`, after the pattern of `outside.test.ts` and
    `distress-early.test.ts`.
- **It does not run Playwright.** `test:browser` is in `npm run verify` (pre-push) only, and CI is
  declined (9.9).
  - So the Playwright specs below run before every push, and on the relay runner only if the owner
    takes reconciliation Q15 A.
- **The androidTest and the device rows run in this machine's lane at stage L.**
- **M and X are the program's instruments,** run every phase. They are not part of either suite
  ([harness](../../harness.md)).

| # | Criterion (threshold) | Test | Runs in |
|---|---|---|---|
| A1 | \|sent − raw\| ≤ 495 m for the 500 m label, and ≤ 0.99 n·c on rough grids, over 10⁶ AR(1) walks at latitudes ±89.9 and longitudes to ±180; **0** outputs refused | `core/forsend.bound.property.test.ts` (02 §5.1; S3-bound) | deploy gate |
| A2 | 100% of `forSend` outputs on their lattice; 07's off-lattice example refused at sealing; the reader accepts every fixture from all three fleet writers | `core/forsend.lattice.test.ts`; 12's compatibility matrix, S3 rows | deploy gate |
| A3 | A rough cell equals the rough cell of its base point, 0% cut | `core/forsend.nesting.test.ts` (07 §6.3) | deploy gate |
| A4 | A still noisy track (σ 3–25 m, 0–100 m from an edge, 10 min): ≤ 1 cell change. At x = 0 and r68 = 30 for an hour: ≤ 1. After `stop()`, the next output is the fresh snap | `core/forsend.hysteresis.property.test.ts` (11 A7; 09 S3-hysteresis; 02 R2) | deploy gate |
| A5 | Every sent `at` is within 5 s of the latest fix's time, never the switch time | `core/forsend.at.test.ts` (07 §6.7) | deploy gate |
| A6 | **Stopgap:** 1 h still within 30 m of an edge gives a line ≥ 40 m. **Target:** all four §1.4 lines, reproduced from S3-K's seeds against **core's export** | `core/position-leak.test.ts` (reduced and seeded, ≤ 60 s); `dwell` in full; the full 40 × 2,000 run is `S3-spike/full.mjs` | deploy gate (reduced); program lane (full) |
| A7 | `JSON.stringify(RawFix)` throws; `structuredClone` carries no coordinates; passing a `RawFix` to a payload builder fails to compile; escalation imports nothing from position | `core/rawfix.test.ts`; `web/src/lib/terminal/sentfix.typecheck.ts` with `@ts-expect-error` (09 S3-boundary) | deploy gate (`check` and vitest) |
| A8 | No randomness source → coarse refuses, and a Distress sends its area; K is never in a sealed plaintext, a backup kit or a log; a wipe gives a new K | `core/forsend.key.test.ts`; `backup.test.ts` + 1 case | deploy gate |
| A9 | `111_320` appears only in `packages/core`; the root's built chunks contain no `navcom-cell-edge-v1` | `web/src/lib/position-single-source.test.ts` (reads `web/build/`) | deploy gate |
| A10 | Drawn r95 ≥ the honest 95% radius on **18 of 18** rows (today 3 of 18) | `core/radius.property.test.ts` (09 S3-radius) | deploy gate |
| A11 | `within()` never returns *exact*; with accuracy 400 and exact chosen, the card reads "within ~650 m" with four decimals and a ring; **0** DOM nodes read *exact* for a 300 m fix | `fix.test.ts`; `e2e/exact-not-precise.spec.ts` (09 T10; 02 §5.2) | deploy gate; pre-push |
| A12 | Exact on a bench at 12.9 m, 10 min still: ≤ 2 moved sends beyond still beats. Replayed DM12 canyon: ≤ 25 sends/h still. Walking lag p95 ≤ today's + 5 m | `session/moved.property.test.ts` (fitted AR(1); 02 spike 3; 06 B) | deploy gate, once O2 = A |
| A13 | Coarse clock: send gaps moving against still show no difference (KS p > 0.05); position and presence share a second no more than chance + 2 points | `session/cadence.property.test.ts` (fake clock; 07 §6.4) | deploy gate |
| A14 | 30 scripted minutes at a fake relay: coarse at W = 120 s gives 15 ± 1 position events per relay; ≤ 5 events to one relay in any 5 s | `e2e/position-volume.spec.ts` (12 §5.3) | pre-push |
| A15 | Coarse sharer, 10 min of 1 Hz fixes 5 m inside an edge, σ 8.5 m: ≤ 1 cell change in the payloads the test watch decrypts | `e2e/position-edge.spec.ts` (02 §5.2) | pre-push |
| A16 | **0** geolocation calls without user activation on `/`, `/terminal/`, `/terminal/map/` and `/terminal/distress/`, signed on with exact, in `prompt` and `denied`; **exactly 1** per labelled act; **0** `/console-index/*.json` requests before a press that names it | extend `e2e/landing-locate.spec.ts` (04 P1-T; 09 T12; 07 §6.5) | pre-push |
| A17 | `blocked` and `off` show the door, reached in ≤ 2 taps from Status; **0** strings *Choose Allow*; the door never shows before a press | `e2e/location-door.spec.ts` | pre-push |
| A18 | Nothing at rest holds a coordinate finer than the chosen grid; the held check-in is a `SentFix`; a wipe or burn leaves none | `e2e/at-rest.spec.ts` (05 M-05b) | pre-push |
| A19 | App: **0** permission windows within 10 s of a cold launch and of the `DISTRESS` intent; exactly 1 per `askLocation()` tap | `InstalledAppTest` + P2-T (04 §7) | device lane |
| A20 | `loggingBehavior` is `"none"`; 0 raw-fix lines in logcat over a sharing session | `check-config.mjs` beside `check-manifest.mjs` (B4-T); DM17 counts only | APK build; device |
| A21 | Root ≤ 61,440 B gzipped, with every root-touching change measured together; terminal growth ≤ 2 kB gzipped | `budget.mjs` lines | deploy gate |
| A22 | M: `position-not-asked-unasked` holds on signed-on screens too; `requests.json` shows 0 position requests and 0 `/console-index/` requests before a press | M checks, extended | program lane |
| A23 | Device at stage L: DM2 0 dialogs; DM16 0 dialogs over Distress; DM21 GNSS time in a still hour ≤ 300 s with the step-down | DM2, DM16, DM21 | device lane |

**Witnesses, not skips.** Each open residual is a named test that asserts today's measured value, so it
bites when someone fixes it (C30). For the stopgap: the 30-night line at 4 m, 30%.

---

## 6. Spec, wire, reach and budget

### 6.1 Spec changes, with the narrative fixed where it disagrees

| Document | Change |
|---|---|
| `signals.spec.md` (Position, around `:204`; the "Additive" paragraph at `:229`) | <ul><li>`accuracy_m`: optional, sealed, 68%, bucketed up, and when it is sent;</li><li>`precision_m` is a promise: the sent point is within it of the fix the phone gave;</li><li>a writer MAY move its cell edges by a secret and MUST keep the promise;</li><li>a writer MUST NOT send an off-lattice coarse point;</li><li>a reader MUST NOT refuse a fix for being off its lattice;</li><li>`at` is the latest fix's time;</li><li>a coarse sharer sends on a clock at a random moment;</li><li>exact's moved rule</li></ul> |
| `watch-state.spec.md:164` | `position {lat, lon, precision_m, accuracy_m?, at?}` |
| `map.md` header (line 41) | "an operator's position (500 m, once, never sent)" → "asked for once, on a person's press, rounded to 500 m, and never sent" |
| `map.md` §9, *Tracking* | the moved rule; the coarse clock; the trail gate at ≤ 25 m; no *exact* in readouts |
| `visibility.md:130` | "per-op opt-in (never persistent)" → the choice is remembered and shown at every sign-on (07 F10) |
| `what-leaves.md` | <ul><li>`position` in the Signal row (`:47`), with its cadence per precision;</li><li>the region fetch only after a press (`:186`; RC36);</li><li>the OS's own location provider (07 F11);</li><li>K stays on the phone</li></ul> |
| `data-tiers.md` | K is Wipeable; a raw fix is never at rest |
| `running-a-night.md:83` | *Exactly* per O2's ruling. "Roughly is to about 500 m" stays true by A1 |
| `session.svelte.ts:770` comment | "Coarse by construction" → *what they chose* (02 F10) |
| `declined.md` | <ul><li>a per-sign-on offset (cost line: a 77 m box in 10 nights, 02 R-A; a 56 m median in 30, 07 F2);</li><li>independent noise per report (68 m in an hour, 02 R-B);</li><li>a global drifting offset as the main mechanism (one shared walk reveals every edge)</li></ul> |

### 6.2 The wire, and a mixed fleet

**Old readers are made no worse by any change here.**
- `accuracy_m` is additive and sealed (C28). Old readers ignore it and are exactly as wrong as today
  (09 §2c).
- Keyed edges still report public lattice points.
- A 400 m step under a 500 m label still has old readers draw a 500 m ring, which is true.
- Nested rough grids change only the `precision_m` values: "within 2,500 m" reads correctly on an old
  board.
- The coarse clock at 120 s stays under every reader's 300 s stale line (12 X5).
- `t=position` is unchanged. Removing it, or sending the position under a throwaway outer key, is
  protocol work for perspective 8 to cost. It would close the timing leak without constant-rate bytes
  (O2).

**Order.**
1. Readers ship first.
2. Writers ship one night later on navcom.app **and** on every APK in use (12 §1.1 rule 3).
3. The APK is rebuilt from the same commit (M16).

**Proof:** 12's compatibility matrix gains the S3 rows (§5 A2). The writers are frozen fixtures of
`273b3cc`, `827a58f` and the candidate.

**The skew live today.** The Redmi runs `827a58f` and navcom.app serves `273b3cc` (DM6). Until the
release line moves (reconciliation Q12), every S3 reader change reaches the phone only by reinstalling.

### 6.3 The reach path

Each row has a reach test from the landing page at stage L.

- **Sign-on:**
  - landing → the terminal → Sign on → *Share where you are* (`sign-on/+page.svelte:200-205`);
  - the coarse label is tested against A1.
- **While out:**
  - Status → Position slot → **Share where I am** (RC23);
  - the same slot is where the door appears after a refusal.
- **The map:**
  - landing → the terminal → Map (`/terminal/map/`);
  - your own mark comes from `RawFix` with its ring;
  - **Which way** for somebody not sharing (RC24).
- **Directory and lookup:**
  - landing → **Near me**;
  - Directory → **Nearest first**;
  - Lookup → **Which Sector**.
- **The watch:** the board → a blip → its card shows "within ~R m" and the ring.

### 6.4 Budget lines

| Line | Moves by | Bound and source |
|---|---|---|
| Root, first paint | *Near me* ~150 B; the app check through `window.Capacitor` ~0.2–0.4 kB (04 §6); 0 B of coarsening (plain `snap()` only) | **≤ 945 B in all**, measured together (D17; 12 §4) |
| Terminal | `RawFix` and `SentFix`, `forSend`, the keyed partition, the trigger, the guard, r95, the readout gates, the clock scheduler, the step-down: about 1–2 kB gzipped. It deletes `FIX_MOVED_METRES`, the coarse branch of `fixDue` and two `gridFor` copies | 166,742 of 225,280 B (12 §4). HMAC is already bundled (`@noble/hashes` through core's `pq.js`, 07 §5) |
| `android-app` chunk | +0.2 kB (`askLocation`, `locationState`) | 04 §6 |
| Java | about 150 lines; **no new manifest permission** | `check-manifest.mjs` `ALLOWED` unchanged |
| Wire | `accuracy_m` about 16 B of plaintext, absorbed by NIP-44 padding: usually 0 B | 02 §4; 12 §4 |
| Bytes an hour | per O2 and O3; §3.5's tables | volume test A14 |

---

## 7. What would change this, and what must be measured first

**What would change the decision:**
- **S3-K finds no set inside the label that passes:** this goes to O5. The stopgap stays until the owner
  rules.
- **The map-matching observer ranks keyed edges no better than the public margin:** ship the stopgap as
  the decision, and decline the key with its cost line.
- **DM12 shows indoor σ above 33 m:** the margin must exceed 3σ, which eats the room for B. Re-run S3-K;
  the label may have to move (02 §5.3).
- **DM12 shows `coords.speed` missing or noisy while still:** drop the speed term and keep the circles.
- **DM11 shows the balanced request keeps GNSS or 1 s Wi-Fi scans,** or DM21 shows less than 20 mAh
  saved in a still hour: drop the step-down.
- **06 measurement H delays a Distress behind holder traffic at 128 kbps:** constant-rate exact (O2 B
  and C) is off the table, and W is re-examined.
- **DM2, DM8 or DM16 show a dialog the door does not stop,** or a Capacitor upgrade changes the chrome
  client: revisit §4.2. P2-T pins it.
- **The keepalives are removed:** re-price O2 and O3 in radio time (§3.5).
- **The owner rules O1–O7 otherwise:** each ruling has a branch in §8.

**Device measurements**, in order. Nothing prints a coordinate; logs stay on the phone as offsets from a
local origin and are deleted after (reconciliation §5).

| # | What | Settles | Kind |
|---|---|---|---|
| DM7 | `navigator.permissions` in the app | **Done:** exists, reports `prompt` with Android's grant held. §4.2 rests on it | read-only, done |
| DM2 | Cold launch, nothing tapped: count `onGeolocationPermissionsShowPrompt` and `GrantPermissionsActivity` | LC6 on `827a58f`; the before-state for P2-T | read-only |
| DM5 | `power_profile.xml` | replaces AOSP's example mA | read-only |
| **DM12** | 1 Hz accuracy, speed and time for 1 h still indoors, 1 h still outdoors, and 30–60 min walking, including 2 km along a computed cell line | S3-K's noise; the margin; the speed term; A12's fixture parameters | **state-changing: the owner** |
| DM10 | Callbacks a minute while still | the still beat; the step-down trigger | state-changing: the owner |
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

These are batched for the Phase 1 sitting (program §6R). Doctrine outranks every option.

**O1. May a permission already granted place somebody without a press?** This is the Phase 1 "location
permission rule" gate.
- **A. Yes, in the browser and the app alike, for drawing only.** Fetches wait for a press (§4.1).
  Recommended. An Alone visitor who once allowed it is not made worse (04 §8).
- **B. Never without a press, anywhere** (07 for the shell). Every visit needs *Near me*. Nothing is
  placed silently, and the door's `locationState()` is used only to word the press.
- **C. The browser yes, the app never.** The two platforms differ in kind, which is the V-class drift S3
  exists to stop.

**O2. The exact cadence.** The owner decided on 2026-11-03: a look every 15 s, a send past 15 m, and a
still beat at 4 min.
- **A. Keep the 15 s look; "moved" becomes the two circles plus speed** (§3.2). Recommended.
  - A still exact sharer goes from 173 to 24 sends an hour.
  - A holder with 20 out downloads 21 MB an hour instead of 69.
  - Relay subscribers read moving or still at about 0.85 in a canyon (0.90 already in open sky).
  - With the step-down, a still person's ring grows to 30–60 m, and a walk shows 35–70 s late unless
    the screen is opened.
- **B. A constant 15 s.** No motion signal (0.70).
  - +1.7 MB an hour per relay for a still sharer.
  - A holder with 20 out takes 104 MB an hour, past a 128 kbps plan, and a Distress shares those
    sockets.
  - 240 long tasks an hour at 6×.
- **C. A constant 30 s.** No motion signal; half of B's bytes; the picture can be 30 s old. The holder
  at 52 MB an hour is at the plan's edge.

**O3. The coarse cadence.** Today a cell change is sent within the minute, so every crossing's minute is
public.
- **A. A clock at 60 s,** at a random moment: "keeps its minute" exactly. 466 KB an hour per relay; a
  holder with 20 coarse sharers takes 26 MB an hour.
- **B. A clock at 120 s.** Recommended. 233 KB an hour per relay; 13 MB an hour for that holder. A
  change reaches the watch up to 2 min late, inside the cell.
- **C. A 5–10 min quantum** (research; Android 10 min, Apple about 15). Hides a crossing to 420–840 m
  of path. Coarse blips then pass S2's 300 s by design, so S2 must take a declared cadence (D8; C29),
  and the watch's coarse picture can be 10 min old.

**O4. The word "exact."**
- **A. Readouts say "within ~R m"; the choice keeps *Exactly*, meaning "not rounded".** Recommended. A
  499 m fix stops reading as a doorway in a Distress (09 D8).
- **B. Keep *exact* in readouts.** A 649–809 m fix keeps six decimals and no ring.
- **C. A, and rename the choice** to *Not rounded*. Copy only.

**O5. Only if S3-K finds nothing inside 500 m that passes 07's gate.**
- **A. Keep the stopgap.** "Within 500 m" is true. One night's leak is gone. Regular stops still come to
  a 4 m line over 30 nights.
- **B. Widen the label to about 700 m** (S6: B = 100, M 50–150). Every readout and the sign-on choice
  say *about 700 m*. It passes the gate as measured (07 §6.1).

**O6. Hold the first coarse release until the phone has left its start cell** (research S3-e; Krumm's
"last destination").
- **A. No.** The watch sees the start cell at once, as today.
- **B. Yes, on the hidden trigger, never on a timer.** The watch reads *sharing roughly, not placed yet*
  until then. A Distress always sends what it has.

**O7. "In a Distress, send my exact position,"** chosen at sign-on (07 §7; 09).
- **A. No.** A Distress goes at the chosen precision, within 495 m by A1.
- **B. Offered at sign-on, visible, off by default, never prompted at the press.** Exact then exists on
  the wire, to the watch only, for coarse sharers in a Distress.

**O8. Ask the OS for COARSE only when the operator chose coarse** (research S3-c; reconciliation Q13).
- **A. No.** Recommended for now. Chrome 138 on the floor cannot match it, so the browser and the app
  would say different sizes.
- **B. Yes.** Android's fudger sits beneath the page, which a compromised page cannot undo. Coarse
  becomes about 2 km in the app, and exact needs a second dialog from a press.

**O9. The devices.**
- **Confirm whether the Redmi's location grant was intended.** It changed between 10:41 and 13:25 with
  nobody tapping on this machine (DM1).
- **Authorise the state-changing runs in §7,** DM12 first.

---

## 9. What D1 adds: failure modes, instruments, skeptics

**New failure modes this decision introduces.** These add to 09 §1's FMEA, and each has a test.

| Failure | Effect | Caught by |
|---|---|---|
| A parameter change breaks the bound | The ring lies to a helper | A1; the constants sit in core, and the bound is asserted when the module loads |
| Held state survives `stop()` | Nights differ: R-A in miniature | A4 (02 R2) |
| A cell recomputed only on change | `at` becomes the crossing second (07 F9) | A5 |
| No randomness source | Predictable edges, public again | A8 |
| Nightly wipes, or a private window | A key per session (S5n: 12 m) | Named in `tierSummary`; S3-K's nightly row |
| A reader refuses an off-lattice point | Silent drop (RC26's class) | A2: the reader stays unchanged |
| The guard's tolerance trips on a valid fix | Nothing sent | A1/A2 over 10⁶ cases, poles and ±180 included |
| A Capacitor upgrade replaces the chrome client | A dialog at launch or over Distress | A19 (P2-T) |
| `permissions.query` read in the app | A false `prompt`, or a false `granted` | §4.2; the app never consults it (DM7) |
| The step-down leaves a gap | `unavailable` flaps on Status | Overlapping watches; a test with a fake geolocation (06 E) |
| Hidden-page timers bunch the random moments | Coincidence rises, which helps F4; ages drift | Re-derive on wake (C7) |
| A raw fix in logcat | Outside wipe and burn | A20 |

**The persona instrument W.** Both variants are behind a query flag, against the built artifact.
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

**The adversary instrument X.**
- **The Locator** runs S3-K's observers against the prototype's captured relay log and payloads.
- **The Absent Party** reviews exact sharing beside regular stops (07 F12).
- **Public Face** checks what a screenshot of the operator's map shows while sharing roughly.

**For the two skeptics (stage V).** Attack these first:
1. §1.1's bound under the spherical resolution of `cellOf`, near the poles and at ±180.
2. The claim that a runtime leash is a public edge.
3. Taking the held cell, not a fresh snap, for a Distress.
4. Holding K in Wipeable against nightly wipes.
5. The re-send's widened `accuracy_m`.
6. Whether "drawing only" in O1 A truly fetches nothing, given what the root's search does on a
   keystroke.

**Corrections to the reconciliation this memo makes:**
- **§0.6 and D16's premise.** The WebView has a Permissions API that disagrees with Android (DM7). The
  door still wins, now because the API exists and is wrong.
- **D1's Distress rule.** The held cell, not 07's fresh keyed cell. Both are inside the label once
  §1.1 holds.
- **D2, made exact.** The bound is √2(c/2 + B + M_max) ≤ 495. Decoupling the lattice step from the
  label is the room the secret needs.
