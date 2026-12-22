# S2 and S3, perspective 07: security and privacy

What the position model leaks, and to whom. Written 2026-12-22 against `relay/integration` at `0e52c0bf`
(the `maps/program` worktree), read-only, plus `origin/relay/android-field-native` for the Android
shell's native fix source. Five spikes, all node scripts, all in
[`07-privacy-spikes/`](07-privacy-spikes/) with their output. There was no build, browser or device run.
The one thing taken from a built artifact is message sizes, read from `packages/core/dist` as it stands.

**The threat model is doxxing** (CLAUDE.md, invariants 1, 5 and 6). The adversaries are the program's
cards (§2):

- **The Locator**: a hostile recipient, a public relay subscriber, a relay operator or navcom.app's host.
- **The Impersonator**: a fake or forwarding peer, or a replaying relay.
- **The Absent Party**: whose locations an operator's stops stand in for.

**The measure of privacy is the observer's expected error.** That is the error of their best estimate
of where somebody was, the metric Shokri et al. argue for over entropy and k-anonymity
([Quantifying Location Privacy, IEEE S&P 2011](https://infoscience.epfl.ch/record/164572),
doi:10.1109/SP.2011.18, read 2026-12-22). Every figure below is that error. The baseline is the
**face value**: reading the cell's point as the position, which is what an honest helper does.

---

## The three things to do first

1. **Make the cells a function of place whose edges nobody knows, sticky at those edges, and sent on
   a clock.**
   - **Today's 500 m cell does not hold 500 m against the people it is sent to.**
     - A peer who keeps the cells from one walked hour reconstructs it to a median **134 m**, or
       **109 m** if they know where it started. Face value is 205 m.
     - Somebody standing still within 30 m of a cell edge is put on that edge's line to a median
       **2 m** within the hour.
     - Over 30 nights at a regular stop, **38%** of stops are put on a line to under 10 m. The
       face-value baseline is 12%.
   - **The proposal measures 191 m, 170 m, 105 m and 14%** on the same four measures (§3, F1).
2. **Stop the two timing leaks that any relay subscriber can read.**
   - `position` is a cleartext tag, and its send rule is driven by movement. Together they give live
     moving and still telemetry for an operational key, at 15-second resolution in exact mode (F3).
   - The position beat runs in phase with the presence beat. So a subscriber can tie an operational
     key to the throwaway wraps of its own heartbeat, which is its peer list (F4).
   - **Constant cadence and independent random send moments close both.**
3. **Keep the raw fix local behind a type, and ask for location only on a person's act.**
   - LF6's fix brings raw fixes into memory beside every send path, and nothing structural stops one
     leaving labelled "500 m" (F8). Two guards are needed: a branded type that cannot serialise, and
     core refusing a coarse position that is not on its lattice.
   - The landing page asks on mount (LC6). It then sends the region the fix chose to navcom.app's host
     in the path of the first search (F7).

---

## 1. Who receives what, today (VERIFIED by reading)

| What | Who can read the position | Precision | When it is sent | In the clear for any relay subscriber | Code |
|---|---|---|---|---|---|
| Peer presence `20913` | each paired peer | as chosen: about 500 m, a rough 2–10 km grid, or exact | every 60 s, constant; also on the first fix and on Stop sharing | the recipient pubkey; `created_at`, identical for every wrap of one beat | `presence.svelte.ts:29, 160-188`; `session.svelte.ts:726-737` |
| `position` signal `20910` | every holder of the watch | as chosen | **coarse:** checked every 60 s, sent if the cell changed or 240 s have passed. **Exact:** checked every 15 s, sent if it moved 15 m or more, or 240 s have passed | the operational pubkey, the watch pubkey, **`t=position`**, `created_at` | `session.svelte.ts:281-307, 393-415`; `signal.ts:358` |
| Sign-on, and a restated sign-on | holders | as chosen | at sign-on, at a handover, and on Stop sharing | the operational pubkey, `t=on-station` | `session.svelte.ts:683, 493` |
| Check-in | holders | as chosen | on a tap. A check-in held for signal is **written to Wipeable storage with its fix** until it goes | the operational pubkey, `t=routine` | `session.svelte.ts:338-341, 862-866` |
| `Distress` `20911` | holders. **Not** the executor, which reads only `distress-ack` and `wake-others` | as chosen | on a press | the operational pubkey; no type tag | `session.svelte.ts:1151`; `group.ts:144` |
| The Android hourly wake (`shareFixNow`) | holders | **500 m or exact, never a rough grid**. It calls `coarsen` directly and skips `gridFor` | hourly | as for `position` | `internal/api.ts:42-47` |
| The watch's trail | the watch's screen only | exact only | the last 10 min, in memory | — | `board.svelte.ts:185-203` |
| The landing page's one-shot fix | nobody | 500 m | **on mount, unasked**. The region it picks is fetched by path on the first search | navcom.app's host sees `/console-index/<region>.json` | `+page.svelte:445, 280, 295` |
| The Sector lookup, and "sort by distance" | nobody | 500 m | on a tap | nothing | `LookupScreen.svelte:46`; `directory/[region]/+page.svelte:383` |
| The phone's own location service | Google (Location Accuracy) or Apple, when the fix uses Wi-Fi or cell | raw scans | whenever a fix is computed | — | F11 |

---

## 2. Findings

### F1. The public 500 m grid is a ruler at its edges (LF13), measured (VERIFIED by measurement)

**Why it leaks.**
- `coarsen()` snaps to a global lattice anchored at 0°,0° (`position.svelte.ts:71-91`). Its edges are
  public. Each cell change says the person was on that line at that minute.
- The noise of a still phone flips it across an edge at a rate set by its distance from the edge.

**What Android does.** Its own coarse-location obfuscator was built against exactly this. AOSP
`LocationFudger.java` (read 2026-12-22):

> "First we add a random offset to mitigate against detecting grid transitions. Without a random
> offset it is possible to detect a user's position quite accurately when they cross a grid boundary.
> The random offset changes very slowly over time, to mitigate against taking many location samples
> and averaging them out."

([source](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/location/fudger/LocationFudger.java)).
Its offset moves 3% an hour (`CHANGE_PER_INTERVAL = 0.03`, `OFFSET_UPDATE_INTERVAL_MS = 1 h`).

**Spike 1, the walked hour.** Script `sim.mjs`; output `walk-40x2000.txt`; honest-reader percentiles
in `honest-200.txt`.

*The walker:*
- an hour's patrol on a street grid aligned with the lattice, as US section-line grids are with a
  lat/lon lattice: blocks 200 × 100 m, 1.1–1.5 m/s;
- three stops of 4–10 minutes;
- network-location noise of 15 m per axis, correlated over 30 s;
- a fix every 5 s.

*The observer:*
- is a peer receiving a cell every 60 s;
- knows the scheme and the noise model, but not the secrets;
- runs a 2,000-particle filter with a genealogy smoother;
- has a free-space motion prior that knows streets run north–south and east–west.

*The sample:* 40 walks per scheme, 2,440 beats.

| Scheme | Face value, median | Observer, median | ≤50 m | ≤100 m | Observer while stopped | With the start known: median, ≤50 m |
|---|---|---|---|---|---|---|
| **S0 today** | 205 m | **134 m** | **13%** | **36%** | 155 m | **109 m, 20%** |
| S1: public grid, hysteresis 100 m | 217 | 168 | 9% | 25% | 186 | 160, 13% |
| S2: secret offset per sign-on, σ 125 m | 244 | 214 | 3% | 13% | 216 | 147, 9% |
| S3: public grid, hysteresis drawn at random from 50–200 m | 228 | 190 | 6% | 19% | 215 | 170, 11% |
| S4: keyed edges, B 125 m | 219 | 156 | 7% | 26% | 168 | 147, 11% |
| S5: keyed edges B 125 m, random hysteresis 50–200 m | 239 | 203 | 4% | 17% | 236 | 190, 8% |
| **S6: keyed edges B 100 m, random hysteresis 50–150 m** | 221 | **191** | **5%** | **20%** | 217 | **170, 10%** |

**Spike 2, standing still.** Script `dwell.mjs`; output `dwell-600.txt`.
- **Setup:** 600 random spots.
- **The observer** takes the best of three estimators:
  - face value, averaged;
  - flap inversion, *P(past the edge) = Φ(d/σ)*, solved for *d*;
  - the same, from the first beat of each night only.
- **"On a line"** means the better of the two axes. A person pinned to one street line is found by
  walking it.

| Scheme | One hour still: within 30 m of an edge, the line to | One hour still: any spot on a line to <10 m | 30 nights × 10 min: within 30 m of an edge, the line to | 30 nights: on a line to <10 m | 30 nights: median 2-D error |
|---|---|---|---|---|---|
| **S0 today** | **2 m** | **33%** | **1 m** | **38%** | 145 m |
| S1: hysteresis 100 m | 110 m | 12% | **4 m** | 30% | 163 m |
| S2: offset per sign-on | 94 m | 14% | 16 m | 33% | **56 m** (42% within 50 m) |
| S2d: one offset per device | 94 m | 14% | 91 m | 14% | 190 m |
| S5n: keyed per sign-on, hysteresis | 107 m | 12% | 12 m | 19% | 92 m |
| S5: keyed per device, hysteresis | 107 m | 12% | 58 m | 14% | 163 m |
| **S6: keyed per device, B 100, hysteresis 50–150** | **105 m** | **12%** | **44 m** | **14%** | 157 m |

12% is the face-value baseline: the cell's own centre line happens to fall within 10 m of that many
spots.

**What it means.**
- **For a walked hour:** a peer reconstructs today's "about 500 m" to roughly 130 m, and a fifth of the
  hour to 50 m when they know where it began.
- **For somebody standing still:** near an edge, "about 500 m" is about 2 m on one axis.
- **Regular stops are where the people served are** (F12). On them, today's grid places 38% of stops on
  a street line to within 10 m.

**VERIFIED** as a measurement of this model. How far it holds for a real night is in §8.

### F2. Both LF13 fixes the audit offered fail, measured (VERIFIED by measurement)

The audit (C10, "Owner") offered *"coarse cells chosen once per sign-on with an offset, or snapped with
hysteresis"*.

**Hysteresis on the public grid (S1, S3)** stops one night's flapping (2 m → 110 m).
- **It fails on regular stops.** Each night's first fix is a fresh snap. Over 30 nights it samples the
  public edge again, and the line comes back to **4 m**.
- **Its state cannot survive a reload.** It would have to persist a location. Android reloads and the
  OS putting a page away are routine (`session.svelte.ts:711-724`, `resume()`), so every resume is another
  "first fix".

**An offset per sign-on (S2)** hides the edges for one night.
- **Over 30 nights it is the worst scheme measured.** Each night's fresh offset dithers the quantiser,
  and averaging the nights converges on the spot: median **56 m**, and 42% within 50 m, against
  today's 145 m.
- **This is why AOSP drifts its offset 3% an hour** instead of redrawing it.

### F3. The cleartext type and a motion-driven send rule are public telemetry (VERIFIED code; measured)

**How it leaks.**
- `buildSignal` puts the type in a clear `t` tag (`signal.ts:358`). The event is signed by the
  operational key.
- `position` signals are sent when the cell changes or 240 s pass (coarse), or when moved 15 m or
  more (exact) (`session.svelte.ts:298-307`).
- Kind `20910` is ephemeral. Any client may subscribe to it by kind, and relays SHOULD send it to every
  matching open subscription ([NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md), read
  2026-12-22). This is not only the relay operator: it is anybody connected to relay.damus.io or
  nos.lol.

**Spike 3.** Script `cadence.mjs`, the same walker, 200 walks; output `cadence-200.txt`.

| Rule | Signals an hour | Observer calls each minute moving or still: accuracy | A still hour sends |
|---|---|---|---|
| coarse, as built | 19.3 | the minute of every cell change, ~8–13 an hour | 17.3 (15 by rule; the rest are flaps) |
| exact, as built, open sky (σ 5 m) | 149 | **0.90**, detecting 100% of moving minutes | 25 |
| exact, as built, street canyon (σ 15 m) | 181 | 0.71: the noise masks it, falsely "moving" 98% of still minutes | **153** (LF14) |
| exact, LF14's fix (moved ≥ max(15, 2.45σ)), canyon | 81 | **0.85**: **fixing LF14 alone re-opens the leak** | 37 |
| constant cadence, either mode | 61 or 241 | 0.70 = the base rate, so **no information** | 60 or 240 |

**`what-leaves.md:47` lists the Signal row's types as Query, Assist, routine, sign-on and stand-down.
`position` is missing.** It is the one type whose timing follows a body. VERIFIED.

### F4. The position beat runs in phase with the presence beat, linking an operational key to its peers (VERIFIED mechanics; LIKELY exploitable)

**Both beats start together.** `goOut()` starts `presence.beat` (60 s) and then `startFixBeat` (60 s
coarse) back to back (`session.svelte.ts:587-590`, `393-395`).
- Both stamp `created_at` with the wall clock (`presence.svelte.ts:173`).
- Every wrap of one heartbeat shares that second (`what-leaves.md`, the throwaway row).

**What a subscriber can do.** In coarse mode, every `position` signal from operational key X lands in
the same second as a heartbeat's wraps from X's phone. In exact mode, every fourth tick does. Watch
traffic and presence share relay.damus.io and nos.lol (`what-leaves.md`, "Which relays…"). A
subscriber who matches X's `position` seconds against `20913` wraps:
- learns which recipient pubkeys X's phone keeps updated, which is X's peers;
- from public relays, without being the relay.

**How fast.** With K phones out at random phases, the chance another phone shares X's second is about
(K − 1)/60. At NavCom's present scale, one or two beats identify X's wraps.

`what-leaves.md` says the throwaway key "hides you from other readers of the relay, not from the relay
carrying the connection". **That sentence is false whenever the operator shares a position with a
watch.**

### F5. `readPresence` never checks who the inner heartbeat was for (VERIFIED)

**The gap.** `buildPresence` tags each inner event with its recipient (`presence.ts:105`, `tagRecipient(peer)`;
`dist/events/presence.js:35`). `readPresence` checks the signature, the kind and that the author is a
known peer (`presence.ts:158-160`). **It never checks that the inner `p` names the reader.**

**What a paired peer A can do.** A can re-wrap a heartbeat X sent to A and hand it to B, who is also
X's peer.
- **Replay.** It can be an old one. B accepts it as just heard if B has nothing newer
  (`presence.svelte.ts:117-120`). That is an Impersonator replay with no relay needed.
- **A lie about watching.** It carries **`watching: true` meant for A**. B's *Who is watching you*
  (`presence.svelte.ts:145-151`) then says X is watching B, which X never said.

**The fix is one comparison.** It belongs to perspective 8, raised here because the Impersonator card
asked for it.

### F6. The rough grids are not nested in the 500 m grid (VERIFIED geometry; LIKELY minor)

**The cause.** `gridFor` moves a fix whose accuracy is past 500 m onto a 2, 5 or 10 km grid
(`position.svelte.ts:42-53`). Each grid takes its longitude step from its own rounded latitude. Its
edges also fall mid-cell, because even multiples of a centred lattice do.

**Spike 4.** Script `lattice.mjs`, using `coarsen()` verbatim; output `lattice.txt`:
- in New York, London and Melbourne, **43%, 19% and 9–12%** of 500 m cells are cut by the 2, 5 and
  10 km edges;
- a cut cell loses 37–53% of its area to the smaller side.

**The consequence.** A phone whose accuracy hovers around 500 m (indoors, or approximate permission)
hands its recipients two lattices to intersect. Odd multiples fix latitude only: 1.5 and 2.5 km cut 0%
in London and still 15–22% elsewhere. **Nesting has to be by index, not by size** (§3).

### F7. The landing page asks for location unasked, then tells the host the region (VERIFIED)

**The two steps.**
1. `locateOnce()` runs on mount (`+page.svelte:445`, LC6). In the Android shell that is the system
   permission dialog at launch (audit, device evidence).
2. The fix places `nearRegion` (`:321-322`). The first keystroke of a search then fetches
   `/console-index/${nearRegion.region}.json` (`:280, :295`).

**What the host learns.** navcom.app's host logs this visitor's IP address beside the region their GPS
put them in. They chose nothing:
- a VPN user's real region leaks;
- the Skeptic's "one unexplained request" is this one.

**What the docs say.** The comment at `:438-444` says the fix "fetches nothing". It does not fetch at
once; it decides what the first search fetches. `what-leaves.md`'s "What never leaves" table does not
mention it.

### F8. LF6's fix brings raw fixes into memory, and nothing structural keeps them in (VERIFIED)

**Today the raw fix is never held.**
- `position.svelte.ts:146` rounds before storing `last`.
- `position-once.ts:34` rounds before resolving.

**After LF6, display needs raw, and the send paths pick up whatever they find.** There are six:
- `presencePayload` (`session.svelte.ts:726`);
- `sendFix` (`:397`);
- `Distress` (`:1151`);
- `routine` and the held check-in that is **written to storage** (`:341, :866`);
- `onStationPayload` (`:493`);
- the Android `rounded()` (`internal/api.ts:42`).

**Nothing downstream would notice a raw fix.** Core's `isValidPosition` accepts any `precision_m ≥ 0`
(`validate.ts:76-90`; `signal.ts:264-265`). A raw fix labelled 500 would be sealed, sent, drawn, and
believed.

### F9. `at` is safe today, and one refactor away from publishing the crossing second (VERIFIED today; LIKELY regression)

**Safe today.** `at` is restamped on every fix (`position.svelte.ts:143-146`), so a beat carries the
latest fix's time.

**The regression path.** If a sticky-cell implementation recomputes the sent fix only when the cell
changes (the obvious efficiency move), `at` becomes the second the person crossed the edge. It is
sealed, so this is to recipients only, and it undoes everything hysteresis and keyed edges buy.

**The guard.** `at` must be the time of the latest fix, never of the fix that changed the cell. Test it.

### F10. Comments and doctrine out of step with the code (VERIFIED)

- **"Coarse by construction"** on `presencePayload` (`session.svelte.ts:725`). It is exact when exact
  is chosen. Peers get exact every 60 s; the watch keeps the trail.
- **visibility.md:130 says position sharing is "per-op opt-in (never persistent)".** The choice
  persists in `accruing` (`position.svelte.ts:56-62`), and sign-on pre-fills it
  (`sign-on/+page.svelte:48`). It is shown each time, so this is a wording fix, not a leak.
- **The Android wake path labels a rough fix as 500 m** (`internal/api.ts:46` skips `gridFor`).
  `android-field-native`'s `SharingHub.Tick.approximate` exists so that "the page must not round it
  finer". This is precision honesty (invariant 7), not a leak.

### F11. The OS computes the fix with somebody else (LIKELY, OS-dependent)

**Coarse mode asks for network location.**
- In the web app: `enableHighAccuracy: false`, `position.svelte.ts:162`.
- In the shell: `NETWORK_PROVIDER` for coarse (`AndroidFixSource.java:58`, `android-field-native`).

**Who else sees it.** On Android with Google Play services, Location Accuracy uses Wi-Fi access points,
cell towers and sensors, and "data … collected and processed by Google can use" them
([Google, "How Location Accuracy improves location"](https://support.google.com/android/answer/15157297),
read 2026-12-22).

**What NavCom can do.** Nothing about it. But the Skeptic will ask, and `what-leaves.md` should say it
in one line.

### F12. Regular stops stand in for the people served (doctrine; LIKELY)

An outreach patrol stops where people are. Two consequences:
- **Exact sharing** gives peers exact stop points every 60 s.
- **Coarse sharing** today gives near-edge stops to a metre on one axis (F1).

Neither is a record about a person, and the board is not persisted. But a hostile or seized recipient
logging cells over weeks maps the stops. Invariant 1 is the reason coarse has to mean coarse at a stop.
**The Absent Party advocate should review exact sharing beside regular stops.**

### F13. A position sent is a position signed (LIKELY; protocol seat)

**Both carriers are signed by the operational key.**
- The `position` signal is signed, with sealed content.
- The presence inner is signed, so it is verifiable (`presence.ts:158`).

**So a recipient can prove where X was.** They can reveal the content key, or forward the inner, and
show a third party that X's key put X at P at time t. NIP-17 keeps its rumour unsigned for exactly this
reason. Attestation is this project's primitive (`attestation.md`), so it may be wanted for other kinds.
**For positions it is a court exhibit nobody chose to make.** Flagged for perspective 8 and the owner,
not proposed.

---

## 3. The best approach

**One rule: what leaves is a function of place and of a clock, never of motion.** Five parts. The
rule *replaces* motion-dependent constants (`FIX_STILL_SECONDS`, `FIX_MOVED_METRES` for coarse).
It adds none.

1. **The raw fix stays in one module, under a type that cannot leave.**
   - **The type.** `position.svelte.ts` holds the raw fix for the operator's own display (LF6) as a
     branded `RawFix`, whose `toJSON` throws.
   - **The one way out.** Every sent position comes from `forSend(raw, choice)` and has the type
     `SentFix`. These take only a `SentFix`:
     - `presencePayload`, `sendFix`, `Distress`, `routine`;
     - the held check-in, before it is written;
     - `onStationPayload`;
     - `internal/api.ts rounded()`.
   - **Core refuses a mislabelled fix.** `isValidPosition` refuses a position with
     `precision_m > 0` that does not lie on the 500 m lattice, so a mislabelled raw fix fails at
     sealing, not on a screen.
   - **Storage.** The raw fix is never written, and is dropped on stop, wipe and stand-down, as `last`
     is today.
2. **Keyed edges, one key per device.**
   - **The key.** Each phone keeps 32 random bytes, *K*, in the `accruing` tier. Panic wipe keeps it,
     because it is not a location; Burn destroys it. *K* is never sent.
   - **The edges.** Every edge between two adjacent 500 m cells moves by HMAC-SHA256(*K*,
     `"navcom-cell-edge-v1"`, axis, i, j), mapped into [−B, +B], with **B = 100 m**.
   - **What is reported** is still the public lattice point, so nothing on the wire or the board
     changes shape.
   - **Why one key per device, not per sign-on.** Per sign-on measured 92 m against 157 m over 30
     nights (F2).
   - **Why per edge, not one offset per device.** One global offset (S2d) does as well on still
     spots. But anybody who learns it once loses every edge, everywhere, at once. A recipient learns
     it by seeing the person at a known place while reading their cell. Keyed edges lose only the
     edges near what was seen.
3. **Hysteresis drawn at random, never stored.**
   - **The rule.** Switch cells only once the raw fix is **M past the shared edge**. M is drawn from
     `crypto.getRandomValues` in **[50, 150] m** at each switch.
   - **Never stored.** A reload starts a fresh snap, which keyed edges bound to ±B.
   - **`Distress` uses the fresh keyed cell with no hysteresis.** A single send gains nothing from
     stickiness. This bounds its error at 250 + B per axis: S4's honest p90 is 331 m against S6's
     372 m.
4. **Sent on a clock, at moments nobody can predict.**
   - **Coarse:** a `position` to the watch every **120 s**, whether or not anything moved.
   - **Exact:** every **15 s**, whether or not anything moved. That keeps the owner's 15 s decision of
     2026-11-03 and makes its cost honest (§5).
   - **Each send, and each beat's presence, goes at its own uniformly random moment inside its
     window**, from `crypto.getRandomValues`. That kills F4. The window keeps a peer's longest gap
     under 120 s, inside the 180 s before *unknown* (`presence.svelte.ts:38`).
   - **`at` is the latest fix's time** (F9).
   - **Cadence still shows the precision choice** (120 s against 15 s). `what-leaves.md` says so.
5. **Location is asked only on a person's act.**
   - **No ambient ask.** The landing page does not call `locateOnce()` on mount. On the web, it may
     place the visitor without an ask only if `navigator.permissions.query({name:'geolocation'})` is
     already `granted`. In the Android shell, never.
   - **"Near me" is a tap.** Its screen says the region's list then loads from navcom.app.
   - **Rough grids nest by index.** The rough cell is (round(j/n), round(i/n)) over the keyed 500 m
     indices, with n ∈ {5, 11, 21}: 2.5, 5.5 and 10.5 km, and odd multiples of 21 past that. It
     reports a 500 m lattice point, so the core guard holds for it too.
   - **The Android wake path goes through `forSend`**, with `approximate` respected.

**The supporting fixes, each one line:**
- `readPresence` requires the inner `p` to be the reader (F5);
- `what-leaves.md` gains the `position` type (F3), the region fetch (F7) and the OS provider (F11);
- the three comments in F10 are fixed.

### Rejected alternative A: hysteresis on today's public grid (the audit's LF13 "snapped with hysteresis")

**Cheapest, and it fixes the flapping you can see on a screen.** It leaves the two leaks that matter:
- regular stops still come to a 4 m line over 30 nights, because every first fix is a fresh public
  snap;
- a walker's crossings still mark public edges: 168–190 m against 191 m, and 30% against 14% on a
  <10 m line.

**Making it hold across nights means persisting the last cell**, which is a location on the device.
The Protest Medic objects.

### Rejected alternative B: a secret offset drawn at each sign-on (the audit's other LF13 option)

**Hides edges within a night.** Across nights it is the worst scheme measured: 56 m median, 42%
within 50 m. Fresh offsets dither the quantiser, and averaging undoes it (F2).

AOSP keeps its offset for hours and drifts it 3% an hour for this reason. **A single per-device offset
is the honest form of B**, and it loses to keyed edges on the one-meeting failure above.

**Also rejected, for the record: jitter, or planar Laplace noise.** `position.svelte.ts:67-70` already
says why: independent noise averages away over a still person. It is the same failure as B, one
sample at a time.

---

## 4. Risks

### R: robustness

- **Bigger regions for the same label.** With B = 100 and hysteresis, a reported point can be up to
  350 m out per axis, and further mid-switch.
  - Measured over 200 walks:
    - face value median 219 m against today's 201 m;
    - p90 372 m against 282 m;
    - p99.9 about 790 m against 364 m.
  - **The board's ring has to be drawn from these figures, not from a 250 m half-cell.** That is S3's
    accuracy-driven ring, for perspectives 2 and 9.
- **Distress utility.** The fresh keyed cell bounds it at about 350 m per axis, against 250 m today.
  **This is a real cost to a helper, and perspective 9 should weigh it.** The alternative is "send
  exact with a Distress" chosen at sign-on (§7). It is the owner's decision, not this seat's.
- **The key is lost on Burn,** or on a storage failure. The edges move once. Two samples at a regular
  stop is negligible.
- **Two devices give two keys**, and so two samples of a regular stop. Negligible.
- **A recipient with a street map does better than this observer against every scheme.** The ordering
  should hold; the absolute figures flatter every scheme, today's included (§8).

### E: error handling

- **`crypto.getRandomValues` is always present in a secure context.** If it ever is not, sharing
  coarse must refuse, not fall back to `Math.random`: a predictable M is a public edge again.
- **The core lattice guard throws at sealing.** The caller must surface that ("couldn't round your
  position; nothing was sent"). It must never send without the position silently, which would be a
  lie about the fix. For a `Distress` it must send the area and say so (invariant 2).
- **`permissions.query`** may be missing or report wrongly in Android WebView (LIKELY; perspective 4).
  Treat anything but `granted` as "ask on a tap".

### X: edge cases

- **The poles and the antimeridian.** Keyed edges inherit the lattice's `cos` clamp
  (`position.svelte.ts:84`). The HMAC indices must use the wrapped longitude index, or one meridian
  becomes a public edge.
- **Android approximate location.** The OS has already fudged it onto its own ≥200 m grid
  (`MIN_ACCURACY_M`) with a drifting offset. Our rough grid sits on top, and the nesting rule keeps it
  honest.
- **Exact mode is untouched** apart from cadence. Its leak is the recipients' trust (F12, F13).
- **Background timers.** On the web, a hidden page's timers are throttled, so random moments may
  bunch onto the minute. That *raises* the coincidence rate across phones, which helps F4. Perspective
  4 measures it on the Redmi.
- **Hysteresis and a cold resume.** A page reloaded mid-walk re-snaps at once. Keyed edges bound the
  leak.

---

## 5. Cost

**Code bytes.** About 1.5–2 KB minified (keyed edges, hysteresis, brands, guard, scheduler).
- HMAC-SHA256 is already in the bundle: core's `pq.js` uses `hkdf` with `sha256` from `@noble/hashes`.
- The landing page *loses* code (no ambient ask).
- Within the terminal's budget line. Perspective 6 should check it against `npm run verify`.

**CPU.** Up to six HMACs and two extra cell lookups per fix, a fix every few seconds. Microseconds
even on the floor device (LIKELY; not measured on the Redmi).

**Data.** Measured from the built core, `size.mjs`, output `size.txt`:

| Message | Classical | Hybrid PQ |
|---|---|---|
| `position`, 1 holder | 866 B | 3,043 B |
| `position`, 3 holders | 1,232 B | **7,763 B** |
| `position`, 5 holders | 1,598 B | 12,483 B |
| Presence wrap, per peer | 1,364 B | 3,541 B |

The data costs below assume 3 holders, hybrid PQ, per relay. Multiply by the number of relays the
watch names (up to four, `what-leaves.md`).

- **Coarse at a constant 120 s:** 31 signals an hour against today's about 19, so **+11 an hour, about
  +85 KB an hour per relay**. A constant 60 s would be +41 an hour, about +320 KB an hour, which is why
  120 s is proposed.
- **Exact at a constant 15 s:** 241 an hour against 149–181 as built, **+0.5–0.7 MB an hour per relay**,
  about 1.9 MB an hour in all.
  - **Exact as built already costs 1.2–1.4 MB an hour per relay.** Against LF14's fix alone (81 an
    hour) it is +1.2 MB an hour, which is the price of not leaking motion.
  - **The owner should see this figure beside the 15 s decision.** A constant 30 s halves it.
- **Presence** is unchanged in count.

**Battery.** Independent moments mean two radio wake-ups a beat instead of one (position and presence).
LTE's radio tail makes that real (LIKELY). Perspectives 4 and 6 measure it on the Redmi.

**Hosting.** None.

**Time.** Two to three days for an implementer, including the tests in §6.

---

## 6. The measurement that will prove it

Against the built artifact, as `CLAUDE.md` asks.

1. **The reconstruction gate.**
   - **What it is.** `sim.mjs`'s observer runs against the *exported* `forSend`, not a copy: the same
     walker, 40 walks, the same seeds.
   - **It passes when:**
     - the smoothed median error is **≥ 0.85× face value**, with the start known **≥ 0.75×**;
     - a still spot within 30 m of an edge has its line to a median of **≥ 40 m**;
     - over 30 nights, the share on a line to <10 m is **≤ baseline + 5 points**.
   - **Today fails all three:** 0.65, 0.53, 2 m and 38%.
2. **The lattice guard.** Core's `isValidPosition` refuses `{lat: 40.7302, lon: -73.9921,
   precision_m: 500}`, which is off the lattice. It accepts every output of `forSend` over a million
   random fixes, poles and the antimeridian included.
3. **Nesting.** For a million random fixes, the rough cell of a fix equals the rough cell of its 500 m
   cell's point. `lattice.mjs` reports 0% cut.
4. **Cadence and phase, on a captured relay log.**
   - **Setup.** A local relay records every `20910` and `20913` while a scripted walker runs coarse and
     exact for an hour each.
   - **It passes when:**
     - send times are independent of motion: a two-sample Kolmogorov–Smirnov test on inter-arrival
       times, moving against still, p > 0.05;
     - `position` seconds coincide with that phone's `20913` seconds no more often than at chance.
   - **Today fails both** by construction.
5. **No ambient ask.** On the built landing page, with `navigator.geolocation` stubbed to count calls:
   zero calls on mount, one on "Near me", and no `/console-index/*.json` request before a tap or a typed
   choice. Same in the Android shell: `dumpsys package` shows no location permission requested at
   launch on a fresh install.
6. **A forwarded heartbeat is refused.** The test re-wraps peer A's inner to B, and B's `readPresence`
   returns null.
7. **`at` is the last fix's time.** The test is a still phone at a cell edge for 10 minutes: every sent
   `at` is within 5 s of the beat, never the switch time.

---

## 7. Doctrine notes

- **Invariant 1.** Regular stops are where the people served are (F12). That is why coarse has to hold
  *at a stop*, and today it does not near an edge. No new rule: it is the existing one, measured.
- **Invariant 5.**
  - *K* is not a location, so it survives panic wipe and Burn destroys it.
  - The hysteresis state and the raw fix are never stored.
  - The held check-in's stored payload must be `SentFix` (F8).
- **Invariant 6.** Exact stays the operator's choice about themselves. **The proposal changes nothing
  an operator chooses.** It makes "about 500 m" true against the people it is sent to.
- **Invariant 7.** The Android wake path's 500 m label on a rough fix is a precision lie (F10). Fix it
  with the `approximate` flag the shell already sends.
- **map.md's header.** It keeps *an operator's position (500 m, once, never sent)*: the one-shot
  lookups stay 500 m and are never sent. Ask-on-act makes "once" mean once because the person asked.
- **CLAUDE.md, "Write a new rule when you find a gap".** The one rule in §3 deletes two motion
  constants for coarse, and adds none.
- **For the owner, not decided here:**
  - **A per-sign-on choice, "send my exact position with a Distress".** The raw fix makes it possible
    now. Its cost is §4's Distress figure; its risk is that exact then exists on the wire for coarse
    sharers. If it is offered, it is chosen at sign-on, never prompted at the moment of pressing
    (invariant 2).
  - **The exact cadence's data cost** (§5).
  - **Signed positions as transferable proof** (F13).
- **`declined.md`, "unlocked phone".** *K* on a seized phone reveals that phone's edges. That is in the
  declined case, consistently.

---

## 8. Confidence

- **That today's coarsening leaks as described: high.**
  - The code is read.
  - The mechanism is the one AOSP names in its own source.
  - Four independent measurements agree.
- **The proposal's figures: medium.**
  - The observer is generic: a particle filter with a free-space prior. A map-matching observer does
    better against every scheme, today's included.
  - The noise model is a single σ = 15 m Gauss–Markov.
  - The street grid is aligned with the lattice, which is the worst case for a lat/lon lattice and
    common in the US.
  - Forty walks per scheme. The gaps between today and S6 are several times the run-to-run spread seen
    between the 8-walk and 40-walk runs.
- **The parameters (B = 100, M 50–150, 120 s): medium-low.** The structure is what is recommended. The
  numbers are a starting point for the A/B, with S4, S5 and S6 tabulated to choose from.
- **Bytes: high per message** (measured from the built core). **Medium per hour**, because the relay
  fan-out is assumed.
- **F4's exploitability: LIKELY.** It depends on how many phones are out. The mechanism is VERIFIED.
- **WebView `permissions.query`, battery and background timing: LIKELY.** They are for perspective 4 on
  the Redmi.

---

## Appendix: the spikes

All are in [`07-privacy-spikes/`](07-privacy-spikes/), with seeds fixed so each reruns exactly. A copy
is in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-07/`.

| Script | Run | Output | What it measures |
|---|---|---|---|
| `sim.mjs` | `node sim.mjs 40 2000` (~4.5 min); `node sim.mjs 200 10 <schemes>` for face-value percentiles | `walk-40x2000.txt`, `results-walk-40x2000.json`, `honest-200.txt` | A walked hour: a peer's particle-filter reconstruction from the cells, every scheme, with and without the start known (F1, F2) |
| `dwell.mjs` | `node dwell.mjs 600` (~3 s) | `dwell-600.txt`, `results-dwell.json` | Standing still: one hour, and 30 nights at one spot; flap inversion and dithering attacks (F1, F2) |
| `cadence.mjs` | `node cadence.mjs 200` | `cadence-200.txt`, `results-cadence.json` | What a public subscriber learns from `position` send times, as built and constant; LF14's interaction (F3) |
| `lattice.mjs` | `node lattice.mjs` | `lattice.txt` | Whether the rough grids nest in the 500 m grid, using `coarsen()` verbatim (F6) |
| `size.mjs` | `node size.mjs <core dist> <nostr-tools pure.js>` | `size.txt` | Bytes per `position` signal and presence wrap from the built core (§5) |

**The model, in one place.**

| | |
|---|---|
| Cell | 500 m, centred on multiples, as `coarsen()` |
| Fix | every 5 s, noise σ = 15 m per axis, τ = 30 s (network location, coarse mode) |
| Peer beat | 60 s |
| Watch rule | as `fixDue` |
| Walker | streets 200 × 100 m aligned with the lattice; 1.1–1.5 m/s; turns at corners 40%; three stops of 4–10 min |
| Observer | knows the scheme and the noise; secrets drawn from their prior; 2,000 particles; re-seeds when lost; genealogy smoothing over the whole hour |
| Not modelled | street maps in the observer; the relay operator's IP view; a phone's clock skew |
