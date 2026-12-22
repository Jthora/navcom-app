# Decision log

| Item or finding | Fate | Date | Evidence | Landing commit | Deployed build |
|---|---|---|---|---|---|
| LC1 saved streets deleted on every service-worker activation | fixed on `relay/integration` (`e899032c`) | 2026-12-22 | audit LC1, verified by reading `service-worker.ts` | `e899032c` | not on `main` (M16) |
| LF4 board side: fixes dated by when they were taken | fixed on `relay/integration` (`6d2458af`, `7571a22e`) | 2026-12-22 | audit LF4 | as named | not on `main` (M16) |
| LF2 heading-up radar mirrored | fixed on `maps/fix-lane` (`a1099c44`), property test over every heading | 2026-12-22 | audit LF2, verified by hand | pending verification | — |
| LF3 stale blip invisible on streets | fixed (`cf98484f`); paint moved to engine-free `blip-layers.ts`, evaluated by the real style-spec evaluator | 2026-12-22 | audit LF3 | pending | — |
| LF20 compass arrow spins past north | fixed (`df558b70`) | 2026-12-22 | audit LF20 | pending | — |
| LC12 compass orientation (partial) | fixed for screen orientation and per-frame throttle (`1fecda18`); tilt-compensated formula deferred | 2026-12-22 | audit LC12 | pending | — |
| LC3 own blip always "0s ago" | fixed (`fe3fa31d`) | 2026-12-22 | audit LC3 | pending | — |
| LC4 peers vanish before stale | fixed (`44f60e59`); docs and code now agree on 60 s / 300 s, held by a test that reads the prose | 2026-12-22 | audit LC4 | pending | — |
| LF5 Distress off the board reads fresh forever | fixed (`51f23adf`) | 2026-12-22 | audit LF5 | pending | — |
| LF11 replayed presence read as just heard | fixed (`c0a708ab`) | 2026-12-22 | audit LF11 | pending | — |
| LF4 peer side | fixed (`875c0188`), dated on the sender's own clock | 2026-12-22 | audit LF4 | pending | — |
| M7, LC9, LC10 framing, follow, deselect | fixed (`7df085e2`) | 2026-12-22 | audit M7 | pending | — |
| LF1 Lower Manhattan read as Brooklyn | fixed (`1f96e826`); true borough polygons deferred to S4 | 2026-12-22 | audit LF1 | pending | — |
| LC6 location asked unprompted on the landing page | fixed (`121b2b47`) | 2026-12-22 | audit LC6 | pending | — |
| LF7, M10 WebGL1 probe; Save offered with no streets | fixed (`3f836511`) | 2026-12-22 | audit LF7 | pending | — |
| NEW (audit 05) in-memory presence survives a wipe or burn in the tab that ran it; LC4's last-heard memory would lengthen it | to fix on `maps/fix-lane` before it lands: presence forgets on `onWipe` | 2026-12-22 | S2-S3/05-offline.md; `storage.ts` burn/panicWipe reload other tabs only | — | — |
| NEW (audit 10) street map reads colour tokens from `<html>`, so every token but ground falls back to defaults | next fix batch | 2026-12-22 | S2-S3/10-accessibility.md, `streets.ts:132-133` | — | — |
| NEW (audit 03) with fixes dated honestly, a still phone re-sends its old fix every 240 s and reads hollow most of the time (simulated 83%, premise LIKELY) | to fix on `maps/fix-lane` before it lands: take a fresh fix on the still beat; S2 decides cadence-relative ageing | 2026-12-22 | S2-S3/03-interaction.md | — | — |
| NEW (audit 05) presence survives a wipe or burn in the tab that ran it | fixed (`3fa235e2`); presence, position, board (and its spot reports), last-known and passed-on clear on `onWipe` | 2026-12-22 | wipe-memory.test.ts, 9 tests (8 fail without) | merged into `maps/fix-lane` | — |
| NEW (audit 03) still phone reads hollow | fixed (`0a3eb77a`); a fresh fix on the still beat, never re-dating an old one | 2026-12-22 | session-still.test.ts (8), fix-due.test.ts (+2) | merged into `maps/fix-lane` | — |
| OWNER: other tabs keep the operator session after a wipe, because wiring `operator.forget` to `onWipe` there could cancel a Distress being sent from that tab | owner question for the Phase 1 sitting | 2026-12-22 | fix-d report | — | — |
| NEW (audit 08, 05) a phone >60 s slow cannot send a Distress on any strfry relay; the operator is told "no relay took it" with no cause | in progress on `maps/fix-distress-clock` | 2026-12-22 | strfry.conf defaults read 2026-12-22; session.svelte.ts took===0 path | — | — |
| NEW (audit 09) the watch's Distress card dates the fix by receipt; each retry a new card, so it always reads ≤ ~80 s old | in progress on `maps/fix-distress-clock` | 2026-12-22 | 09-safety.md, watch/+page.svelte:307-308 | — | — |
| DEVICE DM1 (Redmi A3, 13:25) | app `827a58f`, versionCode 1 (confirms RC45), targetSdk 36, WebView 159.0.8154.107, Android 16. **Location permissions now granted=true, USER_SET** — they were granted=false at 10:41. Nobody on this machine tapped the phone; the likeliest cause is that this session's 10:41 reload of the landing page raised the system dialog after its 5 s screenshot (LC6, live on the device) and it was answered on the phone. Owner to confirm whether the grant was intended | 2026-12-22 | `dumpsys package app.navcom` at 10:41 and 13:25 | — | — |
| DEVICE DM3 | not on the idle whitelist; RUN_IN_BACKGROUND default allow | 2026-12-22 | `dumpsys deviceidle`, `cmd appops` | — | — |
| DEVICE DM4 | magnetometer present (mmc5603) with a geomagnetic rotation vector: compass costs and the heading fixes apply on the floor device | 2026-12-22 | `dumpsys sensorservice` | — | — |
| DEVICE DM6 | navcom.app serves `273b3cc` built 2026-11-17 (`main`); the phone runs `827a58f` (field-native). Release split confirmed (M16, RC11–13) | 2026-12-22 | `/version.json`, `dumpsys package` | — | — |
| DEVICE DM7 | **refutes the S3/S4 sheet's "navigator.permissions does not exist in the wrapper's WebView"**: it exists on WebView 159, and reports geolocation `prompt` while Android holds the grant. The LC6 gate therefore never asks in the app (safe), and the two permission layers disagree | 2026-12-22 | CDP evaluate in the app's WebView | — | — |
