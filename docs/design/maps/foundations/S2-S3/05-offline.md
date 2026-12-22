# S2 and S3, perspective 05: offline-first and the service worker

**Seat:** what freshness and position state survives a reload, an app update in the middle of the
night, twenty minutes offline, and a panic wipe or burn, and what must not survive. How an offline
phone dates what it shows, how its own clock behaves, and how stored relay events replayed on
reconnect interact with S2.

**Read at:** `maps/program` = `relay/integration` at `0e52c0bf`, 2026-12-22. Code was only read.
Nothing was built, run in a browser or run on a device.

**Left to the fix lanes, not re-reported:** LF5, LF11, LC3 and LC4. Where my findings depend on one
of them, I say what the lane's fix must also do: F4 for LC4, F6 for LF11. LC1 is fixed. LC6 belongs to
the locate lane.

**Spikes (scripts in the appendix; working copies in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-05/`):**
- **A. `storage_writes.py`** lists every storage write in `web/src` (tests excluded), resolves the key,
  and classifies what the value can carry. It found **96 write sites. Two keys carry a person's
  position, and no Cache API entry does.**
- **B. `dating_model.py`** models today's dating rules against the rule proposed here. Its constants
  are read from the source. It covers clock offset, a frozen fix, a 20-minute receiver outage with a
  relay replay, and a burn.

---

## The three things to do first

1. **Give the phone one clock it has measured, and stamp everything with it.**
   - **The problem.** A phone more than 60 s slow cannot send anything ephemeral to a strfry relay
     with default settings, and that includes a `Distress` (F1).
   - **The fix.** The measurement is already being fetched: `/version.json` is never cached, and its
     `Date` header is the server's time.
   - **What follows.** Receivers convert each sender's stamps into their own clock with a per-sender
     offset learned from live events only (F2, F3, F6). Every blip then carries two ages: when we
     last heard them, and when the fix was taken (F7).
2. **Make "this phone could not hear" a state of its own, and clear Live state on a wipe or burn.**
   - **Deafness.** Twenty minutes offline currently reads as everyone else going silent (F5).
   - **The burn gap.** A burn currently leaves peers' callsigns and positions in memory and on screen
     (F4), and the LC4 fix would lengthen that window unless `presence.forget()` lands with it.
3. **No implicit reload while somebody is out or holding the watch.**
   - **How it happens.** A Distress push can install a new worker mid-night. `skipWaiting`, `claim`
     and the old cache's deletion then turn the next screen opened into a full page load (F8).
   - **What that costs.** The board, presence and the live fix are memory-only by design. A reload
     costs all three, and replays then mislabel what refills them.
   - **What not to do about it.** Fix the reload. Do not persist the board.

---

## 1. The best approach

### 1.1 One clock, measured

`clock.now()` is `Date.now()` plus a measured offset. Every stamp this phone makes goes through it:
- `created_at` on every event: `transport.ts:377`, `:394`, presence and the board;
- a fix's `at` (`position.svelte.ts:145`);
- `checked_in_at` and `heard`.

**Sources of the offset, in order of preference:**

1. **The `Date` header of `/version.json`.**
   - **Already fetched.** `update.svelte.ts:215` fetches it with `cache: 'no-store'` every 30 minutes
     and on `visibilitychange`.
   - **Never served stale.** The worker never caches it (`service-worker.ts:83`), so the response is
     always the server's.
   - **The reading.** `offset = Date(header) − (t0 + t1)/2`, accurate to about 1 s plus half the
     round trip.
   - **When it is used.** Only when `|offset|` is more than 5 s, which avoids jitter, and less than a
     day, which is a sanity bound. Outside that, nothing is changed and Status says so.
2. **Proof from a relay.**
   - **The strings.** strfry refuses with `ephemeral event expired` when an event is more than 60 s
     old, and with `created_at too late` when it is more than 900 s ahead (strfry `src/events.cpp`).
   - **What that proves.** Either string is proof that this phone's clock is outside that window.
     It is a lower bound, not a measurement, so it sets a flag. It does not set the offset.
   - **Where to catch it.** `refusing.svelte.ts:46` `heardFrom` already sees every relay's words and
     currently drops everything that is not about volume.
3. **In the Android shell, the platform's clocks.**
   - `SystemClock.currentNetworkTimeClock()`, API 33, which the user cannot adjust.
   - `currentGnssTimeClock()`, API 29, which comes from the location provider and works offline once
     there has been a fix since boot.
   - Either is one bridge call. The shell serves bundled files (`apps/android/capacitor.config.json`,
     `webDir: www`), so source 1 there would be a cross-origin fetch, and `Date` is not a
     CORS-safelisted response header.

**Keeping the offset.** It is kept in memory, and as a `device` field (`{offset, measuredAt}`, used if
less than 24 h old) so that a reload with no signal still has it. It is not a position. It has to be
added to `fields.ts`, and `fields.test.ts` enforces that.

**What the operator sees.** When the offset is more than 30 s, Status shows one readout: *"This
phone's clock is 3 min slow. Relays refuse what it sends; set the time automatically."* That is a
readout, not a banner.

### 1.2 Receiver-side dating: two ages, one table

**Converting a sender's stamps.** For each sender, keep the minimum of `received − created_at` over
its last 8 **live** events. A live event is one with `how.stored === false`; that flag is already
delivered by `subscribe.ts:61`. Call the minimum `m`. A sender stamp `s` is then read as
`min(s + m, received)`.

- **Why the minimum.** Delivery delay is never negative, so the minimum filter recovers the offset to
  within the shortest delay. This is the NTP idea, with no round trip.
- **Before any live event,** `m = 0`. That is today's behaviour.
- **Stored events never update `m`, and never count as contact.**

**Every blip carries two ages:**
- `contactAge`: the last live event from them;
- `fixAge`: when the fix was taken, converted as above.

**The S2 state table.** One pure function, used by the grid, the streets, the radar, the board and
Status. It replaces seven cutoffs that disagree today (F12).

| State | Condition (evaluated in order) | Reads |
|---|---|---|
| **deaf** | this phone had no relay answering for the period in question (`listening().length === 0`, from `subscribe.ts:82`) | "No signal on this phone since 02:10. What's shown is from before." Every blip is drawn as if unknown, and the gap is said to be **ours** |
| **not yet heard** | nothing from them since this page began listening, and that was less than 3 heartbeats ago | "Listening since 02:14" |
| **last known** | the source stopped on purpose: a stand-down, sharing stopped (`session.svelte.ts:1026`), or a member kept by `internal_last_known` | the fix with its own time, marked as the last one |
| **stale** | `fixAge ≥ 300` | hollow, with the age |
| **aging** | `fixAge ≥ 60` | fading, with the age |
| **fresh** | otherwise | filled |

**Contact is shown separately** from the state: "heard 20 s ago · position from 6 min". A still
operator whose GPS has not refreshed is therefore *alive with an old fix*, not *gone*. That is the
honest reading of F3 and F7.

### 1.3 What persists, and what must not

- **Memory only.** The raw fix (S3: raw kept locally, coarsened at send), the hysteresis cell, the
  presence map, board entries and trails, the per-sender `m`, and the deaf interval.
  - **Why the hysteresis cell stays in memory.** Persisting it would put a near-point of where the
    person stood into localStorage. A reload that re-snaps to the nearest cell costs nothing.
- **Persisted** (spike A: these are all the writes that carry a person's position):
  - `internal_last_known`: as it is. It is sealed and holds the latest record only (`last-known.ts:9`).
  - `held_check_in`: it should be **coarsened when held, and sealed** like last-known (F9).
- **Cleared on a wipe and a burn.** `presence.forget()` (F4), through `onWipe`, so another tab's wipe
  clears it as well.

### 1.4 Reconnect and wake

- **On `online`, on `visibilitychange` to visible, and on `resume`:**
  - set the screen's `now` at once (the map ticks every 5 s, `map +page.svelte:57`);
  - close the deaf interval;
  - show stored replays with their own converted age, as "from 02:26, before this phone was
    listening". `Waiting.before` already does this for the board (`board.svelte.ts:143-147`), and
    presence should do the same.
- **What a reconnect after 20 minutes recovers.** At most the last 300 s from strfry relays
  (`ephemeralEventsLifetimeSeconds = 300`), and nothing from relays that keep no ephemeral events.
  The first 15 minutes of the gap are gone, and the table must not pretend otherwise.
- **This is acceptable for a `Distress`.** Its ladder re-sends until a person acknowledges it, so a
  holder who reconnects still hears the latest attempt.

### 1.5 Updates mid-night (shared with S4, which owns LF19)

My recommendation for S4 is to **keep the previous release's `_app/immutable/` entries for one
activation**: copy them into `navcom-terminal-prev` in `activate`, and drop that cache at the next
activation. That way an open page's lazy chunks still resolve, and SvelteKit never falls back to a
full navigation.

The alternative is to `skipWaiting()` only when there is no active worker, and let `update.reload()`
post a skip message to the waiting worker. That is the standard "reload when ready" pattern, but it
leaves an old worker serving the shell for as long as any tab stays open. Either way, the S2
requirement is the same: **a page held by somebody out, or by a watch holder, is never reloaded except
by their own act.** The hold control already respects that (`update.svelte.ts:294`). The worker does
not.

### 1.6 Rejected alternatives

**Rejected 1: persist a short snapshot of the board and presence (Wipeable, with a 10-minute TTL),
so that a reload or an update loses nothing.**
- It is the anti-pattern "persist the board for history" with a timer on it. The board is Live
  (`data-tiers.md:9`), and a picture the phone was told rather than one it derived is exactly what
  `watch.svelte.ts` (the `whenWatchChangesHands` note) declines.
- What a reload loses is already rebuilt three ways:
  - operators restate when the watch changes hands (`session.svelte.ts:603-618`);
  - relays replay up to 300 s;
  - internal teams have sealed `internal_last_known`.
- The cause worth fixing is the reload (§1.5), not the loss.

**Rejected 2: measure every age on the monotonic clock (`performance.now()`), so that clock steps
cannot move it.**
- High Resolution Time does not say whether the monotonic clock advances during system sleep
  (W3C HR-Time, Editor's Draft, 6 Nov 2026, §2.1). Android's own interval clock, `uptimeMillis()`,
  *"stops when the system enters deep sleep"* (Android `SystemClock` reference).
- A phone with its screen off would under-count ages, and under-counting is the dangerous direction
  for invariant 7.
- It also does not survive a reload and cannot be compared across devices.
- Clock steps on reconnect are small anyway: a crystal drifting at 20 ppm loses about 24 ms over
  20 minutes. A step of any size comes only from a clock that was already wrong, and §1.1 measures
  that.

**Also rejected: date everything by receipt (`heard`), as presence does today.**
- Receipt says when a message reached us, not when the fix in it was taken. A hidden page gets no new
  fixes (W3C Geolocation, CRD 22 Dec 2026, §6.5) but keeps sending the last one (F7).
- A replay arrives "now" (LF11).

---

## 2. Findings

Each finding gives where it is, how it is known, and whose it is. Severity: **S1** means a person, a
Distress or a saved night is affected; **S2** is handling; **S3** is robustness or polish.

**F1. A phone more than 60 s slow cannot send anything ephemeral to a strfry relay, a `Distress`
included. Nothing measures the clock at the scale of seconds.** S1. VERIFIED for the mechanism;
LIKELY for how often it happens.
- **What stamps it.** A `Distress` is kind 20911, which is ephemeral (`kinds.ts:143`). It is stamped
  `created_at: Math.floor(Date.now() / 1000)` (`transport.ts:394`), with no seam to correct the time.
- **What refuses it.** strfry's defaults reject ephemeral events whose `created_at` is more than 60 s
  in the past, and any event more than 900 s in the future (`strfry.conf`
  `rejectEphemeralEventsOlderThanSeconds = 60`, `rejectEventsNewerThanSeconds = 900`; `events.cpp`
  throws `"ephemeral event expired"` and `"created_at too late"`; both read 2026-12-22).
- **Already observed here.** The repo recorded this refusal against `relay.damus.io` and `nos.lol` for
  held check-ins (`session.svelte.ts:319-322`, the field bench, 2026-12). Those two relays are in the
  commons list. `relay.snort.social` and `offchain.pub` are also in it; that they run strfry is LIKELY.
- **The only check today** is that the phone is not older than its build, with a tolerance of days
  (`clock.ts`, `BEHIND_TOLERANCE_SECONDS`). Its own doc says a clock running ahead "is undetectable
  this way". The `Date` header detects both directions.
- **Who is exposed.** `clock.ts` calls a handset that has been off for a week and has not synced "the
  ordinary case". Such a phone has every ephemeral event refused, in both directions.
- **What the operator is told.** Invariant 2 still holds, because the ladder reports that no relay
  took the event. But it fails for a reason the app could have measured and corrected, and it never
  says why.

**F2. A fast clock defeats the board's dating of a fix by the time it was taken.** S1. VERIFIED
(spike B, table 1b).
- **The rule today.** `position_at = min(fix.at, min(created_at, received))`
  (`board.svelte.ts:1489`, `1504`). Capping at receipt only stops a stamp from landing after
  receipt. It does not undo the offset in a fix taken earlier.
- **The effect.** A fix frozen 6 minutes ago, on a phone 300 s fast, reads **60 s old ("aging")
  instead of stale**. At 600 s fast, it reads **fresh**.
- **Why it stands.** strfry accepts clocks up to 900 s fast, so these events arrive.
- **Why it is the worse error.** Understating an age is the dangerous direction for invariant 7.
- **What fixes it.** The per-sender `m` in §1.2 cancels the offset: proposed age 360 s, stale.

**F3. The margin a still operator has before going stale is 60 s, and clock skew or `maximumAge` can
use all of it.** S2. VERIFIED by arithmetic (spike B, table 1); LIKELY for how often it happens.
- **The numbers.** A still operator re-sends every `FIX_STILL_SECONDS = 240`
  (`session.svelte.ts:295`). The map goes hollow at `BLIP_STALE_SECONDS = 300` (`blips.ts:48`).
- **What eats the margin.**
  - `maximumAge: 30_000` (`position.svelte.ts:162`) can hand back a fix already 30 s old;
  - a clock 30 s slow, which strfry accepts, uses the rest.
- **The effect.** A still, healthy operator reads **stale on the board just before each still
  re-send**: at an offset of −30 s, the age reaches 300; at −59 s, it reaches 329.
- **The test misses it.** `fix-due.test.ts:26` asserts only `FIX_STILL < BLIP_STALE`. It should
  assert `FIX_STILL + maximumAge + beat slack + |accepted skew| < STALE`, or the skew should be
  removed by §1.2.
- **If a stationary phone stops getting fixes.** Whether Chrome on the Redmi delivers
  `watchPosition` callbacks while stationary is not known (M-05d). If it does not, `fix.at` never
  advances, and §1.2's two ages are the honest answer: "heard 20 s ago · position from 6 min".

**F4. After a burn, the same tab keeps showing peers' callsigns and positions, for up to 180 s
today.** S1. VERIFIED.
- **Nothing clears presence.**
  - `doBurn()` destroys storage and then calls `goto('/terminal/')`, a client-side navigation with
    no reload (`wipe/+page.svelte:64-94`). `wiped-elsewhere.ts` deliberately does not reload the
    burning tab.
  - `presence.seen` is module state (`presence.svelte.ts:64`). Nothing hooks `onWipe` for it
    (grep: `onWipe(` has 7 callers, and presence is not one).
  - `operator.forget()` calls only `presence.stopBeat()` (`session.svelte.ts:1232`).
- **It is drawn.**
  - Status renders the peers section whenever `presence.out` is non-empty, with no identity check
    (`routes/terminal/+page.svelte:1111`).
  - The map draws the same list (`map +page.svelte:70`).
- **For the LC4 lane.** Keeping silent peers drawn as hollow for longer stretches this window to
  whatever the new expiry is (spike B, part 3). **The LC4 fix must ship with `presence.forget()`**,
  which clears `seen`, closes the subscription and stops the beat, wired to `onWipe` for burn at
  least.
- **The panic wipe is milder.** Pairing is Accruing and survives a wipe, so the same data comes back
  on the next heartbeat. Clearing it anyway is still right: the wipe screen promises the evening is
  gone.

**F5. Twenty minutes with no signal reads as everyone else going silent.** S2. VERIFIED.
- **The flag is false.** `presence.connected` is set to true as soon as the subscription object
  exists, before any relay answers (`presence.svelte.ts:135`), and nothing reads it (grep).
- **The truth is available.** `subscribe.ts` already knows which relays are answering:
  `listening()` at `:82` and `onlisten` at `:70`. Presence does not keep that, and the map does not
  show it.
- **The wrong attribution.** Peers fall out of `out` after 180 s (LC4) or go hollow, and the cause
  is attributed to *them*. Invariant 3 says absence reads as unknown; here the unknown is ours, and
  the screen should say so (the **deaf** row in §1.2).

**F6. Stored replays corrupt the skew estimate as well as the contact time.** S2. VERIFIED (spike B,
part 2). **This is for the LF11 lane.**
- **Where it happens.** `stateOf` passes `skewSeconds: p.heard − p.at` (`presence.svelte.ts:156`).
  `onevent` ignores `how.stored` (`:109`) and sets `heard` to the receipt time (`:129`).
- **The effect.** A heartbeat replayed after being stored for 299 s reads as a 299 s skew. That moves
  the peer's `until` later by the same amount (`core presence.ts:249`), so **"overdue" fires up to
  five minutes late**.
- **What the LF11 fix must also do.** Exclude stored events from any skew or contact reading. The
  per-sender `m` in §1.2 does this by construction.

**F7. Peers date a fix by when the heartbeat arrived, not when the fix was taken: the peer side of
LF4, which no lane holds.** S1. VERIFIED in code; LIKELY on how hidden-page timers behave.
- **What the code does.** `operatorBlips` sets `at: p.heard` (`blips.ts:147`), although the payload
  now carries `position.at` (`position.svelte.ts:145`).
- **When the fix freezes.** Geolocation does not deliver updates to a hidden document; they are
  dropped, not queued (W3C Geolocation §6.5).
- **What keeps sending it.** A hidden page that the browser has not frozen keeps running the 60 s
  heartbeat (`presence.svelte.ts:184`) and sends the same fix every time. The Page Lifecycle API says
  only that browsers freeze hidden pages "at their discretion" (Chrome docs, updated 16 Oct 2026).
- **The effect.** A peer's 20-minute-old fix reads as **fresh** on every beat.
- **The fix.** Date it by `min(position.at + m, heard)` and show both ages (§1.2).

**F8. An app update in the middle of the night can reload the page without anybody asking, which
loses all Live state held in memory.** S2. VERIFIED in code and spec; LIKELY for how often it happens.
- **The worker swaps in at once.**
  - `install` calls `skipWaiting()` unconditionally (`service-worker.ts:233-236`).
  - `activate` deletes every older `navcom-terminal-*` cache and calls `clients.claim()`
    (`:322-340`).
- **The next screen fails to load.** An open page that later imports a route chunk it has not
  loaded yet, such as `/terminal/map/`, asks for an old hash that is no longer in any cache.
  - **Online:** SvelteKit 2.70.2 checks `updated` and does a **full navigation**
    (`node_modules/@sveltejs/kit/src/runtime/client/client.js:1353-1359`).
  - **Offline:** the 503 from the worker becomes an error page.
- **A Distress push can trigger it.** The worker spec runs a Soft Update after any functional event,
  push included, whenever the registration is stale, meaning more than 86,400 s since its last
  update check (SW spec: *Fire Functional Event* step 8; §2.3). An on-call phone that has not
  navigated in a day is updated by the Distress page itself.
- **What a reload loses.**
  - Recovered: `resume()` recovers the sign-on, the held check-in, following the fix, and the beat
    (`session.svelte.ts:717-723`).
  - Lost: peers' presence, which refills mislabeled (LF11, F6).
  - On a holder's phone: the board, which is empty until restates arrive.
- **Ownership.** The mechanism is S4's (LF19). The requirement is S2's, set out in §1.5.

**F9. `held_check_in` is the one place a coordinate is written in plain text, and S3 would make it a
raw coordinate.** S2. VERIFIED.
- **The plain-text write.** `holdCheckIn` writes `{ at, payload }`, where `payload.position` is
  `position.current` (`session.svelte.ts:341`, `:866`, `:267-270`).
- **The stated rule it breaks.** `last-known.ts:9` seals its fixes "so the Wipeable blob never holds
  a coordinate in plain text". Spike A shows `held_check_in` is the only exception.
- **The S3 risk.**
  - **Today** the fix is coarsened on arrival (`position.svelte.ts:146`), so the held copy is
    coarse.
  - **After S3**, `position.current` becomes the raw fix. Unless `here()` coarsens before
    `holdCheckIn`, the **raw fix is persisted**.
- **The guard.** A property test at the storage boundary (M-05b), plus sealing it as last-known is
  sealed. The cost is small, because core `seal` is already in the terminal.

**F10. Saved streets survive a panic wipe, but the Sector a person works in does not.** S3.
VERIFIED in code; whether this is a conflict is a doctrine question.
- **What survives.**
  - `navcom-streets` is kept across releases, and only a burn takes it (`caches.ts:10`, `:17`;
    `storage.ts:368-372`).
  - `fireWipe` deletes only the mission area packs (`wipe/+page.svelte:59`).
- **The rule it sits beside.** "A place a person goes to is tonight's, whatever its size" makes
  `work_sector` Wipeable (`fields.ts`; `data-tiers.md:136`), and the owner's 15 Dec decision has the
  wipe remove the area's maps.
- **What it reveals.** "Save Manhattan for tonight" is the same kind of fact as a Sector.
- **Who decides.** The owner, through the decided-record seat and S4. The cost of wiping streets is
  a re-download of up to 22 MB on wifi.

**F11. `data-tiers.md` does not describe what the device does with Live data.** S3. VERIFIED; a bug
in the doc, not the code.
- **What the doc says.**
  - Line 9 gives Live a panic-wipe column of "N/A — already gone".
  - Line 130 puts team positions in Live, whose failure mode is "persisting it".
- **What the device does.**
  - It holds Live state in memory until `forget()` runs (F4).
  - It persists two Live-tier positions in Wipeable on purpose: `internal_last_known` and
    `held_check_in`.
- **The fix.** Rows for both, and a line saying that Live state in memory is part of what a wipe and
  a burn must end. That brings the narrative back into line with the code.

**F12. One fix has seven freshness cutoffs.** S2. VERIFIED.
- **The cutoffs.**
  - presence `out`: 180 s (`presence.svelte.ts:72`);
  - core `unheardAfter`: 180 s (`presence.ts:227`);
  - map aging and stale: 60 s and 300 s (`blips.ts:48-50`);
  - watch state `STALE_AFTER`: 300 s;
  - `NEAR_FRESH`: 300 s (`floor.ts:93`);
  - last-known: "one check-in interval", which can be an hour (`last-known.ts:184-186`).
- **What the operator sees.** The same member's fix can read **fresh in the team panel and hollow on
  the map** at 20 minutes.
- **The fix.** §1.2's table removes six of these rules rather than adding an eighth.

**F13. A fix's `timestamp` is taken without a plausibility bound.** S3. LIKELY.
- **The code.** `position.svelte.ts:145` checks only that the value is finite.
- **The risk.** A WebView reporting the wrong epoch, or a cached fix from hours earlier after a
  reload, would mark somebody permanently stale or move them back in time.
- **The fix.** Accept values within `[now − 12 h, now + 60 s]`. Outside that, use `now` and record
  that it was stamped by the phone, not by the receiver.

**F14. The precision setting for sharing survives a panic wipe.** S3. VERIFIED; this is a doctrine
note, not a defect.
- **The behaviour.** `position_precision` is Accruing and goes in the backup kit
  (`position.svelte.ts:57-61`; `fields.ts`). The next sign-on after a wipe resumes `exact` sharing
  with nothing asked.
- **For S3 to decide.** S3's "permission on a person's act" should say whether that is the act
  (sign-on) or not.

---

## 3. What survives what

This is the core output of the seat. "Memory" means module state in the page.

| State | Where | Reload | Update, no reload | 20 min offline | Panic wipe | Burn |
|---|---|---|---|---|---|---|
| Own fix (coarse today, raw after S3) | memory, `position.svelte.ts:93` | lost; restarted by `resume()` | kept | kept and frozen; dated by `fix.at` | cleared (`forget` → `position.stop`, `:1233`) | cleared |
| Sharing precision | Accruing | kept | kept | kept | **kept** (F14) | gone |
| Peers' presence and fixes | memory, `presence.svelte.ts:64` | lost; refilled within 60 s, replays mislabeled (LF11, F6) | kept | kept; reads as *their* silence (F5) | **kept in memory** (F4) | **kept in memory, shown up to 180 s** (F4) |
| Board entries and trails (watch) | memory, `board.svelte.ts:168`, `:195` | lost; restates plus ≤300 s replay | kept | frozen; aged by `said` | cleared (`board.forget`) | cleared |
| Per-sender skew | memory (only presence's `heard − at`) | lost | kept | kept | — | — |
| `held_check_in` (fix at press) | Wipeable, **plain text** (F9) | kept, resent by `resume()` | kept | kept; retried every 30 s and on `online` | destroyed | destroyed |
| `internal_last_known` | Wipeable, sealed | kept | kept | kept | destroyed | destroyed |
| `signon` (typed area), `last_check_in`, `watch_holding` | Wipeable | kept | kept | kept | destroyed | destroyed |
| Saved streets | `navcom-streets` cache | kept | kept (LC1 fixed) | kept | **kept** (F10) | destroyed |
| The old release's lazy chunks | `navcom-terminal-<old>` | — | **deleted** (F8) | — | — | destroyed |
| Distress page notification | OS notification shade | — | — | — | outside the app's reach; the bodies are fixed strings with no position (`page-notice.ts`) | same |

### Spike A: every storage write that carries a position, a place, an area or presence

From `storage_writes.py`: 96 write sites in all; 78 carry none of these.

| file:line | Store | Key | Carries | Lifetime |
|---|---|---|---|---|
| `lib/terminal/session.svelte.ts:341` | Wipeable | `held_check_in` | **a person's position, plain text** | until sent, stood down, wiped or burned; survives a reload and an update |
| `lib/terminal/internal/last-known.ts:95` | Wipeable | `internal_last_known` | **a person's position, sealed** | the latest per member; until the mission's keeping expires, a wipe or a burn |
| `lib/terminal/internal/mission.ts:312` | Wipeable | `internal_last_known` | same, rewritten when purged | same |
| `lib/terminal/session.svelte.ts:704` | Wipeable | `signon` | typed area | until stood down, wiped or burned |
| `lib/terminal/session.svelte.ts:332` | Wipeable | `last_check_in` | presence metadata (a time) | until the next sign-on, a wipe or a burn |
| `lib/terminal/watch.svelte.ts:76` | Wipeable | `watch_holding` | presence metadata | while out; a wipe or a burn |
| `lib/terminal/internal/roster.ts:78`, `mission.ts:306` | Wipeable | `internal_roster` | presence metadata | the mission's keeping; a wipe or a burn |
| `lib/components/layers/work.ts:28` | Wipeable | `work_sector` | area (Sector) | until changed; a wipe or a burn |
| `lib/terminal/patrol.ts:111` | either tier | `patrols` | typed area, no coordinates | Wipeable unless history is kept |
| `lib/components/watch/AnswerLookup.svelte:50` | Accruing (device) | `watch_region` | area last looked up | the decade |
| `lib/areas/points.ts:72` | Wipeable key | `navcom.wipeable.area-points` | a place, placed by hand | until sent (cap 200); a wipe or a burn |
| `lib/terminal/internal/spot.ts:42`, `:57` | Wipeable | `internal_spots_out` | a place | until sent (cap 50); a wipe or a burn |
| `lib/terminal/places.svelte.ts:69`, `:209`, `:231` | Accruing | `places`, `places_unsent` | a directory place | the decade |
| Cache API (6 sites) | `navcom-streets`, `-map`, `-area-pack`, `-terminal-*`, `-site-*` | — | **no person's position** | see the table above |

No IndexedDB is used. No position is written into history state or the URL: Com's history state
holds screen stacks and random handles (`routes/+page.svelte:223`, `people/cache.svelte.ts`).

---

## 4. Risks

**R: robustness**
- **R1.** A Date header that is wrong would shift every stamp. Mitigations:
  - TLS to the project's own origin;
  - apply only when `5 s < |offset| < 1 day`;
  - re-measure every 30 minutes;
  - Status shows the offset, so a wrong correction is visible.
- **R2.** An `m` learned from a sender whose clock later steps when it syncs. Mitigations:
  - an 8-event window;
  - reset `m` when the stamps from one sender go backwards by more than 5 s.
- **R3.** Keeping the previous release's chunks for one activation roughly doubles the terminal's
  precache for one release on a phone short of storage. It needs a quota check; S4 owns that.
- **R4.** If the per-sender `m` is shared between presence and the board, one module's reset must not
  corrupt the other's. Keep one `m` per sender, owned by the dating module.

**E: errors and reporting**
- **E1.** Relay refusals of the form `ephemeral event expired` are swallowed today: `heardFrom`
  classifies volume only (`refusing.svelte.ts:46-53`). They must raise the clock flag, and the
  `Distress` screen must say "the relays refused it because this phone's clock is wrong", not just
  "not taken".
- **E2.** Deafness has to be reported as a property of this phone, and never inferred as somebody
  else's silence (invariant 3).
- **E3.** A failed chunk while offline after an update reads as an error page. It should read as
  "a new version arrived; this screen will open once there's signal", with Status still working.

**X: edge cases**
- **X1.** A phone whose clock changes while the page is open, such as a manual fix after being told:
  every stored `heard` shifts. Detect a step when `Date.now()` and `performance.now()` disagree by
  more than 2 s between two ticks while visible, and re-base or clear the ages.
- **X2.** A page that was frozen and has just resumed: the age is wrong for up to one 5 s tick
  (`map +page.svelte:57`). Recompute on `resume` and `visibilitychange`.
- **X3.** A watch holder's board is empty after a reload until operators restate. The table must
  show "listening since" rather than "nobody out".
- **X4.** A `Distress` from a phone more than 900 s fast is refused as "too late" (F1). Correcting the
  clock fixes both directions.
- **X5.** Two tabs open: `presence.forget()` must run in every tab. `onWipe` and `wiped-elsewhere.ts`
  already reach the other tabs.

---

## 5. Cost

| Item | Code (gz, estimated) | Budget line | Data | Device and battery | Hosting |
|---|---|---|---|---|---|
| `clock` module, `Date` offset, refusal flag, Status readout | ~0.7 kB | terminal JS (220 kB hard limit) | 0 extra requests: it rides on the existing `version.json` fetch | none | 0 |
| Clock seam in core (`transport.ts` and the builders take `now`) | ~0.2 kB | terminal JS | — | — | — |
| Android shell: network and GNSS time bridge | ~40 lines of Java | APK | — | one cross-process call per read | — |
| Per-sender `m` plus the state table, replacing the 7 cutoffs | ~1.0 kB net | terminal JS (map and board are shared) | — | under 0.1 ms per event | — |
| `presence.forget()` and the `onWipe` hook | ~0.1 kB | terminal JS | — | — | — |
| Sealing `held_check_in` (core `seal` is already loaded) | ~0.2 kB | terminal JS | — | one NIP-44 seal per held check-in | — |
| Keeping the previous release's chunks for one activation (S4) | ~0.3 kB | worker (not a page line) | **storage:** about one release's `_app/immutable`, held once; measure it in M-05c | — | 0 |
| Converting call sites to `clock.now()` | 84 sites across 32 files (grep) | ±0 | — | — | — |

---

## 6. The measurements that will prove it

Each runs against the built artifact unless it says otherwise.

- **M-05a: a slow clock does not cost a `Distress`.**
  - **Setup.** Run a local strfry with its default config. Serve the built app with its clock
    shifted −120 s (Playwright `page.clock`, or an init script). Serve `version.json` with a true
    `Date` header.
  - **Pass.**
    - every event the page signs has a `created_at` within 5 s of server time;
    - strfry answers OK to a `Distress`;
    - Status shows the clock readout.
  - **The same run today** should fail with `ephemeral event expired`. Record that, so the test
    shows it bites.
- **M-05b: nothing at rest holds a coordinate finer than the chosen grid, and a wipe or burn leaves
  none behind.**
  - **Setup.** Wrap `Storage.prototype.setItem`. Sign on with exact and with coarse sharing, hold a
    check-in offline, reload and resume.
  - **Pass, while out.**
    - every value under `navcom*` parses, and every number pair that looks like a coordinate lies on
      the chosen grid;
    - no coordinate appears in plain text outside sealed fields.
  - **Pass, after a wipe and after a burn.** Within 1 s:
    - no coordinate is left in localStorage or Cache Storage;
    - no peer's callsign is left in `document.body.innerText` on `/terminal/` or `/terminal/map/`
      (F4).
- **M-05c: an update mid-night is not a reload.**
  - **Setup.** Build v1 and v2. Load v1 and sign on. Deploy v2, then fire a push, or call
    `registration.update()`. Open `/terminal/map/` for the first time.
  - **Pass.**
    - a `window` marker survives, so no navigation happened;
    - presence entries are still in memory;
    - the map renders;
    - the storage the previous release's chunks take is reported in bytes.
- **M-05d: the Redmi, 20 minutes in airplane mode, screen on and then off. This is a device run.**
  - **What is logged.**
    - the interval between `watchPosition` callbacks and the `fix.timestamp` deltas while
      stationary, with `enableHighAccuracy` both true and false (this answers F3);
    - heartbeat and position sends while hidden (F7);
    - `freeze`, `resume` and `document.wasDiscarded`;
    - what the map reads at reconnect.
  - **Pass.** The map says **deaf** for the gap and shows replays with their own ages.
- **M-05e: shown ages are never younger than the truth (a property test).**
  - **What it covers.** For every offset in [−60, 900] s, frozen ages in [0, 3600] s, and both
    stored and live delivery, ported from `dating_model.py` to fast-check.
  - **Pass.** `shownAge ≥ trueAge − 5 s`, and a stored event never sets contact.
  - **Also.** Extend `fix-due.test.ts:26` to the full margin inequality in F3.

---

## 7. Doctrine notes

- **"Persist the board for history."** This seat recommends no new persistence. The two positions
  already at rest are deliberate. One of them should be sealed and coarsened (F9). The narrative
  should name both (F11).
- **Invariant 7.** The two-age blip and the never-younger property (M-05e) are this invariant made
  testable. "Unknown, because this phone could not hear" is the honest reading of deafness, and it
  is also what invariant 3 asks of absence.
- **Invariant 5.** Live state in memory is tonight's, and must end with a wipe or a burn (F4).
  Whether saved streets are tonight's is the owner's call (F10). The decided record says only a burn
  takes them (`caches.ts:17`). The 15 Dec decision on area packs points the other way.
- **Invariant 2.** It is satisfied today, because a refused `Distress` is reported. F1 is the case
  where the ladder fails for a reason the phone could have measured. Correcting the clock removes an
  avoidable failure, and adds no new path near `Distress`.
- **Notifications.** The clock readout belongs on Status as a readout, with nothing that demands
  attention.
- **"Write a new rule when you find a gap."** The state table deletes six cutoffs (F12). The clock
  module answers the question `clock.ts` left open on purpose ("writing with an untrusted clock …
  deliberately not answered here"). That answer is a product judgement, so it goes to the owner
  with this memo.

---

## 8. Confidence

- **High** on every code fact marked VERIFIED. Each was read at file:line on `0e52c0bf`, and spike A
  enumerated every storage write.
- **High** on strfry's defaults. They were read from source today. **Medium** on how many relays in
  the commons run those defaults, and on how many field phones are more than 60 s wrong.
- **Medium** on how hidden pages behave on the Redmi (F3, F7, F8 timing). That is what M-05d is for.
- **Medium-high** that the approach is right. The two-age table and the measured clock are small,
  testable and remove rules. The update requirement depends on S4's choice of mechanism.

---

## Appendix: spike scripts

Run with `python3 -I <script> <path>`. The paths are `…/wt/program/web/src` for A and `…/wt/program`
for B.

### A. `storage_writes.py`

```python
#!/usr/bin/env python3
"""
Spike for perspective 05 (offline-first / service worker), foundations S2 and S3.

Enumerates every storage write in web/src (non-test) — the two localStorage tiers through
storage.ts `set`, direct localStorage/sessionStorage writes, Cache API puts — resolves the key
each writes, and classifies whether the value can carry a person's position or presence, with
its tier and lifetime. Keys with no classification are printed as UNCLASSIFIED so a new write
cannot slip past the table.

Usage: python3 -I storage_writes.py <repo>/web/src
"""
import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve()

# Curated from reading each write site (see 05-offline.md, the storage table).
# key -> (carries, lifetime)
#   carries: 'POSITION' (a person's fix), 'POSITION-SEALED', 'PLACE' (a place, hand-placed, not a
#   person), 'AREA' (typed/coarse area or sector), 'PRESENCE-META' (who/when, no fix), 'none'
KNOWN = {
    # wipeable tier (localStorage navcom.wipeable)
    'held_check_in': ('POSITION', 'until sent, stand-down, wipe or burn; survives reload and app update'),
    'internal_last_known': ('POSITION-SEALED', 'latest per member; until mission keeping expires, wipe or burn'),
    'internal_spots_out': ('PLACE', 'until sent (cap 50), wipe or burn'),
    'signon': ('AREA', 'until stand-down, wipe or burn'),
    'last_check_in': ('PRESENCE-META', 'until next sign-on, stand-down, wipe or burn'),
    'watch_holding': ('PRESENCE-META', 'while out; wipe or burn'),
    'work_sector': ('AREA', 'until changed, wipe or burn'),
    'team': ('none', 'wipe or burn'),
    'watch_teams': ('none', 'wipe or burn'),
    'watch_night': ('none', 'bounded 400, wipe or burn (actions only, no places)'),
    'internal_roster': ('PRESENCE-META', 'mission keeping, wipe or burn'),
    'internal_held': ('none', 'mission keeping, wipe or burn'),
    'internal_joined': ('none', 'mission keeping, wipe or burn'),
    'missions': ('none', 'wipe or burn (public mission packages)'),
    'mission_claims': ('none', 'wipe or burn'),
    'mission_history': ('none', 'wipe or burn'),
    'mission_releases': ('none', 'wipe or burn'),
    'mission_reports': ('none', 'wipe or burn'),
    'peer_cards': ('none', 'wipe or burn'),
    'record_notes': ('none', 'wipe or burn'),
    'watch_offered': ('none', 'wipe or burn'),
    'watch_phrases': ('none', 'wipe or burn'),
    'patrols': ('AREA', 'wipeable unless keep_patrol_history, then accruing; no coordinates'),
    # accruing tier
    'position_precision': ('none', 'decade; a preference, survives wipe'),
    'watch_region': ('AREA', 'decade (device); the area last looked up'),
    # direct keys
    'navcom.wipeable.area-points': ('PLACE', 'until sent (cap 200), wipe or burn'),
    'navcom.wipeable.area': ('none', 'mission area polygon; wipe or burn'),
    # caches
    'navcom-streets': ('none', 'kept across releases; burn'),
    'navcom-map': ('none', 'kept across releases, pruned to release; burn'),
    'navcom-area-pack': ('none', 'ciphertext; wipe (forgetPacks) or burn'),
    # accruing / device fields read at each site: identity, config, standing, contributions. None holds a fix.
    **{k: ('none', 'decade (accruing); burn only') for k in ['backup_made','callsign','card','card_listed','card_sent','contact_secret','corrections','corrections_unsent','emergency_contact','endorsements','endorsements_written','five_offer','held_watch_holders','keep_patrol_history','kem_keys','peers','relays','relays_own','revocations','root_alarms','secret','seen_roots','signature','watch_escalation','watch_founded','watch_holders','watch_retired','watch_secret','watch_sound','watchtower','lightning','lightning_squad']},
    'places': ('PLACE', 'decade (accruing); places the operator added to the directory'),
    'places_unsent': ('PLACE', 'decade (accruing) until sent'),
    '?key': ('none', 'restore writes kit fields only [fields.ts]; position_precision is the only position-adjacent one'),
    '?field': ('none', 'lightning addresses [funding.ts]'),
    'navcom.desk': ('none', 'a display preference; outside both tiers (survives wipe and burn? burn: yes, under navcom.)'),
    'navcom.pending-mission': ('none', 'sessionStorage; tab lifetime; wipe and burn clear it'),
    'navcom.pending-mission-name': ('none', 'sessionStorage; tab lifetime; wipe and burn clear it'),
    'navcom-terminal-<version>': ('none', 'dropped at next activation; burn'),
    'navcom-site-<version>': ('none', 'dropped at next activation; burn'),
}

SKIP_DIRS = {'node_modules'}


def consts(text: str) -> dict:
    out = {}
    for m in re.finditer(r"(?:export\s+)?const\s+([A-Z_][A-Z0-9_]*)\s*=\s*['`]([^'`]+)['`]", text):
        out[m.group(1)] = m.group(2)
    return out


def resolve(token: str, table: dict, imported: dict) -> str:
    token = token.strip()
    if token[:1] in "'\"`":
        return token.strip("'\"`")
    if token in table:
        return table[token]
    if token in imported:
        return imported[token]
    return f'?{token}'


# Constants exported from anywhere, for keys imported from another module.
GLOBAL = {}
files = [p for p in ROOT.rglob('*') if p.suffix in ('.ts', '.svelte') and '.test.' not in p.name
         and not SKIP_DIRS.intersection(p.parts)]
for p in files:
    GLOBAL.update(consts(p.read_text(errors='replace')))
# The two cache names built from the version string.
GLOBAL.setdefault('CACHE', 'navcom-terminal-<version>')

PATTERNS = [
    ('tier', re.compile(r"\bset\(\s*'(accruing|wipeable)'\s*,\s*([A-Za-z_'][A-Za-z0-9_'.\-]*)")),
    ('tier-fn', re.compile(r"\bset\(\s*(tier\(\))\s*,\s*([A-Za-z_'][A-Za-z0-9_'.\-]*)")),
    ('localStorage', re.compile(r"localStorage\.setItem\(\s*([A-Za-z_'`][^,]*)")),
    ('sessionStorage', re.compile(r"sessionStorage\.setItem\(\s*([A-Za-z_'`][^,]*)")),
    ('cache', re.compile(r"caches\.open\(\s*([A-Za-z_'`][^)]*)\)")),
    ('indexedDB', re.compile(r"indexedDB\.open\(\s*([^,)]*)")),
]

rows = []
for p in sorted(files):
    text = p.read_text(errors='replace')
    local = consts(text)
    if p.name == 'tiles.ts':
        local['CACHE'] = 'navcom-streets'
    if p.name == 'service-worker.ts':
        local.update({'CACHE': 'navcom-terminal-<version>', 'SITE': 'navcom-site-<version>'})
    for n, line in enumerate(text.splitlines(), 1):
        for kind, rx in PATTERNS:
            for m in rx.finditer(line):
                if kind in ('tier', 'tier-fn'):
                    tier = m.group(1) if kind == 'tier' else 'accruing|wipeable'
                    key = resolve(m.group(2), local, GLOBAL)
                    store = f'localStorage:{tier}'
                elif kind == 'cache':
                    # Only count opens that lead to a put on the same or a following line.
                    window = '\n'.join(text.splitlines()[n - 1:n + 6])
                    if '.put(' not in window and 'add(' not in window:
                        continue
                    key = resolve(m.group(1), local, GLOBAL)
                    store = 'CacheAPI'
                else:
                    key = resolve(m.group(1).split(')')[0], local, GLOBAL)
                    store = kind
                if key.startswith('?') and key[1:] in ('name', 'keyFor', 'salvageKey'):
                    continue  # storage.ts's own generic writer and salvage copy
                carries, life = KNOWN.get(key, ('UNCLASSIFIED', '?'))
                rows.append((str(p.relative_to(ROOT.parent)) + f':{n}', store, key, carries, life))

seen = set()
print('| file:line | store | key | carries | lifetime |')
print('|---|---|---|---|---|')
for r in rows:
    if r in seen:
        continue
    seen.add(r)
    print('| ' + ' | '.join(r) + ' |')

from collections import Counter
c = Counter(r[3] for r in seen)
print()
print('write sites:', len(seen), dict(sorted(c.items())))
pos = sorted({r[2] for r in seen if r[3].startswith('POSITION')})
print('keys carrying a person\'s position:', pos)
unc = sorted({r[2] for r in seen if r[3] == 'UNCLASSIFIED'})
print('unclassified keys:', unc)
```

### B. `dating_model.py`

```python
#!/usr/bin/env python3
"""
Perspective 05 spike: how the code as it stands dates positions across clock skew, a 20-minute
receiver outage with a relay replay, and a burn — against the S2 rule proposed in 05-offline.md.

Constants are read from the source so the model moves with the code. No browser, no device.

Usage: python3 -I dating_model.py <repo>
"""
import re
import sys
from pathlib import Path

REPO = Path(sys.argv[1])


def const(rel: str, name: str) -> int:
    text = (REPO / rel).read_text()
    m = re.search(rf"\b{name}\s*=\s*([0-9_]+)\s*;", text)
    if not m:
        raise SystemExit(f'{name} not found in {rel}')
    return int(m.group(1).replace('_', ''))


FIX_STILL = const('web/src/lib/terminal/session.svelte.ts', 'FIX_STILL_SECONDS')       # 240
FIX_EVERY = const('web/src/lib/terminal/session.svelte.ts', 'FIX_EVERY_SECONDS')       # 60
STALE = const('web/src/lib/map/blips.ts', 'BLIP_STALE_SECONDS')                         # 300
AGING = const('web/src/lib/map/blips.ts', 'BLIP_AGING_SECONDS')                         # 60
HEARTBEAT = const('web/src/lib/terminal/presence.svelte.ts', 'HEARTBEAT_SECONDS')       # 60
MISSES = const('web/src/lib/terminal/presence.svelte.ts', 'MISSES_BEFORE_UNKNOWN')      # 3
# strfry defaults (https://raw.githubusercontent.com/hoytech/strfry/master/strfry.conf, read 2026-12-22)
STRFRY_EPHEMERAL_REJECT_OLDER = 60
STRFRY_REJECT_NEWER = 900
STRFRY_EPHEMERAL_KEEP = 300
MAX_AGE_OPTION = 30  # position.svelte.ts:162 maximumAge 30_000 ms


def state(age: float) -> str:
    return 'stale' if age >= STALE else 'aging' if age >= AGING else 'fresh'


print('Constants read from source:', dict(FIX_STILL=FIX_STILL, FIX_EVERY=FIX_EVERY, STALE=STALE, AGING=AGING,
                                         HEARTBEAT=HEARTBEAT, MISSES=MISSES))
print()

# ---------------------------------------------------------------------------------------------
print('1. A still operator sharing coarse, seen on the watch board, by sender clock offset.')
print('   Board today: position_at = min(fix.at, min(created_at, received))  [board.svelte.ts:1489,1504]')
print('   Proposed:    position_at = min(fix.at + m, received), m = min over live events of (received - created_at)')
print(f'   Worst moment: just before the next still send, {FIX_STILL}s after the last, fix up to {MAX_AGE_OPTION}s old when sent.')
print('   offset(s) | strfry takes it? | age today | state today | age proposed | state proposed')
for offset in (-120, -61, -59, -30, 0, 30, 300, 899, 901):
    accepted = -STRFRY_EPHEMERAL_REJECT_OLDER <= offset <= STRFRY_REJECT_NEWER
    true_age = FIX_STILL + MAX_AGE_OPTION  # seconds since the fix was really taken
    # Today: the sender's stamps are in its own frame; a fast clock is capped at receipt, a slow one is not.
    fix_at_today = -true_age + offset  # relative to receiver's now, before the cap
    age_today = max(-min(fix_at_today, -FIX_STILL), 0)  # capped at receipt of the last send
    age_proposed = true_age  # m cancels the offset (delay assumed ~0)
    print(f'   {offset:>9} | {"yes" if accepted else "REFUSED":>16} | {age_today:>9} | {state(age_today):>11} | '
          f'{age_proposed:>12} | {state(age_proposed):>14}')
print('   -> a phone more than 60 s slow is not late on the board, it is absent: strfry refuses every ephemeral')
print('      event it signs, Distress (kind 20911) included [transport.ts:394]. Inside the window, the 60 s between')
print(f'      FIX_STILL ({FIX_STILL}) and STALE ({STALE}) is the whole margin, and maximumAge alone uses half of it.')
print()

# ---------------------------------------------------------------------------------------------
print('1b. A frozen fix: the page went hidden 6 or 20 min ago, so no fix since [W3C Geolocation §6.5], and the')
print('    position signal now re-sends it (the board-side LF4 fix dates it by fix.at). Age shown on the board:')
print('   frozen(s) | offset(s) | age today | state today | age proposed | state proposed')
for frozen in (360, 1200):
    for offset in (0, 120, 300, 600, 899):
        fix_at_today = -frozen + offset
        age_today = max(-min(fix_at_today, 0), 0)  # said = received for a live event from a fast clock
        print(f'   {frozen:>9} | {offset:>9} | {age_today:>9} | {state(age_today):>11} | {frozen:>12} | {state(frozen):>14}')
print('   -> a fast clock, which strfry accepts up to 900 s ahead, takes up to 15 minutes off a frozen fix\'s age')
print('      on the board: the dangerous direction [invariant 7]. Capping at receipt does not catch it.')
print()

# ---------------------------------------------------------------------------------------------
print('2. Receiver offline for 20 minutes, page open; a peer heartbeats every 60 s throughout.')
out_window = HEARTBEAT * MISSES
gap = 20 * 60
print(f'   Peer leaves presence.out at {out_window}s of silence [presence.svelte.ts:72] (LC4 lane).')
print(f'   On reconnect a strfry relay replays the last {STRFRY_EPHEMERAL_KEEP}s of stored presence; the newest is')
replayed_age = HEARTBEAT // 2  # mean age of the newest stored heartbeat at the moment of reconnect
print(f'   on average {replayed_age}s old, the oldest kept {STRFRY_EPHEMERAL_KEEP}s. Today heard = Date.now() at receipt')
print('   [presence.svelte.ts:129] (LF11 lane) and the skew estimate is heard - at [presence.svelte.ts:156]:')
for stored_age in (0, replayed_age, 180, 299):
    skew_estimate = stored_age  # what heard - at reads for a stored event from a correct clock
    print(f'     stored event {stored_age:>3}s old -> shown age 0 (fresh); skew read as {skew_estimate}s, so the')
    print(f'       peer\'s "until" moves {skew_estimate}s later and "overdue" fires {skew_estimate}s late [core presence.ts:247-249]')
print(f'   What the screen cannot say today: for the whole {gap}s it was THIS phone that heard nothing.')
print('   presence.connected is set true without any relay answering [presence.svelte.ts:135] and nothing reads it.')
print()

# ---------------------------------------------------------------------------------------------
print('3. After a burn in the same tab.')
print('   burn() destroys storage; doBurn() then goto(/terminal/) without a reload [wipe/+page.svelte:64-99].')
print('   presence `seen` is module state with no onWipe hook [presence.svelte.ts:64; grep onWipe]; Status renders')
print('   presence.out without an identity check [routes/terminal/+page.svelte:1111]; the map draws it [map +page.svelte:70].')
print(f'   Exposure window today: peers heard in the last {out_window}s stay listed with callsign and position.')
for keep in (out_window, STALE, 1800):
    print(f'     if the LC4 fix keeps silent peers drawn for {keep}s, a burned phone shows them for up to {keep}s')
```

### B, output at `0e52c0bf`

```text
Constants read from source: {'FIX_STILL': 240, 'FIX_EVERY': 60, 'STALE': 300, 'AGING': 60, 'HEARTBEAT': 60, 'MISSES': 3}

1. A still operator sharing coarse, seen on the watch board, by sender clock offset.
   Board today: position_at = min(fix.at, min(created_at, received))  [board.svelte.ts:1489,1504]
   Proposed:    position_at = min(fix.at + m, received), m = min over live events of (received - created_at)
   Worst moment: just before the next still send, 240s after the last, fix up to 30s old when sent.
   offset(s) | strfry takes it? | age today | state today | age proposed | state proposed
        -120 |          REFUSED |       390 |       stale |          270 |          aging
         -61 |          REFUSED |       331 |       stale |          270 |          aging
         -59 |              yes |       329 |       stale |          270 |          aging
         -30 |              yes |       300 |       stale |          270 |          aging
           0 |              yes |       270 |       aging |          270 |          aging
          30 |              yes |       240 |       aging |          270 |          aging
         300 |              yes |       240 |       aging |          270 |          aging
         899 |              yes |       240 |       aging |          270 |          aging
         901 |          REFUSED |       240 |       aging |          270 |          aging
   -> a phone more than 60 s slow is not late on the board, it is absent: strfry refuses every ephemeral
      event it signs, Distress (kind 20911) included [transport.ts:394]. Inside the window, the 60 s between
      FIX_STILL (240) and STALE (300) is the whole margin, and maximumAge alone uses half of it.

1b. A frozen fix: the page went hidden 6 or 20 min ago, so no fix since [W3C Geolocation §6.5], and the
    position signal now re-sends it (the board-side LF4 fix dates it by fix.at). Age shown on the board:
   frozen(s) | offset(s) | age today | state today | age proposed | state proposed
         360 |         0 |       360 |       stale |          360 |          stale
         360 |       120 |       240 |       aging |          360 |          stale
         360 |       300 |        60 |       aging |          360 |          stale
         360 |       600 |         0 |       fresh |          360 |          stale
         360 |       899 |         0 |       fresh |          360 |          stale
        1200 |         0 |      1200 |       stale |         1200 |          stale
        1200 |       120 |      1080 |       stale |         1200 |          stale
        1200 |       300 |       900 |       stale |         1200 |          stale
        1200 |       600 |       600 |       stale |         1200 |          stale
        1200 |       899 |       301 |       stale |         1200 |          stale
   -> a fast clock, which strfry accepts up to 900 s ahead, takes up to 15 minutes off a frozen fix's age
      on the board: the dangerous direction [invariant 7]. Capping at receipt does not catch it.

2. Receiver offline for 20 minutes, page open; a peer heartbeats every 60 s throughout.
   Peer leaves presence.out at 180s of silence [presence.svelte.ts:72] (LC4 lane).
   On reconnect a strfry relay replays the last 300s of stored presence; the newest is
   on average 30s old, the oldest kept 300s. Today heard = Date.now() at receipt
   [presence.svelte.ts:129] (LF11 lane) and the skew estimate is heard - at [presence.svelte.ts:156]:
     stored event   0s old -> shown age 0 (fresh); skew read as 0s, so the
       peer's "until" moves 0s later and "overdue" fires 0s late [core presence.ts:247-249]
     stored event  30s old -> shown age 0 (fresh); skew read as 30s, so the
       peer's "until" moves 30s later and "overdue" fires 30s late [core presence.ts:247-249]
     stored event 180s old -> shown age 0 (fresh); skew read as 180s, so the
       peer's "until" moves 180s later and "overdue" fires 180s late [core presence.ts:247-249]
     stored event 299s old -> shown age 0 (fresh); skew read as 299s, so the
       peer's "until" moves 299s later and "overdue" fires 299s late [core presence.ts:247-249]
   What the screen cannot say today: for the whole 1200s it was THIS phone that heard nothing.
   presence.connected is set true without any relay answering [presence.svelte.ts:135] and nothing reads it.

3. After a burn in the same tab.
   burn() destroys storage; doBurn() then goto(/terminal/) without a reload [wipe/+page.svelte:64-99].
   presence `seen` is module state with no onWipe hook [presence.svelte.ts:64; grep onWipe]; Status renders
   presence.out without an identity check [routes/terminal/+page.svelte:1111]; the map draws it [map +page.svelte:70].
   Exposure window today: peers heard in the last 180s stay listed with callsign and position.
     if the LC4 fix keeps silent peers drawn for 180s, a burned phone shows them for up to 180s
     if the LC4 fix keeps silent peers drawn for 300s, a burned phone shows them for up to 300s
     if the LC4 fix keeps silent peers drawn for 1800s, a burned phone shows them for up to 1800s
```
