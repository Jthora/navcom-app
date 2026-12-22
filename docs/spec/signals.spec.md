# Signals — Spec

Normative. Wire format for field↔watch communication.

## Event kinds

Nostr kinds, chosen so that live traffic is unstored and current watch state is
retrievable by a client that just connected.

| Kind | Range | Name | Why |
|---|---|---|---|
| `10910` | replaceable | **Watch state** | A client opening cold MUST be able to read who holds watch. Replaceable keeps only the latest per node |
| `20910` | ephemeral | **Signal** | `on-station`, `routine`, `query`, `assist`, `stood-down` |
| `20911` | ephemeral | **Distress** | Separate kind so clients and relays can prioritise it independently of routine traffic |
| `20912` | ephemeral | **Response** | Acknowledgements, query answers, escalation status |
| `20913` | ephemeral | **Peer presence** | Who is out, sent operator-to-operator with no watch involved |
| `20914` | ephemeral | **Public presence** | *"Raven is out tonight."* Unencrypted, and structurally cannot carry a position |
| `10911` | replaceable | **Card** | The one artifact an operator may publish about themselves. Signed by a contact key, never the operational one |
| `10912` | replaceable | **Key bundle** | An operator's ML-KEM-768 public key. Published because it is 1184 bytes and a pairing code is 32 |
| `1910` | regular | **Invite** | *"Here is my key. I would like to pair."* **Stored**, because an invite has to wait for somebody who is asleep |
| `20915` | never published | **Answer signature** | The event a squad member signs to answer a `Distress` for themselves. Only its signature travels, inside a `20912` (*The answer signature*, below) |

Ephemeral kinds (20000–29999) are not expected to be stored by relays — required by
[C27], since the board MUST NOT become a queryable history.

## Encryption

Every payload here is sealed. Nothing readable crosses a relay, and a relay operator sees
routing metadata only [C36].

Peer presence (`20913`) is sealed to the operator's paired peers. Public presence (`20914`)
is not sealed at all, and carries nothing worth sealing. Everything else is sealed to the
**Watchtower**, not to whoever happens to be holding watch.

### Post-quantum, and exactly what it covers

**Sealed payloads use a hybrid construction: ML-KEM-768 alongside the classical
elliptic-curve exchange, both shared secrets mixed into one key.** If either primitive
survives, the message stays private. This is the same shape TLS 1.3 ships as
`X25519MLKEM768` — the boring, standard answer rather than anything invented here.

Nostr itself is untouched. The event, its tags and its signature are unchanged; only the
content of the envelope differs, and relays never read that anyway.

**How the two secrets are mixed**, because a second implementation cannot guess it and a
CyberDeck is a second implementation:

```
key = HKDF-SHA256(
        ikm  = classical_conversation_key || ml_kem_shared_secret,
        info = "navcom-hybrid-wrap-v1",
        len  = 32
      )
```

The classical half comes first. That order is arbitrary and is therefore **normative** — two
clients that disagree about it derive different keys and cannot read each other, while both
round-trip perfectly on their own, which is the kind of fault that ships. `info` pins this
construction so the same secrets cannot be reused to derive a key for anything else.

**What it covers:** harvest-now-decrypt-later. Traffic captured today cannot be read by a
future quantum computer.

**What it does not cover, and both MUST be stated wherever the first is claimed:**

- **Signatures remain classical.** Nostr requires secp256k1 to sign events, so authorship is
  not quantum-safe. Changing that means leaving nostr entirely
- **Metadata is untouched.** A relay still sees which key published, when, and to whom. That
  is an envelope problem and no cipher solves it

So the honest phrase is **"post-quantum message confidentiality"**, never *"quantum-safe"*.
The first is defensible indefinitely; the second is the claim that gets a project dismissed
by the people whose scepticism it most needs to survive.

> **This section reverses a note written earlier the same day** that said not to build one.
> That note dismissed post-quantum work on a cost estimate — and the cost turned out to be
> much lower than assumed, because `@noble/post-quantum` provides ML-KEM in pure JavaScript
> from the same author as the elliptic-curve library already in use. Same ecosystem, no new
> supply chain. The reasoning about public data and metadata was correct and still stands;
> the conclusion drawn from it was too broad.

**Costs, measured rather than estimated.** The KEM ciphertext is **1088 bytes per recipient
per message** and the public key is 1184 bytes. `@noble/post-quantum`'s ML-KEM-768 is **7.2 KB**
minified and gzipped — the earlier ~15 KB figure was a guess and was wrong by half. A
four-person squad's presence heartbeat goes from a few hundred bytes to about 5 KB every
interval, which is the real cost and the reason it is stated here.

### The KEM key is published, not exchanged in person

An ML-KEM public key is 1184 bytes; a pairing code is 32. Putting it in the pairing QR would
turn a code somebody can scan in the dark on a cheap phone — or read aloud — into a dense
block needing good light and a good camera, and it would do the same to a Watchtower address
handed over on paper. **The part of this system that least deserves a casual change is how
people exchange identity in person.**

So the pairing code is unchanged, and the KEM key is looked up afterwards by pubkey as a
`10912` bundle. It is signed by the operator's own key and a reader MUST check that signature
against the pubkey they already hold, so a relay cannot substitute a key it generated.

### Falling back is allowed, and MUST be reported

A sender whose recipient has published no KEM key **MUST still send**, sealed classically.
Refusing would mean the message that fails to send is a `Distress`.

The worst a hostile relay can do is therefore **withhold** a bundle and force this path. That
is why it is reported rather than silent:

- The operator MUST be told, on a screen they already read, that cover was standard rather
  than hybrid
- It MUST be told **as a note, not a warning**. The message *is* encrypted and nobody can
  read it today; what is missing is cover against it being stored now and opened later. A
  red or amber alert saying "insecure" would be alarming and also false
- It MUST say what would change it. A notice nobody can act on is worry with a colour
- **Silence when cover is hybrid.** A line that is always present is furniture, and furniture
  is not read

Each wrap is self-describing, so one message carries hybrid wraps for the recipients whose
keys the sender has and classical ones for the rest. A squad where one member has not opened
the app still receives everything, and the members who can be covered still are. A relay can
count how many wraps are hybrid — the same class of leak as the wrap count, naming nobody.

**Nothing may claim this publicly until it ships.** The status page states what is built, not
what is planned.

The event `p`-tags the Watchtower pubkey. See [`README.md`](./README.md) for why, and what
it costs.

Sealing to the *Watchtower* rather than to a person is what makes handover free: watch
changes hands without anything being re-encrypted, and a signal in flight during a handover
is still readable by whoever picks it up.

**One Watchtower may be held by more than one key.** A box holds one; a squad with no box
holds one key per phone [`bootstrap.spec.md`](bootstrap.spec.md). Both are supported, and
the wire format is the same either way:

- **One key** — NIP-44 to the Watchtower pubkey, directly
- **Several keys** — the payload is encrypted once under a fresh random key, and that key is
  wrapped separately for each member. The event still `p`-tags the Watchtower pubkey, so a
  sender needs the member list but a relay learns nothing extra

A client MUST NOT be required to know which arrangement is in use before it can send.
Discovering that a Watchtower is squad-held is part of being given its address in person,
the same conversation that already hands over the pubkey and the relay list.

**Membership changes are not retroactive.** Removing a member stops them reading *future*
signals. It cannot un-send what they could already read, and no wording anywhere may imply
otherwise.

**The escalation executor's own key is a reader of what it acts on, and nothing else.** Where the
watch names the executor's key ([`escalation.spec.md`](escalation.spec.md), *The executor has a key
of its own*), a `distress-ack` and a `wake-others` are sealed to it as well as to the holders, as one
more wrap. A `Distress` and every other signal are sealed to the holders alone: a ladder needs only
who sent a `Distress` and its id, both outside the seal. An executor key that cannot be sealed to —
one that is not a point on the curve, which is read as no executor at all, or one wrap past the
limit — is left out of that message, never a reason it is not sent.

**What a relay can tell from it: that the watch names an executor.** On such a watch a `distress-ack`
and a `wake-others` carry one more wrap than every other signal, so a relay comparing wrap counts by
`p` tag can tell it from a watch that names none — which today means it can tell a box that names its
executor. It learns the same thing more directly from the `20912`s the executor's key signs, whose
`e` tags name the watch's signals, so padding every signal with a dummy wrap would hide nothing.
The executor's wrap is classical until its post-quantum key is published and fetched, so a client
claiming cover for these two signals counts it (`coverFor` in `crypto/group.ts`), never the holders'
cover alone.

## `20910` — Signal

```json
{
  "kind": 20910,
  "tags": [["p", "<watchtower-pubkey>"], ["t", "<signal-type>"]],
  "content": "<nip44( payload )>"
}
```

`signal-type` MUST be one of: `on-station` · `routine` · `query` · `assist` ·
`stood-down` · `log-review` · `distress-ack` · `wake-others` · `resupply` · `position`

The type is an unencrypted tag so a client can filter without decrypting. This leaks
*that* a signal of a given type occurred, not its content. `distress` is deliberately not
in this set — it gets its own kind so its presence isn't inferable from tag traffic
patterns on `20910`.

### Payloads

**`on-station`**
```json
{
  "callsign": "string | absent",
  "team": "string | absent",
  "build": "commit | absent",
  "built_at": "ISO time | absent",
  "area": "string, coarse — neighbourhood or district, never an address",
  "expected_duration": 7200,
  "routine_interval": 3600,
  "share_position": false,
  "position": null,
  "restated": "true | absent",
  "checked_in_at": "unix seconds | absent",
  "expected_until": "unix seconds | absent"
}
```
`position` MUST be null unless `share_position` is true. When present it is coarsened to
~500m by default. A fix the phone gave more roughly than that (its stated accuracy past 500 m, as
Android gives a location the person allowed only approximately) goes on the smallest of a 2, 5 or
10 km grid that covers it, then whole tens of km, and `precision_m` says which (2026-12): never
labelled about 500 m, or exact, for a fix a couple of kilometres wide.

**A position, as a writer sends it** (S3, 2026-12-22; [S3 decision memo](../design/maps/foundations/S2-S3/S3-decision.md) §1–§2):

- `precision_m` is a promise: the sent point is within it of the fix the phone gave. A writer
  MUST keep it as a worst case. The public 500 m grid holds a cell until the fix is 100 m past its
  edge on either axis, so a point is at most 495 m from the fix in the lattice metric, and a writer
  MUST refuse the base grid poleward of 85° rather than break it
- A writer MUST NOT send an off-lattice coarse point. A reader MUST NOT refuse a fix for being off
  its lattice: the watchtower CLI and older fleets send points that are not on it
- `at` is the time of the latest fix, never the moment a cell changed
- `accuracy_m`, optional, sealed and additive: the phone's own 68% radius. Exact: the platform's
  figure rounded up to 10, 25, 50, 100, 250 or 500. The base grid: always present, 100 while the
  worst accuracy over the last 300 s is no worse and 500 past it. A rough grid: never. It is for the
  ring alone, and nothing that decides whether somebody moved reads it. A reader draws one ring of
  `precision_m` + 1.62 × `accuracy_m` (1.62 × `accuracy_m` exact; 2.62 × `precision_m` on a rough
  grid; `precision_m` alone where a writer gave none)

**The departure rule** (S3, 2026-12-22, memo §1.5; owner rulings D5 and D6). For an operator who
shares where they are, coarse or exact, a writer MUST NOT publish the `on-station`, a `20913`, a
`position` or a `20914` until the phone is a hidden distance past where it signed on (drawn each
night from 100 to 400 m, less both fixes' 68% accuracies), or ten minutes have passed with nothing
placed, when the `on-station` goes with no position. Inside that distance on the way back it MUST
NOT publish a position. It MAY publish at once on the operator's own act: a `distress`, an `assist`,
a `query` or a `routine` carries the operator's held position at the precision they chose, never a
fresh rounding and never the raw fix, and **a `distress` never waits** for the rule or for the
`on-station`. A sign-on that went late is counted from when it went: nothing it carries
(`expected_duration`, a later restate's `checked_in_at` and `expected_until`, a `20913`'s `until`)
is counted from the press. Readers change nothing.

On a sign-on, `restated` and `checked_in_at` (2026-12) are carried only by one the client sends by
itself (a `routine` sent late carries `checked_in_at` too, below): when the watch changes hands ([`watch-state.spec.md`](watch-state.spec.md) §Handover), or when
sharing stops. `restated` is `true` there and absent everywhere else; a sign-on a person pressed
MUST NOT carry it. `checked_in_at` is when that person last checked in or signed on by their own
tap, as their client recorded it; absent where it has no such record.

- **A restate is contact, never a check-in** [invariant 3]. A watch MAY refresh `last_contact`
  from it. It MUST NOT set `routine_due` from the restate's own time, MUST NOT read it as
  answering an ask to check in, and MUST NOT end a `distress` entry or move `expected_until`
  later than it already has it
- With `checked_in_at`, `routine_due` is `checked_in_at + routine_interval`, reading
  `checked_in_at` never later than the signal's own time, so somebody already past their time
  is shown past it at once. Where the watch heard a later check-in itself, the later one counts
- Without it, the last check-in is unknown: a watch shows a check-in as due now, never as made
  now
- A restate also carries `expected_until` (2026-12), the time the person gave to be back, and
  `expected_duration` is what is left of it, which for somebody already past it is 0: the one case
  where 0 is valid. A watch reads the time to be back from `expected_until`, never later than the
  restate's own time plus what is left, nor later than it already has it, so a board or box that has
  just taken over shows somebody past it as past it. Without it, as before: what is left, from now
- Additive. A watch that predates them reads a restate as a sign-on, as before, and a sign-on
  with neither is read exactly as before. A malformed one is dropped, never the sign-on

`callsign` is how the board names them; absent, a watch shows a short label from the key. `team`
(2026-11-02) is the team they are out with, as they typed it, where several teams share one watch.
Each is at most 48 characters, and a watch MUST refuse a longer one or one that is not a string.
`build` and `built_at` (2026-11-02) are the commit and build time of the NavCom sending it, at most 64
characters each: a watch marks anybody on an older build than its own, by name, since a fix reaches
only the phones that have it, and reads a sign-on naming no build as from a build older than these. A
team is an operation's own name, never a person's, and it gates nothing: a watch reads it to show
each row's team and to let a holder narrow the list to one team, and a narrowed list MUST still
show every `Distress` and everybody past their time. Two teams that differ only in case are one.

**`routine`** — `{}`, or `{ "position": {...} }` where the operator shares it, and `checked_in_at`
on one sent later than it was pressed. Presence is the message. A check-in no relay took is kept and
sent again once one does (2026-11-04), and it is counted from the moment the operator pressed it,
never the moment it got out: later, it would tell the watch they were known well more recently than
they were.
- A kept check-in is **signed when it goes**, and carries the moment it was pressed as
  `checked_in_at`, in unix seconds, sealed with the rest (2026-12). A `20910` is ephemeral, and a
  relay may refuse one stamped more than a minute before its own clock (strfry's default, which
  `relay.damus.io` and `nos.lol` run): stamped when it was pressed, a check-in kept longer than a
  minute was refused on every retry and never arrived. Signed when it goes means on the client's clock
  as measured (*A client's clock, measured*, below), as every signal is, and `checked_in_at` and the
  fix's `at` go on that same clock, as how long before the signal each was (*One clock inside an
  event*, below). Its fix keeps its own age, and a fix with none is given the press
- A watch counts the check-in from `checked_in_at`, read never later than the signal's own time, and
  reads the signal's arrival as contact. A fix it carries is never dated later than the press
- Without `checked_in_at`, a watch counts it from the signal's own time, as before. One that is not
  a time is read as absent, never as a reason to refuse the check-in
- A watch never moves the next check-in earlier for one that arrives late

**`query`**
```json
{ "text": "bed tonight, has a dog", "area": "string, coarse", "position": "{...} | absent" }
```

**`assist`**
```json
{ "text": "string | absent", "area": "string, coarse", "urgency": "soon|now", "position": "{...} | absent" }
```
- `urgency` MUST be present. "I need someone" and "I need someone now" ask for different
  responses, and a watch cannot tell them apart from an absent field. It is one tap
- `text` is **optional**, and this is deliberate: an assist with no text still means *I need
  someone*, and requiring a reason delays the send at the moment sending matters. The watch
  can ask. Named `text` rather than `need` so the same concept has the same name across
  `query`, `assist` and `distress`

`position`, on any of these, is present only where the operator chose to share it, at the
precision they chose, exactly as on `on-station`. A watch MUST refuse one that is not a valid
`{lat, lon, precision_m}` rather than draw it.

**`position`** — `{ "position": {...} }`. Where an operator who shares their position is now,
added 2026-11-02 so a watch held on phones sees the fix their peers already get on every
heartbeat. Sent only to a watch with holders, at most once a minute and only when the fix has
moved or five minutes have passed, and only to relays not cooling this phone off for volume.
- **It is not contact.** A watch MUST move the entry's position and MUST NOT refresh
  `last_contact`, answer a check-in or put it among things waiting. A phone sending where it is
  says the phone is on; whether the person is all right is never read from that [invariant 3]
- **Nothing answers it**, and its response window is null for that reason. A box has no screen
  that shows it and drops it without a word
- Live only, never a track: each replaces the last, as on `20913`

**`log-review`** — *"show me what you have written about me"* [C33].
```json
{ "since": 1755300000, "limit": 50 }
```
Both optional. **There is no subject field, and that is the access control**: the node
answers about the pubkey that signed the request, so one operator asking for another's
record is not something the payload can express.

**`distress-ack`** — *"I have this."* The only thing that stops the escalation ladder.
```json
{ "distress_id": "<20911 event id>" }
```
- MUST be an explicit act by a person. A delivery receipt, a read receipt or an app-open
  event MUST NOT be routed into it — someone whose phone buzzed is not someone who woke up
- The executor MUST refuse an ack from a sender who is not on the on-call roster, and MUST
  log the refusal. A ladder that keeps paging is survivable; one stopped by somebody who is
  not coming is not
- An agent MUST NOT acknowledge [invariant 5]

**`wake-others`** — *"Page everyone about this one."* An on-call person, paged again about an
operator they already acknowledged, asking the watch to wake the rest of the roster about that
operator's later attempt.
```json
{ "distress_id": "<the 20911 attempt the repeat page carried>" }
```
- **It never closes anything.** It can only widen who is woken: where somebody else on call can be
  paged and the budget allows, the executor ends the hold and opens a ladder for that attempt; where
  not, nothing changes ([`escalation.spec.md`](escalation.spec.md), *Wake the others*). Nothing about
  it tells the operator a person has it
- The executor MUST answer the person who asked: accepted, with who is being paged, or refused and
  why. That answer is signed by the executor's own key, so a client waits for it with the watch's
  whole address, asking for both authors
- The executor MUST refuse one from a sender who is not on the on-call roster, or about an attempt it
  did not answer from a hold that still stands, and MUST log the refusal
- `distress_id` is the attempt, carried by the repeat page under its own field. It is never the id a
  page offers to acknowledge, because that attempt has no ladder to acknowledge

**`stood-down`** — `{}`.

## `20913` — Peer presence

**The one kind that involves no watch at all.** An operator publishes it to the peers they
have paired with, and each peer's device draws its own picture of who is out.

```json
{
  "kind": 20913,
  "tags": [["p", "<peer-pubkey>"], ["p", "<another-peer>"]],
  "content": "<sealed( payload )>"
}
```

```json
{
  "callsign": "Wren",
  "status": "out | stood-down",
  "area": "string, coarse — or null",
  "until": 1755310000,
  "position": { "lat": 0, "lon": 0, "precision_m": 500 }
}
```

### Why a kind of its own rather than another `20910`

A `20910` is addressed to a Watchtower and a watch subscribes to all of them. Peer presence
is addressed to several operators and no watch. Overloading the signal kind would put peer
traffic in front of a watch that cannot decrypt it and has no business seeing that it
exists — so the separation is about who *receives* it, not about tidiness.

### Rules

- **Nobody holds this.** There is no server-side list. Each device keeps what it can decrypt
  and computes its own view, which expires on its own. It MUST NOT be persisted [C27]
- **One event per peer, each signed by a throwaway key.** A single event `p`-tagged to
  everybody is a **social graph published to a public relay** — anyone watching sees that
  this key sends presence to those keys, every minute, forever, which is exactly the
  Doxxer's material. Signing separate events with the real key is no better: a relay
  correlates them by author and rebuilds the same graph.

  So each peer gets an event signed by a fresh key that is discarded immediately, and the
  real sender rides inside the ciphertext. Somebody reading a relay sees one-off keys publishing
  to recipients and cannot tell who sent any of them. That is the whole of the claim (corrected
  2026-10-07): the relay carrying them sees which connection published each, and every wrap in
  one heartbeat carries the same `created_at`, so the wraps of a beat can be grouped by anyone
  reading — which says how many peers an unnamed sender has, never who
- **The inner content is a complete signed event**, not a payload naming its author. A
  payload that merely *says* who it is from can say anything; an inner signature is checked
  with the same function used everywhere else. The wrapper hides who is talking, the
  signature proves it. This is NIP-59's shape, built from primitives already here
- A client MUST refuse presence from a pubkey that is not on its own peer list. Without
  that, anybody who learns a pubkey can put themselves on somebody's screen — and a stranger
  in the list of who is out makes a real peer easy to miss
- **Republished on a heartbeat**, at the same interval as `10910`. A peer whose app was closed
  has missed what was sent meanwhile, and a heartbeat means they see the truth within one
  interval of opening. A relay running strfry keeps an ephemeral event five minutes by its stamp
  and hands it over before end-of-stored-events: such a **kept copy** is dated by its stamp, never
  as heard now and never as contact (*Dating, as a reader*, below)
- **Absence is never evidence of safety.** A peer who stops publishing reads as **unknown**,
  never as *home* and never as *in trouble*. Same rule as a stale `10910` reading Dark, and
  the same reason: silence is a gap in knowledge, not a fact [invariant 3]
- Standing down MUST publish `status: stood-down` rather than simply stopping. Stopping is
  what a flat battery looks like
- `position` is present only where the operator chose to share it, at the precision they
  chose. **Live only, never a track** — a peer keeps the latest and nothing before it
- **A peer's last place is kept until the time they gave, and no longer** (2026-12-22, the owner's
  ruling C2). Once nothing has been heard for three heartbeats a client MAY keep where they were last
  heard, said with when, and MUST let it go at the `until` in their own latest heartbeat, read as what
  was left when they said it (*Dating, as a reader*). The end is their own word, never a judgement
  about them; somebody still heard is current whatever their time. In memory only, and a wipe or a
  burn ends it

### Dating, as a reader

(2026-12-22, S2 decision §1.3; `packages/core/src/dating.ts` `dateEvent`, the one function every
reader of a peer's age goes through.) A sender writes every time inside an event on the clock its
`created_at` is on (*One clock inside an event*), so a reader **reads each as an interval from
`created_at`, added to one moment on its own clock**, the anchor, and never reads a sender's time as
an instant on its own:

- **Heard live** (after end-of-stored-events): when it arrived, never later than `created_at` plus
  75 s, the relay's 60 s and 15 s for the trip, on every relay. A relay holding an event and handing it
  over late reads it old, never new
- **Kept** (before end-of-stored-events): its `created_at`, never later than it arrived, and never later
  than `created_at` plus this sender's last live arrival-after-stamp plus 15 s. Said as *about*, never
  as fresh, never as contact. With no live sample and a stamp ahead of its arrival, no clock time is said
- `created_at` is read in the reader's frame: less its own measured offset, where it has one
- **A fix is the anchor less `created_at − at`.** With no `at`, one that is not a number, or an
  interval over a day or below −120 s, its age is **unknown**, and it is never drawn as current
- `until` and `expected_until` are what was left, from the anchor; `checked_in_at` is how long before it
- **Nothing learned about a sender makes anything younger.** Their last live sample may only make a
  kept copy older: a learned offset carried a step in their clock into every reading after it
- Two of one sender's events are ordered by their anchors; within 75 s of each other, by `created_at`
  only where the two agree within 75 s — no step lies between them. A kept copy replaces one heard
  live only where it is newer by `created_at` and anchored later
- What stays unknowable is named in the decision memo with its bound: a fast sender's live event a
  relay delayed reads young by up to `min(delay, skew + 75)`; a sender slower than 75 s on a relay that
  takes it reads older by the excess

### What this deliberately is not

Not a feed. A peer view is **current state**: who is out, roughly where, until when. A
history of where anyone has been is the thing the rules forbid outright, and the difference
between the two is one careless `push` in a client.

## `10911` — Card

The only artifact in this system an operator publishes *about themselves*. Optional, absent
by default, and an operator who never publishes one is a complete operator.

```json
{
  "kind": 10911,
  "tags": [["d", "st-louis"]],
  "content": "{\"callsign\":\"Raven\",\"region\":\"st-louis\",\"doing\":\"Water and socks, Thursdays.\"}"
}
```

### Signed by a contact key, never the operational key

**This is normative and it is the reason a card is safe to publish at all.**

A card is signed by a second keypair whose only jobs are to sign the public events here and
to receive invites. It MUST NOT be the key that sends signals, receives peer presence, or is
known to a Watchtower.

The reason is `p`-tag routing. Presence events are `p`-tagged to their recipient in
plaintext — a relay needs that to route them, and it cannot be encrypted. That is harmless
while an operational pubkey is known only to people who scanned it in person. Publish the
same key on a card and it stops being harmless: anyone watching a public relay can count the
events addressed to it and learn when this operator is out, roughly how many peers they
have, and which nights they work. `20913` spends a throwaway key per message to prevent
exactly that, and a card signed by the operational key would hand all of it back.

### What a card may carry

`callsign`, `region`, `doing`. **A reader MUST refuse a card carrying any other field**,
rather than ignoring the extra — refusing is what makes the absence of a position field
enforceable against a client written to a looser idea of this type.

- `region` is a directory region slug: a metro, and there is nothing finer it can name. Or
  **`earth`** (2026-10-27): the card names no city, and no `d` tag is published with it
- **`["area", level, id, name]`** tags, beside the content, say where the holder says they are, at most
  one on each ladder: `nation` (ISO 3166-1, `us`), `province` (ISO 3166-2, `us-mo`) or `city` (the
  card's own `region`); and `terra`, `mare`, `zone` or `sector` (Starcom's ZSP 2.0 ids). A reader drops a
  tag it cannot read and keeps the card. None is Earth, and a card with none whose region is not `earth`
  names that region as its city ([`../product/profiles.md`](../product/profiles.md) §3a)
- Replaceable, so an operator has one card and not a history of cards
- **Withdrawal is discarding the contact key.** The card survives on whatever relays kept
  it. Nothing can unpublish it and no wording anywhere may imply otherwise

## `1910` — Invite

*"Here is my key. I would like to pair."* The fix for cold start: until this existed the
only way to pair was to stand next to somebody.

```json
{
  "kind": 1910,
  "tags": [["p", "<recipient>"]],
  "content": "<sealed: a complete 1910 event signed by the sender's operational key>"
}
```

Wrapped exactly like `20913`: a throwaway key signs the outer event, and the sealed content
is a complete event signed by the sender's real key. The inner signature is what **proves**
the key being offered belongs to the sender — a payload that merely states a pubkey can
state anybody's. Payload is `callsign` and an optional `note`.

**Regular, not ephemeral.** The one kind here a relay is meant to store, because a request
that expires in sixty seconds is not a request.

### An accept is an invite in the other direction

There is one message, not three. A sends to B's **contact key**, read off a card. If B
wants it, B sends back to A's **operational key**, which A's invite carried inside its
ciphertext. Pairing is complete when each holds the other's key.

**There MUST NOT be a decline message.** Ignoring sends nothing, so a sender learns nothing:
not that it was read, not that it was refused, not that the key is live. Somebody who owes a
refusal is somebody who accepts to avoid an awkward one — the same rule as unpairing, which
also tells nobody. It also means there is no pending state to expire or nag about.

**An accept SHOULD carry the invite it answers** (2026-10-28), whole, as `answers` in its
payload: A's own signed `1910`, which only the holder of the card it was sealed to could open.
A's phone, finding its own signature on a valid `1910` there, pairs on arrival — asking was A's
consent, and a second accept to finish a pairing A started was a step a newcomer did not know to
take. Nothing is kept on A's phone to match it against, so the rule above stands. A reader MUST
treat anything in `answers` that is not a valid signed `1910`, or is over 4,096 bytes, as absent,
and an accept from a build without the field is an ordinary invite, accepted as before.

## `20914` — Public presence

A name, and nothing else. It exists so the network has a pulse — so somebody opening the app
can see it is real and in use.

```json
{
  "kind": 20914,
  "tags": [["d", "st-louis"]],
  "content": ""
}
```

**Unencrypted, deliberately.** There is no point pretending otherwise: public means public,
and no amount of cryptography protects something published in the clear.

### There is nowhere to put a position, and that is the design

**The content is empty and MUST stay empty.** Not "do not include a position" — there is no
payload at all, at any precision, ever. A rule can be forgotten by a client author at 2am; a
missing field cannot.

This is the same choice made for accountability-log outcomes, for the same reason: a leak
that cannot be expressed does not need to be policed.

### Why the callsign is not in here

An earlier version of this spec put `{"callsign":"Raven","status":"out"}` in the content and
no tag on the event. Both parts were wrong, and the implementation deliberately differs:

- **The callsign lives on the card**, and a reader resolves this event against the card the
  same contact key signed. Repeating it here would create two places a callsign lives and no
  way for them to disagree honestly
- **The `d` tag is load-bearing.** Without it a client must pull every public presence event
  on a relay and filter locally, which does not scale and is wrong for the device floor
- **There is no `stood-down`.** The entry ages off the board by itself. Publishing *"I have
  finished"* would pair a public start time with a public end time, which is a schedule — and
  a phone whose battery died must be indistinguishable from one whose owner went home

- Published only while the operator has a card and asked to be listed
  [`../product/visibility.md`](../product/visibility.md), and only while signed on
- **A name, never a count.** A total invites gaming and tells a reader nothing
- Signed by the contact key, so being listed exposes no more than the card already did

## `20911` — Distress

```json
{
  "kind": 20911,
  "tags": [["p", "<watchtower-pubkey>"]],
  "content": "<nip44( { \"position\": {...}|null, \"area\": \"string|null\", \"text\": \"string|absent\", \"callsign\": \"string|absent\", \"team\": \"string|absent\" } )>"
}
```

- MUST be sendable from a locked screen
- MUST be a deliberate action. MUST NOT be generated by a timer, missed window, or
  inactivity [C24, invariant 3]
- Carries last known position where the operator shares position; otherwise `area` carries
  the last declared area, so a responder always has somewhere to start
- Carries the sender's `callsign` and `team` where they have them (2026-11-02), each capped as on
  `on-station`, so a board that has not heard them sign on still names who it is from. A watch
  MUST NOT require either: a `Distress` with neither is a `Distress`
- Client MUST retry until acknowledged, with backoff, indefinitely. **Only the operator may
  end it** — a client that gives up after N attempts has failed silently, which invariant 2
  forbids. Every attempt is reported to the operator, including ones that never left the
  device
- **Acknowledged** means a `20912` from a `human` responder that answers this `Distress`: every id
  its `e` tags name is this `Distress`'s — one it sent, or a ladder id a `node` report named beside
  one of them, which is the watch saying that attempt joined that ladder — or one of the ids is a
  ladder the watch has reported this `Distress` part of. One that also names an id this `Distress`
  never sent and was never told it joined is a person's answer to an *earlier* `Distress`, repeated
  by the watch ([`escalation.spec.md`](escalation.spec.md), *An acknowledged Distress, sent again*):
  the client MUST show it as that, with who answered, and MUST keep sending. A person's answer never
  adds to what this `Distress` joined; only a ladder's report does
- **And it is attributable** ([`escalation.spec.md`](escalation.spec.md), *Who may close a
  Distress*): signed by the executor's own key, where the watch names one, or carrying a valid
  answer signature by one of the holders the client was handed. Only a report from the executor's key
  says what an attempt joined where the watch names it, and none does on a squad's watch. A `human`
  answer that is neither MUST be shown as said — who it claims, their words, and that the client
  cannot confirm them — and MUST NOT end the `Distress`. A watch that names neither its executor nor
  any holder but itself keeps the earlier rule, a `human` answer the watch key signed, and the client
  MUST say the watch does not yet name its escalation key

## `20912` — Response

```json
{
  "kind": 20912,
  "pubkey": "<watchtower-pubkey, or the executor's own key>",
  "tags": [["p", "<operator-pubkey>"], ["e", "<signal-event-id>"]],
  "content": "<nip44( payload ), sealed by whichever key signed it>"
}
```

```json
{
  "type": "ack | answer | escalation-status | log-review | contact | declined | passed-on | notice",
  "responder": { "kind": "human | agent | node", "callsign": "...", "pubkey": "hex | absent" },
  "text": "string|null",
  "provenance": { "record_id": "...", "verified": "2026-08-14", "method": "in_person" },
  "ladder": "paging | contact | exhausted | acknowledged | absent",
  "sig": "hex, 128 characters | absent — responder's own answer signature",
  "copy_of": "hex event id | absent — this is the watch key's copy of the executor's response",
  "said_at": "unix seconds | absent — on a notice told again, the stamp it was first sent with"
}
```

- A `20912` is signed by the watch key, or — on a box whose watch names one — by the escalation
  executor's own key, and sealed by the same key. A client asks for both authors and opens each with
  its own author's key. Anything signed by another key is not an answer from this watch
- `copy_of`: the executor sends every response twice, once signed by its own key and once by the
  watch key, the second naming the first (not yet built in the executor). A client that knows the
  executor key passes over a copy of a response it has already heard from the executor's key, and
  reads one it has not as the watch key's: shown, never closure

- `responder.kind` MUST be present and accurate on every response [C25, invariant 5]. The
  escalation ladder speaks as `node`: it is neither a person nor an agent, and a client MUST
  NOT present it as either
- The escalation executor MUST set `ladder` on every response it sends. **A client MUST show
  `exhausted` to the operator when it arrives** — not only after its own timeout. A working
  watch that knows nobody is coming, and a screen that withholds it, is invariant 2 failing
  quietly. Responses are ephemeral and not stored, so this includes one that arrives while
  the client is between resends: a client MUST keep listening for the whole Distress, not only
  inside each attempt's window
- **And every other report the ladder sends, as it arrives.** No answer may end a client's
  listening for the others: the first answer to an attempt is usually an agent's, and the
  ladder's "nobody has been woken" follows it by a round trip. A person's answer heard between
  attempts is shown at once, not when the backoff ends
- A `log-review` response carries `review: { root, entries[{entry, proof}], more }`. The
  node MUST cap `entries` and set `more` rather than exceeding a relay's message size —
  a response too large to publish is silence, and silence is never an answer
- **A client MUST check `review.root` against a root it saw published itself.** Verifying
  the proofs against the root supplied beside them always succeeds, because the watch
  produced both. A client that renders that as verified has told the operator they checked
  something when they did not
- `provenance` MUST be present on any directory-derived answer [C32, H5]. An answer
  without provenance MUST render as unverified. A watch held on phones attaches it when the
  holder puts a directory record into the answer, verbatim from that record, and never to words
  the holder wrote themselves
- **Two responses answer nothing the operator is waiting on**, and both arrive silently:
  `contact` (*"you are past the time you gave"*, `watch-state.spec.md`, *Overdue*) and, added
  2026-11-02, `passed-on` — an `Assist` the watch passes on to the others out, sent to each entry
  on the board but the one who asked and anybody in `Distress`, or to those of them the holder chose
  (some teams, or the nearest few who share where they are), each sealed to that operator alone.
  It is an offer in the holder's words: who asked, roughly where and how soon,
  never the asker's own text. A client MUST hold it as one current fact, newest first, and MUST
  NOT present it as a task; taking it up is the operator's own `query` back to the watch, which a
  client may offer as one tap that says they can go and to what. A watch
  MUST NOT pass on a `Distress`: raising people for one is the ladder's [invariant 2]
- **`notice`** (2026-11-02) is what the watch tells everybody out, or the teams it chose: one per
  operator, each sealed to them alone, in the holder's words about places and conditions. What is
  happening, never what to do about it, and never about a person [invariants 1, 6, 8]. A client
  MUST hold it as one current fact, newest first, show it on every screen while held, and MUST NOT
  sound, vibrate or badge for it, or ask anything back. It answers nothing, like the two above, and
  names the sign-on like them. **It stands until cleared or replaced**: a watch tells it again once
  to each operator on the first signal it hears from them afterwards, and one with `text` null is
  the watch clearing it. **Told again, it is a new notice, signed when it is sent** and stamped as
  every ephemeral event is (*A client's clock, measured*, below), carrying `said_at`, the stamp it was
  first sent with (2026-12-22: told again on that stamp, it was refused by every relay running
  strfry once a minute had passed). A client dates a notice by its `said_at`, never later than its
  own stamp, or by its stamp where it carries none, and MUST drop one dated older than what it
  holds, or dated as one it already put down: so one told again is never shown twice
- **Each of those names the operator's sign-on**, never their latest signal, and **no reader may
  take one for an answer, whatever it names** (2026-11-02). Both named the latest signal,
  and a watch's board read its own `passed-on` back as the answer to it: when that signal was
  somebody's `Distress`, the board marked it answered and stopped sounding, and their phone said a
  person might have them. A phone waiting on an answer or sending a `Distress` MUST pass over both;
  a board MUST count a response as dealing with a signal only when it is an `answer`, a
  `declined`, or an `ack` from a person
- `sig`, on a squad member's answer from the board, is their own signature on it, made with their
  own key, `responder.pubkey` (*The answer signature*, below). It is what ends a `Distress` on a
  squad's watch, because everybody who ever held the watch key can sign as the watch
- Every signal MUST receive at least an `ack`. Silence is never a response — with one exception
  (2026-10-07): a signal stamped further from the watch's clock than the node's age window is
  neither acted on nor answered, because an answer to it would be an answer to anything a relay
  or a stranger replays. **Each node-side age window MUST be at least the client's staleness
  threshold** (`stale_after_seconds`, 300 by default): the daemon's `max_event_age_seconds`, and
  the executor's, which is the larger of its paging window and that threshold. A node refuses a
  narrower window at startup. That is what keeps the phone from guessing: one whose clock is far
  enough off to be ignored, and that has not measured it, already reads the watch as Dark — stale, or
  a clock it cannot trust — before it sends; one that has measured it stamps what it sends on the
  measurement (*A client's clock, measured*, below), and is not ignored for its clock. A narrower
  window broke exactly this: at 120 seconds, a phone 200 seconds fast read the watch as up while
  every Distress it sent was ignored

### A client's clock, measured

(2026-12-22.) Relays running strfry's defaults refuse an ephemeral event stamped more than 60 s behind
their clock, so a client a minute slow had every signal refused. Every ephemeral event a client signs —
a `20910` of any type, a `20911`, a `20912` from a holder's board, peer and public presence — and a
holder's watch state is stamped on the client's clock **as measured**:

- Measured from the `Date` of an HTTPS answer from the site that served the client (`/version.json`;
  the Android app, whose pages are its own, asks `https://navcom.app/version.json`), against the middle
  of the round trip. A trip over 5 s is not used, and a read unanswered after 5 s is given up. The
  stamp moves by the measurement's bound nearest zero, never further, and not at all under 30 s
- Dropped once the client's wall and monotonic clocks drift more than 2 s apart (the clock was set, or
  the client slept), and read again before the next stamp, no more often than every 30 s while none
  holds. With none, the client stamps on its own clock
- Every time inside the payload goes on the same clock as the stamp (*One clock inside an event*,
  below)
- A `Distress` attempt no relay took because one refused it for its time goes again at once on a
  different stamp only to the relays that refused it for its time, never twice in a row and at most
  twice in a `Distress`; every other attempt waits the usual backoff. The client says its clock is
  wrong only where the measurement says so or, with none, more than one relay does

### One clock inside an event

(2026-12-22, S2 S-6.) Every absolute time a client seals in a payload is written on the clock the
event's `created_at` is stamped on, from one read of that clock for the whole event: `position.at`,
`checked_in_at`, `expected_until`, presence `until`, a spot's `seen_at`, `log-review`'s `since`, and a
holder's watch state's `since`. Stamped on the measured clock with these left on the client's own, every
reader that subtracts one from the other was off by the whole correction: a check-in from a client
measured ten minutes slow counted from ten minutes before it was pressed, and its fix read ten minutes
old.

- A moment before the event — a fix taken, a check-in pressed — is `created_at` less how long ago it was,
  as the client measured that: the longest of its wall clock elapsed, its monotonic clock elapsed where
  the page that noted it still runs, and, where both ends were measured, wall time corrected by each
  end's measurement. Never after `created_at`
- A fix's age starts at what the browser says it was when handed over, never more than the
  `maximumAge` it was asked with: a fix's `timestamp` may be on the satellites' clock, and past that
  the difference is two clocks disagreeing, not the fix's age
- A time after the event — `expected_until`, `until` — moves by the stamp's own offset
- So a reader reads each as an interval from `created_at`, never as an instant on its own clock. A
  `Distress`'s fix is sealed on each attempt's own clock

### The answer signature

A squad member's own signature on an answer, so an operator's phone can tell an answer from one of
the holders it was handed apart from one sent by anybody else who ever held the watch key. It rides inside the sealed
payload, so a relay learns nothing new: not who answered, nor that anyone signed.

`sig` is the BIP-340 signature of a nostr event that is **never published**, built by both sides from
what they already have. Its id is computed as NIP-01 computes any event's, and any nostr library
checks it:

```
kind        20915
pubkey      responder.pubkey — the member's own key, lower-case hex
created_at  0
tags        []
content     JSON.stringify([
              "navcom-answer-v1",
              <watch pubkey, lower-case hex>,
              <operator pubkey, lower-case hex>,
              [<every id in the 20912's e tags, each once, in ascending string order>],
              type, responder.kind, responder.callsign, text, ladder
            ])
```

The last five are the payload's own values, each `null` where absent; the array is serialised as
`JSON.stringify` writes it, with no whitespace. Normative, because a second implementation that
orders or spells any of it differently produces signatures that check only against itself.

So the signature is bound to the operator it answers, the watch it was given through, the attempts it
answers, and every word the operator is shown. Moved to another operator, another attempt or other
words, it fails. `"navcom-answer-v1"` and the kind of its own pin the construction, so the same key
signing anything else never produces one. A client MUST end a `Distress` on it only when it checks
and `responder.pubkey` is one of the holders it was handed, and never the watch key itself.

**It is a signature, so it can be shown to others.** A relay learns nothing from it, but anybody who
can open the `20912` can rebuild the event above and present it as one the member's key signed: the
operator's phone, whoever takes that phone, and everybody who holds or ever held the watch key. It
names the operator's key, the watch's, the `Distress` ids, the member's name as they chose it and
their words — never a position, and nothing the `20912` did not already carry. Before it, the same
readers could repeat those words but not prove who said them. That is what lets a person stand behind
an answer, and it is also everything it proves.

## Acknowledgement windows

*Configurable; defaults given.*

| Signal | Target |
|---|---|
| `on-station`, `routine`, `stood-down` | ack within 60s |
| `query` | answer within 120s; ack within 30s if answer will take longer |
| `assist` | ack within 60s, resolution within 300s |
| `log-review` | answer within 120s. Not urgent — nobody is in the street waiting on it |
| `distress-ack` | 10s. One tap, and somebody is waiting on it as they are waiting on nothing else |
| `wake-others` | 10s. One tap, by somebody woken for it |
| `position` | none. It asks nothing |
| `distress` | see [`escalation.spec.md`](./escalation.spec.md) |

A missed window is not an error condition. It is displayed to the operator as an
unanswered signal, and it degrades the visible watch state.

**A watch held on phones answers nothing on its own**, so a `query` or `assist` sent to one is
answered by a person, after they have read it and perhaps looked a place up. A client MUST NOT
stop listening at the window there: it returns once a relay has the signal and goes on listening
for the answer, on every screen, for 15 minutes (decided 2026-11-02, after an answer a minute late
reached a phone that had already said *No response from Watchtower*). When that ends unanswered it
says so and that the answer may have come while it had no signal, because responses are not kept.

## What is NOT here

Among the signal kinds `20910`, `20911` and `20912`: no free-text chat kind. No threading, no
replies to responses, no message history [C2, principle 2]. A signal is a transaction and it
closes.

**Scoped 2026-10-09, when the owner decided that crews have chat.** The paragraph above binds
the signal kinds only. Crew traffic is not signals and MUST NOT use `20910` to `20912`. A crews
spec MAY permit one Agreed line per crew, a flat, pull-only log of lines with no replies and no
threads, and the bounded governance statements [`../design/units.md`](../design/units.md)
defines (each length-capped, with no replies or threads). No other free text. That design is
[`../design/groups.md`](../design/groups.md) §7 and §9, and units.md. It is not built, and no
crew kind ships before that spec is written.
