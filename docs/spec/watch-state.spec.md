# Watch State — Spec

Normative. Board model, lifetimes, overdue detection, handover.

## Watch state event — `10910`

Replaceable, published by the node, unencrypted. A cold client MUST be able to read this
before signing on [C23, invariant 4].

```json
{
  "v": 4,
  "state": "station | automated-oncall | automated | dark",
  "holder": "callsign | null",
  "holder_kind": "human | agent | null",
  "oncall": [
    { "author": { "kind": "human", "callsign": "Wren" },
      "channel": "sms", "expires": 1755310000, "sig": "hex | absent" }
  ],
  "since": 1755300000,
  "agent_health": "ok | degraded | down",
  "last_drill": {
    "at": 1755300000, "result": "pass | fail",
    "author": { "kind": "node" }, "acknowledged": []
  }
}
```

**There is no field for how many operators are overdue, and there must not be one.** A
daemon once published an aggregate `overdue_count` here, because it was the only way to tell
whoever held watch. `10910` is unencrypted, so that announced *that* somebody was overdue to
anybody subscribed — it named nobody, but a watcher correlating timing learns something, and
that is the Doxxer's method. Removed in v4, once the watch became a mode of the app that
reads the board directly.

Version history, since v4 is the first **subtractive** change: a v3 reader defaulted a
missing `overdue_count` to 0 and would render *"nobody overdue"* for a watch that had simply
stopped saying — a claim nobody made. v2 added `log_root`; v3 made it required-or-null.

- `on-station` MUST carry `callsign`. The board has no other way to learn a human-readable
  name from a bare pubkey, and DoD check 3 requires the board entry to show one. Optional on
  the wire; a daemon falls back to a short deterministic label derived from the pubkey
- `holder_kind` MUST be accurate. An agent MUST NOT be published as `human` [C25]
- `agent_health: degraded` MUST NOT be published as `ok`
- When the node is unreachable, clients render **`dark`** — absence is not ambiguity, it is Dark
- **Staleness is also Dark, and this is the part that is easy to miss.** `10910` is
  *replaceable*, so a relay keeps serving the last published copy after the daemon has died.
  A client checking only for absence fetches that copy, reads `automated`, and tells an
  operator a watch exists when nothing is running — invariant 4 failing in the exact way it
  was written to prevent.
- A client MUST therefore treat an event older than `stale_after_seconds` as Dark, and MUST
  treat an event of unknown age as Dark rather than assuming it is fresh.
- **A client MUST treat an event stamped in its own future as Dark**, beyond a small
  tolerance for delivery. The staleness rule above is arithmetic on two clocks, and it is
  only worth anything while they agree.

  The asymmetry is why this matters. A device clock running **fast** makes a live watch look
  old, so it reads Dark — wrong, in the safe direction. A device clock running **slow** makes
  a dead watch look fresh, and tells an operator somebody is watching when nobody is, which
  is invariant 4 failing precisely as written. Only the second is detectable from a single
  event, and only the second is dangerous.

  A client SHOULD say which it is. *"Nobody is watching"* sends an operator out relying on
  themselves, which is safe; *"this phone's clock is wrong"* is fixable in thirty seconds and
  gets the watch back.
  `stale_after_seconds` is *configurable*, and should be a small multiple of the daemon's
  publish interval. The daemon MUST republish at that interval even when nothing changed — **on
  every relay where the watch hears, and on no other.**
- **A node MUST NOT publish its watch state to a relay on which it is not listening for signals**
  — one that refuses its `#p` subscription, or takes it and never answers. Such a relay carried a
  fresh `automated` watch for as long as the box ran while nothing on the box could hear a
  `Distress` sent there, and a client cannot detect that from a fresh event: only the publisher can
  withhold it. Withheld, that relay's copy ages to Dark within `stale_after_seconds`, which is the
  truth. The first watch state, and the first after a relay comes back, go out when that relay
  answers the subscription, not before it is asked.
- **On a box, "listening" means the daemon and the escalation executor both.** The executor is a
  separate process with its own subscription, and a relay that answered the daemon and refused the
  executor carried a fresh watch while a `Distress` sent only there paged nobody. So the executor
  writes where it hears (each relay in its config whose subscription has answered, with a real
  end-of-stored-events or an event, and is still open) to a file named by `[escalation]
  hearing_state_path`, every 30 seconds and on any change. The daemon reads it, from `[log]
  hearing_state_path`, and never writes it, so nothing the daemon does can reach the executor. A
  node MUST publish its watch state only on relays where both hear, and MUST announce it on a relay
  as soon as both do. **A configured file that is missing, unreadable, not in this version's shape,
  about another watch key, or dated more than 90 seconds from the daemon's clock either way means the
  executor hears nowhere**: the state goes nowhere, and the daemon's log says which, once per change.
  **The one exception is a daemon given no file:** it publishes where it hears itself, as above, so
  that a box upgraded to this version does not read Dark before its executor has written one. It
  says so at every start, and `watchtower-daemon --check` fails until it is given one. A write that
  fails is logged and never stops the executor, and an executor that stops writes that it hears
  nowhere. The executor writes nothing in a directory another user owns or others can write: whoever
  else could write there could leave a link where the file goes, and have the write replace one of
  the executor's own files. The cost: a box whose executor is down reads Dark, though its agent would still
  answer a `Query`.
- **A relay that leaves the list of a watch held on a phone is told Dark, once — where that phone's
  own claim could still be read there.** Decided 2026-10-07. Withholding is too slow there: that
  relay's copy of the holder's `station` read On station for up to `stale_after_seconds` after the
  phone stopped listening on it. When a phone holding the watch follows a change of relays and a
  relay leaves the list while it is on station, it MUST publish the watch's `dark` state to that
  relay once, signed by the watch key, with a `created_at` later than any watch state it has signed
  — **only if it sent its own `station` to that relay during this holding, within
  `stale_after_seconds` plus the clock tolerance (420 seconds at the defaults)**. Every relay a
  `station` was sent to counts, not only those that confirmed it, and the record starts empty on
  taking the watch, standing down, and a wipe. It MUST NOT publish it to a relay still on the list,
  to one this holding never sent a `station` to, or to one whose last `station` from it is older
  than that: no claim of this phone's can still be read there, and a Dark — newer than every state
  — would land on whoever else holds the watch on it. It is not retried: refused, that copy still
  ages to Dark. **Straight after that Dark, the phone MUST announce its `station` again on the
  relays it still hears on**, stamped later than the Dark, so an operator reading the old relay and
  a current one reads On station at once; that announcement stands in for the beat's, which MUST
  NOT announce a second time. A phone that stands down before it has followed such a change MUST
  send its stand-down `dark` to the relays it was listening on as well as to the list — the same
  relays its handover check reads — so a relay that left while it was on station is told then. A
  relay that left before the phone took the watch is told nothing: this holding never announced
  anybody there.
  *What this leaves:* a second phone beating on that same relay with the shared key at the same
  time reads Dark there until its own next beat, up to two minutes — false in the safe direction,
  and gone with per-holder keys. And a former holder of the shared watch key, or a relay that copies
  or syncs another relay's `station`, can still show a `station` nobody here is behind — the first
  until per-holder keys, the second until a `station` names the relays it covers.

### On-call is a list of statements, not a count

**`oncall` is an array of authored declarations, and the count is derived from its length.**
A number can be inflated by whoever publishes it; a list of signed statements can only be
inflated by forging keys, so a consumer counts evidence rather than trusting a total.

- Only declarations that are **reachable right now** are published: unexpired, and not
  `console-open` standing alone [C40]
- When the reachable list is empty the state MUST be `automated`, never `automated-oncall`
- A failed or absent drill also demotes `automated-oncall` to `automated` — the on-call
  claim is exactly what a drill tests [C29]. `station` is never demoted: a human is present
  regardless

### The honest limit, stated in the spec rather than discovered later

**Everything here is currently authored by the node, about the node.** `agents.md` says
self-report grants nothing, and a Watchtower publishing its own capability is a self-report
by that same standard.

The shape does not assume it. `oncall[].sig` and `last_drill.acknowledged` exist and are
empty, so operators signing for themselves is an **additive** change rather than a payload
break. Until then, a consumer should read this as *what the Watchtower claims*, which is
weaker than *what is true* — and is still worth publishing, because a contemporaneous signed
claim makes a false one attributable.

**Gate:** counter-signing ships before the Watchtower pubkey goes to anyone who has not been
personally vetted. Inside a circle of people you trust directly, node self-report is
adequate; the moment it isn't, the shape is already there.

## Board entries

Held in memory on the node. **Live tier — never written to durable storage** [C27].

```
operator        pubkey
callsign        string
area            string, coarse
signed_on       timestamp
expected_until  timestamp
routine_interval seconds | null
routine_due     timestamp | null
last_contact    timestamp
position        {lat, lon, precision_m} | null
position_at     timestamp | null
status          active | overdue | distress
```

A `routine` check-in MUST set `routine_due` to the time it was pressed plus `routine_interval`, and
never earlier than it already is. The time it was pressed is its `checked_in_at` where it carries
one, read never later than the signal's own time, and otherwise the signal's own time
([`signals.spec.md`](signals.spec.md), `routine`): a check-in kept with no signal goes signed when it
leaves, and read by its arrival it would show somebody as checked in when they were not. A check-in
whose press leaves its sender still past their time MUST NOT clear an overdue the board already
has, so the same overdue is never logged again as new. Refreshing `last_contact` alone marked an
operator overdue one interval and a grace after signing on however often they checked in (found
2026-11-02 on the board a phone holds; the daemon already did this). A check-in MUST NOT move
`expected_until`. A sign-on the phone restated by itself is not a check-in, and sets `routine_due`
only as §Handover says.
A check-in from somebody not yet on the board is kept, the newest only, and the sign-on that then puts
them on it MUST count it: a restate and a tap travel separately, and a board that has just taken over
can hear the tap first (the field bench, 2026-12, where a box acked one, dropped it, and marked its
sender overdue two minutes after they had checked in).

Any signal carrying a valid `position` replaces the entry's, and `position_at` is when the phone
took it where the fix says (`at`), else when it was sent: never later than it arrived, nor, on a
check-in, than it was pressed. A watch shows a position with its age, beside the board and
never in place of it.

A watch reads the board in one order: Distress, then overdue, then whoever is next due, soonest
first (`boardOrder` in core).

A `stood-down` signal is acknowledged and the entry is **removed** from the board.
Stand-down is not a status an entry rests in, which is why it is absent above — the board
holds who is out, and someone who has stood down is not out.

### Lifetimes

*Configurable; defaults given.*

| | Default | Behaviour |
|---|---|---|
| Routine interval | 3600s | Set by operator at sign-on; `null` disables |
| Overdue grace | 1800s | Past `expected_until`, or past `routine_due`. A private team's members: the team's own grace (§Handover) |
| Hard expiry | `expected_until + 14400s` | Entry is dropped — **except** `status = distress` |
| Distress hold | Until human closure | A `distress` entry MUST NOT expire automatically, and MUST NOT be dropped by hard expiry |

Hard expiry exists so a forgotten sign-on doesn't linger on the board forever. It is not
a stand-down — the log records expiry, not a completed op.

## Overdue

On crossing overdue grace, the node MUST:

1. Mark `status = overdue`
2. Make it visible to whoever holds watch
3. Attempt contact with the operator

**"Make it visible", not "notify".** Whoever holds watch reads the board itself and derives
overdue from the entries they already have. The node MUST NOT publish anything about an
overdue operator — not a name, not an area, not a count. The transition is written to the
accountability log, where the operator it concerns can read it.

It MUST NOT escalate, page, or trigger any part of the ladder [C4, invariant 3]. Only a
human reviewing an overdue may raise it. An agent MUST NOT close an overdue.

**One overdue, written and asked about once** (2026-12). An overdue continues until something moves
the time they are due past the moment it was marked: a check-in, a sign-on. A node that marks an
operator again while nothing has, after a restart (its board is in memory, so the restate is the
first it hears of them) or after a question cleared the mark, MUST show it and MUST NOT write it
again as new nor attempt contact again. It reads what it already marked from its own log.

**A watch held on phones** has no node running to attempt contact, and a person is holding the
board, so it MUST offer the holder the attempt instead: one tap on an overdue entry sends the same
`contact` response a node sends, sealed to that operator alone and naming their latest signal
(decided 2026-11-02). It MUST NOT send one on its own because a timer passed. The board shows that
it asked, and forgets the ask when the operator checks in, signs on again or stands down. A sign-on
their phone restated by itself is none of these (`restated`, below), and the ask stands.

**Rationale, so nobody "improves" this:** people are late for ordinary reasons far more
often than dangerous ones, and false alarms train everyone to ignore real ones.

## Handover

```
station → station          named successor accepts; board state transfers intact
station → automated        explicit drop; agent assumes the board
any     → dark             node down or agent down with no human
```

Watch MUST NOT be silently abandoned — a holder going offline without handover transitions
to `automated`, or to `dark` if the agent is unavailable. Standing down MUST publish `dark`
rather than going quiet: a stale `station` left on a relay tells every operator reading it
that a human is present.

**Two holders on one key.** A squad's holders share the key and its one replaceable state, and
on a joint night both hold it at once. Whoever took it last finds their own claim newest when
they stand down, so their `dark` lands while the other is still on station. A holder on station
that hears `dark` under its own key MUST announce `station` again at once, after the second the
`dark` was signed in, since a claim in the same second loses to it on the id. Only a page that
is holding does this, so the claim it renews never outlasts the person behind it.

### Nothing is transferred, and that is the change

An earlier version of this section required handover to transfer all board entries, all
unanswered signals and all overdue entries. **It does not, and must not.**

A board that was handed to you is a board you were *told*, not one you derived — and the
property this whole system rests on is that nobody holds anybody else's picture. Each device
draws its own from what it can decrypt.

So the incoming watch starts empty and fills from the operators themselves:

- A field terminal that sees the holder change **MUST re-announce** `on-station` if it is
  signed on. This is what populates the new board, and it comes from the operator rather
  than from the outgoing watch. **The same holder taking the watch again counts as a
  change** (a later `since` in the state, decided 2026-10-09): a board reloaded onto a newer
  build, or a daemon restarted, starts as empty as a new holder's, and only the operators can
  fill it. **So does a change it was away for** (2026-12): a signed-on
  terminal keeps the last holding it saw with tonight's data, so a phone locked through a
  handover, or a page the browser put away and loaded again, compares the holding it wakes to
  with that one, and re-announces if they differ. Kept in the page alone, the first holding a
  page saw was taken for the one it already knew, and the new board never heard them
- The re-announce MUST state the duration **remaining**, not the duration originally
  declared. Restating the original moves the operator's due-back time forward by however
  long they have already been out. It carries the due-back time itself as well (`expected_until`,
  2026-12): for somebody already past it nothing is left, and a board that had just taken over read
  them as due back that moment, past it again only after the grace, and a box refused the restate
- The re-announce is the phone's, not the person's, so it MUST carry `restated` and, where
  the client has one, `checked_in_at`: when the person last checked in or signed on by their
  own tap ([`signals.spec.md`](signals.spec.md), `on-station`). A watch reads it as contact
  and never as a check-in [invariant 3]: the next check-in is due from `checked_in_at`, so
  somebody past their time is shown past it on the incoming board at once, and without it a
  check-in is due now. Read as a sign-on, it restarted every operator's check-in clock at
  each handover, a phone lying in a ditch included (found 2026-12-15)
- Until it arrives, an empty board means *"nothing heard yet"*, and a client MUST NOT
  present it as *"nobody is out"*

**A private team's members are the exception, and only on a device holding the team** (2026-12). A
re-announce needs a phone with signal, and a member whose phone is silent for longer than the relays'
five minutes was on no reloaded board and no new holder's, while the team panel beside it still had them
past their time (the drill's rehearsal). A device holding an internal mission already keeps each member's
latest record with tonight's data, and the copy a holder hands the next carries it; it keeps there too
whether their latest word was a sign-on or a stand-down, by when each was said, and the time they gave to
be back. A board MUST show a member it keeps whose latest word was a sign-on, from that record, until it
hears them itself: their next check-in due from the last one they pressed, as for a re-announce, and their
last fix with its age, none if they stopped sharing it. Read from the record on each reading, never kept in
the board. Its members are past their time by the team's grace, which their links gave them and the team
panel marks them by; anybody else on the board keeps the watch's.

### Retiring a key (2026-11-04)

A holder who leaves a squad still holds its key, and with it every signal sealed to it. A holder who
stays MAY retire the key: a `dark` state under it carrying `retired`, a `10910` signed by that holder's
own key, tagged `["retires", <watch pubkey>]`, whose content is `{ "by": <their callsign>, "reason":
<their words> }` (core `retire.ts`). The reason is required: it is a use of power, and operators are
shown whose hand it was and why.

- A client MUST believe a retirement only under the watch key, signed by a holder its watch code
  named, naming that watch. One from anybody else is ignored, so the holder who left cannot retire
  a watch to send its operators elsewhere
- A client that has read one MUST keep it: from then on it refuses every state under that key and
  sends nothing to it, whatever the key publishes later, and says the watch moved, by whom and why.
  Only a newly scanned code, a different watch, ends it
- It cannot stop the old key. A client that never read the retirement sees only the relay's newest
  copy, so the new code is handed out at once
- Additive: a client that predates it reads `dark`

## Shared watch [C28]

Exactly **one** holder has the board at a time and is the accountable party shown in
`10910`.

Additional operators MAY be registered as **query responders**. They receive `query`
signals, and their callsign appears as `responder` on answers they give. They hold no
board entries, receive no `distress`, and carry no escalation duty.

This lets an operator with deep local knowledge and no capacity for a full shift still
answer questions.

## Accountability log

**Separate from the board, and this distinction resolves the C27/C33 conflict.**

The board is Live and expires. The accountability log is append-only and retained. It
records **actions, never positions**:

```
at · actor{kind, callsign, pubkey} · action · subject{kind, callsign, pubkey} · outcome · prev · hash · countersig?
```

Actions: `took-watch`, `handed-over`, `acked`, `answered`, `marked-overdue`,
`contacted`, `escalated`, `drill-run`, `drill-result`.

- MUST NOT contain positions, areas, or query text
- Each operator MUST be able to review entries where they are the subject [C33]
- **`subject` is keyed on pubkey, never on callsign.** There is no registry, so callsigns
  are not unique — two operators may both be Raven, and matching on the name would show one
  person another's record. In the mechanism that holds the watch accountable, that is a
  correctness failure rather than a cosmetic one
- Retained 90 days by default, *configurable*
- Agent actions logged including **inaction** — an overdue that passed without contact is
  an entry

### The log is written by the party it holds accountable

That is a real hole, not a quibble: [the Hostile Watch](../research/ecosystem-roster.md) is
a named adversary whose stated mitigation is this log. A watch that can rewrite its own
record defeats it.

**Three** problems, and the middle one was missing from this table until an operator review
screen was designed against it:

| | |
|---|---|
| **Tampering** — editing history afterwards | **Closed for a whole-log reader.** Each entry hashes its content plus the previous hash, so an edit anywhere breaks every link after it |
| **Selective disclosure** — handing an operator a filtered view they cannot check | **Closed**, by inclusion proofs against a published root. A link points at the entry before it *in the full log*, which is usually about somebody else, so a filtered chain view can never verify — but a Merkle proof is `log₂(n)` sibling hashes and discloses nothing about anyone else |
| **Fabrication / omission** — a false entry written at the time, or a true one never written | **Not closed.** Only `countersig` — the subject signing that this is what happened to them — closes it, and nothing counter-signs yet |

**The middle row is the one that matters here**, because the operator is precisely the party
who cannot be given the whole log. The earlier version of this table said an operator
"can verify the chain without trusting whoever wrote it." That was wrong for a filtered
view, and the two library functions written to make it possible could not compose.

### `log_root` — the commitment

`10910` carries a Merkle root over the log, republished on the heartbeat:

```json
"log_root": { "root": "<hex sha256>", "size": 128, "at": 1755300000 }
```

- Structured as RFC 6962: leaves and internal nodes are domain-separated, and the tree
  splits at the largest power of two below `n` rather than duplicating a lone trailing leaf.
  Both are needed; the obvious implementation has neither and is forgeable
- A leaf is the entry's **stated** chain hash, so the root does not commit to readable
  content on its own. A verifier MUST recompute the entry's own hash before checking the
  path. The two are only sound together
- Null MUST be published when the node keeps no log. *"This watch commits to nothing"* is a
  fact an operator should be able to read
- It is a **checkpoint**, not a live value. An entry written since the last heartbeat is
  genuinely not covered, and `size` is what makes that legible rather than confusing

### Anchoring a root to Bitcoin

A published root proves a log has not changed **since somebody saw that root**. It does
nothing about a stretch of time when nobody was watching — a hostile watch can rewrite that
window and republish, and no client holds anything to contradict it.

**OpenTimestamps closes that.** The root is submitted to public calendar servers, aggregated
with thousands of unrelated hashes into a single Bitcoin transaction, and the node receives
a proof that this exact value existed before a given block.

- Free, no wallet, no token, no transaction fee, no account
- Only a **hash** is submitted. A calendar learns nothing about the log's contents
- The proof is a few hundred bytes and is verifiable by anyone, forever, without trusting
  the node or the calendar

```json
"log_root": {
  "root": "<hex>", "size": 128, "at": 1755300000,
  "anchor": { "state": "pending | confirmed", "at": 1755300400, "height": 912345 }
}
```

- **Anchored on a schedule — default daily, configurable.** The interval *is* the promise:
  a daily anchor means at most the last 24 hours of history is rewritable, and the node
  should say which
- **`pending` MUST NOT be shown as `confirmed`.** A fresh stamp is held by a calendar and
  not yet in a block. Same discipline as a drill that has not run
- The full proof travels with a `log-review` response, so an operator verifies their entries
  and the anchor together
- **A failed anchor MUST NOT stop the watch.** Calendars are run by volunteers and go down.
  An unanchored root is a weaker root, not an emergency — the same rule that says a broken
  chain does not stop the watch

**It lets a client verify a root it never saw.** Until now, `checkReview` could only trust a
root the device had itself observed — so an operator who was offline, or new, could check
nothing. An anchored root carries its own evidence of when it existed, which removes that
gap entirely.

**What it still does not prove**, and this belongs beside every mention of it:

| | |
|---|---|
| These entries existed at this time, unchanged since | **Proved** |
| These entries are all of them | **Not proved.** Omission needs counter-signing |
| These entries are true | **Not proved.** A false entry written at the time anchors just as well as an honest one |

**The one thing it costs:** a calendar server sees an IP address submitting a hash on a
schedule. Nothing about content, but it is one more place a timing pattern exists. Submit to
several calendars, or run one, or accept it — but do not describe it as leaking nothing.

### Clients MUST keep the roots they have seen

`10910` is replaceable, so a relay serves only the newest. **A node that is the sole
custodian of the evidence against itself is not being held to anything.**

A client keeps its observations and reports three findings:

| | |
|---|---|
| `diverged` | Two different roots at the same tree size. **Nothing legitimate does this** — history was rewritten after being committed to |
| `shrank` | Fewer entries than a root already seen. Retention does this on a schedule; so does deletion |
| `stopped` | A watch that was committing to a log no longer is |

These are kept in the accruing tier and survive a panic wipe. A hash says nothing about
where anyone was, and the record is worth more the further back it goes.

**What none of this closes: omission.** A watch that never writes an entry publishes a root
over a tree that never contained it, and every proof still verifies. Only `countersig`
closes that, and the screen rendering a review must say so plainly.

The chain does not make a lie impossible and this spec does not pretend otherwise. Same gate
as `oncall`: counter-signing ships before the Watchtower opens past people personally
vetted.

### Retention breaks the chain, and the node declares where

Dropping entries past the retention window leaves the oldest survivor pointing at a hash
that no longer exists — indistinguishable from tampering. The node MUST record the dropped
tail's final hash as the **declared start**, and verification MUST be performed against it.
Without this the log accuses itself every 90 days.

A declared start MUST NOT be usable to launder an edited history: entries after it are still
chained, so an edit inside the retained window is still caught.

### `outcome` is a closed set, not free text

Free text is the one field through which an area, a position or a query text could reach a
log that MUST NOT contain any of them. No care at the call sites removes that channel; a
union does.

Two outcomes record **inaction**, which `agents.md` requires:

- `contact-not-attempted` — an operator went overdue and nothing tried to reach them
- `escalation-not-attempted` — a `Distress` arrived and no ladder ran

Both are distinct from their "tried and failed" counterparts on purpose. `escalation-
reached-nobody` claims an attempt; while the ladder is unbuilt, the true entry is
`escalation-not-attempted`, and it should read badly until it stops being true.

### A broken chain does not stop the watch

A node that finds its own log broken at boot MUST record the break permanently and **keep
holding the watch**. People's safety depends on the watch running, and a watch that refuses
to start because its record looks edited has turned an accountability failure into an
availability one — which is the trade a hostile watch would take every time.

An operator reviewing a watch sees: *acknowledged your sign-on 21:04, answered your query
22:41, no escalation.* Not a movement history.
