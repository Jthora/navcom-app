/**
 * Event kinds.
 *
 * Chosen so that live traffic is unstored and current watch state is retrievable by a
 * client that has just connected.
 *
 * Normative source: docs/spec/signals.spec.md
 */

/** Replaceable. Watch state — a cold client MUST be able to read this before signing on. */
export const KIND_WATCH_STATE = 10910;

/** Ephemeral. Peer-to-peer presence, wrapped so no relay can see who talks to whom. */
export const KIND_PEER_PRESENCE = 20913;

/**
 * Replaceable. An operator's public card — the one artifact they choose to be findable by.
 *
 * Signed by a **contact key**, never the operational one. See `events/public.ts` for why
 * that separation is load-bearing rather than tidy.
 */
export const KIND_CARD = 10911;

/**
 * Replaceable. An operator's ML-KEM-768 public key.
 *
 * Published rather than exchanged in person because it is 1184 bytes and a pairing code is
 * 32 — see `events/key-bundle.ts` for why that difference decides it.
 */
export const KIND_KEY_BUNDLE = 10912;

/**
 * Addressable. A correction to a directory record — *"St Pat's shut intake at 20:30"*.
 *
 * Keyed on the record, so an operator's latest word about a place replaces their earlier
 * word rather than accumulating. Signed by the contact key, so contributing publicly costs
 * no operational exposure.
 */
export const KIND_CORRECTION = 30911;

/**
 * Addressable. A place the published directory does not have — *"there is a shelter here."*
 *
 * Separate from `KIND_CORRECTION` because the failure modes differ: a wrong field sends
 * somebody to the wrong hours, a wrong place sends them to an address that is not there. It
 * carries its own validation, and only a method that means somebody went or phoned.
 *
 * Keyed on an id derived from the name and address, so two operators adding the same
 * building produce one row rather than two. Tagged `g` with the region, because a device in
 * an empty region has no record ids to subscribe by — which is the whole reason it exists.
 */
export const KIND_PLACE = 30915;

/**
 * Ephemeral. *"Raven is out tonight."* A name and a region, and nothing else ever.
 *
 * Also signed by the contact key, so it is verifiably the same Raven whose card is up
 * without exposing the key their peers address.
 */
export const KIND_PUBLIC_PRESENCE = 20914;

/**
 * Regular, and therefore **stored** — the one thing here a relay is meant to keep.
 *
 * An invite has to wait for somebody who is asleep. Everything else in this system is
 * ephemeral because a queryable history is the failure mode [C27]; an invite is the
 * exception because a request that expires in sixty seconds is not a request.
 */
export const KIND_INVITE = 1910;

/**
 * Regular, and therefore **stored** — *"on 3 Sept at 23:10 I saw the door locked."*
 *
 * Regular rather than replaceable or addressable because both let an author quietly overwrite
 * what they published, and an evidence record whose history can be rewritten is the thing the
 * accountability log exists to prevent. An observation is superseded by a later observation,
 * never edited.
 *
 * The deliberate opposite of `Distress`, which is ephemeral so that no queryable history
 * exists. An observation is *for* the record.
 *
 * Signed by the contact key. Normative source: `docs/product/raw-intel.md`.
 */
export const KIND_OBSERVATION = 1911;

/**
 * A work report — *"on 4 October I handed out supplies in St. Louis."* **Reserved, not emitted.**
 *
 * An operator's own account of their own work, signed by the **contact key**, published because they
 * chose to. Archangel Agency asked for a wire form for the op recap `propagation.md` §2 describes,
 * accepted every change NavCom asked for, and needs a number to build their reader against. This is
 * that number.
 *
 * **Nothing in this codebase builds one yet, and the published contract says so.** Reserving a kind
 * is not implementing an object: `scripts/well-known.mjs` derives each kind's emitted status from
 * whether a builder exists, precisely so a consumer is never told to expect events nothing sends.
 * The number is here so nobody else takes it and so their emitter has something citable.
 *
 * Regular (1000–9999) for the reason `1911` is: a record of work is superseded by a later record and
 * never silently rewritten. Correction travels as `supersedes`; withdrawal as a NIP-09 request, whose
 * reach `relay/conformance.ts` now measures rather than assumes.
 *
 * Design and the decisions behind it: [`the-artifact-that-leaves.md`](../../../../docs/design/the-artifact-that-leaves.md).
 */
export const KIND_REPORT = 1912;

/**
 * A credential — *"I vouch for the holder of this."*
 *
 * **Never published.** Handed over the way everything else here is, because indexing it
 * anywhere would build the social graph this design exists to avoid. Addressable so that a
 * revocation can name it.
 */
export const KIND_CREDENTIAL = 30912;

/** Taking one up, binding it to a persona. Also never published. */
export const KIND_CLAIM = 30913;

/**
 * Withdrawing a credential. **Published**, unlike the credential itself, because a reader
 * has to be able to find it — and it names only the credential, so it reveals nobody.
 */
export const KIND_REVOCATION = 30914;

/**
 * Addressable. *"My directory is now this hash."* — the pointer, never the payload.
 *
 * `30078` rather than a number of NavCom's own: NIP-78 is the existing convention for
 * application-specific replaceable data, so nothing has to be allocated or defended, and any
 * node can read one with an off-the-shelf library.
 *
 * Names no operator and says nothing that is not already public on the site, which is why it is the
 * only kind that may cross a small or allowlisted relay: a big public relay's crowd protects the
 * rest. That argument was questioned on 2026-10-06 and kept on 2026-10-07, with the refusal
 * *no-operator-traffic-on-a-private-relay* [docs/design/grid.md §2].
 */
export const KIND_ANNOUNCE = 30078;

/** Ephemeral. Signals: on-station, routine, query, assist, stood-down. */
export const KIND_SIGNAL = 20910;

/** Ephemeral. Distress — its own kind so it is prioritised independently of routine traffic. */
export const KIND_DISTRESS = 20911;

/** Ephemeral. Responses: acknowledgements and answers. */
export const KIND_RESPONSE = 20912;

/**
 * **Never published.** The kind of the event a squad member signs to answer a `Distress` for
 * themselves, and nothing else [`events/response.ts`, `signAnswer`].
 *
 * Only its signature travels, inside a `20912`'s sealed payload. It is an event at all so that any
 * nostr library checks it with the function it checks everything else with, and a kind of its own
 * so the signature can never be mistaken for, or reused as, one on anything that member publishes.
 * Ephemeral, so a client that published one by mistake would leave nothing stored.
 */
export const KIND_ANSWER_SIGNATURE = 20915;

/**
 * **Never published.** The kind of the event whose signature is a watch code's `s`: the watch key
 * vouching for everything a code names [`events/watch-code.ts`].
 *
 * Its own kind, so the signature can never be mistaken for, or reused as, one on anything the watch
 * publishes. Ephemeral, so one published by mistake leaves nothing stored.
 */
export const KIND_WATCH_CODE_SIGNATURE = 20916;

/**
 * Regular, and therefore **stored**: the outer layer of every crew event [docs/design/groups.md §7].
 *
 * Signed by a throwaway key, with exactly one routing tag and a NIP-40 expiration, so a relay sees a
 * padded length, a day's tag and an expiry, and no roster. Stored because a member who reads once a
 * week still has to find the state that moved the crew on.
 *
 * **Built by `units/envelope.ts` and published by nothing.** Nothing here sends one until the crews
 * screens ship, and they ship only after the crew envelope has had outside review.
 */
export const KIND_CREW_EVENT = 1913;

/**
 * **Never published.** The kind of every signed statement inside a crew or unit: a founding, an
 * admission, a removal, an endorsement, a result [`units/statements.ts`].
 *
 * It only ever travels sealed inside a `1913`. An event at all so any nostr library checks its
 * signature; a kind of its own so that signature can never be mistaken for, or reused as, one on
 * anything a member publishes. Ephemeral like `20915` and `20916`, so one published by mistake
 * leaves nothing stored. No unit statement uses the `Distress` kinds, `20910` to `20912`.
 */
export const KIND_CREW_STATEMENT = 20917;

/**
 * **Never published.** The kind of the events whose signatures make an internal mission's join link:
 * the watch key vouching for one link, and for the one-time token inside it [`events/join-link.ts`].
 * Its own kind, so neither signature can be mistaken for one on anything the watch publishes.
 * Ephemeral like `20916`, so one published by mistake leaves nothing stored.
 */
export const KIND_JOIN_SIGNATURE = 20918;

/**
 * **Never published.** A holder's signed hand-off of one member's last check-in, made for an internal
 * mission's single liaison and sealed to the liaison's key [`events/handoff.ts`]. It travels only by a
 * person's hand: copied or shown as a code, never sent to a relay.
 */
export const KIND_HANDOFF = 20919;

/**
 * Ephemeral kinds (20000–29999) are not expected to be stored by relays. That is
 * load-bearing rather than incidental: the board must never become a queryable history
 * [C27].
 */
export const isEphemeral = (kind: number): boolean => kind >= 20000 && kind <= 29999;

export const SIGNAL_TYPES = [
  'on-station',
  'routine',
  'query',
  'assist',
  'stood-down',
  /**
   * "Show me what you have written about me" [C33].
   *
   * A signal rather than a new kind, because it is an ordinary request to the watch with an
   * ordinary answer — and the kind table stays at four. Note there is no subject field to
   * ask with: the node answers about whoever signed the request, so asking for somebody
   * else's record is not a permission the payload can express.
   */
  'log-review',
  /**
   * "I have this" — an on-call human accepting a `Distress`, and the only thing that stops
   * the ladder.
   *
   * A signal rather than a new kind: it is a message to the watch like any other. It MUST
   * be an explicit act by a person. A delivery receipt, a read receipt or an app-open event
   * MUST NOT be routed into it — someone whose phone buzzed is not someone who woke up.
   */
  'distress-ack',
  /**
   * *"Page everyone about this one."* An on-call person, paged again about an operator they already
   * answered, asking the watch to wake the rest of the roster about that operator's later attempt.
   *
   * **It can only widen, and never closes anything.** The executor accepts it only from a roster
   * key, only about an attempt it answered from a hold, and answers it by ending the hold and opening
   * a ladder for that attempt, as it does when the person who acknowledged cannot be paged. Nothing
   * it does tells the operator a person has it: that comes only from somebody acknowledging the
   * ladder it opens [`escalation.spec.md`, *Wake the others*].
   */
  'wake-others',
  /**
   * *"I ran out of socks."*
   *
   * A **request, not a tally.** The Quartermaster's question is "what should I buy next",
   * and the obvious answer — everyone reports what they handed out — is the wrong shape
   * twice over: it is a feed and it is a count, and a per-operator total published to a
   * squad is a leaderboard whatever it is called.
   *
   * A need has none of that. It carries no number, it is sparse because you only say it
   * when it is true, and it travels because somebody chose to send it rather than because
   * the system collected it. There is also nothing to merge, so the "several people editing
   * offline" problem does not arise rather than being solved.
   *
   * The operator's patrol record stays purely local. Nothing about what anybody carried or
   * gave away is transmitted, now or ever.
   */
  'resupply',
  /**
   * *"I am here now."* Where an operator who chose to share their position is, sent to a watch
   * held on phones while they move, so the watch's board shows the fix their peers already get
   * on every heartbeat (added 2026-11-02, for a watch carrying a patrol in real time).
   *
   * **Not contact and not a request.** It moves the board's fix and nothing else: it never
   * refreshes `last_contact`, never answers a check-in, and nothing answers it. A phone sending
   * its position says the phone is on; whether the person is all right is never read from that
   * [invariant 3, `declined.md`].
   */
  'position',
  /**
   * A spot report for an internal mission's watch (2026-12, the operator's decision 31): a few words
   * from a closed list about a place, optional short text, and a position only when the member presses
   * for it, rounded to about 500 m. Sealed like a query. **Never about a person**: the list has no word
   * for one [invariant 1]. Nothing answers it. Its `t` tag says to a relay that one was sent, and when,
   * as a query's does.
   */
  'spot'
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

/** The signal type travels as an UNENCRYPTED `t` tag so a client can filter without decrypting. */
export const tagSignalType = (t: SignalType): [string, string] => ['t', t];
export const tagRecipient = (pubkey: string): [string, string] => ['p', pubkey];
export const tagInReplyTo = (eventId: string): [string, string] => ['e', eventId];

export function readTag(tags: string[][], name: string): string | undefined {
  return tags.find((t) => t[0] === name)?.[1];
}
