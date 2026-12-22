# S3 skeptic: the Locator

**Stage V of foundation S3.** An adversarial read of the [S3 decision memo](S3-decision.md), played as the
Locator card ([personas](../../personas.md)): somebody trying to find one specific operator, or the
place they sleep, through what the app sends. Written 2026-12-22.

**What it rests on:** the memo; audit [07](07-privacy.md) with `07-privacy-spikes/`; audit [02](02-gis.md)
with `02-gis-spikes/`; the [reconciliation](reconciliation.md); the research sheet
[S3-position.md](../../research/S3-position.md); `CLAUDE.md` invariants 1, 5 and 6.

**What was run:** five node scripts in the session scratchpad,
`/private/tmp/claude-501/s/156788833184/scratchpad/skeptic-s3-locator/` (listed in the appendix). They
are simulations only. No relay, real person, device, browser or build was touched, and no code was
edited or committed.

**Labels.** **VERIFIED (simulated)** means measured in this model. **VERIFIED (read)** means checked
against the memo or the evidence. **LIKELY** means it rests on a device behaviour nobody has measured.

---

## Verdict: accept with changes

The memo's structure is right, and nothing below argues against it. That structure is keyed per-device
edges, a raw/sent type boundary, a coarse clock, beats out of phase and asking only on a press. In
this model the target brings every attack built here down to the same floor: the secret edge offset
|e|, which is uniform on [0, B].

The memo has four problems:
- **It does not measure two attacks.** A Locator would try both first, and both stay fully open under the
  stopgap.
- **It claims more than the stopgap delivers.** O5 A's *"one night's leak is gone"* is false for stops
  reached on foot.
- **Several of its acceptance criteria would not fail** if the leak they guard came back.
- **Its spike harness is built on a trigger that breaks the label's bound.**

The stopgap should still ship first. On every measure here it is no worse than today, and better on
one night. The required changes are in §4.

---

## 1. How the attack was run

**The operator.**
- Signs on at the same home every night. *Door* behaviour leaves within 0–30 s; *linger* stays indoors
  0–300 s.
- Walks an L-shaped route to the same corner. Streets are aligned with the lattice, which is 07's worst
  case.
- Walks at 1.1–1.5 m/s (±5% a night). At each 100 m block there is a 30% chance of a 0–40 s wait.
- Stands at the corner for 3,600 s, walks home and stands down after 1–5 min.
- Noise is 07's model: σ 15 m per axis, τ 30 s, a fix every 5 s.

**The Locator.** One hostile recipient that holds the watch and is a paired peer.
- **It logs** every sign-on cell, every presence cell (60 s at a random moment) and every watch
  `position` cell, with times.
- **It knows** the scheme, the noise and the behaviour model, but not the key (Kerckhoffs, as 07). It is
  also given the corner's hour, as anyone who knows the patrol would be.
- **Peer-only and watch-only runs** check what collusion adds.

**Schemes.**

| Scheme | Grid | Margin or trigger | Watch cadence | Presence |
|---|---|---|---|---|
| **today** | public 500 m | none | change or 240 s, in phase | in phase |
| **stopgap** | public 500 m | 02 §2.3 exactly: 100 m box; the first fix is a plain snap | change or 240 s, checked at random moments | random moment |
| **target, the memo's likeliest** | keyed c 400 m, B 75 m | M uniform [50, 75], per axis | clock W = 120 s | random moment |
| **target at c 500** | keyed c 500 m, B 50 m | M uniform [25, 50] | clock 120 s | random moment |

**Estimators.** The observer picks one by simulating the scheme, as 07 did.
- The face value.
- 07's first-cell flap inversion.
- **A calibrated walk-in inversion.** The observer simulates "approach, then stand" under the scheme and
  inverts the share of the hour spent in the far cell.
- **Departure timing.** The sign-on time and the first two cell switches give the walking pace, and then
  the distance from home to a known threshold.

**Where the model favours the attacker:** straight first legs, a known behaviour prior, a known corner
hour and lattice-aligned streets.

**Where it favours the defender:**
- the estimators are crude;
- there is no 2-D likelihood and no street map;
- there are 300 sites and 30 nights per scheme.

So the absolute figures are indicative. **The mechanisms and the orderings are what is verified.**

---

## 2. Findings, ranked by severity

### L1. Departure timing pins the home on its walking axis. The memo does not name it, and the stopgap leaves it open. **High. VERIFIED (simulated)**

**The mechanism.**
- The sign-on event fixes t₀, and its payload carries the start cell (O6 A, today's behaviour).
- Under the public grid, the cell switches as the operator walks out happen at **public** thresholds: the
  edge plus 100 m, then every 500 m after.
- Two switches give the pace, and the pace gives the distance from home to the first threshold.
- **This works for every home, not only homes near an edge.** That is the only case 07's dwell spike
  and the memo's witness (*"the 30-night line at 4 m, 30%"*) cover.

**The home on its walking axis.** Door behaviour, union observer. The median error is given, with the
share under 10 m in brackets.

| Scheme | 1 night | 10 nights | 30 nights |
|---|---|---|---|
| today | 30 m (19%) | 20 m (26%) | 19 m (26%) |
| **stopgap** | **34 m (18%)** | **22 m (25%)** | **18 m (28%)** |
| stopgap, **peer only** | 37 m (16%) | 19 m (27%) | **14 m (36%)** |
| stopgap, linger (0–300 s indoors) | 88 m (5%) | 46 m (12%) | 27 m (19%) |
| stopgap, linger + the `accuracy_m` marker (L7) | 39 m (16%) | 22 m (23%) | 16 m (31%) |
| target c 400, B 75 | 55 m (13%) | 48 m (11%) | 47 m (11%) |
| target c 500, B 50 | 42 m (15%) | 33 m (16%) | 28 m (20%) |

**Combined with 07's first-cell flap on the other axis,** under the stopgap the home is put on a line:
- to a median **31 m after one night**, with 22% under 10 m;
- to **12 m after 30 nights**, with **40% under 10 m**;
- by a single paired peer alone, 11 m and 48% under 10 m.

The face-value baseline is 8–10%. The flap alone, which is the memo's witness, gives 44 m and 28%.

**Why the memo misses it.** Every observer in 07 and S3-K is one of three:
- a walked hour that starts at a random point;
- a still spot whose night begins there;
- a cadence reader.

None of them uses the sign-on time against switch times.

**What closes it.** The target's secret edges, down to the floor |e₁| (L5). O6 B does not close it (L8).
One peer is enough, so collusion is not the issue.

**The change:**
- add a departure-timing observer to S3-K, with a pass line like the others: a median of at least 40 m
  over 30 nights, and a share under 10 m of at most the baseline plus 5;
- add a stopgap witness at 18 m and 28%;
- name it in `what-leaves.md`: *"when you sign on at home, the first cells you send, with their times,
  say how far you walked"*.

### L2. For a stop reached on foot, the stopgap moves the ruler from the edge to the threshold, and nothing measures it. **High. VERIFIED (simulated)**

**The mechanism.**
- A stop that is reached walking, not signed on at, is held in the cell it came from until noise pushes the
  raw fix past edge + 100 m.
- For a stop 30–90 m past a public edge, that happens at most once a night, and *when* it happens
  depends on the distance.
- The 50% point is at **edge + 61 m**. That is a public line, the same lesson as LF13.
- **What the memo's evidence leaves out.** 02's spike 1 only ever placed the phone on the held side of
  an edge. 07's dwell spike starts each night with a fresh snap at the spot.

**One night, stops within ±30 m of that line:**
- **47% are pinned in one night**, to a median **6 m** line (p90 14 m);
- 10% had already switched on arrival.

Over all corners, one night pins 7% to a 5 m line, against 26% today.

**Thirty nights at the same corner** (stopgap):
- **27% of corners are pinned**, to a median **2 m** line;
- the 44 corners of 300 within 30 m of the line are pinned to **2 m**;
- **35% of all corners sit on a line under 10 m**. The face value gives 11%, and today 43%.

**Under the target** (c 400, B 75) the same stops are pinned only relative to the secret edge: a 30 m line,
with 17% of corners under 10 m.

**What it does to the memo's claims:**
- the memo's *"a still phone's line within one night goes from 2 m to 110 m"* (§1.3) is true only where
  the night starts;
- O5 A's *"One night's leak is gone"* is false for regular stops. Regular stops are where the people
  served are (07 F12; invariant 1).

**The change:**
- reword §1.3 and O5 A;
- add a walk-in observer to S3-K and a stopgap witness: 6 m in one night, and 35% over 30 nights;
- see L3 for why A4, A6 and A15 cannot catch it.

### L3. Five leaks could return and fail no acceptance criterion. **High. VERIFIED (read)**

| Leak, if it returned | Why A1–A23 stay green |
|---|---|
| **K redrawn per session**: memory or sessionStorage, a key per `resume()` or per sign-on. 07 measured S5n at 12 m against 44 m at an edge over 30 nights, and 92 m against 157 m median | A8 asserts only that *a wipe gives a new K*, the leak's own direction. A6 runs S3-K's seeds against core's `forSend` with K passed in, so K's lifetime is outside its reach. **Nothing asserts that K survives a reload, `stop()` and sign-on again, an app restart or `resume()`** |
| **Peers get a fresh snap while the watch gets the held cell.** That is today's flapping, to peers. The *one released cell per moment* of §1.2 | A15 counts changes only *"in the payloads the test watch decrypts"*. A7 accepts any `SentFix`, held or fresh. No test reads presence wraps |
| **A walk-in stop at the threshold** (L2) | A4 and A15 allow at most one change. One change a night **is** the leak: its timing across nights is the ruler. A6's stopgap line is measured *"within 30 m of an edge"*, the band the margin already protects |
| **Departure timing** (L1) | No criterion has a sign-on-anchored observer |
| **`accuracy_m` on every gridded fix** (L7) | §2.2's 0.1 × label rule has no test |

**Two weaker criteria.**
- **A13 passes on p > 0.05.** Too small a sample passes a leaky rule. It needs a positive control: the
  same harness must reject the as-built rule at p < 10⁻⁶, with n stated.
- **A Distress must carry the held cell (§1.2)**, but no test asserts it. A fresh snap, or the raw fix
  through a mistaken path, is still a `SentFix`.

### L4. The trigger in the harness S3-K is built on breaks the bound the memo derives. **Medium–high. VERIFIED (simulated)**

**The gap in the memo.**
- The memo specifies `cellOf` (`sim.mjs:34-58`), and the trigger only in words.
- S3-K is "built on 07's harness".
- 07's `update()` (`sim.mjs:62-72`) switches only if moving back by M on **every** changed axis still
  lands in the new cell. In a diagonal crossing, or when shifting x changes which row segment applies,
  it keeps the old cell long past M.

**Measured on 07's walker** (200 walks of an hour):

| Set | Per-axis bound c/2 + B + M_max | 07's `update()`: worst | Fixes over the bound, per 10k | A per-axis trigger: worst |
|---|---|---|---|---|
| S6 | 500 m | **797 m** | 95 | 494 m |
| **The memo's likeliest** (c 400, B 75, M 50–75) | **350 m** | **666 m** | 69 | 345 m |
| c 500, B 50, M 25–50 | 350 m | 565 m | 14 | 347 m |

**What follows:**
- 07's S6 figures, which the memo cites for the target (191 m, 44 m, 14%; 07 §4's p99.9 of about 790 m),
  were produced by a rule that leaves the label about 1% of the time. Holding longer flatters privacy.
- A1 would catch this rule if it were lifted into core. But an S3-K that selects on it is a wasted
  spike, and a Distress takes the held cell.

**The change:**
- write the trigger as a per-axis rule in §1.2: the row against its own segment, then the column in the
  held row;
- require S3-K to use it, and re-run the S6 rows on it;
- make A1's walks include diagonal crossings explicitly.

### L5. On any axis the observer can pin, the secret's protection is |e|, with median B/2. Randomising M spends bound room for nothing. **Medium. VERIFIED (simulated)**

**The floor.**
- Over many nights the observer pins the stop *relative to the keyed edge* to a few metres (L1, L2).
- What is left is |e| on [0, B].
- At the memo's likeliest passer (B 75), that is a median of **37.5 m**. At c 500 under the label (B 50)
  it is **25 m**.
- **§1.4's 40 m line cannot hold over many nights unless B ≥ 80.** It is set for one hour, so it will
  not see this.

**Randomising M moves almost nothing.** One key, 30 nights at a walk-in stop:

| Variant | Stops pinned | Their line | All stops under 25 m |
|---|---|---|---|
| c 400, B 75, M drawn per switch from [50, 75] (memo) | 22% | 36 m | 6.9% |
| c 400, B 75, M fixed at 75 | 18% | 35 m | 6.5% |
| c 400, B 75, M keyed per edge | 19% | 39 m | 5.9% |
| **c 400, B 100, M fixed at 50** (inside the bound: √2 × 350 = 495) | 21% | **49 m** | **5.3%** |

**Why.** Inside one night, a fresh M adds nothing that a secret edge does not already hide. Across
nights it dithers the threshold, as per-session offsets dither the quantiser. That is the memo's own
argument against rotating K.

**The change:**
- S3-K's grid already includes B 100 with M 50 at c 400. Name it the expected winner;
- add the floor to §1.1's table: median B/2 on a pinned axis;
- drop *"M drawn at each switch"* unless the spike shows it beats a fixed M on the 30-night lines.

### L6. More keys at one stop is not negligible. **Medium. VERIFIED (simulated, one axis)**

The memo says the browser and app's two keys are *"negligible (07 R)"*, and treats a nightly wiper as a
named residual.

At a walk-in regular stop, 30 nights, c 400, B 75:

| Who stands at the stop | Stops pinned | All stops within 25 m |
|---|---|---|
| 1 key | 22% | 6.9% |
| 1 operator, **one wipe** (2 keys) | 32% | 10.4% |
| 1 operator, browser and app on alternate nights | 32% | 10.4% |
| **2 operators standing together** | 34% | 11.3% |
| **4 operators together** | **47%** | **14.6%** |
| a nightly wiper | 47% (at 50 m) | 12.1% |

**What it means.**
- Each added key raises the share of stops pinned by roughly half. The floor per stop barely moves.
- **The watch holding a team is the many-key observer by construction:** a team's shared stop is sampled
  by every member's key.
- With B 100 and M 50, 4 operators give 9.6% within 25 m, against 14.6%.

**The change:**
- correct *"negligible"*;
- add a k-key observer (k = 1, 2, 4) to S3-K;
- name the team case in `what-leaves.md`;
- word the wipe line in `tierSummary` as a cost: *wiping moves your hidden edges, and each set adds a
  sample of where you stood*.

### L7. Sending `accuracy_m` only above 50 m makes its presence an indoor/outdoor marker. **Medium. LIKELY (the effect is simulated given the premise)**

**The mechanism.**
- §2.2 sends `accuracy_m` on a gridded fix only above 0.1 × the label.
- If indoor network fixes run above 50 m and outdoor ones below, the field's first absence marks the
  step outside, to one beat.
- 02 X6's 300 s window only shifts the marker by a known constant.

**What it does:** it removes the dwell uncertainty that protected a lingering operator in L1. The home's
walking axis goes from 88, 46 and 27 m to **39, 22 and 16 m** over 1, 10 and 30 nights.

**The premise is DM12's to measure.**

**The change:** never send `accuracy_m` on the base grid. Keep the spec's stated 81 m understatement, as
§2.3 already allows for a missing value. Let the rough grids carry it, which they already do as
`precision_m`.

### L8. O6 B hides the home cell only half the time, and does nothing for L1. **Low–medium. VERIFIED (simulated)**

**What was simulated.** O6 B holds the first release until the phone leaves its start cell. The observer
guesses the start cell as *the cell behind the first release, in the direction of the next change*:
- that single guess is right **51%** of the time under the stopgap and **71%** under the target;
- a fixed route gives the same guess every night, so 30 nights do not raise it.

**What O6 B leaves.** t₀ stays public through `t=on-station`, and the first release's time still prices the
distance walked.

**The change:**
- put these figures beside O6;
- if the owner wants the home protected, the levers are B (L5) and a sign-on payload with no position
  for coarse sharers. The second is untested here, so it is a question, not a recommendation.

### L9. Exact in a Distress (O7 B) is an anchor, and the held-cell rule is untested. **Low–medium. LIKELY**

**Why it is an anchor.** An exact fix sent beside the held cell, at the same instant, is a labelled sample
of the secret edges near that point. Those edges are exactly what §1.2 keeps out of a Distress (*"no extra
edge sample at the worst moment"*).

**Where the harm lands.** At a home or at a regular stop, it gives the hostile holder:
- the place, which the operator chose to give;
- the edges around it, which the operator did not choose to give.

**The change:**
- O7 B's text names the anchor;
- a criterion asserts that a Distress equals the last held `SentFix` (L3).

### L10. Smaller, or outside S3

- **The public column picks the keyed row segment.** VERIFIED (read).
  - `cellOf` resolves the row at `i0 = round(x / c)`, the public column, so a public meridian chooses
    between two secret row edges.
  - A spot within about 2σ of a public column line, whose y lies between those two edges, dithers its
    row with x noise. Its x then reads against a public line.
  - About 2% of spots (derived: 60/400 × (2B/3)/400).
  - Resolve rows at the keyed column, or test the band.
- **A reload at a regular stop** is a fresh keyed snap, with no M, at the stop. Android reloads are
  routine (07 F2), so each one adds an edge sample. It adds to L6's count. LIKELY.
- **`at` lag as a stillness channel.** `at` is the latest fix's time. If fixes thin out when still (DM10
  measures it), *send time − `at`* tells a recipient still from moving inside a cell. LIKELY.
- **Peers comparing notes.** All wraps of one beat share one moment, so colluding peers add nothing about
  one operator.
  - A single peer already gets L1 (14 m) and L2.
  - The watch alone gets L2 (2 m over 30 nights).
  - Collusion is not the threat; one hostile recipient is.
- **Outside S3, for `what-leaves.md`:**
  - **The IP address.** Relays, and navcom.app's host on any fetch, see the connecting address at the
    `t=on-station` second. At home that is the household's broadband, every night. `what-leaves.md`
    never names IP addresses.
  - **Signed positions** (07 F13) let a hostile recipient prove any of the above to a third party. The
    memo does not carry F13 to perspective 8.

---

## 3. The memo's acceptance criteria, checked

**Measurable** means the criterion is a pass or fail on an artifact. **Bites** means it would fail if the
leak it guards came back.

| # | Measurable | Bites | Gap |
|---|---|---|---|
| **A1** bound | yes | yes, **if** its walks cross diagonally | name diagonal and row-switch cases (L4) |
| A2, A3, A5, A9 | yes | yes | — |
| **A4** hysteresis | yes | flapping: yes. **Walk-in: no** | one change a night passes and is the leak (L2) |
| **A6** stopgap line | yes | **no**: it measures the edge band | add the threshold band, departure and k-key observers (L1, L2, L6) |
| **A6** target | yes | partly: K is injected | add K's lifetime (L3) |
| A7 | yes | types only | add the held-cell and presence checks (L3) |
| **A8** | yes | the wrong direction only | assert that K persists across reload, restart, `stop()` and `resume()` (L3) |
| A10, A11, A16–A18 | yes | yes | — |
| **A13** | yes | weakly | add a positive control and state n (L3) |
| A14 | yes | yes | — |
| **A15** | yes | the watch only | extend it to presence wraps (L3) |
| A19–A23 | device lane | yes | — |
| **Missing** | — | — | `accuracy_m` omission (L7); a Distress equals the held cell (L9); a departure witness (L1); a walk-in witness (L2) |

---

## 4. Changes required for acceptance

1. **§1.3 and O5 A.** State what the stopgap leaves:
   - walk-in stops: 47% of those within ±30 m of edge + 61 m are pinned to 6 m in one night, and 35% of
     corners sit under 10 m over 30 nights;
   - the home's walking axis: 34, 22 and 18 m over 1, 10 and 30 nights.

   Add both as witnesses beside the existing 4 m and 30%.
2. **S3-K adds three observers:** departure timing, walk-in-and-stand, and k keys at one stop (k = 1, 2,
   4). Each is held to the same pass lines.
3. **§1.2 specifies the 2-D trigger per axis.** S3-K uses it, re-runs S6 on it, and A1 includes diagonal
   walks.
4. **§1.1 states the floor** (median B/2 on a pinned axis), and prefers B to a randomised M. Expect
   c 400, B 100, M 50 fixed to lead.
5. **New criteria:**
   - K persists across reload, `stop()` and sign-on again, app restart and `resume()`, and changes only
     on a wipe or burn;
   - presence wraps carry the same held cell as the watch;
   - a Distress carries the held `SentFix`;
   - `accuracy_m` omission is tested, and A13 has a positive control.
6. **`accuracy_m`:** none on base-grid fixes (L7).
7. **Correct "negligible" for two keys,** and word the wipe line in `tierSummary` as a cost (L6).
8. **Put L8's figures beside O6, and L9's anchor beside O7.**
9. **For `what-leaves.md`:** departure timing, a team's shared stops, and the IP address at sign-on.
   Carry F13 to perspective 8.

**What holds.**
- **Raw and sent types, the ask rules and the bound arithmetic.** §1.1 holds for a per-axis trigger:
  345 m against 350.
- **The coarse clock and out-of-phase beats.**
- **The decision to decline per-session offsets.**
- **The stopgap is no worse than today on any measure run here,** and better on one night: 7% of walk-in
  corners pinned against 26%.
- **The target is the right destination.** It brings L1 and L2 to |e| on every axis measured.

---

## Appendix: the scripts

All are in `/private/tmp/claude-501/s/156788833184/scratchpad/skeptic-s3-locator/`, with fixed seeds.
That is a scratchpad, so copy it beside this file if it is to be kept.

| Script | Run | Output | What it measures |
|---|---|---|---|
| `lib.mjs` | — | — | Schemes: today, 02's box rule verbatim, keyed per-axis; 07's `cellOf`; 07's noise |
| `nights.mjs` | `node nights.mjs 300 30 door` (and `linger`); `OBS=peer` or `OBS=watch`; `ONLY=<scheme>` | `out-nights-door.txt`, `out-nights-linger.txt`, `out-nights-door-peeronly.txt`, `out-nights-door-watchonly.txt` | L1, L2, L7 (about 70 s a run) |
| `multikey.mjs` | `node multikey.mjs 1500 [schemes] [layouts]` | `out-multikey.txt`, `out-multikey-M.txt` | L5, L6 |
| `o6-bound.mjs` | `node o6-bound.mjs` | `out-o6-bound.txt` | L8; L2's one-night figure; L4 |

**How to read `nights.mjs`'s table.** Its columns, in order:
1. home face value;
2. home combined (departure on x, first-cell flap on y);
3. the first-cell flap alone;
4. departure timing on its axis;
5. departure timing with the `accuracy_m` marker;
6. corner face value;
7. corner observer;
8. corners informative;
9. the informative corners' line;
10. corners within 30 m of the ruler: their y error.
