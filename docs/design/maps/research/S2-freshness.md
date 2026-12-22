# S2 research: freshness and dating of shared positions

Research team (scout, analyst, synthesist) for foundation **S2** in
[`map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A, and the freshness half of items
2.2 and 2.3 (§5).

**What S2 decides (the plan's line):**
- a fix is dated by when it was taken;
- receipt bounds against the sender's clock;
- how stored events are read;
- fresh, aging, stale and last-known as **one state table** shared by the grid, streets, radar and board.

**What it absorbs:** LC3, LC4, LF4, LF5, LF11, LF12 and the "three minutes" doc mismatch
([`map-audit-2026-12-22.md`](../../map-audit-2026-12-22.md) C5).

Read 2026-12-22. Every source carries its URL and that date. **Claim** marks a vendor's statement that
nothing here checked. *Scouted* means seen only through a search summary, not read. Open-source code was
read at a pinned commit (given once per repo); line numbers are at that commit. Nothing was built, run
or cloned.

---

## 0. Internal prior art, read first

The worktree is `maps/program` at `0e52c0bf`.

| Where | What it does today | Finding |
|---|---|---|
| `web/src/lib/map/blips.ts:43-56` | `BLIP_STALE_SECONDS = 300`, `BLIP_AGING_SECONDS = 60`; `freshness()` returns `fresh` for `at === null` | LF5: a Distress off the board is built with `at: null` (`:101`) and reads fresh forever |
| `blips.ts:134` | self is `at: now` | LC3: your own blip is always "0 s" |
| `blips.ts:147` | a peer is `at: p.heard`, its **receipt** time | the right clock for live events, the wrong one for stored ones (LF11) |
| `web/src/lib/terminal/presence.svelte.ts:29-38, 71-77` | heartbeat 60 s, three misses: a peer leaves `out` at **180 s** | LC4: a peer is gone 120 s before its blip would have gone hollow |
| `presence.svelte.ts:44-60` | keeps both `at` (sender's clock, "used only to order") and `heard` (receipt, "what staleness is measured from") | the right split, written down. But see `stateOf` |
| `presence.svelte.ts:109-131` | `onevent(event)`: ignores the third argument | `subscribe.ts:169-178` already passes `{ stored }`, so the fix for LF11 is mechanical |
| `presence.svelte.ts:156` | `skewSeconds: p.heard - p.at` | "skew" here is skew **plus** transit **plus** time on a relay's disk. For a replayed event it is a storage age read as a clock error |
| `web/src/lib/terminal/board.svelte.ts:1504` | `fixAt = min(fix.at, pressed)`: both are the **sender's** clocks | LF12. Then aged against the watch's clock |
| `web/src/lib/terminal/position.svelte.ts:145` | `at = fix.timestamp` (`GeolocationPosition.timestamp`) | which clock that is depends on the provider (§1.13) |
| `web/src/lib/terminal/session.svelte.ts:282-294` | exact: looks every 15 s, sends after 15 m; still: says so every **240 s**; rough: 60 s | the stale point (300 s) is **1.25×** the still interval (§2) |
| `packages/core/src/events/watch-state.ts:225, 239` | watch state: `STALE_AFTER_SECONDS = 300`, `CLOCK_TOLERANCE_SECONDS = 120` | the app tolerates 120 s of skew; the relays it uses tolerate 60 s for ephemeral kinds (§1.12) |
| `packages/core/src/events/kinds.ts:14, 143` | presence `20913`, Distress `20911`, signal `20910` | **all three are ephemeral kinds** (NIP-01: 20000–29999) |
| `packages/core/src/relays.ts:25, 38` | default relays `relay.damus.io`, `nos.lol`, `offchain.pub`; the watch adds `relay.snort.social` | the first three run strfry (NIP-11, read live, §1.12) |
| `docs/spec/signals.spec.md:248-251` | knows strfry refuses an ephemeral event "stamped more than a minute before its own clock", for kept check-ins | the same rule refuses **everything ephemeral** from a phone whose clock is more than a minute slow (finding F3) |
| `docs/spec/watch-state.spec.md:46-73` | for the watch state: fast clock reads Dark (safe), slow clock reads live (unsafe) | the asymmetry is already doctrine for `10910`. S2 applies it to blips |
| `web/src/lib/built.ts:1-22` | "a phone cannot legitimately predate the build it is running" | one lower bound on this phone's clock, already in the bundle |
| `web/src/lib/outside.ts:242-255` | `agoOf()`: `just now`, `3 min ago`, `2 h ago`; `in this phone's future` past −60 s | the app's existing age vocabulary. S2 should reuse it, not invent another |
| `docs/design/map.md:1060-1061` | "hollow once nothing has been heard for three minutes" | the doc mismatch: code says 300 s |

---

## 1. Systems studied

Each system fills the template from plan §4: (1) problem and users, (2) interaction, (3) numbers,
(4) stack and data, (5) privacy, (6) failure modes, (7) licence, (8) take / surpass / forbid. The take and
forbid columns are collected in §4.

### 1.1 Cursor on Target event schema (MITRE; read from the copy in ATAK-CIV)

1. **Problem.** A common XML event for "what, where, when" between military systems. Positions,
   tracks and alerts all use it.
2. **Interaction.** None of its own. Every event carries the timestamps that everything downstream ages by.
3. **Numbers.** All times are ISO 8601, with optional fractional seconds.
   - `time`: "a time stamp placed on the event when generated … In V2.0, time indicates the 'birth' of
     an event".
   - `start` and `stale`: "the event's validity interval". The schema's own example is generated at
     noon, about a target valid from 13:00 to 13:30.
   - `qos` assurance includes `d`, "dropped only after stale time". The schema's example for a Mayday
     position is `9-r-g`: priority 9, replace, guaranteed.
4. **Stack and data.**
   - **There is no field for when the fix was taken.** `<track>` carries course and speed;
     `<precisionlocation>` carries only source labels (`geopointsrc`, `altsrc`); `<status>` carries
     battery.
   - `how` is **provenance**, not age: `m-g` machine GPS, `h-e` human estimated, `m-p` predicted,
     `m-r` relayed.
   - `uid`: "the latest (ordered by timestamp) overwrites all previous events". This is the only ordering
     or dedupe rule.
   - `<_flow-tags_>`: each system that handles an event adds "the time stamp when the information was
     sent out from that system". It is a per-hop timestamp trail, and the only place in the standard
     where transit delay is visible.
   - TAK's protobuf names the field honestly: `uint64 sendTime = 6; // <event time="x">`.
5. **Privacy.** Not addressed by the schema.
6. **Failure modes.** The MITRE developer guide says stale before start means "drop track". A TAK
   maintainer says TAK uses stale equal to start, "contrary to the 2005 MITRE document". The guide's
   own PDF returned 403, so this is *scouted* through ATAK-CIV issue #131.
7. **Licence.** © 2005 MITRE. "Approved for Public Release; Distribution Unlimited" (Case #11-3895).
   Free to distribute; not an open licence.

Sources:
- `takcot/mitre/CoT Base-Event Schema (PUBLIC RELEASE).xsd` lines 1–14 and 334–430, plus the Flow-Tags,
  Link and Track XSDs. ATAK-CIV at `889eee29`,
  https://github.com/deptofdefense/AndroidTacticalAssaultKit-CIV, read 2026-12-22.
- `takproto/cotevent.proto`, same commit, read 2026-12-22.

### 1.2 ATAK-CIV: how it reports its own position and ages everyone else's (code)

1. **Problem.** Blue-force tracking on Android phones, for teams on a mesh (UDP multicast) and through
   a TAK Server.
2. **Interaction.** Positions arrive and the marker moves. With silence, after a while the icon greys;
   later still the marker is removed. A contact's profile shows "Last Report 3m 12s ago".
3. **Numbers.**
   - **What it sends** (`ReportingRate.java` 38–111, 545–605; `res/xml/reporting_preferences.xml`).
     The strategy is Dynamic by default. It checks once a second whether to send.

     | Mode | Send interval | `stale − start` written into the event |
     |---|---|---|
     | Stationary (< 1 mph), mesh | 30 s | 2 × 30 + 15 = **75 s** |
     | Stationary, server | 180 s | 2 × 180 + 15 = **375 s** |
     | Moving, between 1 and 30 mph | interpolated, about 13.6 s at 5 m/s | 2 × interval + 15 |
     | Fast (≥ 30 mph) | 2 s | 19 s |
     | Constant, mesh | 3 s | 3 × 4 + 15 = 27 s |

   - **It re-sends early.** It sends when 10 s or less remain before its own declared stale
     (`STALE_BUFFER = 10000`, lines 61, 404–406). While the sender lives, a receiver never sees it go stale.
   - **It also sends immediately** on more than 50 m of altitude change, more than 3.13 m/s of speed
     change, a change of identity fields, or on connecting.
   - **How it ages what it receives** (`MarkerImporter.java` 247–273; `CotMarkerRefresher.java`
     129–287; `CotMapComponent.java` 181, 436–438):
     - `lastUpdateTime` is **this device's receipt time**, not the event's `time`;
     - `autoStaleDuration = 1.5 × (stale − start)`;
     - a 2 s timer marks a marker stale once `lastUpdateTime + autoStaleDuration ≤ now`.

     The effective rule is: **stale at receipt + 1.5 × the sender's declared window**. That is about 3×
     the sender's interval plus 22.5 s. Worked: a stationary server user is stale at 562 s and removed at
     about 14 min 23 s; a stationary mesh user at 112 s and 7 min 53 s.
   - **Removal.** "Stale item clean up time", default **5 min** after stale. The choices are Immediately,
     1, 5 or 20 min, 1 h, 6 h or 1 day. There is no "never"; the code comment says `//20 minute default`
     against the value 5. Emergency types (`b-a*`) never auto-stale (`CotMapAdapter.isAtakSpecialType`
     263–317).
   - **The fix-age signal.** `how` drops from `m-g` to `h-e` when the last GPS update is older than
     `GPS_TIMEOUT_MILLIS = 10000` (`LocationMapComponent.java` 187). The last point keeps being sent,
     labelled human-estimated. It is the only fix-age signal in the message.
   - **Clock.** "Use GPS Time" is on by default. `CoordinatedTime` is the system clock corrected to GPS
     time. On a drift above **10 s** there is a one-time notice, "System Time Drift Detected"
     (`LocationMapComponent.java` 1400–1475). The code comment says 5 s.
   - **Wording** (`MathUtils.GetTimeRemainingOrDateString` 93–150): `0s`, `%dm %ds ago`, `%dh %dm ago`,
     `N hours ago`, `N days ago`, then a UTC date.
4. **Stack and data.** Android, Java and C++ (commo). Mesh traffic is UDP multicast to `239.2.3.1:6969`;
   server traffic is TCP/TLS. Each contact has states `CURRENT` (green), `STALE` (olive `0xFF999966`) and
   `DEAD` (red `0xFF993333`). **A new contact object starts as DEAD** (`Contact.java` 34–50, 71).
5. **Privacy.** The position report is sent in clear on the mesh. It carries the callsign, IP endpoint,
   team, role, battery, course and speed, device model, OS, and optionally a phone number.
   - "Hide my current position" sends **0,0** rather than omitting the position (lines 755–758).
   - So does "Report Location before obtaining location fix", which is on by default.
6. **Failure modes.**
   - **Last arrival wins.** No comparison of an incoming `time` with the stored one was found in
     `MarkerImporter`, `MapItemImporter` or `CotImporterManager`. A late packet moves a marker back and
     makes it look fresh. This is an inference from code reading.
   - Issue #154: a stale marker "removes after 5 to 10 minutes (sometimes it takes even longer)".
   - Issue #131: an event with stale ≤ start "becomes active and subsequently never becomes stale". The
     maintainer called it "a bug".
   - The user manual (v4.5, p.31) presents stale as offline: "If a contact is no longer online … the
     marker changes to gray."
7. **Licence.** GPL-3.0. Federal-employee work is public domain where copyright does not apply.

Sources (all read 2026-12-22):
- ATAK-CIV at `889eee292c43d3d2eafdd1f2fbf378ad5cd89ecc`. The files named above are under
  `atak/ATAK/app/src/main/java/com/atakmap/…` and `res/xml/`.
- https://github.com/deptofdefense/AndroidTacticalAssaultKit-CIV/issues/154
- https://github.com/deptofdefense/AndroidTacticalAssaultKit-CIV/issues/131
- ATAK Civilian User Manual v4.5: https://toyon.github.io/LearnATAK/atak_resource/v4.5/ATAK_User_Guide.pdf

### 1.3 TAK Server: replaying the latest position (code), and iTAK (claim)

1. **Problem.** Relaying positions between TAK clients, and briefing a newly connected client.
2. **Interaction.**
   - **On connect.** A new client receives the stored latest report of every reachable connected user.
   - **On disconnect.** The server sends a `t-x-d-d` event with stale = now + 20 s. ATAK greys the
     marker at once and removes it 5 min later.
3. **Numbers.**
   - `<buffer><latestSA enable>` is **false** in the schema (`CoreConfig.xsd` 369–374) and **true** in
     the example config (`CoreConfig.example.xml` 109–112).
   - **Replays go out unchanged**, with the original `time`, `start` and `stale`. There is **no stale
     check before replay** (`MessagingUtilImpl` 102–126, 129–250).
   - `ignoreStaleMessages` (off in every example) compares `stale` with the **server's** clock and drops
     the message (`MessageConversionUtil.java` 269–290).
4. **Stack and data.** Java. PostgreSQL/PostGIS when `<repository enable="true">`, which the example
   config sets. The schema has an `event_pt` geometry and a `servertime` index (migration V43).
5. **Privacy.** The server reads everything, keeps the latest position per user and, by default, a history.
6. **Failure modes.**
   - A replayed latest-SA reads fresh on ATAK for 1.5 × its window after each replay. That is a ghost
     contact. This is the analyst's inference from code.
   - A disconnect of the **transport** becomes a **person** state: everybody known only through that
     stream greys at once (`contactmanager.cpp` removeStream).
7. **Licence.** GPL-3.0.
8. **iTAK.** An agency FAQ (USDA/USFS WFTAK) **claims**: "Live" if updated within 5 min, "Stale … greyed
   out" after 5 min, with a clean-up time option that includes "not at all".

Sources (all read 2026-12-22):
- TAK Server at `5187abd46d827d37cfc5708805eced197a837e49`, https://github.com/TAK-Product-Center/Server.
  Files: `SubmissionService`, `Subscription`, `MessagingUtilImpl`, `MessageConversionUtil`,
  `CotEventContainer`, `CoreConfig.xsd`, `CoreConfig.example.xml`, V43 migration.
- https://wftak.wildfire.gov/pages/itak-appleatak-android (claim)

### 1.4 APRS: the protocol and its network (spec and code)

1. **Problem.** Amateur radio operators sharing tactical positions on a shared VHF channel, with no
   delivery guarantee: events, emergencies, storm spotting.
2. **Interaction.** A station beacons, digipeaters relay, iGates forward to APRS-IS, and clients plot.
3. **Numbers.**
   - **Timestamps** (APRS 1.0.1 ch. 6, pp. 22–23):
     - DHM zulu (`092345z`), DHM local (`092345/`), HMS (`234517h`).
     - "It is recommended that future APRS implementations only transmit zulu format on the air."
   - **Without a timestamp, the receiver dates it.** "When a station transmits a report without a
     timestamp, an APRS receiving station can make an internal record of the time it was received …
     reports sent without a timestamp can be regarded as real-time, 'current' reports … with a timestamp
     may or may not be real-time, and may possibly be (very) 'old'."
   - The data type identifiers make the split explicit: `!` and `=` carry no timestamp, `/` and `@` carry one.
   - **Net cycle time** (ch. 2, pp. 9–10): 10 min (direct or one hop), 20 min (two hops), 30 min (three
     or more).
   - **Timeout**: "A period of 2 hours is suggested as the nominal default timeout … to decide when to
     cease displaying stations as 'active'".
   - **Decay**: "Transmit a new packet once and n seconds later. Double the value of n for each new
     transmission." A stopped mobile decays 2, 4, 8, 16, then 30 min (ProportionalPathing, 2008).
   - **Duplicates and replay.**
     - Digipeaters suppress duplicates within **30 s** (spec ch. 14).
     - APRS-IS dedupes on "origin call and SSID, destination call (SSID ignored), data length, and data
       content … the path is ignored … over a 30 second sliding window".
     - aprsc: `dupefilter_storetime = 30` (`src/config.c` L117), and it drops records timestamped more
       than **30 s in the future** (`src/dupecheck.c` L298–305).
     - Dire Wolf: `DEFAULT_DEDUPE 30`.
     - Copies more than 30 s late pass the filter: broken digipeaters buffer, and TCP backoff delays
       iGate uplinks "by minutes" (aprs.fi blog, 2008; claim).
4. **Stack and data.** AX.25 on RF, TCP on APRS-IS. A position is ASCII at about 18 m resolution.
5. **Privacy.** **None.** Every packet is public and unencrypted, the callsign is a licensed identity, and
   APRS-IS sends it worldwide.
6. **Failure modes.** Delayed copies outlive the 30 s dedupe window. DHM-local has no zone. The day of
   the month rolls over.
7. **Licence.** The APRS 1.0.1 PDF states no licence and is freely distributed. aprsc is BSD; Dire Wolf
   is GPL-2.0.

Sources (all read 2026-12-22):
- APRS 1.0.1: https://hamwaves.com/prs/doc/2000.aprs.1.01.pdf
- https://www.aprs.org/newN/ProportionalPathing.txt
- https://www.aprs.org/messages/message-issues.txt
- https://aprs-is.net/ServerDesign.aspx
- aprsc `8967912e`; Dire Wolf `eda1383f`
- https://blog.aprs.fi/2008/03/on-duplicate-and-delayed-packets.html (claim)
- The APRS 1.1 and 1.2 addenda returned 403: not read.

### 1.5 APRS clients: Xastir, APRSdroid, aprs.fi (code; aprs.fi claims)

1. **Problem.** Drawing APRS stations with an honest age.
2. **Interaction.** A station fades or ghosts at its last position, then is hidden, then deleted.
3. **Numbers.**

   | | Clock used to age | Stages |
   |---|---|---|
   | **Xastir** (`src/xa_config.c` L2557–2562) | receipt: `p_station->sec_heard = curr_sec` (`src/db.c` L10478) | **ghost** at 80 min, drawn through a stippled half-tone mask at the last position (`draw_symbols.c` L2590, L2833–2836); **clear** (not drawn) at 12 h; **delete** at 24 h. Your own station is never deleted. On reload, a future time is clamped: `if (sec_heard > sec_now()) sec_heard = sec_now()` (L5952) |
   | **APRSdroid** | receipt: `System.currentTimeMillis()` (`AprsService.scala` L346); packet timestamps are ignored | the map shows only stations heard within `show_age`, default **30 min** (`PrefsWrapper.scala` L51). The list's text colour **fades linearly over 30 min** (`StationListAdapter.scala` L43–56). The station being tracked is always shown. Data older than 2 days is deleted |
   | **aprs.fi** (claim) | 2008: "simply using the time the APRS packet was received"; the operator later wrote that sender timestamps are "the only way … [to] detect delayed & out-of-order packets" | Android default range 1 h. Dead reckoning is on by default and "no estimate is drawn any more when the position is more than 30 minutes old". History kept "about a year" (guide) or "deleted automatically after 2 years" (FAQ) |

   - **Replay filters.** Xastir refuses a track point identical to any within **30 min**
     (`TRAIL_ECHO_TIME`, `db.c` L95, L4347–4400): "There are often echoes delayed 15 minutes or so."
   - aprs.fi (2008, claim):
     - drops a packet within 5 s of the previous one;
     - drops an implied speed over 500 km/h, computed from **arrival** times;
     - drops a repeat of an accepted position within 30 min;
     - later, rejects "Delayed or out-of-order packet (sequence number)" (2012).
4. **Stack and data.**
   - Xastir is C with Motif; APRSdroid is Scala on Android; aprs.fi is a closed web service.
   - aprs.fi's info page defines "Last position" as the time it was "**transmitted**", which contradicts
     its 2008 post. Which clock it shows today was not settled.
5. **Privacy.** aprs.fi makes any station's movement history searchable by anyone.
6. **Failure modes.**
   - Silent drops on heuristics: a phone with a wrong clock has its packets discarded and is never told.
   - Dead reckoning invents a position for up to 30 min: "the station may well have turned, changed speed
     or stopped" (aprs.fi's own guide).
7. **Licence.** Xastir is GPL-2.0-or-later; APRSdroid is GPL-2.0; aprs.fi is proprietary.

Sources (all read 2026-12-22):
- Xastir `68163105`; APRSdroid `65fb5fa3`
- https://aprs.fi/doc/guide/aprsfi-info-pages.html
- https://aprs.fi/doc/guide/aprsfi-real-time-map.html
- https://android-guide.aprs.fi/
- https://aprs.fi/page/faq
- https://blog.aprs.fi/2012/12/parser-updates-and-new-delayed-packet.html
- YAAC (LGPL-3) was not read: the source is a 129 MB zip.

### 1.6 AIS: the radio standard, the display standards and OpenCPN (standards and code)

1. **Problem.** Ships broadcasting position for collision avoidance. A display must show a target whose
   reports stopped without pretending it is still there.
2. **Interaction.**
   - IMO MSC.192(79) §5.29.5: when "a message is not received for a set time, depending on the nominal
     reporting rate … last known position should be clearly indicated as a lost target and an alarm be
     given". The indication clears on a new report or on acknowledgement.
3. **Numbers.**
   - **Reporting intervals** (ITU-R M.1371-6, Tables 1 and 2):
     - Class A: 2 s to 10 s under way, 3 min at anchor.
     - Class B "CS": 30 s above 2 kn, 3 min at or below.
     - Static data every 6 min.
   - **AIS carries the fix's second, not its time.** The time stamp is a 6-bit "UTC second when the
     report was generated by the [EPFS] (0-59, or 60 if time stamp is not available … 62 if …
     estimated (dead reckoning) mode, or 63 if … inoperative)" (Table 46). The receiver supplies the
     minute and hour, so any delay over 60 s aliases.
   - **Message 27 (long range).** "There is no time stamp in this message. The receiving system is
     expected to provide the time stamp."
     - A one-bit latency flag says whether the fix is more or less than 5 s old.
     - Longitude 181° or latitude 91° means "**position older than 6 hours** or not available".
     - **The transmitter refuses to present an old fix as current.**
   - **Lost after** (IEC 62388 Ed.1, §10.7.5, Table 28):

     | Nominal interval | Lost after | Ratio |
     |---|---|---|
     | 3 min | 18 min | 6× |
     | 10 s | 60 s | 6× |
     | 30 s (Class B) | 180 s | 6× |
     | 2 s | 30 s | 15× |

     - "An AIS sleeping target shall not trigger a lost target alarm."
     - The lost symbol sits at the "last reported (known or predicted) position".
   - **Symbol** (IMO SN.1/Circ.243/Rev.2, 2019): "Triangle with bold solid cross … **displayed without
     vector, heading and rate of turn indication**", flashing until acknowledged.
   - **Vendor manuals (claims).** Furuno FMD-3200 marks lost at 5× the interval, and acknowledging
     *removes* the symbol. Furuno FCR-2107: "six minutes or five reporting intervals, whichever is the
     shorter."
   - **OpenCPN** (`gui/src/ocpn_platform.cpp` L1147–1150; `model/src/ais_decoder.cpp`):
     - Marks lost after **8 min** and removes at **10 min**, both measured from the last report.
     - The tooltip says removal is an "additional" period; the code takes `fmax`, so it is not
       additional.
     - It ages by **receipt** (`PositionReportTicks = now.GetTicks()`, L323–324). The message's UTC
       second is parsed but used only in debug output.
     - A lost target gets a **2 px black cross-out line**; there is no flashing and no alarm
       (`gui/src/ais.cpp` L1305–1311).
     - Its course predictor is drawn only while active (L1184).
     - SART and "buddy" targets are never marked lost.
     - In Inland ECDIS mode it overrides the settings with IEC Table 28.
   - **Wording** ("Report Age"): `%3ds` under 100 s, `%2dmin %02ds` under 1 h, then `%2dh %02dmin`.
     "(Last Known)" is appended when the latest message said the position was unavailable.
4. **Stack and data.** TDMA on VHF; ECDIS and chart plotters; OpenCPN is C++/wxWidgets.
5. **Privacy.** **None.** It is a public broadcast tied to a registered vessel. Shore and satellite
   networks aggregate and resell it.
6. **Failure modes.**
   - The lost-target **alarm** is a silence-triggered alert. Acknowledging one removes the symbol on
     some sets, so the last-known point disappears exactly when it was being looked at.
   - The second-only timestamp aliases after 60 s.
7. **Licence.**
   - ITU-R recommendations: © ITU, free download.
   - IEC 62388: © IEC; the public copy is the one incorporated by reference into US regulation.
   - IMO documents: © IMO.
   - OpenCPN: GPL-2.0.

Sources (all read 2026-12-22):
- https://www.itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.1371-6-202602-I!!PDF-E.pdf
- https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.192(79).pdf
- https://law.resource.org/pub/us/cfr/ibr/inc/iec/iec.62388.2007.pdf
- IMO SN.1/Circ.243/Rev.2
- OpenCPN at `0d3e5d90`, https://github.com/OpenCPN/OpenCPN
- Furuno manuals via manualslib (claims)
- IEC 62388 Ed.2 and IEC 62288 are paywalled: not read.

### 1.7 MarineTraffic and VesselFinder (claims)

1. **Problem.** Public vessel tracking from terrestrial and satellite AIS.
2. **Interaction.** A vessel panel shows "Last update xx minutes ago" and the source.
3. **Numbers (claims).**
   - **MarineTraffic.** Removed from the live map after **24 h** without a position.
     - "Data received on" is the **receipt** time at the network, and the source is Terrestrial,
       Satellite or Roaming.
     - The events it sells as notifications are `OUT_OF_RANGE` (more than 1 h), `IN_RANGE` (back after
       more than 2 h) and `OUT_OF_GLOBAL_RANGE` (more than 3 h).
   - **VesselFinder.** Its API `TIMESTAMP` is "when the position was received by AIS". Its pages show
     "Position Received" and, separately, "Satellite position: N min ago".
4. **Stack and data.** Closed services.
5. **Privacy.** History is sold.
6. **Failure modes.** Silence is sold as an event about a named party.
7. **Licence.** Proprietary.

Sources (all read 2026-12-22):
- https://support.marinetraffic.com/en/articles/9552924-why-can-t-i-see-a-vessel-on-the-live-map
- https://support.marinetraffic.com/en/articles/14594303-how-to-check-when-a-vessel-s-position-was-last-updated
- https://support.marinetraffic.com/en/articles/9552887-what-is-the-significance-of-the-marinetraffic-events
- https://api.vesselfinder.com/docs/response-ais.html

### 1.8 Apple Find My (claims; the network's report format from primary sources)

1. **Problem.** Owners locating their devices, including offline ones through crowd-sourced Bluetooth,
   and friends sharing locations with each other.
2. **Interaction.**
   - Devices show a status line under the name: "The updated location and timestamp appear below the
     device's name". People show "Live" when live sharing is on.
   - Statuses include "No location found", "Offline" and "No location available".
3. **Numbers.**
   - **Last-known location.** Shown "for up to seven days" in the app and "up to 24 hours" on iCloud.com.
     After that: "**No location found**".
   - **Send Last Location** uploads "just before it needs to be charged".
   - **Network report** (Apple Platform Security Guide; Heinrich et al., PoPETs 2021): an 88-byte
     report with a 4-byte timestamp set by the **finder** when it generated the report.
     - The owner's fetch also returns "the time when the report was uploaded". So there are **two
       times**: observation and upload.
     - The median delay from generation to upload measured **26 minutes**, and "several hours" in
       low-power mode.
     - Keys rotate about every 15 minutes. Apple stores reports for **7 days**.
   - **Check In** (iOS 17): with no progress, "you'll receive a prompt and have 15 minutes to respond".
     Then the contact is notified.
4. **Stack and data.** Locations are ECIES-encrypted to the owner's key (P-224, AES-GCM). Find My
   "combines a subset of the reports to display the most recent location".
5. **Privacy.**
   - Apple does not see locations or finders.
   - But from 7 days of reports the paper recovered the owner's home to **14.1 m** and work to **4.9 m**.
6. **Failure modes.**
   - The stale pin looks the same as a fresh one; only the text line carries the age.
   - The report's time is the finder's clock, and the upload delay is unbounded.
   - "Now" against "Live" depended on the other phone's iOS version (forum; claim).
7. **Licence.**
   - Apple docs: © Apple.
   - The paper: CC BY-NC-ND 3.0.
   - OpenHaystack: AGPL-3.0.

Sources (all read 2026-12-22):
- https://support.apple.com/guide/security/find-my-security-sec6cbc80fd0/web
- https://arxiv.org/abs/2103.02282
- https://support.apple.com/guide/findmy-mac/fmmc6c7ef383
- https://support.apple.com/en-hk/104978
- https://support.apple.com/118258
- https://support.apple.com/guide/iphone/locate-a-friend-ipha24eb4a37/ios
- https://support.apple.com/guide/personal-safety/ips56b5bc469/web

### 1.9 Google Find Hub and Maps location sharing (claims, brief)

- **Wording.** Details show a "last-updated timestamp". A manual Refresh reports two outcomes: "Timestamp
  changes to 'now'", or "Timestamp didn't change", with neutral causes ("Their device was either offline
  or turned off").
- **History.** Viewers may see "where you've recently been". Link shares last up to 24 h.
- **Satellite sharing (Pixel 9 and later).** The sender is told the location "was updated over
  satellite with the time of the connection". What the recipient sees is undocumented.
- **Not verified.** The exact "Updated X min ago" string; Google does not document it.

Sources (all read 2026-12-22):
- https://support.google.com/android/answer/15992026
- https://support.google.com/maps/answer/7326816
- https://support.google.com/maps/answer/15437054

### 1.10 Garmin inReach and MapShare (vendor docs; developer guide primary)

1. **Problem.** Satellite messaging and tracking off-grid (Iridium). Family watch a MapShare page; an
   emergency centre watches during an SOS.
2. **Interaction.**
   - Tracking points appear on MapShare.
   - "Locate" pings the device for one point. It is an opt-in setting, "Allow map viewers to locate you".
3. **Numbers.**
   - **SOS cadence**: "location every 1 min for the first 10 min, then every 10 min" (Mini 2 manual).
   - **Plans** (review site, claim): 10 min minimum interval on lower tiers, 2 min on the top tier.
   - **Two explicit times** (IPC Outbound guide v2.0.12, updated 12/02/2026):
     - `timeStamp`, "The time that the message was **created**";
     - `serverTimestamp` (Event Schema V5), "The time that the message was **received by the IPC
       server**".
   - `gpsFix` is 0 to 3 (No Fix, 2D, 3D, 3D+).
   - `point` is "**filled with 0 when there is no location information**".
4. **Stack and data.** Iridium SBD; Garmin's servers; a KML feed (default: "only the most recent" point).
5. **Privacy.** Anyone with the MapShare link or password sees the tracking. Garmin keeps history,
   filterable by date range.
6. **Failure modes.**
   - (0,0) placeholder positions.
   - A Locate shows the **mail-check time**, not the fix time (forum; claim).
   - SMS recipients get no sent time.
   - Messages arrive out of order (forum; claim).
   - The guide disagrees with itself on units (timestamp ms against s) and on low battery (25% against 20%).
7. **Licence.** © Garmin.

Sources (all read 2026-12-22):
- https://developer.garmin.com/inReach/IPC_Outbound.pdf
- https://static.garmin.com/pumac/inreachmini2_OM_EN-MY.pdf
- https://www.treelinereview.com/news/explaining-new-garmin-inreach-subscription-plans (claim)
- https://blog.wirelessmoves.com/2023/02/when-all-else-fails-the-garmin-inreach-mini-2-part-10-some-more-notes.html (claim)
- https://forums.garmin.com/outdoor-recreation/outdoor-recreation-archive/f/inreach-general/124640/inreach-messages-out-of-order (claim)

### 1.11 Search and rescue doctrine: last known point and point last seen; beacon alerts

1. **Problem.** Where a search starts, and how certain that starting point is.
2. **Definitions.**
   - UK NFCC: "Last known position (LKP) is defined as the most recent positive confirmation of a missing
     person's location. Point last seen (PLS) is defined as the last known sighting of a person".
   - A SAR primer citing Stoffel et al. 1998: the LKP "could also be a departure point … or a discovered
     clue that can be reasonably verified", and "**changes with time** as new clues are discovered while
     the place that the subject was last seen usually remains constant".
   - The theoretical search area is "the maximum distance the subject could have travelled from the last
     known position … **during the elapsed time**". **Uncertainty grows with age.**
   - FEMA SARCOP grades findings as "Detected" against "Confirmed" (by "definitive visual, audible,
     physical confirmation"). Evidence is graded.
   - Doctrine is not unanimous: AMSA reportedly proposed merging PLS into LKP (*scouted*, 403).
3. **Numbers.**
   - **IMO MSC.1/Circ.1640 (IAMSAR, 2021)**: the aircraft distress repository stores "date and time of
     **transmission** of information, date and time of **receipt** of information".
   - The sample 406 MHz second-generation beacon alert carries "**TIME SINCE ENCODED LOCATION 4
     SECONDS**". **The beacon sends the age of its fix relative to transmission**, which holds up against
     any receiver's or sender's absolute clock.
   - Lost-person rings at 25, 50, 75 and 95% around the planning point (Koester; Sava et al. 2016).
4. **Licence.**
   - IMO: ©.
   - NFCC: public guidance.
   - Koester's slides: © dbS Productions.
5. **Why this matters here.** Doctrine already separates **witnessed** (fixed, attested) from
   **evidenced** (moves, must be verified), and dates both. An operator's blip is evidenced, not witnessed.

Sources (all read 2026-12-22):
- https://nfcc.org.uk/control-measure/situational-awareness-search-for-a-missing-person/
- https://www.aiai.ed.ac.uk/project/ix/project/wollan/2007-09-07-sar-primer.pdf
- https://www.arcgis.com/sharing/rest/content/items/da089975974d45a3826e246be2d10be6/data (FEMA SARCOP data dictionary)
- https://www.mardep.gov.hk/en/msnote/pdf/msin2138anx1.pdf (IMO MSC.1/Circ.1640)
- https://www.originalwisdom.com/wp-content/uploads/bsk-pdf-manager/2019/03/Sava-et-al_2015_evaluating-lost-person-behavior-models.pdf
- The US National SAR Supplement and the AMSA manual returned 403: not read.

### 1.12 Nostr: ephemeral kinds, stored events, expiration, and what the relays in use actually do (specs and code, read here)

This is the system NavCom runs on, so it was read in the most detail.

1. **Problem.** Signed events relayed by servers nobody has to trust. NavCom's presence (`20913`), fixes
   inside signals (`20910`) and Distress (`20911`) all use **ephemeral** kinds.
2. **Interaction.** A client publishes `EVENT` and receives `OK true|false, "<prefix>: reason"`. A
   subscriber sends `REQ` and receives stored events, then `EOSE`, then live events.
3. **Numbers and rules.**
   - **NIP-01.** For kinds 20000 ≤ n < 30000, events "are **ephemeral**, which means they are not
     expected to be stored by relays". `EOSE` marks "the end of stored events and the beginning of events
     newly received in real-time". `created_at` is "<unix timestamp in seconds>". **There is no receipt
     time, no fix time and no server time anywhere in the protocol.**
   - **NIP-40** (draft, optional): `expiration` "SHOULD be considered expired (by relays and clients)".
     - "Relays MAY NOT delete expired messages immediately … and MAY persist them indefinitely."
     - "Relays SHOULD NOT send expired events to clients, even if they are stored."
     - "**An expiration timestamp does not affect storage of ephemeral events.**"
     - The warning: "don't consider expiring messages as a security feature".
   - **NIP-11 `limitation`** has `created_at_lower_limit` and `created_at_upper_limit`. The examples use
     31536000/3 and 94608000/300 seconds. The old NIP-22 created-at limits now live here; NIP-22 is now
     "Comment".
   - **strfry** (`strfry.conf` 23–33; `src/events.cpp` 119–135; `src/apps/relay/RelayCron.cpp` 14–59;
     `docs/architecture.md` 115, 144):

     | Setting | Default | Effect |
     |---|---|---|
     | `rejectEphemeralEventsOlderThanSeconds` | **60** | an ephemeral event whose `created_at` is more than 60 s behind **the relay's** clock is refused: `OK false "invalid: ephemeral event expired"` |
     | `rejectEventsNewerThanSeconds` | **900** | any event more than 15 min ahead is refused: `"invalid: created_at too late"` |
     | `rejectEventsOlderThanSeconds` | 94608000 (3 years) | non-ephemeral events |
     | `ephemeralEventsLifetimeSeconds` | **300** | ephemeral events **are stored** and deleted once older than 300 s, by a cron that runs every **9 s** |
     | NIP-40 on publish | — | an event whose `expiration` has already passed is refused: `"event expired"` |

     The architecture doc says it plainly: "ephemeral events work differently than in other relay
     implementations. They *are* stored to the DB, however they have a very short retention-policy
     lifetime and will be deleted after 5 minutes (by default)". No expiry check was found in the query
     path (`DBQuery.h`, `filters.h`), so a stored ephemeral event is served to any new matching `REQ`
     **before `EOSE`**, until the cron deletes it.
   - **The relays in use, read live** (NIP-11, `Accept: application/nostr+json`):

     | Relay | Software | NIP-40 | Published created_at limits |
     |---|---|---|---|
     | `relay.damus.io` | strfry 1.1.0-158 | yes | none |
     | `nos.lol` | strfry 1.1.3-14 | yes | none |
     | `offchain.pub` | strfry 1.1.3 | yes | none |
     | `relay.snort.social` (watch only) | memlay 0.2.0 | no | none |
     | `relay.primal.net` (a mission inbox) | strfry 1.1.3 | yes | none |

     **Every default relay runs strfry.** None publishes its window, so whether each keeps the 60/300/900
     defaults is **not verified** (§5).
   - **Other relays.**
     - **nostr-rs-relay**: ephemeral events are broadcast and never stored (`src/db.rs` 397–405). Its
       sample config sets `reject_future_seconds = 1800`, with a comment that the default is "to allow
       any date".
     - **khatru** (archived 2025-09): offers `PreventTimestampsInThePast` and
       `PreventTimestampsInTheFuture` as opt-in policies (`policies/events.go` 88–106). Ephemeral events
       are broadcast only.
     - **memlay**: answers `OK true "ephemeral: will not be stored"` and broadcasts only
       (`src/relay.rs` 727–735).
     - **So whether an ephemeral event can be replayed depends on which relay the client happens to
       read.**
4. **Stack and data.** WebSocket JSON. strfry is C++ on LMDB.
5. **Privacy.** A relay sees metadata: author key, kind, `p` tags and timing. NIP-40 explicitly is not
   deletion.
6. **Failure modes.**
   - **LF11 is verified from code and docs** (not by a live probe): three of the four relays a watch
     reads store presence for 300 s and replay it to every new subscription before `EOSE`.
     `presence.svelte.ts` stamps such an event `heard = now`, so a peer who went silent four minutes ago
     reads as just heard on every reconnect.
   - **A slow clock silences ephemeral publishing.** A phone whose clock is more than 60 s slow cannot
     get a presence beat, a fix-bearing signal or a **Distress** onto a default-config strfry: every one
     is refused with `invalid: ephemeral event expired`. The spec already knows the rule for kept
     check-ins (`signals.spec.md:248-251`).
     - The transport reports the refusal rather than swallowing it (`transport.ts:24-43`, `refused` with
       the relay's own reason), so invariant 2's "tells the operator it couldn't" holds.
     - But what the operator reads is strfry's phrase, not "this phone's clock is N minutes slow".
   - **The app's tolerance and the relay's do not match.** The app's own `CLOCK_TOLERANCE_SECONDS` is
     120 s. A phone 61–120 s slow reads its clock as fine while every ephemeral publish is refused.
7. **Licence.**
   - strfry: GPL-3.0 (`e96f9673`).
   - nostr-rs-relay: MIT (`dbf922f5`).
   - khatru: public domain, Unlicense text (`9f99b982`).
   - memlay: no licence file found (`97793c39`); read only, nothing taken.
   - The NIPs repository: no licence file (`6de9d241`).

Sources (all read 2026-12-22):
- https://github.com/nostr-protocol/nips/blob/6de9d2415411fbaf8f6fa808eb0332d643392479/01.md
- the same repo's `40.md`, `11.md` and `22.md`
- https://github.com/hoytech/strfry/blob/e96f967323b5a8ce375e0f3417d17722d8e15402/strfry.conf, and the
  same commit's `src/events.cpp`, `src/apps/relay/RelayCron.cpp`, `src/apps/relay/RelayIngester.cpp`
  (36–37 for the `invalid:` prefix), `src/EventUtils.h`, `docs/architecture.md` and `CHANGES`
- https://github.com/scsibug/nostr-rs-relay/blob/dbf922f5c13b44e96b8509e111a96db37784b9e1/config.toml,
  and the same commit's `src/db.rs` and `src/event.rs`
- https://github.com/fiatjaf/khatru/blob/9f99b9827a6e030bbcefc48f7af68bfe7eea1a27/policies/events.go,
  and the same commit's `handlers.go`
- https://github.com/v0l/memlay/blob/97793c391ce3da9425b4d87a8dca9cc6a2190cf3/src/relay.rs
- NIP-11 documents fetched live from the five relays above

### 1.13 The platform's clocks: Geolocation, Android, Chromium, HTTP (specs and code, read here)

1. **Problem.** Which clock a fix's time is on before NavCom ever sees it.
2. **Numbers and rules.**
   - **W3C Geolocation** (Candidate Recommendation Draft, 22 December 2026):
     - "The timestamp attribute represents the time when the geographic position of the device was
       acquired".
     - `maximumAge` accepts "a cached position whose age is no greater than the specified time".
     - **So a callback can deliver an old fix, honestly dated.**
   - **Chromium on Android** passes `location.getTime() / 1000.0` as the timestamp
     (`LocationProviderAdapter.java:68`).
   - **Android `Location.getTime()`:**
     - "There is no guarantee that different locations have times set from the same clock."
     - "Locations derived from the `GPS_PROVIDER` are guaranteed to have their time originate from the
       clock in use by the **satellite constellation**." Other providers "may use any clock … most common
       to use the device's … **system clock (which may be incorrect)**."
     - That clock "is not monotonic … this time should **not be used to order or compare locations**.
       Prefer `getElapsedRealtimeNanos()`."
   - **RFC 9110 §6.6.1.** "An origin server with a clock … **MUST** generate a Date header field in all
     2xx … responses", as "the best available approximation of the date and time of message generation".
     A same-origin fetch can read it. A cached response carries its old `Date`, and an `Age` header if a
     CDN served it.
3. **What this means for NavCom.**
   - `position.svelte.ts:145` takes `fix.timestamp`. On a WebView fed by GPS it is satellite time; fed
     by the fused provider it is the phone's wall clock.
   - `board.svelte.ts:1504` then takes `min(fix.at, pressed)`, comparing **two different clocks** from
     the same phone.
   - With the wall clock 10 min slow, a GPS-timed fix is later than `pressed` and is clamped to the slow
     `pressed`. The watch then ages it 10 min: stale, and today invisible on the streets (LF3).
   - With the wall clock fast, the same fix is dated correctly.
   - The direction of the error depends on a provider the web page cannot see.
4. **Licence.**
   - W3C Software and Document License.
   - Android documentation content: CC BY 4.0.
   - Chromium: BSD-3-Clause.
   - RFC: IETF Trust (BCP 78).

Sources (all read 2026-12-22):
- https://www.w3.org/TR/geolocation/ (§7.3, §8.2)
- https://developer.android.com/reference/android/location/Location#getTime()
- https://chromium.googlesource.com/chromium/src/+/refs/heads/main/services/device/geolocation/android/java/src/org/chromium/device/geolocation/LocationProviderAdapter.java
- https://www.rfc-editor.org/rfc/rfc9110.txt (§6.6.1)

### 1.14 Cross-references from the 2.2 study (detail in [`2.2-edge-arrows.md`](2.2-edge-arrows.md))

- **tar1090** (GPL-2.0-or-later):
  - ages by `seen_pos = now − position_time`;
  - **desaturates after 15 s** (`stale: {h:0, s:-35, l:+9}`);
  - removes at **58 s** plus the refresh interval;
  - a **selected aircraft is never removed**;
  - draws gaps over 15 s as dashed "estimated" segments.
- **STARS** (FAA JO 6191.5): a coasting track shows "Blinking red 'CST' … DB and position symbol
  **freeze in position**". JO 7110.65 §5-13-7: "Do not use coast tracks in the application of … separation".
- **Esri Field Maps** (claim):
  - the last-known-locations layer keeps `location_timestamp` (the device's fix time) and
    `last_edited_date` (the server's);
  - upload every 60 s while charging, otherwise every 10 min;
  - **30-day retention, not changeable on ArcGIS Online**.
- **CalTopo** (forum claim, unverified): grey at 10 min, gone at 30 min; recording stops 24 h after the
  last update.

### 1.15 ⚠ Life360 (anti-inspiration)

- **The sale of location data** (The Markup, 6 Dec 2021, reporting). Precise location went to about a
  dozen brokers. "De-identified" data still carried the advertising ID and exact coordinates, and could
  reach partners "within 20 minutes of being recorded". The company announced an end to most of the
  sales on 27 Jan 2022.
- **History.** History windows of 2, 7 and 30 days by plan, and "dwell" data reportedly kept up to 18
  months. Both are *scouted*: Life360's pages returned 403.
- **The lesson for S2.** A family-safety product's position **history** was the asset that leaked.
  NavCom's board expires.

Sources (read 2026-12-22):
- https://themarkup.org/privacy/2021/12/06/the-popular-family-safety-app-life360-is-selling-precise-location-data-on-its-tens-of-millions-of-user
- https://themarkup.org/privacy/2022/01/27/life360-says-it-will-stop-selling-precise-location-data

### 1.16 Scouted, not studied

- WinTAK and WebTAK: closed source, docs behind a login.
- YAAC's ageing: not read.
- The APRS 1.1 and 1.2 addenda: 403.
- IEC 62388 Ed.2 and IEC 62288: paywalled.
- Flightradar24's blog on estimates: 403; see 2.2.
- Roughtime (IETF draft), as a signed time source: not studied. A web page cannot speak UDP, and a
  Roughtime server would be one more party to trust.
- Avalanche transceivers: see 2.2.

---

## 2. The numbers side by side

**Ratio** is the stale (or "lost") point divided by the sender's own report interval. That is the number
that decides whether one lost packet makes somebody look gone.

| System | Ages by | Interval | Stale or lost at | Ratio | Then |
|---|---|---|---|---|---|
| **NavCom blips today**, exact and still | sender's clock (board), receipt (peers) | 240 s | 300 s, hollow | **1.25×** | invisible on the streets (LF3); peers removed at 180 s (LC4) |
| NavCom blips, exact and moving | the same | 15 s (when moved 15 m) | 300 s | 20× | the same |
| NavCom blips, rough | the same | 60 s | 300 s | 5× | the same |
| NavCom presence (paired peers) | receipt | 60 s | 180 s, `unknown` | 3× | listed by name as unknown |
| NavCom watch state (`10910`) | event `created_at` against own clock, ±120 s | small multiple, per spec | 300 s, Dark | spec: "a small multiple" | Dark |
| ATAK, stationary via server | **receipt** + 1.5 × declared | 180 s | 562 s | 3.1× | grey; removed 5 min later |
| ATAK, stationary via mesh | the same | 30 s | 112 s | 3.75× | the same |
| iTAK (claim) | ? | ? | 5 min | ? | grey |
| IEC 62388 (AIS) | receipt | 10 s / 30 s / 3 min | 60 s / 180 s / 18 min | **6×** | lost symbol at the last position, no vector, alarm |
| Furuno (claim) | receipt | — | 5× | 5× | alarm; acknowledging removes |
| OpenCPN | receipt | — | 8 min | — | crossed out; removed at 10 min |
| APRS spec | receipt if no timestamp | net cycle 10–30 min | 2 h "nominal default timeout" | 4–12× | — |
| Xastir | receipt | — | 80 min, ghost | — | hidden at 12 h, deleted at 24 h |
| APRSdroid | receipt | SmartBeaconing 60–1200 s | linear fade over 30 min | — | off the map after 30 min |
| tar1090 | position time | about 1 s | 15 s, desaturated | about 15× | removed at 58 s, unless selected |
| CalTopo (forum claim) | ? | — | 10 min, grey | — | gone at 30 min |
| Find My (claim) | finder's clock + upload | minutes to hours | — | — | last known up to 7 days, then "No location found" |
| inReach SOS | `timeStamp` created + `serverTimestamp` | 60 s for 10 min, then 10 min | — | — | — |
| strfry (relay) | relay's clock | — | refuses ephemeral > 60 s old; refuses anything > 900 s ahead | — | stores ephemeral 300 s, replays it before EOSE |

**The pattern.**
- Mature systems put "stale" at **3–6× the sender's own interval**, and age by **their own receipt
  clock**.
- NavCom's still operator sits at **1.25×**, the tightest in the study, and its board ages by the
  **sender's** clock.
- Its moving operators sit at 20×, the loosest. One constant serves both, and fits neither.

---

## 3. What the study found (the analysis)

**F1. Every serious system keeps at least two times apart.**
- The pairs: Garmin's `timeStamp` and `serverTimestamp`; Find My's finder generation and upload;
  IAMSAR's "transmission" and "receipt"; Esri's `location_timestamp` and `last_edited_date`; CoT's `time`
  and ATAK's receipt; APRS's `!` against `@`.
- **Every receiver that ages honestly ages by its own receipt clock**: ATAK, OpenCPN, Xastir, APRSdroid,
  and aprs.fi as built in 2008.
- NavCom's peers already do. NavCom's board does the opposite: it ages the sender's `fix.at`, capped at
  the sender's `pressed`, against the watch's clock (LF12).

**F2. Receipt alone is blind to replays, and NavCom's relays replay.**
- ATAK's design is immune to skew and pays for it: a TAK Server latest-SA replay, or a late UDP packet,
  arrives "fresh".
- NavCom has the same exposure through strfry's 300 s ephemeral store (§1.12).
- NIP-01's `EOSE` gives a clean split that ATAK never had:
  - **anything before `EOSE` was stored**, so it is at least as old as this subscription;
  - **anything after it was just relayed**.

  `subscribeLive` already reports which is which, and presence ignores it.

**F3. strfry bounds the sender's clock, and tightly for ephemeral kinds. That is a gift for dating and a
hazard for Distress.**
- **The gift.** For a **live** ephemeral event from a default strfry, the relay accepted
  `created_at ≥ relay_now − 60 s`.
  - A live event's age at the relay is therefore at most about 60 s plus transit, whatever the sender's
    clock says.
  - Receipt time is an honest upper bound for a live fix's report, within about a minute.
  - It also bounds what `heard − at` can mean for a live event: anything above about +60 s is **this
    phone's** clock running fast, not the sender's running slow.
- **The hazard.** A phone more than 60 s slow cannot publish a Distress to any default relay.
  - The transport reports the refusal, which keeps invariant 2.
  - It reports it in strfry's words, not as a fixable fact ("this phone's clock is 3 min slow: set the
    time automatically").
- **The mismatch.** The app's own 120 s tolerance is looser than the relays' 60 s. Inside the gap, the
  app believes its clock while the relays refuse its signals.

**F4. A fix's own timestamp may not be on the phone's clock, so dating must not compare clocks.**
- Android times GPS fixes by the satellites and fused fixes by the wall clock. The Geolocation API does
  not say which provider it used. `min(fix.at, pressed)` therefore compares clocks of unknown provenance.
- **The pattern that survives every clock error is the beacon's:** send the **age of the fix at send
  time**, measured on one monotonic clock on the sender ("TIME SINCE ENCODED LOCATION 4 SECONDS"). The
  sender measures it as `performance.now()` at send minus `performance.now()` when the callback fired.
  With `maximumAge: 0`, the fix's age at the callback is about zero. Where a cached fix was accepted, add
  `Date.now() − fix.timestamp`, clamped to ≥ 0.
- The receiver then dates the fix as `heard − age − transit`, all on its own clock. The sender's
  absolute clock drops out.
- AIS message 27 pushes the same idea further: its transmitter **refuses** to send a fix older than 6 h
  as a position. **LF4's frozen fix, re-sent as fresh, is exactly what message 27 forbids itself.**

**F5. "Stale" should be a multiple of the cadence the sender declared, not one constant, and it stays a
property of the position, never of the person.**
- CoT has each sender declare its own validity (`stale = 2 × interval + 15 s`), re-send before it lapses
  and let the receiver age that window from receipt.
- NavCom's sender already knows its cadence (15 s moving, 240 s still, 60 s rough). It can say so in the
  signed payload ("next by 240 s").
- The receiver then needs no guess about whether somebody is still or moving. Today it guesses, which is
  why one 300 s constant is 1.25× for a still operator and 20× for a moving one.
- **The guard rails:**
  - The receiver caps what a sender may declare, so a key cannot buy itself an hour of "fresh".
  - Crossing the threshold changes only the **drawing of the dot**: hollow, its age printed. Never a
    sound, a notification, a list, a colour from the state palette or a word about the person.
  - That is the line between "this position is old" (invariant 7) and "this person is late"
    (anti-pattern).
- **The "aging" state at a fixed 60 s carries no information for a still operator.** Their fix is
  between 0 and 240 s old by design, so it would fade for three of every four minutes. Tied to the
  declared cadence, aging means something: "the next report is overdue by the sender's own schedule". It
  still means only something about the dot.

**F6. Every mature system has at least three stages after fresh, and NavCom has one, out of order.**
- The stages elsewhere:
  - Xastir: ghost, then hidden, then deleted.
  - ATAK: grey, then removed.
  - OpenCPN: crossed out, then removed.
  - IEC: a lost symbol at the last-known position.
  - Find My: last known, then "No location found".
- NavCom removes a peer at 180 s (LC4) **before** marking it stale at 300 s, and draws stale as
  invisible (LF3).
- The audit's sentence is the doctrine: *a dead phone's last position is the most important point on
  the map.* Nothing studied keeps a last-known mark until a defined end and then deletes it for a stated
  reason. NavCom can: the board's own expiry.

**F7. A stale point keeps its place and loses its motion. Nobody honest extrapolates.**
- IMO's lost target is "displayed without vector, heading and rate of turn". OpenCPN drops the course
  predictor. STARS freezes the symbol. Xastir ghosts it where it was.
- The anti-examples extrapolate: aprs.fi up to 30 min, FR24 up to 240 min (claim, see 2.2), IEC's
  "predicted".
- For NavCom: a hollow mark at the last fix, no heading, no trail head growing, no dead reckoning, ever.

**F8. The vocabulary of every system studied marks the person, not the data.**
- The words: ATAK's `DEAD` (red, and the **default** state of a new contact) and "no longer online";
  IEC's "lost"; MarineTraffic's `OUT_OF_RANGE`; Life360's "No network or phone off".
- Apple's "No location found" and Google's "Timestamp didn't change" come nearest, because they talk
  about the location.
- NavCom's existing words are better than all of them, and S2 should keep them everywhere:
  - presence's "unknown";
  - `agoOf()`'s "3 min ago";
  - "last heard 22:41".

**F9. Alarms on silence are universal in maritime and air traffic, and doctrine forbids every one.**
- The alarms: the IEC lost-target alarm, the STARS "COAST" voice, MarineTraffic's sold events, Apple
  Check In's 15 minutes.
- Take the age display. Never take the alarm (invariant 3; *escalate on a missed check-in* is an
  anti-pattern).

**F10. Emergencies are exempt from expiry everywhere, and nobody shows the emergency's own age.**
- The exemptions: CoT `b-a*` never auto-stales, OpenCPN never loses a SART, tar1090 never removes the
  selected aircraft.
- But in none of them does the emergency carry its position's age as prominently as its alarm.
- LF5's `at: null` is the same omission, made worse: the date was not merely hidden, it was never kept.
- A Distress should be **exempt from removal and never exempt from dating**.

**F11. Ordering is per sender, and by the sender's clock, which is the one thing that clock is good for.**
- CoT's `uid` rule ("latest ordered by timestamp overwrites") and `presence.svelte.ts` agree.
- ATAK, which ignores it, has the stale-marker bugs.
- The additions S2 needs:
  - a **stored** event never overwrites a **live** one from the same sender;
  - an echo window, as Xastir's 30 min and APRS-IS's 30 s show. NavCom's dedupe is by event id (exact
    copies only), which is enough for relays and not for a re-signed frozen fix (LF4). F4's age field
    closes that: a re-sent old fix carries its old age.

**F12. This phone's own clock can be checked for free, twice.**
- ATAK corrects to GPS time and says once, visibly, when the drift exceeds 10 s. A web page cannot read
  GNSS time, but it has two cheaper witnesses:
  - **the `Date` header of any network response from navcom.app itself** (RFC 9110 MUST; same origin, so
    readable; add `Age` if a CDN served it; ignore responses the service worker served);
  - **`BUILT_AT`**, already used as a floor.
- Measured once per network fetch, the first gives a skew estimate to a second or so, without asking
  anyone. It turns F3's hazard into the sentence *"this phone's clock is 3 min slow; relays will refuse a
  Distress until it is set automatically"* **before** the Distress is pressed.

**F13. History is where every one of them leaks.**
- Find My keeps 7 days, and the paper recovered a home to 14 m. Esri keeps 30 days and it cannot be
  changed. aprs.fi keeps 1–2 years. Life360's history was sold. TAK Server's repository keeps a history
  by default.
- The board's expiry is not a limitation S2 works around. It is the property none of them have.

---

## 4. Surpass sheet

| Question | Answer |
|---|---|
| **Best at anything** | **ATAK** at skew immunity: receipt plus the sender's declared window, and re-sending before it lapses. **IEC 62388** at a principled ratio (about 6× the nominal interval) and a lost symbol drawn at the last position without its vector. **Cospas-Sarsat second-generation beacons** at dating: the fix's age relative to transmission. **Xastir** at staged ageing (ghost, then hidden, then deleted) with a half-tone ghost that does not lean on colour. **Garmin and IAMSAR** at keeping created and received apart |
| **How it is built** | Receivers age by their own clock and keep the sender's time as a claim. Senders declare cadence (CoT `stale`, AIS's class-specific rates) or simply beacon on a schedule the receiver knows. Ordering is per sender, by the sender's clock. Dedupe is a short content-hash window plus an echo window |
| **The lesson of failure** | **Receipt time cannot tell a replay from news** (TAK Server's latest-SA replay; ATAK's last-arrival-wins; strfry's 300 s ephemeral store). **Silence becomes an alarm, and the alarm becomes a person state** (IEC lost-target alarm, ATAK `DEAD`, MarineTraffic `OUT_OF_RANGE`). **Removal on acknowledgement or on a timer erases the last-known point when it matters most** (Furuno, OpenCPN, tar1090, ATAK's 5 min). **History leaks** (Find My, Life360, Esri) |

### Take

1. **Date by this device, bound by the other.** Age every report from its **receipt** on the reading
   device's clock, as ATAK, OpenCPN, Xastir and APRSdroid do.
   - For a **live** event (after `EOSE`), `heard = receipt`.
   - For a **stored** event (before `EOSE`), `heard` is **not** receipt. It is "before this subscription
     opened", and its claimed time is `created_at`, clamped to `[open − 360 s, open]`: strfry's 300 s
     store plus its 60 s ingest window. It is drawn as **"heard earlier, up to N min"** and never as now.
   - That closes LF11 and LC4's re-entry, and needs nothing beyond the flag `subscribeLive` already passes.
2. **Fix age in the payload, measured on a monotonic clock** (the beacon's "time since encoded
   location"). The sender adds `age_s` to every position it sends; LF4's frozen fix then carries its true
   age by construction. The receiver's fix time is `heard − age_s`. The old `at` stays, for ordering
   only, as presence already documents.
3. **Declared cadence ("next by").** Each position-bearing event says when the next one is due: 15 s
   moving, 240 s still, 60 s rough. The receiver ages against `heard + k × next_by`, with `k` and a
   receiver-side ceiling set by the 2.3 sweep. The study brackets `k` between ATAK's 1.5 and IEC's 6;
   NavCom's presence already uses 3.
4. **Staged states, each with a reason to end:**
   - fresh;
   - aging (past `next_by`);
   - stale, hollow (past `k × next_by`);
   - last known (presence lapsed, or past the stale point), **until the board expires**;
   - gone, with the board.

   Xastir's stages and Find My's "No location found", minus the timers that delete the last-known point.
5. **A stale mark keeps its place and loses its motion** (IMO SN.1/Circ.243; OpenCPN; STARS). Hollow,
   a muted stroke of at least 2 px (S6's 3:1 floor), no trail head, no heading wedge. **A half-tone or
   dash pattern** (Xastir's stipple, tar1090's dashed estimated segments) so that age never rests on
   colour or opacity alone.
6. **Compact relative age, coarsening, plus the absolute time on tap.** Show `45 s`, `3 min`, `1 h 05`,
   with "last heard 22:41" on tap. Reuse `agoOf()`'s words rather than add a fourth vocabulary beside
   ATAK's, OpenCPN's and APRSdroid's.
7. **Clock witnesses.** Use navcom.app's own `Date` header (RFC 9110), measured on network responses
   only, plus `BUILT_AT` as a floor. Tell the operator once, plainly, when the clock is off by more than
   strfry's 60 s, as ATAK does at 10 s.
8. **Map refusals to their causes.** `invalid: ephemeral event expired` and `invalid: created_at too
   late` mean **this phone's clock**. Say so, with the measured offset. The transport already carries the
   reason; S2 only needs to recognise these two.

### Surpass

- **Skew-immune and replay-aware at once.** ATAK chose skew immunity and got ghost contacts. aprs.fi
  chose sender timestamps and silently dropped wrong clocks. With `EOSE`, a fix age and strfry's ingest
  bound, NavCom can have both, and say which case it is in. No system studied does.
- **One table for every surface.** Grid, streets, radar, board, list and edge arrows (2.2) all read the
  same function, with the same thresholds and words. ATAK's offscreen arc inherits the grey icon only by
  accident; NavCom's arrow carries the state on purpose.
- **Age is never optional, including for the Distress.** Every studied system exempts its emergency from
  expiry and none dates it prominently. NavCom's Distress is pinned, exempt from removal and fading, and
  **always shows how old its fix is**, with "time unknown" in words where it cannot know (LF5).
- **The last-known point outlives the silence and dies with the board.** Nobody studied keeps it until
  a defined end. Find My keeps it 7 days on a server; ATAK deletes it after 5 min. NavCom keeps it all
  night, on the watch's device only, and loses it at the board's expiry, the panic wipe and Burn.
- **Clock trouble is caught before the Distress, not after.** F12's witness tells the operator at
  sign-on, in the app's own words, that relays will refuse their signals. ATAK's notice fixes its own
  clock; NavCom's points at the phone's setting.
- **Honesty about stored data.** "Heard before you opened, up to 5 min" is a state no system studied
  draws. It is the truthful reading of a relay's memory.

### Doctrine forbids

- **Any alarm, sound, notification, badge or list driven by a position going stale** (IEC lost-target
  alarm, STARS "COAST", MarineTraffic events, Apple Check In). Invariant 3, and the missed-check-in
  anti-pattern. The state changes a drawing and nothing else.
- **Person words for data states**: "lost", "missing", "offline", "dead", "no longer online", "late",
  "absent", "no signal". Also any state colour taken from the watch palette (`--t-oncall`, `--t-alarm`)
  for staleness.
- **Dead reckoning, prediction or extrapolation of anyone's position** (aprs.fi, FR24, IEC "predicted",
  STARS fused coasting). It invents precision, and it projects an operator's heading toward wherever they
  are going (invariant 1's neighbourhood).
- **Removal on a timer, or on acknowledgement, while the board lives** (ATAK, Furuno, OpenCPN, tar1090,
  CalTopo). Expiry with the board is the only end.
- **Persisting positions past the board** (TAK Server repository, Find My 7 d, Esri 30 d, aprs.fi, Life360).
- **Silently dropping a report for a bad timestamp** (aprs.fi, TAK Server `ignoreStaleMessages`). A
  report from a wrong clock is shown as "time unknown", never discarded unseen. Least of all a Distress.
- **(0,0) or any sentinel coordinate for "no fix"** (ATAK's hide and pre-fix reports, Garmin's
  zero-filled point). Absent means absent.
- **Letting a sender declare itself fresh for long.** `next_by` is capped by the receiver. A forged or
  misconfigured key cannot hold a blip filled.

---

## 5. Not verified, and what would verify it

| Open question | Why it matters | How to settle it |
|---|---|---|
| Do `relay.damus.io`, `nos.lol` and `offchain.pub` keep strfry's 60 s, 300 s and 900 s defaults? | F3's hazard and F2's replay window both scale with them | Publish one ephemeral event of an unused kind from a throwaway key, at `created_at` −30, −90 and +600 s, and read the `OK`. **Not run: outward-facing**. It needs the coordinator's or owner's go-ahead. Instrument T |
| Does each relay serve a stored ephemeral event to a fresh `REQ`? | LF11's size in the field | The same probe: subscribe after publishing, and count events before `EOSE` |
| Which provider feeds Android WebView geolocation on the Redmi A3 and the Tab A7, and does `fix.timestamp` there follow the wall clock or GNSS? | F4's direction of error | On the device, set the wall clock 5 min slow and log `fix.timestamp − Date.now()` from a page. Instrument M on the device, after the owner approves a clock change |
| WinTAK, WebTAK and iTAK ageing | completeness only | not needed for a decision |
| aprs.fi: is "Last position" shown in transmit time or receipt time? | completeness only | not needed |

---

## 6. Findings most likely to change a design decision

1. **Relays replay, and they also refuse slow clocks.**
   - All three default relays run strfry. It **stores ephemeral events for 300 s** and serves them
     before `EOSE`; that is LF11, now verified from code.
   - It **refuses any ephemeral event stamped more than 60 s behind its clock**: presence, signals and
     **Distress** alike.
   - **Decision it changes:** S2 must date stored and live events differently, using the `stored` flag
     that already exists. The clock check must move to sign-on, worded as a fixable fact, and tightened
     to the relays' 60 s rather than the app's 120 s.
2. **Send the fix's age, not its time.**
   - Android times GPS fixes by the satellites and fused fixes by a wall clock that "may be incorrect",
     and the web cannot tell which.
   - The beacon pattern ("time since encoded location", measured on a monotonic clock) removes the
     sender's clock from dating, and makes LF4's frozen fix carry its true age by construction.
   - **Decision it changes:** the payload gains `age_s`. The board's `min(fix.at, pressed)` and LF12's
     sender-clock ageing go.
3. **Make stale a multiple of the sender's declared cadence, not one 300 s constant.**
   - Mature systems sit at 3–6× the sender's interval. NavCom's still operator sits at 1.25×, so one
     lost beat hollows them. Its 60 s "aging" fires for three minutes in four.
   - **Decision it changes:** the 2.3 sweep should vary `k × next_by` (k from 1.5 to 6), not a single
     threshold.
   - The state stays a property of the dot: no sound, no list, no person word, nothing that marks
     anybody late.
