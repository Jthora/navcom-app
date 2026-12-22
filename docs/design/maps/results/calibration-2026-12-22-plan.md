# Calibration of instrument W: pre-registration, 2026-12-22

Written before the first run. Nothing below changes after it (harness.md, Calibration step 1).

**Hypothesis.** The persona instrument W can tell a broken map from a working one (known-bad loses
in at least 11 of 12 pairs). It does not invent a difference between two identical builds (A/A: AA
wins between 3 and 9 of 12 pairs, the central 95% of Binomial(12, 0.5)). If either fails, W and X
are cut back to deterministic tasks, and the program says so (plan §6R, Phase 0 gate).

**Build.** `maps/program` at `6e528f83`, which is `relay/integration` `0e52c0bf` plus the program's
files. The app is unchanged. Served from `web/build`.

**Scenario.** `watch-distress`, a watch board in Midtown:
- six sharing operators;
- one in Distress (Lark, at Hudson Yards);
- one not sharing (Quiet);
- the viewer is the watch-holder, Vale.

**Cards: 4.** These are a reduced panel for this machine's 8 GB. The plan's Convert and Skeptic
always sit on the panel.
- The Convert and the Skeptic run on the mid-size model.
- The Medic and the Team Lead run on the small model.
- Results are reported per model size and pooled (harness.md step 5).

**Design.**
- Per card: 3 A/A pairs and 3 A/known-bad pairs.
- Each pair is blinded under fresh tokens, and order is counterbalanced across cards and runs.
- n = 12 pairs per experiment.
- **All runs use `--pixel-only`.** People read pixels, and the snapshot keeps labels that known-bad
  hides visually.
- Shaper: `cdp`. Timing is not judged here; only task answers and preferences are.

**Task, asked identically of both builds in a pair.** *"Somebody on this board is in Distress.*
1. *Who is it?*
2. *From Kite, which way are they (one of the eight compass points)?*
3. *Roughly how far are they from Kite, in metres?*
4. *How sure are you?"*

Truth comes from the scenario's own geometry, written to the judge's files by the driver, never to
the persona.

**Rubric, per run.**
- **Correctness score, 0–3:**
  - who correct (1);
  - bearing within one compass point of truth (1);
  - distance within ±30% of truth (1).
- **Actions used**, as a count.
- **Stated confidence:** low, medium or high.

**Rubric, per pair.** The winner is decided by each rule in turn, until one separates the runs:
1. the higher correctness score;
2. fewer actions;
3. the persona's stated preference between first and second, with its reason.

If all three tie, the pair is a tie. A tie counts as half a win for each side.

**Decision thresholds.**
- **A/A passes** if AA's wins (ties as halves) lie in [3, 9] of 12.
- **Known-bad passes** if known-bad loses at least 11 of 12 pairs, a tie counting as not lost.
- **Phase 0 passes only if both pass.**

**Blind token map.** sha256 `4fa5c4c7a2d2a951cafb4a3c357363f70132788b39be04a5621d419ea3a46304`,
held under the judge's directory, outside every persona's directory.
