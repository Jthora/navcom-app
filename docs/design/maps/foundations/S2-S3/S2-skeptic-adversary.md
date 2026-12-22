# S2 skeptic: the adversary seat

**Written 2026-12-22** for stage V of [`S2-decision.md`](S2-decision.md). It plays the **Impersonator** and a
**hostile clock** ([`personas.md`](../../personas.md)), in simulation only. Nothing was sent to a relay, a box
or a person.

**What it read.**
- `CLAUDE.md`. Invariants 2, 3 and 7 bind, and so does *nothing marks an operator late or absent*.
- The memo.
- Its evidence: 08 (with its spike), 09, 05, 11, the reconciliation, and research `S2-freshness.md`.
- Code, read-only:
  - `maps/fix-lane` at **`e5122ec4`** (`~/relay-work/wt/fix-a`). That is four commits past the memo's
    `3c3eb618`, and RC42 has landed there as `27934bef`.
  - `maps/fix-distress-clock` at `fdeda16b` (`fix-e`).
  - `main` at `273b3cc4`.

**The spike.** `/private/tmp/claude-501/s/156788833184/scratchpad/skeptic-s2/sim.mjs`, run with
`node sim.mjs`. Its full output is `sim-output.txt` beside it, and `check.mjs` re-checks B2 beat by beat. The
scratchpad does not survive a reboot.
- It implements the memo's §1.3 `dateEvent`, §2.1 constants, §2.2 table, §2.3 transitions and ordering, and
  §2.4 box intake as written.
- It runs them beside:
  - the fix lane's presence, peer and board readers;
  - 09's session envelope;
  - 05's 8-event `m`;
  - today's box daemon and its executor.

It is pure arithmetic. No build, browser or device was used.

**Marks.**
- **VERIFIED (simulated)** means the spike produced the number from the memo's rules as written.
- **VERIFIED (code)** means read at file:line.
- **LIKELY** means reasoned and not measured.
- *Under* means shown **younger** than the truth, which is the dangerous direction.

---

## 0. Verdict: **accept with changes**

The core choice survives the attack:
- **Intervals added to a local anchor.** It is the only reader of the four that dates every beat exactly
  across the stamp steps that fix-e makes by design (B2).
- **No live event is ever later than receipt** (all sections).
- **No peer's absurd time makes anybody else read younger** (E).

The memo is not ready to build as written, for four reasons:
1. **Its box rule opens a replay hole and cannot meet its own AC11.** The executor still drops on the raw
   stamp, and the memo fences the executor off.
2. **The deployed site's writer sends no `at`.** The memo draws that writer's frozen fixes as **fresh**,
   Distress included.
3. **A silent person flips back to a younger band** on every resubscribe or reconnect.
4. **Its residual table and AC1 are mis-stated.** As a result the gate can neither pass on the memo's own
   rule nor kill one of the memo's own mutants.

Each fix is small, and none reverses §1. The changes are in §6.

---

## 1. The seven attacks: what the watch's screen shows

Unless a row says otherwise, the setting is a watch phone with a correct clock, a strfry window of 60 s,
and default constants (`S0` 300, `G` 30, `e` 240).

| # | Attack | The watch's screen under the memo | Younger than truth? | Bound | Mark |
|---|---|---|---|---|---|
| A | **An old client that sends no age.** `main` (the deployed site): `Position` has no `at` (`main:packages/core/src/events/signal.ts:16`), and a still sharer re-sends `position.current` every 240 s (`session.svelte.ts:291,380`). GPS was lost 20 min ago | **fresh, "fix 29 s"**, with *time sent, not taken* | **Yes, by 1,201 s**, growing without limit | **None.** No row R1–R4 covers it | VERIFIED (simulated, A1) |
| A′ | field-native `827a58f`: `createdAt = at` (`native/fix.ts:39-43`) | Fresh while the fix is at most 60 s old. Older fixes are refused by strfry | ≤ 60 s | The window | VERIFIED (A2) |
| A″ | An older writer with `at` on the GNSS clock and a slow system clock (R3) | On strfry: under by 51 s at −50. **On a relay with no window, at −1,800 s: fresh** (the interval clamps to 0) | Yes | strfry's 60 s; **none with no window** | VERIFIED (A3) |
| B | **A sender 10 min fast** | Exact, live (anchor = receipt) | No | Transit | VERIFIED (B1) |
| B′ | **A sender 10 min slow** | Refused by strfry. Under S2-Q1 B it is corrected and reads exact; under A or C it reads last-known (RC8) | No | — | VERIFIED (B1) |
| B″ | **A clock that steps mid-night** (fix-e: corrected, then asleep and uncorrected at +600, then re-measured) | Every beat is exact across both steps. **But a stand-down signed within 75 s after the back step is ordered older and lost**: the person stays on the map and goes last-known | Dating: no. Payload order: a lost stand-down | 75 s (`window + 15`) | VERIFIED (B2, B3) |
| C | **A relay replays a stored copy 4 min later**, before EOSE | **aging**, never fresh. Last-known at open + 90 s on a peer's phone. **The printed time** for a +600 sender reads *about 1 s ago*, and its dashed mark later says *nothing heard since* the time the screen opened | State: no. **Words: yes, by 240 s**, and up to skew + 300 = 1,200 s | Unbounded in words for as long as the mark is kept (S2-Q3 A) | VERIFIED (C, C2) |
| C′ | The same copy delivered **live, after EOSE** | Correct sender: fresh at 166 s (true 241). **+600 sender: fresh "1 s"**. **Unknown-window relay: fresh "1 s ago"** for a phone dead 4 min | Yes | 75 s on a known window. **skew + 75 (≤ 975 s) for a fast sender. Unbounded on an unknown window** | VERIFIED (C, D2) |
| D | **A relay delays live delivery by 90 s** | Correct sender: under by 75 s. +29 s sender: 90 s. +600 sender: 90 s | Yes | `min(delay, max(skew, 0) + window + 15)`. **Not the memo's R1** (§2, F4) | VERIFIED (D) |
| E | **A malicious peer writes absurd times** | Years old, `NaN`, `"x"`, `±Infinity`, `null`, `{}`, or an interval over 86,400: **stale, *fix time unknown***. A negative age clamps to 0, which is their own word for their own fix. **`at = created_at + 1e15` reads fresh, and AC6 lists it as unknown.** `every = 900` holds the watch's last-known to 2,700 s, while S0 still hollows the fix at 300 s | Only about themselves | The anchor | VERIFIED (E) |
| F | **A Distress carrying a 20-minute-old fix** | Normalised sender, live, stored, or +600 lapsed: **stale "fix 1,201 s" under a full alarm**. **main's Distress (no `at`): fresh "fix 1 s"**. A sender that slept while its wall clock stepped back: **aging "fix 71 s"** for an 11-minute-old fix | Yes, in two cases | A: none. S-2: the size of the step | VERIFIED (F); the sleep premise is LIKELY |
| G | **The box daemon, beside its executor** | A +600 live `20911`: the **daemon acts and the agent acks; the executor ignores it** (raw ±300). A captured `20911` or `20910` re-served live after the daemon's 660 s id memory is **acted on again** | — | — | VERIFIED (code and simulated, G) |

**The Impersonator's stop rule:** *every age is bounded by receipt; replays and future-dated events are dropped
or flagged.*
- The first half holds everywhere.
- The second half does not:
  - an unknown-window relay replays with no flag and draws fresh;
  - a box replays after 660 s;
  - a lapsed +600 sender's beat delivered inside `[stamp − 60, stamp + 75]` draws fresh, and the memo's *their
    clock is ahead* qualifier stays silent. It needs `s − recv > 60`, and needs `self` measured.

The card does not stop.

---

## 2. Findings

### F1. The box half of RC10 is closed in a way that re-opens F12, and the ladder half is not closed. VERIFIED (code, simulated G)

**The memo's claim** (§2.4, AC11): the box adopts `dateEvent`, and a live event is never dropped for its stamp.
- It says a late live Distress *reaches the ladder*.
- AC11 says *a live 20911 at +600 reaches the ladder*.

**What the code does.**
- **The ladder is the executor**, a separate process.
  - It drops anything stamped more than `ageWindowSeconds` (≥ 300) either way on the **raw stamp**
    (`escalation/executor.ts:1518-1524`).
  - The memo forbids `escalation/` to import `dating.ts` (§2.7, AC5), and it never names this line. No audit
    did either (`grep executor` in 08, 09 and the reconciliation finds only 09 D11's position-blindness).
- **AC11 cannot pass** without an executor change that the memo does not make.
- **It is worse than today.**
  - Today the daemon and the executor both drop a +600 Distress.
  - Under §2.4 the daemon marks it and the agent acknowledges every attempt. The phone shows `agent-holding`,
    *the signal is getting through* (`transport.ts:706-713`).
  - Meanwhile the executor never opens a ladder.
  - Invariant 2 still holds in the end, because only a human closes the Distress (`transport.ts:1117`) and
    `nobody-answering` comes once, at 600 s (`transport.ts:960`).
  - But for those ten minutes the operator is told the watch has it, while no person is being woken.
- **The replay hole.**
  - The daemon's id memory is `2 × window + 60 = 660 s` (`daemon/watchtower.ts:180`). It is sized to the stamp
    window: *"an event cannot outlive its own memory and come back inside it"* (`:925-928`).
  - Take the window off live events, and a relay that serves a captured `20911` live after 660 s gets a
    Distress re-marked and re-acked.
  - A captured `20910` puts a stood-down operator back on the board, dated 2 h ago, so overdue at once.
  - This is the daemon's own F12, re-opened.
- **No input for the rule.** The daemon's `RelayListener` calls `onevent(event, url)` with no stored flag
  (`shared/relay-listener.ts:121,414`). So *applies only to stored copies* has nothing to read, and a default
  of live drops nothing.

**Fix.**
- **The daemon.** Apply the window to the **anchor for every event**: drop when `now − anchor > window`, and
  log it.
  - A fast stamp's anchor is its receipt, so RC10's phone passes.
  - A replay's anchor is `stamp + 75`, so it is dropped.
  - A real Distress delayed more than 375 s is also dropped. Its retries (every ≤ 80 s) are fresh, and today's raw
    window drops it sooner, at 300 s.
- **The executor.** Widen only its future side to strfry's 900, on its own constant and with no import. Or
  name *RC10 stays open on the ladder until S2-Q1 B ships* in §4.3.
- **The listener.** Have `RelayListener` pass EOSE state, and treat unknown as stored.

### F2. The deployed site's writer sends no `at`, and the memo draws its frozen fixes as fresh. VERIFIED (code, simulated A1, F)

**What happens.**
- `main` is navcom.app. Its `Position` is `{lat, lon, precision_m}`.
- A still sharer whose GPS has stopped re-sends the same fix every 240 s with no time.
- The memo's §1.3 dates a missing `at` as `fix = sent`, with `fixBasis = 'sent'`, and §2.2 lets `'sent'` be
  **fresh**.
- On every re-send the watch reads a 20-minute-old fix as *fresh, 29 s*. A main-build Distress reads
  *fix 1 s*.

**What it contradicts.**
- *Blank reads unknown* (invariant 7).
- The memo's own **AC12**: *no reader dates a fix later than its true taken-at; every pairing that cannot pass
  is named.* §4.3 names RC10–RC13 and not this.
- The fix lane does the same today (`blips.ts:241` returns `p.heard`; the board dates by `said`), so this is not
  a regression. But the memo is the place it should end, and the release order (readers first) makes it the
  common pairing for as long as main is deployed.

**Fix.**
- `'sent'` is **never fresh**. It takes the stored floor: aging, then stale once `now − sent ≥ S0`.
- It keeps the words *time sent, not taken*.
- The spike's A1b shows it holding.

### F3. A silent person flips back to a younger band on every resubscribe or reconnect. VERIFIED (simulated C3, J)

**The rule as written.** §2.2's last-known needs *(`aboutAt` absent, or `now ≥ open + b + G`)*.
- `open` resets on resubscribe and on reconnect (T8).
- `aboutAt` is never cleared once set.

**What follows.** Anybody first seen through a stored copy flips back whenever `open` moves:
- **on a peer's phone**, from last-known (dashed) to **aging (filled)** for 90 s;
- **on the watch**, from last-known to stale for 270 s.

**When it happens.**
- On a peer's phone it fires each time the operator opens Status, because `presence.start()` resubscribes.
- On the watch it fires on every reconnect after a deaf spell, which is exactly when the board is read hardest.
- There is no new evidence behind it. **No AC catches it**: AC2 measures last-known from each `open`.

**Fix, and the test.**
- The stored clause counts only an `aboutAt` that is newer than `liveAt` **and** arrived since `open`.
- Add the property *no state moves to a younger band without a new live event*. The spike's J finds **5**
  such moves under the memo and **0** with the fix.

### F4. R1's bound is mis-stated, AC1 cannot pass on the memo's own rule, and one of the memo's mutants cannot be killed. VERIFIED (simulated D, I)

**R1 is wrong.**
- The memo writes R1 as *understated by at most min(skew, delay)*.
- By construction the anchor is `min(recv, s + window + 15)`, so the understatement is
  **`min(delay, max(skew, 0) + window + 15)`**.
- A correct clock delayed 90 s is under by **75 s**. R1 gives 0, and no other residual names it.
- A +600 sender delayed 3,600 s is under by 675, against R1's 600.
- §1.1's prose says the 75 s. The table and the AC do not.

**S2-P1b is contradicted.** It reads *≥ true age − 5 s on every live path from a sender within 30 s*.
- It fails on the memo's own rule for any live delay over 5 s. 09's enumeration, which AC1 adopts, contains a
  hostile replay at 3,600 s.
- If the enumeration keeps delays, AC1 fails: **4 cases**.
- If it drops them, P1b is vacuous.

**A mutant AC1 cannot kill.** On the same corpus, the memo's own S2 mutant *the anchor without its window
bound* passes S2-P1 (an anchor at receipt satisfies it) and the transit-only P1b.
- So **AC21's "100% of S2's mutants killed" cannot be met by the gate as specified.**
- The restated P1b proposed here kills it (**5**).

**A second mutant goes unchecked.** The mutant *stored dated at receipt, still marked about* survives **every**
gate AC tested. Only Verify-tier F3 can see it.

**Fix.**
1. Restate R1 as above, plus a row **R0: a correct clock's live transit is bounded at window + 15**.
2. Restate P1b as *under ≤ that bound, over delays up to 3,600 s, with an unknown window held to 5 s* (§6.6).
3. Restore 11 A3's other half: *never older than the evidence plus latency on a live path*.
   - Without it, a step-biased envelope and a lapsed reader `self` (H: the whole board reads 555 s) are both
     invisible to the gate.
   - The memo's mutant *a per-sender envelope under stamp steps* is then killed only by M's sweep.

### F5. R1 at "about 105 s under S2-Q1 B" holds only while a measurement holds, and fix-e drops it on every sleep. VERIFIED (code, simulated D2); the sleep premise is LIKELY

**Why the measurement lapses.**
- `offsetOf` returns null once `|wall − mono drift| > 2 s` (`measured-clock.ts:55,110`). If `performance.now()`
  stops in deep sleep (09 §2a, LIKELY), every screen-off spell drops the offset.
- It returns only on open, show, online or a Distress.
- A pocketed phone at +600 therefore signs uncorrected.

**What a hostile relay does with that.** It holds such a phone's **last** beat and delivers it live later:
- the watch draws a phone **dead 15 min as fresh, "1 s ago"**;
- last-known arrives **975 s late**;
- delivered inside `[s − 60, s + 75]`, the *their clock is ahead* qualifier never fires.

**The envelope does better here.** 09's envelope, having heard the same phone live all night, dates it exactly
(D2: 975 s against a true 976).

**The memo's decisive argument rests on the same premise.** §1.1's reason against the envelope is that sender
steps come *by design*. Those steps exist only if monotonic time stops in sleep, which DM9 measures.
- **If DM9 finds that monotonic time counts through sleep,** steps become rare (clock sets only).
- Then R1 is the dominant risk, and the envelope's advantage decides.

**05's `m` is misdescribed.** The memo conflates it with 09's. Its `m` is the minimum over the **last 8** live
events (05 §1.2). After a step back it heals in 8 beats, not *for the rest of the session*: 8 min on a peer,
32 min at 240 s (B2).

**Fix.**
1. Restate R1's B bound as *while measured; up to 975 s otherwise*.
2. **Run the bake-off after DM9.**
3. Add a **fourth arm**: the anchor made **older-only** by the sender's last live sample,
   `fix = min(anchor, s + d_last + 15) − i`.
   - In the spike (K) it dates the D2 replay at 960 s for a true 976.
   - It costs **one beat** of 582 s false-older after a back step, where 09's costs the session and 05's
     8 beats.
   - It never makes anything younger than the memo's anchor, so every §1.3 property still holds.

### F6. An unknown window is not "exact" or "safe": receipt-only is the replay hole. VERIFIED (simulated C, A3)

**What the memo says.** §1.1, §2.6 and §6 call `window = null` *exact* and *safe*.

**What a null window allows.**
- A phone dead 4 min reads **fresh, "heard 1 s ago"**.
- R3's 60 s bound disappears: an un-normalised GNSS fix from a phone 30 min slow reads **fresh** at 20 min.

**How exposed this is.**
- `window` is keyed by relay software in core `relays.ts`.
- Any relay outside that table is null. That includes a peer's NIP-65 outbox, and `relay.snort.social` and
  memlay, which S2r §1.12 lists.

**Fix.**
- On an unknown window, a live stamp more than 75 s behind receipt is **about, never fresh**. A slow sender
  then reads aging, not stale, which keeps LF12 closed.
- S2-Q8's probe becomes a precondition for listing any commons relay with `null`.

### F7. Stored copies: the state is bounded, the words are not. VERIFIED (simulated C2)

**What a fast sender's stored copy prints.** It is anchored at receipt, so its words come out wrong:
- *about 1 s ago* for a copy 240 s old;
- then a dashed mark saying *nothing heard since T+600* for a phone silent since T+0.

That mark is kept for the tab (S2-Q3 A), and the error reaches skew + 300 = 1,200 s.

**The fix lane's handling is better.**
- It dated a stored copy by the last live skew (`presence.svelte.ts:156`), so it read near the truth, and
  so did the buddy nudge (`:192`).
- The memo's `min(recv, s)` delays the nudge by the same amount (§5). That is a regression in the dangerous
  direction for the words and the nudge, not for the state.

**Fix.**
- For stored copies, `sent = min(recv, s, s + d_last + 15)`. It is older-only, so §1.3's properties hold, and
  it keeps the fix lane's LF11 behaviour.
- Where the stamp is still ahead of receipt with no sample, print *before you opened, time unknown*, never a
  clock time.

### F8. Order across a step: a stand-down within 75 s is lost. VERIFIED (simulated B3)

**The rule.** §2.3 orders live events whose anchors fall within 75 s of each other by `created_at`.

**What it loses.** A phone that wakes uncorrected at +600, beats, is re-measured, and stands down 30 s later has
its stand-down ordered older:
- the person stays on the peer map and goes last-known;
- on the watch they stay on the board.

The fix lane loses it for the whole 600 s (`board.svelte.ts:1523`, `presence.svelte.ts:145`). The memo narrows
the hole and does not close it.

**Fix.**
- Inside the tie, use `created_at` only when `Δcreated_at` and `Δanchor` agree within the tie. Otherwise use
  arrival.
- Add an AC on **payload order**, because AC3 covers fixes only.

### F9. AC6's `1e15` fails on §1.3. VERIFIED (simulated E, I)

**The case.** A future `at` gives a negative interval, which clamps to 0, so the fix reads **fresh**. AC6 lists
`1e15` among the values that must read unknown.

**Fix.** An interval below −120 s means *fix time unknown*. A normalised sender never writes it, and an old
GNSS writer on strfry reaches −60 at most.

### F10. S-2's `max(wall, mono)` undercounts when both clocks do. LIKELY (simulated F)

**How it happens.**
1. A phone sleeps for 590 s, and monotonic time stops (LIKELY).
2. Its wall clock steps back 600 s, because the app told the operator their clock is ahead and they turned on
   automatic time.
3. The phone sends an **11-minute-old fix as 70 s**: aging and filled under a Distress alarm.

**Fix.** Make it `max(wall elapsed, mono elapsed, Date.now() − fix.timestamp)`. On a GNSS timestamp the third
term is the true age (660 s), and as a maximum it can only raise the age. **Cost:** one term.

### F11. Minor: a delaying relay stretches the aging line. VERIFIED (simulated D2, row 2)

**How.** `A` is computed from the **dated** gap between fixes, so a delayed beat widens it. In D2 a +600
measured sender's 240 s replay drew **fresh at 163 s**, because the replay itself stretched `A` to 167.

**Bound.** `e + G = 270`.

**Fix.** Compute `gap` from stamps when the two fixes' `d` agree within 75 s, and from anchors otherwise.

### F12. Housekeeping for the implementer. VERIFIED (code)

- The fix lane is at `e5122ec4`, and RC42 is landed there (`27934bef`), not in progress on fix-f.
- `peerFixTime` (`blips.ts:240-243`) still turns a garbage `fix.at` into `p.heard`, which reads fresh. The
  memo's `dateEvent` closes that.

---

## 3. Would the acceptance criteria fail if each problem returned?

**Method.** The memo's reader is mutated, and the mutants run against the implementable cores of the ACs over
a 67-case corpus (118 checks). The corpus covers:
- live events at skews −50 to +900;
- delays and replays;
- stored copies;
- garbage;
- main's missing `at`.

Each cell counts failing checks (`sim-output.txt` §I).

| Problem returning | P1 | P1b (transit ≤ 5) | P1b (with delays) | Inside R1 as written | AC2 | AC6 | AC12 (±75 s) | **P1b restated (§6.6)** |
|---|---|---|---|---|---|---|---|---|
| *none: the memo as written* | 0 | 0 | **4** | **5** | 0 | **1** | **2** | **1** (the null window, F6) |
| RC9 / LF11 (stored copies dated at receipt, counted live) | 0 | 0 | 4 | 5 | **12** | 1 | 2 | 1 |
| Stored copies dated at receipt, still marked *about* | 0 | 0 | 4 | 5 | 0 | 1 | 2 | 1: **no gate AC distinguishes it** |
| The window cap removed (**the memo's own mutant**) | **0** | **0** | 4 | 5 | 0 | 1 | 5 | **5** |
| RC7 (the fix in the sender's frame) | 36 | 12 | 12 | 36 | 0 | 1 | 1 | 36 |
| LF4 (the fix dated by when it was heard) | 60 | 24 | 28 | 65 | 0 | 1 | 26 | 61 |
| RC42 / LF5 (an unknown time reads fresh) | 0 | 0 | 4 | 5 | 0 | **8** | 2 | 1 |

**What the table says.**
- RC7, LF4, RC9 and RC42 returning would each be caught at the gate. That is good.
- **These would not be caught, or cannot be caught on the memo as written:**
  - **The window cap's removal.** Only the restated P1b kills it.
  - **Stored copies dated at receipt.** Only Verify F3 sees them.
  - **The last-known flip (F3).** Only property J sees it.
  - **The lost stand-down (F8).** No AC covers payload order.
  - **The box replay (F1).** AC11 as written requires the hole.
  - **The main writer's fresh fix (F2).** AC12 catches it, but against the memo's own rule.
  - **The sender undercount (F10).** It is sender-side, and AC22's basement run has no clock step.
- **Three ACs fail on the memo itself:**
  - AC1 P1b with delays;
  - AC6 at `1e15`;
  - AC12 for main and the null window.

  AC11 fails on the executor.

---

## 4. Does the model regress the fix lane's `skewOf`?

`skewOf` (`presence.svelte.ts:72`) is the last message's `heard − at`. It is a last-sample offset, not a learned
envelope.

| Fix-lane use | Under the memo | Net |
|---|---|---|
| **LF4, peer side** (`blips.ts:240-243`) | Already `heard − (at − fix.at)`, which is 08's interval with receipt as the anchor. The memo generalises it and adds the window cap | **No regression.** An improvement: the fix lane has no cap, so a 90 s delay reads 90 s under there (75 under the memo) |
| **LF11, stored heard** (`:156`): `min(stamp + skewOf(existing), now)` | `min(recv, s)`, marked *about*, never fresh | **State:** an improvement (the fix lane can draw a stored copy fresh). **Words:** a regression for a sender already heard live and fast. The fix lane dates near the truth; the memo prints *about now*, younger by up to the subscription gap, at most skew + 300. **Closed by F7's older-only `d_last`** |
| **The buddy nudge** (`:192`, `skewSeconds: skewOf`) | `until = sent + (until − created_at)` | Equal for live events. For stored copies from a known-fast sender the nudge comes late by the same amount. The same fix |
| **Order** (`:145`, by `created_at`) | By anchor, with a 75 s tie | **An improvement.** The fix lane drops every beat for 600 s after a back step (B2: a live peer reads *unknown* at 180 s). The memo keeps a 75 s hole (F8) |

The memo removes no defence that the fix lane gave against the dangerous direction in **state**. It does remove
one in **words and the nudge**, and F7's change restores it without a per-sender offset ever dating a live event.

---

## 5. What holds, and should not be reopened

- **Sender steps.** The anchor dates all 61 beats of B2 at receipt (`check.mjs`: 0 off) through a +600 step
  and back.
  - 09's envelope keeps a 597 s bias for the session.
  - The fix lane's presence drops ten minutes of beats.
- **Stored never fresh, and never contact** (C). Monotone dating under reordering was not re-run here; 09's
  6,174-sequence result stands for T3–T5 on fixes.
- **Absurd peer times** stay about the peer, and garbage reads *unknown*, except for F9's `1e15`.
- **Wrong reader `self`.** A wrong or lapsed `self` only makes readings older or receipt-bounded (H). The cost is
  that the whole board reads hollow while a fast watch phone re-measures after each wake. That is the safe
  direction and belongs to the sweep (AC20).
- **The Distress overlay** stays at full strength over a stale mark in every normalised case (F).

---

## 6. Changes required for acceptance

1. **Box intake** (F1).
   - Window on the **anchor for every event**; nothing dropped silently.
   - `RelayListener` passes EOSE state, and unknown means stored.
   - AC11 becomes *a live `20911` at +600 reaches the executor and is not dropped by it; a captured `20911`
     re-served live after the id memory is dropped and logged*.
   - Name `executor.ts:1518` in the memo, and either:
     - widen its future side to 900 on its own constant; or
     - list *RC10 open on the ladder* under §4.3's accepted items.
2. **`'sent'` is never fresh** (F2). It takes the stored floor and is stale past S0. Add main 273b3cc's
   frozen-fix re-send to AC12's matrix by name.
3. **The last-known clause** counts only an `aboutAt` newer than `liveAt` that arrived since `open` (F3). Add the
   gate property *no younger band without a new live event*.
4. **Residuals.**
   - R0: live transit at most `window + 15` for a correct clock.
   - R1: `min(delay, max(skew, 0) + window + 15)`, about 105 s **while measured** and up to 975 s otherwise.
   - R2: names its word error (F4, F5, F7).
5. **Unknown window** (F6): a live stamp more than 75 s behind receipt is *about*. Correct §2.6 and §6's
   *exact* and *safe*.
6. **AC1.**
   - P1b, restated: *under ≤ min(delay, max(skew, 0) + window + 15)*.
   - The enumeration gains delays up to 3,600 s and a null window, held to ≤ 5 s by change 5.
   - Add 11 A3's *never older than evidence plus latency on a live path* so that the envelope-under-steps
     mutant dies at the gate.
   - Add *stored dated at receipt* to S2's mutant list.
7. **AC6.** An interval below −120 s means *unknown* (F9).
8. **Order.** Within the tie, `created_at` only when it agrees with arrival. Add a payload-order AC with a
   stand-down 30 s after a back step (F8).
9. **The sender.** `age = max(wall elapsed, mono elapsed, now − fix.timestamp)` (F10).
10. **Stored copies use `min(recv, s, s + d_last + 15)`.** Never print a clock time from a stamp ahead of
    receipt (F7).
11. **The bake-off** (§3.4).
    - It runs **after DM9**.
    - It adds the older-only last-sample arm (F5, K).
    - It scores R1 exposure against delayed and replayed live copies. Today's reversal test looks only for
      *younger than its own phone said*, which every arm passes by construction.

**Not required, worth doing:** compute `A`'s gap from stamps when the two fixes' `d` agree (F11).

None of these adds a wire field, persists anything, touches `escalation/` imports, or changes §2's five states.
The model stands.
