# Owner sitting 1: the map program's Phase 1 decisions

**2026-12-22.** Every question below is the owner's, with its options, what each costs, and what the
program does under each. The **recommended** option is marked, with its source. Evidence lives in
`foundations/S2-S3/` (twelve audits, the reconciliation, S2 and S3 decision memos at revision 2, four
skeptics' reviews), `research/`, `results/` and `decision-log.md`.

**How to answer.**
- Accept every recommendation, or name the ones you want otherwise, e.g. "all, except S2-Q3 → A".
- Anything left unanswered stays open, and the program does not act on it.

---

## Where things stand

| | |
|---|---|
| **Fix lane** | `maps/fix-lane`: 36 commits on `relay/integration`, every one with a test, verified: <ul><li>svelte-check: 0 errors;</li><li>web unit: 2,049 / 2,049;</li><li>core: 1,682 / 1,682;</li><li>watchtower: 621 / 621;</li><li>map and Distress e2e: 298 passed;</li><li>budget: pass.</li></ul> Not pushed, not deployed |
| **Landing blocker** | **S-6, one clock inside an event.** The Distress clock commit `9f2171c8` corrects `created_at` but not the times sealed inside the payload. The fix lane must not reach `main` until S-6 is built (S2 memo §1.4). This is not a question; it is why landing waits |
| **Foundations** | S2 (freshness and dating) and S3 (position) are each decided except for the questions below, both at revision 2 after two skeptics each |
| **Persona instrument W** | **Failed its pre-registered calibration**: known-bad lost 10 of 12 pairs, against 11 needed. It is cut back; no decision uses it |
| **Cost** | 60-odd agent runs so far. The fix lane is at 10 of its 12-run cap (stop-and-report reached) |

---

## A. Decide now: these unblock the next work

**A1. The release line (S2-Q5, plan 7.3, M16).**
- **The situation.**
  - navcom.app serves `main` at `273b3cc`, built 2026-11-17.
  - The Redmi runs `relay/android-field-native` (`827a58f`).
  - The work lives on `relay/integration` and on these `maps/*` branches.
  - Fixes reach nobody until there is one line.
- **A. Move it into Phase 1** *(recommended by S2)*:
  - merge `relay/integration`, then the fix lane once S-6 lands, into `main` on a named date;
  - accept the RC12 restate quirk on old boards until then.
- **B. Keep it in Phase 2:** nothing in the fix lane reaches the site or the app before then.

**A2. Push the program's branches to the public repo** (`maps/program`, `maps/fix-lane`), so the Dev
session can build on them.
- **What they contain:**
  - docs: the audit, the plan, research, audits, memos, the decision log;
  - code: the fixes and the harness.
- **One consideration.** The decision log records this phone's model, Android version and app permission
  states.
- **A. Push both** *(recommended)*.
- **B. Push the fix lane only.**
- **C. Hold both.**

**A3. Raise the fix lane's cap from 12 to 30 runs.** Queued:
- the reconciliation's Tier 1 and 2 items not yet fixed (17 and 30);
- S-6;
- the S2/S3 implementations;
- the watch-key retirement still on the raw clock.

Options:
- **A. Raise to 30** *(recommended)*.
- **B. Raise to 20.**
- **C. Hold at 12.** The lane stops.

**A4. The devices (S3-O9, S2-Q7).**
- **Was the Redmi's location grant intended?** It changed from `granted=false` (10:41) to
  `granted=true, USER_SET` (13:25). Nobody on this machine tapped the phone. The likeliest cause is this
  session's 10:41 reload raising the dialog unprompted (LC6, live on the device), and somebody answering it
  on the phone.
  - **A.** Yes, keep it.
  - **B.** No: you revoke it in Settings → Apps → NavCom → Permissions. This machine does not change a
    phone's settings.
- **The state-changing measurements**, DM8–DM25 in reconciliation §5. They grant permissions, change the
  phone's clock and airplane mode, reset battery stats, and log fixes.
  - **A.** Authorise DM12 (real GPS wander) and DM9/DM10 (which clock a fix uses; callbacks while still)
    now *(recommended by S2 and S3)*.
  - **B.** Authorise all of them.
  - **C.** None yet.

**A5. Two existing escalation paths on the box** (found by S2's revision, in code, pre-existing). In each,
the agent can acknowledge a Distress while nobody is paged:
- (a) a Distress heard only on a relay the executor does not hear;
- (b) the executor down while a phone's copy of the watch state is still fresh.

Both end at the phone's "nobody answering" at 600 s, so invariant 2 holds. But for up to 10 minutes the
operator reads "getting through" while no human has been woken.
- **A. Make it Tier 1** for the Dev session and the box, ahead of map work *(recommended)*.
- **B. Schedule it with S2's box changes.**
- **C. Accept and document it.**

---

## B. Safety semantics on the Distress path

**B1. A silenced Distress across retries.** Today each new attempt sounds the alarm again.
- **A. Keep it.** Every attempt sounds.
- **B. A silence holds** for that Distress's card (600 s joining window).
- **C. A silence holds, but a new position or a new attempt after 120 s sounds once.**

No recommendation: this is a human-factors call between alarm fatigue and a missed Distress.

**B2. A notice retold more than 60 s after it was first said is refused by strfry.** This predates the
program.
- **A. Change the spec so a retell is a new notice**, signed when it is sent *(recommended)*.
- **B. Keep the spec;** late retells fail with the cause named.

**B3. A wipe in one tab while another tab is sending a Distress.** Today a wipe clears the map's memory in
every tab, but not the other tab's operator session, because clearing it could cancel a Distress being
sent there.
- **A. Leave the other tab's session alone until its Distress ends**, then clear it *(recommended)*.
- **B. Clear it at once.** A Distress in flight in that tab may stop.

---

## C. S2: freshness and dating (memo revision 2)

**C1 (S2-Q1). The corrected clock.**
- **A. Correct Distress only.**
- **B. Every ephemeral stamp, with S-6** *(recommended)*. This is as built.
  - It closes RC8: refused presence and check-ins on a slow phone.
  - It removes a skew fingerprint.
  - S-6 is part of it, not an option.
- **C. Measure and warn, never correct.** The operator fixes the setting; until then a Distress is
  refused, with the cause named.
- **May the Android app read navcom.app's clock?** It needs `Access-Control-Expose-Headers: Date` deployed
  (already in `vercel.json` on the fix lane). Yes or no.

**C2 (S2-Q3). A peer's last-known mark on an operator's phone.**
- **A. Kept for the tab,** until reload, wipe, burn or stand-down. This is today, on the fix lane.
- **B. Gone at 180 s.**
- **C. Kept until the `until` they gave in their own presence** *(planner's lean)*. Its end is their own
  word.

**C3 (S2-Q4). map.md §9's freshness sentence, your text of 2026-11-03.** Fading is settled out by evidence:
it cannot meet the 3:1 floor, and still sharers age 74% of the time. The tone remains:
- **A. Stale in a cold tone** (silence is not a warning).
- **B. Stale keeps the warn tone.**

**C4 (S2-Q6). The relay runner runs `test:browser`** on every push to integration and publishes a receipt.
Its cost is measured first, on this machine.
- **A. Yes.**
- **B. No.** It runs before a push, and in M.

---

## D. S3: position (memo revision 2)

**D1 (O1). May a permission already granted place somebody without a press, for drawing only?** Fetches
still wait for a press.
- **A. Yes, in the browser and the app alike** *(recommended)*.
- **B. Never without a press, anywhere.**
- **C. The browser yes, the app never.**

**D2 (O2). The exact cadence.** Re-asks your 2026-11-03 decision: a 15 s look, a send past 15 m, a 4 min
still beat.
- **A. Keep the 15 s look; "moved" becomes the two raw accuracy circles plus speed** *(recommended)*.
  - A still sharer goes from 173 to 24 sends an hour in a canyon.
  - A holder with 20 out downloads 21 MB an hour instead of 69–81.
  - A walker lags 2 m more at p95.
- **B. A constant 15 s.** A holder with 20 out takes 104 MB an hour, past a 128 kbps plan, and a Distress
  shares those sockets.

**D3 (O3). A coarse quantum.** The 120 s clock is decided.
- **A. Stay at 120 s** *(recommended)*.
- **C. A 5–10 min quantum.** It hides more of a path, but the watch's coarse picture can be 10 minutes old.

**D4 (O5). "Within 500 m"**, and only if the keyed scheme finds nothing inside 500 m that passes. The rerun
predicts it will not.
- **A. Keep the public-grid stopgap plus the departure rule.** "Within 500 m" stays true.
  - It does not protect regular stops reached on foot: 47% pinned to 6 m in one night.
  - Nor the home over many nights: 15 m on a line after 30.
- **B. Ship the best keyed set inside the label.** The home line is at 37 m after 30 nights, and
  `what-leaves.md` says it misses its line.
- **(Implied C.) Widen the label to about 700 m** to admit a scheme that passes.

No recommendation: this is privacy against the label's honesty and its usefulness.

**D5 (O6). The departure rule for exact sharers too.**
- **A. No.**
- **B. Yes, the same hold** *(recommended)*.
  - The first exact fix goes 100–400 m from the start.
  - A Distress, Assist, Query or check-in goes at once with the exact fix.

**D6 (O7). "In a Distress, send my exact position", chosen at sign-on.**
- **A. No** *(recommended)*. A Distress goes at the chosen precision.
- **B. Offered at sign-on, off by default.** An exact fix in a Distress beside the held cell gives a hostile
  holder the secret edges around that place.

**D7 (O4, returned to you).** "Exact" is dropped from readouts; that part is decided. The memo would have
settled the rename of the *Exactly* choice with the persona instrument, which is now cut.
- **A.** Keep the name *Exactly*.
- **B.** Rename it to *Precisely, as the phone reads it*.
- **C.** Rename it to *Fine*.

---

## E. The persona instrument

**E1. Recalibrate a redesigned W?**
- **The redesign:**
  - between-subject: a fresh agent per build, so nothing carries over;
  - scored on correctness only, with no action tie-break (it rewarded a build for hiding its controls);
  - pixel-only.
- **The cost:** about 10–14 runs, with a new pre-registration, reported beside the failed one.
- **A. Yes**, before Phase 2's pilot items.
- **B. No.** The program runs on M, code and research only.

---

## F. Later sittings, not now

Phase 3 brings these questions:
- 1.4, street extracts beyond New York, with a monthly cost;
- 3.7, walking routes in the app;
- 5.1, coordinates on added places;
- B1, opening on your region instead of the whole Earth;
- 1.1, the grid's projection meeting the streets'. The research found Equal Earth and Mercator 43–177 px
  apart at city scale, and the options are a projection blend, a matched fade, or an explicit control.
