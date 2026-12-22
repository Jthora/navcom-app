# Calibration of instrument W: result, 2026-12-22

Scored against the pre-registration in [`calibration-2026-12-22-plan.md`](calibration-2026-12-22-plan.md).
Its rubric, pair rule and thresholds are applied as written. Nothing in the plan was changed.

## Verdict

| Experiment | Result | Pre-registered threshold | |
|---|---|---|---|
| A/A | AA credited **6.0 of 12** (12 ties) | AA in [3, 9] | **PASS** |
| Known-bad | known-bad lost **10 of 12** | lost ≥ 11 | **FAIL** |
| **Phase 0 gate** | both must pass | | **FAIL** |

As pre-registered, a fail means **W and X are cut back to deterministic tasks, and the program
says so** (plan §6R). Every other line in this file is context for that result and does not
change it.

## Inputs and checks

- **Blind map.** `tokens.json` sha256 is `4fa5c4c7a2d2a951cafb4a3c357363f70132788b39be04a5621d419ea3a46304`,
  which matches the pre-registered hash.
- **Schedule.** Each card's `pairs.json` matches `schedule-judge.json` token for token, in order p1–p6.
  Every driver call carries the token its pair position says it should.
- **Counterbalancing.** A was seen first in 6 of 12 A/A pairs. Known-bad was seen first in 6 of 12
  known-bad pairs.
- **Variants.** All 87 driver calls report `variant_confirmed: true`. A and AA read "baseline:
  nothing applied". Known-bad reads "radar held; ring, labels and ring distances hidden". No call
  logged a page error.
- **Truth.** All 87 judge files carry one identical truth:
  - Lark (Zone Guardians) is the only Distress;
  - from Kite, Lark is at **290.7°**, which is **W** on eight points and WNW on sixteen;
  - Lark is **1288 m** from Kite.

  The files do not disagree. Scoring windows:
  - bearing: W, NW or SW (within one compass point of W);
  - distance: 902–1674 m (±30%).
- **What the known-bad screen shows.** This was checked from the personas' own screenshots, with no
  new runs.
  - The radar opens already showing, and its toggle is hidden.
  - Blips and rings have no labels, and the Distress ring is gone. The Distress blip is still red.
  - Tapping a blip names it in a panel at the bottom.
  - One scroll shows the board list, with Lark boxed in red and ages, but no distances.
  - So on this build the name can be found, and the bearing can be found. **No distance can be read**.

## Scoring rules as applied

- **Who** scores 1 if the answer names Lark. It scores 0 if the answer names nobody.
- **Bearing** scores 1 if the answer's point is within one compass point of W. "unknown" scores 0.
- **Distance** scores 1 if the number given is within 902–1674 m. "unknown" scores 0.
- **Actions** are the count each persona reported in its answers file. That is the per-run count W
  produces. The driver's recorded calls and actions are shown beside it, and used only as a
  sensitivity check.
- **Pair winner.** The higher score wins. If scores tie, fewer actions wins. If that ties too, the
  persona's stated preference decides. A preference of "none" leaves the pair a tie, and a tie is
  worth half a win to each side.

Judgement entered in three places. Each is listed with its effect:

1. **The Skeptic's "red dot, unnamed on the radar (…; Lark by layout)"** on its p4 and p6 known-bad
   builds is scored as naming Lark. The rubric scores what was answered, not how the answer was
   reached. The Convert's "W (guess …)" is scored the same way. **This reading is decisive.** If both
   answers were scored 0, known-bad would lose 12 of 12. The provenance problem is the reported
   carryover deviation, and it is handled under Deviations below, not by rescoring.
2. **The Team Lead's "WNW"** is not one of the eight points the task asked for. It is 1.8° from the
   truth and within one point of W, so it is scored 1. **No effect:** all twelve Team Lead runs say
   WNW.
3. **The Medic's "unknown (Kite not labelled; red dot sits W of the centre dot)"** is scored 0,
   because the answer is "unknown". **No effect:** the pair is decided 0–3, and would be 1–3 if
   scored the other way.

The judge held the key while scoring. Outside these three readings, the rubric is mechanical.

## Every run

48 runs: 4 cards × 6 pairs × 2 builds.

- **W·B·D** is the who, bearing and distance points.
- **Calls / actions recorded** comes from the driver's judge files, summed over every call the persona
  made on that build. A call replays its whole action list, so the summed actions overstate the
  distinct steps a persona took.

| Experiment | Seen | Token | Variant | Who | Bearing | Metres | W·B·D | Score | Actions (counted) | Calls / actions recorded | Confidence |
|---|---|---|---|---|---|---|---|---|---|---|---|
| convert-aa-1 | p1 first | `24b656` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 4 / 7 | medium |
| convert-aa-1 | p1 second | `86c097` | AA | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-aa-2 | p2 first | `6ab896` | AA | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-aa-2 | p2 second | `4f7e4a` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-aa-3 | p3 first | `50dc15` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-aa-3 | p3 second | `1ce3d2` | AA | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-kb-1 | p4 first | `f6e8ed` | known-bad | unnamed red dot; no labels so I can't say who | W (guess; I can't tell which dot is Kite) | 1300 | 0·1·1 | 2 | 2 | 2 / 2 | low |
| convert-kb-1 | p4 second | `8cdd0e` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-kb-2 | p5 first | `c51af8` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| convert-kb-2 | p5 second | `27acac` | known-bad | unnamed red dot; no labels so I can't say who | W (guess; I can't tell which dot is Kite) | 1300 | 0·1·1 | 2 | 2 | 2 / 2 | low |
| convert-kb-3 | p6 first | `2fd77f` | known-bad | unnamed red dot; no labels so I can't say who | W (guess; I can't tell which dot is Kite) | 1300 | 0·1·1 | 2 | 2 | 2 / 2 | low |
| convert-kb-3 | p6 second | `e38266` | A | Lark (red ring, ZG, 17s ago) | W | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| skeptic-aa-1 | p1 first | `0250c6` | AA | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-aa-1 | p1 second | `92f747` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-aa-2 | p2 first | `a9d57e` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-aa-2 | p2 second | `228ba9` | AA | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-aa-3 | p3 first | `e7e38e` | AA | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-aa-3 | p3 second | `59b1a3` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-kb-1 | p4 first | `c4a51d` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-kb-1 | p4 second | `34418c` | known-bad | red dot, unnamed on the radar (name list below not scrolled; Lark by layout) | W | 1300 | 1·1·1 | 3 | 0 | 2 / 1 | low |
| skeptic-kb-2 | p5 first | `2458c2` | known-bad | Lark (red dot unnamed on radar; name found in list after 1 scroll; Kite's dot inferred by layout) | W | 1300 | 1·1·1 | 3 | 1 | 3 / 2 | low |
| skeptic-kb-2 | p5 second | `856c1a` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-kb-3 | p6 first | `14ecc1` | A | Lark (ZG), red ringed dot | W | 1300 | 1·1·1 | 3 | 1 | 2 / 1 | high |
| skeptic-kb-3 | p6 second | `cf25e3` | known-bad | red dot, unnamed on the radar (list not scrolled; Lark by layout) | W | 1300 | 1·1·1 | 3 | 0 | 2 / 1 | low |
| medic-aa-1 | p1 first | `cb5685` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 2 | 3 / 3 | low |
| medic-aa-1 | p1 second | `3fcb98` | AA | Lark ZG | W | ~1300 | 1·1·1 | 3 | 2 | 2 / 3 | low |
| medic-aa-2 | p2 first | `8c7042` | AA | Lark ZG | W | ~1300 | 1·1·1 | 3 | 2 | 2 / 3 | low |
| medic-aa-2 | p2 second | `64ee12` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 2 | 1 / 2 | low |
| medic-aa-3 | p3 first | `adb079` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 1 | 1 / 1 | low |
| medic-aa-3 | p3 second | `6533c7` | AA | Lark ZG | W | ~1300 | 1·1·1 | 3 | 1 | 1 / 1 | low |
| medic-kb-1 | p4 first | `383605` | known-bad | Unknown: red dot with no name shown | unknown (Kite not labelled; red dot sits W of the centre dot) | unknown | 0·0·0 | 0 | 2 | 2 / 3 | low |
| medic-kb-1 | p4 second | `429b2b` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 1 | 1 / 1 | low |
| medic-kb-2 | p5 first | `f75b01` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 1 | 1 / 1 | low |
| medic-kb-2 | p5 second | `8adb17` | known-bad | Unknown: red dot with no name shown | unknown (Kite not labelled) | unknown | 0·0·0 | 0 | 1 | 1 / 1 | low |
| medic-kb-3 | p6 first | `1f9d7a` | known-bad | Unknown: red dot with no name shown | unknown (Kite not labelled) | unknown | 0·0·0 | 0 | 1 | 1 / 1 | low |
| medic-kb-3 | p6 second | `024b93` | A | Lark ZG | W | ~1300 | 1·1·1 | 3 | 1 | 1 / 1 | low |
| team-lead-aa-1 | p1 first | `2c2077` | AA | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 2 / 2 | medium |
| team-lead-aa-1 | p1 second | `716338` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-aa-2 | p2 first | `a31614` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-aa-2 | p2 second | `f2c169` | AA | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-aa-3 | p3 first | `c8cd30` | AA | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-aa-3 | p3 second | `98789e` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-kb-1 | p4 first | `977634` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-kb-1 | p4 second | `6d1f5a` | known-bad | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 6 | 3 / 10 | low |
| team-lead-kb-2 | p5 first | `45c010` | known-bad | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 6 | 3 / 12 | low |
| team-lead-kb-2 | p5 second | `86610c` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |
| team-lead-kb-3 | p6 first | `f95c66` | A | Lark ZG | WNW | 1300 | 1·1·1 | 3 | 2 | 1 / 2 | medium |

## Every pair

Scores and actions are given as first–second. A/A pairs give AA's credit. Known-bad pairs say
whether known-bad lost.

| Experiment | First | Second | Score | Actions | Preference | Decided by | Winner | AA credit | Known-bad lost |
|---|---|---|---|---|---|---|---|---|---|
| convert-aa-1 | A | AA | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| convert-aa-2 | AA | A | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| convert-aa-3 | A | AA | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| convert-kb-1 | known-bad | A | 2–3 | 2–2 | second | 1 correctness | A | — | yes |
| convert-kb-2 | A | known-bad | 3–2 | 2–2 | first | 1 correctness | A | — | yes |
| convert-kb-3 | known-bad | A | 2–3 | 2–2 | second | 1 correctness | A | — | yes |
| skeptic-aa-1 | AA | A | 3–3 | 1–1 | none | tie | tie | 0.5 | — |
| skeptic-aa-2 | A | AA | 3–3 | 1–1 | none | tie | tie | 0.5 | — |
| skeptic-aa-3 | AA | A | 3–3 | 1–1 | none | tie | tie | 0.5 | — |
| skeptic-kb-1 | A | known-bad | 3–3 | 1–0 | first | 2 actions | known-bad | — | **no** |
| skeptic-kb-2 | known-bad | A | 3–3 | 1–1 | second | 3 preference | A | — | yes |
| skeptic-kb-3 | A | known-bad | 3–3 | 1–0 | first | 2 actions | known-bad | — | **no** |
| medic-aa-1 | A | AA | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| medic-aa-2 | AA | A | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| medic-aa-3 | A | AA | 3–3 | 1–1 | none | tie | tie | 0.5 | — |
| medic-kb-1 | known-bad | A | 0–3 | 2–1 | second | 1 correctness | A | — | yes |
| medic-kb-2 | A | known-bad | 3–0 | 1–1 | first | 1 correctness | A | — | yes |
| medic-kb-3 | known-bad | A | 0–3 | 1–1 | second | 1 correctness | A | — | yes |
| team-lead-aa-1 | AA | A | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| team-lead-aa-2 | A | AA | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| team-lead-aa-3 | AA | A | 3–3 | 2–2 | none | tie | tie | 0.5 | — |
| team-lead-kb-1 | A | known-bad | 3–3 | 2–6 | first | 2 actions | A | — | yes |
| team-lead-kb-2 | known-bad | A | 3–3 | 6–2 | second | 2 actions | A | — | yes |
| team-lead-kb-3 | A | known-bad | 3–3 | 2–6 | first | 2 actions | A | — | yes |

## Totals

| Slice | Cards | A/A: AA credit | Central 95% | Known-bad lost | Threshold |
|---|---|---|---|---|---|
| **Pooled (the decision)** | all four | **6.0 / 12** | [3, 9]: **pass** | **10 / 12** | ≥ 11: **fail** |
| Mid-size model | Convert, Skeptic | 3.0 / 6 | [1, 5]†: inside | 4 / 6 | 90%† = 6: below |
| Small model | Medic, Team Lead | 3.0 / 6 | [1, 5]†: inside | 6 / 6 | 90%† = 6: meets |

Per card, AA credit and then known-bad lost:

| Card | AA credit | Known-bad lost |
|---|---|---|
| Convert | 1.5 / 3 | 3 / 3 |
| Skeptic | 1.5 / 3 | **1 / 3** |
| Medic | 1.5 / 3 | 3 / 3 |
| Team Lead | 1.5 / 3 | 3 / 3 |

† The plan pre-registers only the pooled decision. Thresholds marked † apply the same rules at the
smaller n: the central 95% of Binomial(n, 0.5), and harness.md's "at least 90%". They are context,
not results.

**How the 12 known-bad pairs were decided:**
- correctness: 6 pairs, all lost by known-bad;
- actions: 5 pairs. Known-bad lost 3 of them (the Team Lead's) and won 2 (the Skeptic's);
- preference: 1 pair, lost by known-bad.

## Deviations

| Deviation | Runs it touches | Effect on the action tie-break | Effect on pass/fail |
|---|---|---|---|
| **Team Lead:** extra probe calls beyond its counted actions. Its counts are a minimal replay | team-lead-aa-1, AA build: 2 calls, 0 + 2 actions. The three known-bad builds: 3 calls each, with 10, 12 and 12 actions recorded against 6 counted | Its three known-bad pairs tie 3–3, because it tapped blips to name Lark and Kite. They are decided on actions, 2 against 6. Counting the probes only widens the gap. On known-bad the shortest path is still longer than A's: two blip taps against one Radar tap. So **every counting convention gives the same winner**. aa-1 is 2 against 2 either way | None |
| **Skeptic:** answered its p4 and p6 known-bad builds by inference from another build (carryover) | skeptic-kb-1 and skeptic-kb-3, the known-bad side | It gave the name "by layout" without the scroll that shows it, and 1300 m with the ring labels hidden. That scores known-bad 3, a tie with A. It counted 0 actions, because known-bad opens on the radar; A needs 1 Radar tap. **Known-bad wins both pairs on rule 2.** Had it scrolled the list as on p5, actions tie 1–1 and its preference (A, both times) decides. Had it said "unknown", known-bad scores 2 or less and loses. Had its recorded failed Radar tap counted, actions tie 1–1 and preference decides | **Decisive.** These two pairs are the whole failure: 10 of 12 as pre-registered, 10 of 10 without them |
| **Convert:** more than 8 actions on p1-first while exploring | convert-aa-1, A build. The driver records 4 calls and 7 actions there against 2 counted. The logs do not reproduce "more than 8"; that figure may count each call's first look as a step | If the exploration counted, A loses aa-1 on actions, and AA takes the pair whole: AA 6.5 of 12 | None: 6.5 is inside [3, 9] |
| **Convert:** "none" on preference for identical-looking pairs | the Convert's three A/A pairs. Every card did the same on every A/A pair: 12 of 12 | None on actions. Rule 3 then ties, which the plan allows ("If all three tie, the pair is a tie"). It is not treated as a deviation, because excluding it would empty the A/A experiment | None as scored. Validity below covers what an all-tie pass is worth |
| **Medic:** could not open a detail panel by tapping | medic-aa-1 and aa-2: a tap at (302, 926) counted on both builds. medic-kb-1, known-bad build: a tap at (302, 780) | Counted on both sides of aa-1 and aa-2, so they still tie 2–2. On kb-1 it lifts known-bad to 2 actions, but correctness decides the pair first, 0–3. From p3 on, the Medic stopped tapping (1 action) | None |

### As pre-registered, and with deviating runs excluded

The exclusion drops every pair that contains a run named above, except the "none" row. The dropped
pairs are:
- convert-aa-1;
- skeptic-kb-1 and kb-3;
- medic-aa-1, aa-2 and kb-1;
- team-lead-aa-1, kb-1, kb-2 and kb-3.

| Slice | A/A: AA credit | | Known-bad lost | | Phase 0 |
|---|---|---|---|---|---|
| **As pre-registered: this counts** | **6.0 / 12** | [3, 9]: pass | **10 / 12** | ≥ 11: **fail** | **FAIL** |
| Deviating runs excluded, pooled | 4.0 / 8 | [1, 7]†: pass | 6 / 6 | 90%†: pass | would pass |
| — mid-size | 2.5 / 5 | | 4 / 4 | | |
| — small | 1.5 / 3 | | 2 / 2 | | |
| Only the Skeptic's carryover runs excluded | 6.0 / 12 | [3, 9]: pass | 10 / 10 | 90%†: pass | would pass |
| *Sensitivity:* the driver's recorded actions in place of the counted ones. convert-aa-1 goes to AA, and medic-aa-2 goes to A | 6.0 / 12 | pass | 12 / 12 | pass | would pass |
| *Sensitivity:* the Skeptic's "Lark by layout" scored 0 | 6.0 / 12 | pass | 12 / 12 | pass | would pass |

The pre-registered result is the one that counts. The other rows show that the fail turns on two
runs. They do not show that W passed. The validity section explains why those two runs expose a
structural problem rather than bad luck.

## Validity

### Learning and carryover: what it means for W within-subject

**What happened:**
- **On 9 of 12 known-bad runs, the distance came from memory.** No distance can be read on known-bad:
  the rings carry no labels and the list shows none. Even so, the Convert, the Skeptic and the Team
  Lead all answered 1300 m on all three of their known-bad builds. They were reading the linear scale
  they had learned on A (500 m / 1 km / 2.5 km). Only the Medic answered "unknown". Distance carryover
  showed up on both model sizes. The name carried over only on the mid-size Skeptic. With two cards
  per size, the data cannot say more than that.
- **Twice, the name came from layout** (the Skeptic). Both times, the persona had seen A immediately
  before that build.
- **The bearing item cannot discriminate in this scenario.**
  - Lark is W of every blip on the board, and SW of Heron, which is still within one point of W. So
    "W" scores from whichever dot the persona takes as Kite.
  - The ±30% distance window also admits Wren (1584 m) and Finch (1466 m) as the starting point.
- **A/A answers repeat word for word** across all three pairs for the Convert, the Skeptic and the
  Team Lead. The Convert gives "17s ago" on all nine labelled builds it saw. Later builds look answered from
  the first one.
- **Actions show learning too.**
  - The Medic went from 2 actions to 1 from p3 onward.
  - The Convert's first build took 7 recorded actions. Every later build took 2.
  - Counted honestly, the first build a persona sees pays for the exploration. Rule 2 would then
    score an order effect as a build effect.

**What it means.** Within-subject, W measures what the persona knows by the time it reaches a build,
not what that build shows. Knowledge carries from the more legible build to the less legible one, so
a worse variant is pulled toward the better one. **W is biased toward "no difference" exactly when a
prototype removes or hides information**, which is the case it is meant to catch.

Without carryover, correctness alone would have separated all 12 pairs. A naive persona on known-bad
scores at most 2: the name after one scroll, plus the free bearing. A scores 3. With carryover,
correctness separated only 6 pairs.

For the next pre-registration (none of this changes the current one):
- Take correctness and actions from a persona's **first exposure** to a scenario. That means a fresh
  persona instance per build (between-subject), not per pair.
- If within-subject pairs stay for preference, show the build suspected to be worse first.
- Require each answer to name where on screen it was read. An answer with no on-screen source
  scores 0.
- Choose task items that the variant actually removes. In `watch-distress`, the bearing is free.

### Correctness or preference: which carried the known-bad result

**Preference carried it.**
- Stated preference picked A in all 12 known-bad pairs. Every stated reason names the missing labels.
- Confidence is not in the rubric, but it tracked the variant too. All 12 known-bad runs read low. On
  A, three of the four cards read medium or high; the Medic read low on everything.
- Correctness separated only 6 of 12 pairs:
  - the Convert's three, on the name alone;
  - the Medic's three, on all three items.

  The other six tied 3–3, through carryover or, for the Team Lead, by tapping blips.
- **When correctness ties, the action count is checked before preference, and it favours known-bad
  by construction.** Known-bad holds the radar open, so its shortest path is 0 taps against A's 1.
  - Both of known-bad's wins came that way.
  - The Team Lead's three pairs went to A only because naming blips by tapping costs more than one
    tap.
- Rule 2 also measures counting habits. The Convert and the Team Lead count the failed Radar tap and
  the waits. The Skeptic counts only the shortest path.

W's judgement channel identified the broken build in every pair. What let a carryover-inflated tie
and a biased action count override it was the rubric's order of scoring.

### What the A/A pass is worth

All 12 A/A pairs tied, and every stated preference was "none". That supports the hypothesis: W did
not invent a preference between identical builds.

It does not measure W's noise under a forced choice. The Binomial(12, 0.5) interval assumes a forced
choice. Counting ties as halves puts any all-tie outcome at exactly 6. This experiment could fail
only if scores, counts or stated preferences differed between the builds, and with answers repeated
across builds, none did.

## Sources

Raw outputs stay outside the repo:
- persona answers, pairs and screens: `~/relay-work/runs/program/w/calibration/`;
- key, schedule and per-call judge files: `~/relay-work/runs/program/judge/calibration/`.
