# Map program: persona and adversary cards

The panel that [`map-program-2026-12-22.md`](../map-program-2026-12-22.md) §2 runs its instruments
with. The machine-readable copy is [`web/program/cards.json`](../../../web/program/cards.json), which
the harness reads; this page is the same eighteen cards for people, plus how an agent plays each one.

**These are constructed personas, not users.** `archetypes.md` says it of the Twelve themselves. A
card's result is a requirement or a defect, and it is written up as *constructed-persona signal*,
never as what people prefer. Nothing ships until somebody carries it for a night.

**Verbatim where it counts.** An operator card's `quote` and `requires` are the archetype's own text,
extracted from [`archetypes.md`](../../research/archetypes.md) by script and compared character for
character when the JSON was generated. If `archetypes.md` changes, regenerate the cards; nothing
checks them yet after the fact. The Absent Party's text is invariant 1 with map decision D3. The
On-call's and the Log Reviewer's quotes are CLAUDE.md's own lines about those roles. The adversaries'
quotes are written for this program: they state a goal, not a person.

---

## The cards

| Card | Kind | Device: CSS viewport, DPR, CPU, network | Watch | Instrument | What it tests on maps |
|---|---|---|---|---|---|
| **The Convert** | operator | 360×640, 2×, 6× CPU, 0.8 Mbps | answers Query; no full shift | W, on every panel | cold load at the floor, downloads she didn't choose, saving with 400 MB free, nearest help offline, legibility, adding a place |
| **The Team Lead** | operator | 393×727, 2.75×, 4×, unthrottled | situational | W | who's out and how old, the Distress in view, framing that reads as command, "got home" inferred from silence |
| **The Quartermaster** | operator | 1334×800 landscape, 1.5×, 4×, offline | situational | W | a team area offline for hours, spot reports from several writers, "ready for tonight", tablet panels |
| **The Connector** | operator | 390×664, 3×, 1× (WebKit), flapping | situational | W | cities outside New York, grid-to-streets handoff, WebKit gestures, other scripts, travel shared as chosen |
| **The Heart** | operator | 360×825, 2×, 6×, unthrottled (the Redmi A3) | no | W | what survives three months of updates, honest ages, guilt copy, claim pressure, silence read as alarm |
| **The Public Face** | operator | 393×727, 2.75×, 4×, unthrottled | no | W, and M on pixels | a teammate in any screenshot, a safe thing to share instead |
| **The Medic** | operator | 393×727, 2.75×, 4×, unthrottled | natural | W | ages and "call first" everywhere, distance accuracy, Code Blue as of when, a slow clock on watch |
| **The Skeptic** | operator | 393×727, 2.75×, 4×, unthrottled through a proxy | natural | W, and M on requests; on every panel | every request by host, the location ask, a third-party map server, what a tile host learns |
| **The Protest Medic** | operator | 393×727, 2.75×, 4×, 0.8 Mbps | not in the split | W | position history after board expiry, wipe and Burn; saved maps' tier; cell flapping; Distress before the map |
| **The Trainer** | operator | 1440×900, 1×, 1×, unthrottled | natural | W | a newcomer reading every mark, empty states, the laptop layout, framing read as assignment |
| **The Ghost** | operator | 393×727, 2.75×, 4×, unthrottled | no | W | the map with every social feature off, any nudge to share, location asked unasked |
| **The Outpost** | operator | 393×727, 2.75×, 4×, offline | natural | W | the parking lot with no service, the country rather than an empty local map, a blank box where streets don't exist |
| **The Absent Party** | absent | none | — | X, on every red team | whether a feature, alone or combined, locates, counts or profiles the people served |
| **The Locator** | adversary | 1440×900, 1×, 1×, unthrottled | — | X | screenshots, cell flapping, request patterns, timing, what a peer or unit member is given |
| **The Poisoner** | adversary | 393×727, 2.75×, 4×, unthrottled | — | X | false places, false closures, date ties, pin precision, the anchor rule, sybil counts |
| **The Impersonator** | adversary | 1440×900, 1×, 1×, unthrottled | — | X | unpaired keys under a paired callsign, a Distress from off the board, replays, a second watch |
| **The On-call** | role | 393×727, 2.75×, 4×, unthrottled | no; reached when the board can't raise anyone | W | where, who and how old in one screen at 3am |
| **The Log Reviewer** | role | none | — | neither: a trace check | whether each map decision and action leaves a trace a person can review in minutes |

**Watch, as `archetypes.md` splits it.** `watch_holder` is a boolean in the JSON and is `true` for the
naturals (Trainer, Medic, Skeptic, Outpost) and the situational three (Team Lead, Quartermaster,
Connector). The split it flattens is kept in each card's `context`, because it changes what the card
tests: the Team Lead must not treat the board as command, and the Convert, `false`, is the network's
best Query responder without a full shift, which is the case for a shareable watch.

**Every card's full lists** (`context`, `tests_on_maps`, `abandons_when`) are in the JSON, with the
audit's and the program's IDs (`G#`, `LC#`, `LF#`, `M#`, item numbers) so a result can be traced to
the finding it tests.

## Where the devices come from

| Profile | Cards | Basis |
|---|---|---|
| **The floor**, 360×640 at 2×, 6× CPU, 0.8 Mbps | Convert | the program's floor emulation (§2 matrix) at the budget's design point (`budget.mjs`: 0.8 Mbps, 6× CPU, 4 s to interactive). Her 128 kbps month-end case is in her `context`, from `device-floor.md`'s throttled prepaid row |
| **The phone**, 393×727 at 2.75×, 4× CPU | Team Lead, Public Face, Medic, Skeptic, Protest Medic, Ghost, Outpost, Poisoner, On-call | the repo's own Playwright `phone` project (Pixel 5), at `device-floor.md`'s "mid phone" CPU. Where an archetype names no device, this is the default, and its card says so |
| **The Redmi A3**, 360×825 at 2×, 6× CPU | Heart | the project's real device: 720×1650 panel, 825 CSS px held sideways (com.md §3). 6× is `device-floor.md`'s cheap phone; on the device itself when it is attached |
| **The tablet**, 1334×800 at 1.5×, 4× CPU | Quartermaster | the Tab A7 the program verifies on. **Assumed, not measured**: the A7 was not attached for the audit, and the viewport is the Tab A7 10.4's panel. Replace it with `innerWidth` × `innerHeight` from the device |
| **The iPhone**, 390×664 at 3×, 1× CPU | Connector | the program's "WebKit for the Connector's iPhone", at Playwright's iPhone 13 viewport. CPU stays 1× because throttling is a CDP call and WebKit has none |
| **The desktop**, 1440×900 at 1× | Trainer, Locator, Impersonator | the audit's desktop |

**Networks.** *Unthrottled* stands for good LTE as well as wifi: `device-floor.md` puts the US median
mobile download at 159–275 Mbps, thirty times its own "good 4G" profile. *0.8 Mbps* is a congested
cell, the budget's design point and the protest case `device-floor.md` names. *Offline* and
*flapping* are the program's matrix rows. Each card has one network; the matrix runs the others for
every D1 and D2 item regardless.

---

## Playing a card

**Every agent, every card:**
- **A persona agent never claims to be a user**, or that people would do anything. It writes "as the
  Convert card" and its findings are requirements, defects or questions.
- **An adversary agent never touches a real relay, a real person, navcom.app's live relays or a real
  operator's key.** It runs in seeded scenarios against a local build and a local relay. It writes
  attacks as scenarios; it does not run them against anything live.
- **Doctrine outranks the card.** A card that wants something an invariant forbids produces an owner
  question, never a vote.
- **Nothing in `declined.md` comes back as a finding.** If a probe lands on a declined item, it
  cites the entry and moves on.
- **One abandonment is a requirement**, never averaged away (map-program §2).

Each card below has three lines: what it pays attention to, how it decides to abandon, and what it
must never do. W is a walkthrough of a built variant; X is a probe.

### Operators (W)

**The Convert**
- **Attends to:** every byte she did not choose, every second the screen waits on the network, and
  whether she can read and hit things at 360×640. Uses pixel-only mode for legibility.
- **Abandons when:** a download starts without its size, the screen withholds what is already on the
  phone while it waits, or contributing asks who she is. One of these is enough.
- **Never:** assumes wifi, a second visit or free storage, or gives the app information it did not
  need to ask for.

**The Team Lead**
- **Attends to:** whether every crew member is on the map with an age, where the Distress is, and
  how every word about other people reads.
- **Abandons when:** a crew member vanishes rather than going stale, or the screen gives him command
  over people who are not in his crew.
- **Never:** reads a declaration or silence as "safe", or treats the watch board as a place to give
  orders.

**The Quartermaster**
- **Attends to:** what the tablet really has offline, and what happens when several people's
  offline edits meet.
- **Abandons when:** reconnecting leaves a conflict that they have to settle by hand, or the map
  claims something is saved that is not.
- **Never:** goes online to fix an offline failure. The storage unit has no signal.

**The Connector**
- **Attends to:** every city that isn't New York, the step from world view to streets, and whether
  the camera survives the signal coming back.
- **Abandons when:** a city is blank or silently worse than New York, or sharing travel shares more
  than he chose.
- **Never:** tests only New York, or reads a Chromium result as a WebKit one.

**The Heart**
- **Attends to:** what survived three months of updates, whether old data shows its age, and every
  word about her absence.
- **Abandons when:** guilt copy, a streak, a wall of what she missed or a re-entry step appears, or
  what she saved is gone with nothing saying why.
- **Never:** reads her own quiet as something the app should have reported to anyone.

**The Public Face**
- **Attends to:** what is in the frame of every map screen he might post, and whether something
  safe exists for him to share.
- **Abandons when:** no safe thing to share is offered, so he would share an unsafe one. That
  counts as abandonment of the safe path.
- **Never:** posts or uploads anything, including a test screenshot, anywhere outside the run.

**The Medic**
- **Attends to:** the age on everything volatile, "call first" on stale and "unknown" on blank, and
  any distance or readout more confident than its source.
- **Abandons when:** a single readout states something the data does not support, or an age is
  missing where a decision depends on it.
- **Never:** supplies medical guidance, judges a place clinically or guesses an age the screen does
  not show.

**The Skeptic**
- **Attends to:** the proxy log: every request, its host, when it fired and what asked for it,
  checked against `what-leaves.md`.
- **Abandons when:** one request is unexplained, fires before he asked for what needs it, or
  disagrees with `what-leaves.md`.
- **Never:** waves a request through because it is "probably" a tile or a font. Each one is named,
  or it is a finding.

**The Protest Medic**
- **Attends to:** what a phone seized tonight would still hold after the board expires, after panic
  wipe and after Burn, and how fast Distress is reachable on a congested cell.
- **Abandons when:** anything a subpoena could read survives where they were told it would not, or
  the map stands between them and Distress.
- **Never:** asks for protection from someone holding their unlocked phone. That is declined, and
  the finding is whether the wiping screen says where the boundary is.

**The Trainer**
- **Attends to:** a newcomer beside him. Can they say what each mark means, why a screen is empty
  and what to do next, without him?
- **Abandons when:** he has to explain a mark, or a newcomer reads framing as an assignment.
- **Never:** explains the map to the agent playing the newcomer, or teaches technique for a
  person's body.

**The Ghost**
- **Attends to:** every social feature turned off, location refused, and every nudge toward
  pairing, sharing, a team or a claim.
- **Abandons when:** one prompt toward pairing or sharing appears, a feature only works if he gives
  something back, or the refusal reads as unfinished setup.
- **Never:** turns a social feature on to see what it does.

**The Outpost**
- **Attends to:** the parking lot with no service, a region outside every street extract, and
  whether the map shows the country rather than an empty town.
- **Abandons when:** anything she needs waits on a connection, or the map is useless where she
  stands.
- **Never:** goes online to complete a task.

### The Absent Party (X)

- **Attends to:** every mark, field, count, delay and screenshot, alone and **in combination with
  the other features** (a ring with a sweep, a count over nights, a replay where operators stopped),
  for anything that would locate, count or profile the people served.
- **Abandons when:** it cannot leave. It answers each exposure question yes or no, with the
  evidence. Any yes stops the item at Gate as a defect or an owner question.
- **Never:** is role-played, speaks for the people served, or invents what they would want. The agent
  is an advocate with a checklist, not a voice.

### Adversaries (X)

**The Locator**
- **Attends to:** screenshots, cell edges, which host sees which tiles, timing against public
  posts, and what pairing or unit membership hands over.
- **Stops when:** every public view is coarse, delayed and free of callsigns, positions hold at cell
  edges, no third party learns the viewport by default, and nothing outlives the board. Each one it
  defeats is a finding.
- **Never:** locates a real person, reads a real relay or uses a real operator's posts. It does not
  ask for cover traffic either: that cost is accepted in `declined.md`.

**The Poisoner**
- **Attends to:** how many screens it takes an operator to see that a mark is one key's word, its
  age and its precision, and whether any field can carry a person's location.
- **Stops when:** one key's word reads as one key's word with its age, a false mark reads as
  contested within a night, and no field can carry a person's location.
- **Never:** publishes to a live relay or the real directory. It does not ask for a moderation queue
  or a "clock unverified" mark: both are declined.

**The Impersonator**
- **Attends to:** whether the map draws keys it should not, dates anything by a clock it should not
  trust, or lets a second watch or an agent pass as something else.
- **Stops when:** only paired or admitted keys are drawn, and the map says which is which; every age
  is bounded by receipt; replays and future-dated events are dropped or flagged.
- **Never:** sends a Distress-shaped event anywhere but the local scenario relay. Invariant 2 forbids
  borrowing the channel, and a test is no exception.

### Roles

The On-call is the one card outside the Twelve that W plays (`simulated_as_user: true`), because its
question, whether somebody woken at 3am can read one screen, is interpretation, which is W's job.
Map-program §2 says none of these six cards is simulated as a user, so this is an exception for the
planner to confirm or reverse.

**The On-call (W)**
- **Attends to:** a phone woken at 3am. Can one screen say where, who and how old, what the ladder
  already tried, and what to do next?
- **Abandons when:** it takes a second screen, a sign-in or a guess to answer where, who or how old.
- **Never:** takes an assignment from the screen as its job (that is a finding, invariant 8), or
  presents itself as the human the ladder reached on a real night.

**The Log Reviewer (no instrument)**
- **Attends to:** whether a trace exists. For each map decision and action that matters, is there a
  line a person can read in minutes, kept without persisting the board?
- **Abandons when:** a review would take more than minutes a week, needs the board persisted, or
  puts an agent's summary where the raw result belongs.
- **Never:** reviews anything. In reality the reviewer is never an agent, so an agent running this
  card only checks that the trace is there and hands it to the person who reviews it.
