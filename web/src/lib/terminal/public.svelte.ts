/**
 * The public board for one region: who has a card there, and who is out tonight.
 *
 * This is the fix for cold start. Everything else in this app assumes you already know
 * somebody — you scanned their code, or a watch vouched for them — and the operator this
 * project is actually built around is the one who knows nobody.
 *
 * ## What this is not
 *
 * It is a **bulletin board people pin themselves to**, not a directory of operators the app
 * assembles. Nothing here is derived, suggested, ranked, or inferred from who knows whom:
 *
 * - Every entry exists because that operator published it about themselves
 * - No ordering by activity, proximity, recency of patrol, or anything else that would
 *   reward being visible. Alphabetical, which rewards nothing
 * - **No count.** The board names who is out, or it says nothing. A number invites gaming
 *   and tells a reader nothing they can act on
 * - Nobody appears here by being paired with somebody, and pairing never publishes anything
 */

import type { Event } from 'nostr-tools/core';
import {
  buildCard,
  buildPublicPresence,
  KIND_CARD,
  KIND_PUBLIC_PRESENCE,
  readCard,
  readPublicPresence,
  type CardLink,
  type PublishedCard
} from '@navcom/core';
import { EARTH, buildCardDeletion, readAreas, type CardArea } from '@navcom/core';
import { contactKey, ensureContactKey, listed, myCard, saveCard, setCardSent, unpublishCard, type MyCard } from './card';
import { loadIdentity } from './identity';
import { relays } from './relays';
import { address } from './funding';
import { pool } from './pool';
import { sendRoutine } from './refusing.svelte';
import { subscribeLive } from './subscribe';
import { isHidden } from '../hidden';
import { internalActive } from './internal/active';
import { measuredClock } from './measured-clock';

/**
 * How often *"out tonight"* is republished.
 *
 * Longer than the peer heartbeat, because nothing depends on it. A peer's phone uses
 * presence to tell somebody they are past their time; this only makes a name appear on a
 * public board, and a slower beat means less traffic from an operator's phone all night.
 */
export const LISTED_BEAT_SECONDS = 300;

/** After this long with nothing heard, a name comes off the board. Not marked stale — off. */
const OUT_FOR_SECONDS = LISTED_BEAT_SECONDS * 3;

export interface BoardEntry {
  contact: string;
  callsign: string;
  doing?: string;
  /** A string to copy. Never an amount, and never a total. */
  lightning?: string;
  /**
   * What they say they do. **Self-asserted, and shown as their words rather than a badge.**
   *
   * Nobody checks a card, so these are claims -- the same standing as a directory record
   * that says nobody has been. They must never be rendered as a qualification, and there is
   * deliberately no way to filter or sort the board by them: a board that can be filtered by
   * claimed capability rewards claiming more of them.
   */
  does: string[];
  /**
   * Where else they say they can be found.
   *
   * Carried here so the board can show that a card *has* somewhere to go, without the board
   * itself becoming a page of embeds -- see `who/[contact]` for the surface that renders them
   * properly.
   */
  links: CardLink[];
  /** Whether this operator is publishing *"out tonight"* right now. */
  out: boolean;
}

/**
 * The most cards one region's board will hold.
 *
 * Far more operators than any real metro has published, and small enough that a phone can
 * still draw the screen. See the intake below for why a public board needs a bound at all.
 */
const MAX_CARDS = 200;

let cards = $state<Record<string, PublishedCard>>({});
let outNow = $state<Record<string, number>>({});
let loading = $state(false);
/** No relay answered the last question this board asked. */
let unanswered = $state(false);
/** Whether more cards are being published to this region than the board will show. */
let partial = $state(false);
let closer: { close(): void } | null = null;
let beat: ReturnType<typeof setTimeout> | null = null;

export const board = {
  /**
   * Everybody with a card in this region, alphabetically.
   *
   * Alphabetical rather than by anything meaningful, deliberately. Sorting the out-tonight
   * operators to the top would make being listed the way to be seen, which is the first
   * step toward a network where visibility is a currency.
   */
  /**
   * Whether this board is showing everything it was offered.
   *
   * Said on the screen rather than kept quiet: a list that silently stops at two hundred
   * looks like a complete list of two hundred people, and somebody looking for one
   * particular operator would conclude they are not there.
   */
  get partial(): boolean {
    return partial;
  },

  /** No relay answered: an empty board here means nothing [audit: relay paths, F20]. */
  get unanswered(): boolean {
    return unanswered;
  },

  get entries(): BoardEntry[] {
    const live = Math.floor(Date.now() / 1000) - OUT_FOR_SECONDS;
    return Object.values(cards)
      .map((c) => ({
        contact: c.contact,
        callsign: c.card.callsign,
        doing: c.card.doing,
        lightning: c.card.lightning,
        does: c.does,
        links: c.links,
        out: (outNow[c.contact] ?? 0) >= live
      }))
      .sort((a, b) => a.callsign.localeCompare(b.callsign));
  },

  get loading(): boolean {
    return loading;
  },

  /** Watches one region. Safe to call repeatedly; switching regions replaces the last. */
  watch(region: string): void {
    const urls = relays();
    if (urls.length === 0) return;

    closer?.close();
    cards = {};
    outNow = {};
    loading = true;
    unanswered = false;

    closer = subscribeLive(
      urls,
      // One filter, not two: both kinds are tagged with the region, so a single
      // subscription fetches the board and who is on it in one round trip.
      { kinds: [KIND_CARD, KIND_PUBLIC_PRESENCE], '#d': [region] },
      {
        onevent: (event: Event) => {
          if (event.kind === KIND_CARD) {
            const read = readCard(event);
            if (!read) return;
            // Refused at the door rather than filtered on the way out, so a card navcom.app will
            // not show cannot take a place under the bound either. See `hidden.ts`.
            if (isHidden(read.contact)) return;
            // Replaceable, but relays deliver what they have. An older card must not
            // overwrite a newer one and show somebody a name they have since changed.
            const existing = cards[read.contact];
            if (existing && existing.at >= read.at) return;

            /*
             * Bounded, like the pairing inbox, and for a sharper reason.
             *
             * The region tag is **public** — that is the whole point of a board — so anybody
             * may publish a card into somebody else's area, and each arrival copied the
             * whole map. It is the same quadratic intake the invite list had, on the screen
             * with the wider door.
             *
             * A partial board is a usable board; an unbounded one is neither. Existing
             * entries still update, so a flood cannot freeze what is already shown.
             */
            if (!existing && Object.keys(cards).length >= MAX_CARDS) {
              partial = true;
              return;
            }
            cards = { ...cards, [read.contact]: read };
            return;
          }
          const who = readPublicPresence(event, region);
          if (!who) return;
          if ((outNow[who] ?? 0) >= event.created_at) return;
          // Same door, same bound. Somebody already listed can still update.
          if (!(who in outNow) && Object.keys(outNow).length >= MAX_CARDS) return;
          outNow = { ...outNow, [who]: event.created_at };
        },
        oneose: (answered) => {
          loading = false;
          unanswered = answered === 0;
        }
      }
    );
  },

  stop(): void {
    closer?.close();
    closer = null;
    loading = false;
  }
};

/**
 * One operator's card, fetched by the key that signed it.
 *
 * Separate from `board` and deliberately so. The board asks a relay for a *region* and gets
 * whoever published there; this asks for an *author* and gets one card. A profile reached from
 * a shared link has no region to ask about — the link carries a key and nothing else.
 *
 * Nothing here is derived, inferred or aggregated. It is one card, rendered.
 */
let one = $state<PublishedCard | null>(null);
/** Where that card says its holder is: read beside it, so a page showing only the region pays nothing for it [core: area.ts]. */
let oneAreas = $state<CardArea[]>([]);
let oneOut = $state(false);
let oneLoading = $state(false);
/** No relay answered the question about this address [audit: relay paths, F20]. */
let oneUnanswered = $state(false);
let oneCloser: { close(): void } | null = null;

export const profile = {
  get card(): PublishedCard | null {
    return one;
  },
  /** Where its holder says they are, at the level they chose; none is Earth. Their claim, never checked. */
  get areas(): CardArea[] {
    return oneAreas;
  },
  /** Whether they are publishing *"out tonight"* right now. */
  get out(): boolean {
    return oneOut;
  },
  get loading(): boolean {
    return oneLoading;
  },
  get unanswered(): boolean {
    return oneUnanswered;
  },

  /** Watches one contact key. Safe to call repeatedly. */
  watch(contact: string): void {
    const urls = relays();
    if (urls.length === 0 || !/^[0-9a-f]{64}$/.test(contact)) return;

    oneCloser?.close();
    one = null;
    oneAreas = [];
    oneOut = false;
    oneLoading = true;
    oneUnanswered = false;

    oneCloser = subscribeLive(
      urls,
      // By author, not by region -- a card that is address-only carries no region tag and
      // would be unreachable any other way. That is the whole point of that tier.
      { kinds: [KIND_CARD, KIND_PUBLIC_PRESENCE], authors: [contact] },
      {
        onevent: (event: Event) => {
          if (event.kind === KIND_CARD) {
            const read = readCard(event);
            if (!read) return;
            // The profile screen never asks for a hidden key; this holds for any other caller.
            if (isHidden(read.contact)) return;
            // A relay may serve an older replaceable event after a newer one.
            if (one && one.at >= read.at) return;
            one = read;
            oneAreas = readAreas(event.tags, read.card.region);
            return;
          }
          // Presence is `d`-tagged with the region, which we only know once the card lands.
          const region = one?.card.region;
          if (!region) return;
          if (readPublicPresence(event, region) === contact) {
            oneOut = event.created_at >= Math.floor(Date.now() / 1000) - OUT_FOR_SECONDS;
          }
        },
        oneose: (answered) => {
          oneLoading = false;
          oneUnanswered = answered === 0;
        }
      }
    );
  },

  stop(): void {
    oneCloser?.close();
    oneCloser = null;
    oneLoading = false;
  }
};

/**
 * Publishes or replaces your card, and says how many relays took it.
 *
 * Generates the contact key on first use — which is the moment an operator stops being
 * invisible, and the only moment it happens.
 */
export async function publishCard(card: MyCard): Promise<{ took: number; of: number }> {
  const identity = loadIdentity();
  const urls = relays();
  if (!identity?.callsign || urls.length === 0) return { took: 0, of: 0 };

  const secret = ensureContactKey();
  const event = buildCard(
    secret,
    // One callsign, from the identity, rather than a second public name that could drift
    // from the one peers already know.
    {
      callsign: identity.callsign,
      region: card.region,
      doing: card.doing,
      // Only if the operator set one. Being supportable and being findable are separate
      // choices, and publishing a card must not quietly enable the other.
      ...(address() ? { lightning: address()! } : {})
    },
    Math.floor(Date.now() / 1000),
    // Beside the content rather than inside it -- see `events/links.ts` for why that is the
    // difference between an addition and every older client dropping this operator.
    { visibility: card.visibility, does: card.does, links: card.links, areas: card.areas ?? [] }
  );
  // Saved first, so a draft survives no signal; then sent, and the outcome kept beside it.
  saveCard(card);
  const results = await Promise.allSettled(pool().publish(urls, event));
  const took = results.filter((r) => r.status === 'fulfilled').length;
  setCardSent(took === 0 ? 'none' : took < urls.length ? 'some' : 'all');
  return { took, of: urls.length };
}

/**
 * *Withdraw card*: asks relays to drop it, and keeps the key [groups.md §3, *The two honest fixes*].
 *
 * The card leaves this phone whether or not a relay takes the request, because the operator asked
 * for it gone; how many took it is returned for the screen to say. Relays may not honour a deletion,
 * and nothing reaches a copy already taken.
 */
export async function withdrawPublished(): Promise<{ took: number; of: number }> {
  const secret = contactKey();
  const urls = relays();
  stopListed();
  unpublishCard();
  if (!secret || urls.length === 0) return { took: 0, of: urls.length };
  const results = await Promise.allSettled(pool().publish(urls, buildCardDeletion(secret, Math.floor(Date.now() / 1000))));
  return { took: results.filter((r) => r.status === 'fulfilled').length, of: urls.length };
}

/**
 * Publishes *"out tonight"*, if the operator asked to be listed and has a card.
 *
 * Called on its own clock while out [`beatListed`]. Silently does nothing otherwise, which is the
 * correct behaviour for a switch that is off — there is nothing to report about not
 * publishing something.
 */
export async function announceListed(): Promise<void> {
  // On an internal team nothing about this person is posted publicly: not even built, let alone sent
  // (the send guard would refuse it anyway) [`internal/guard.ts`].
  if (!listed() || internalActive()) return;
  const secret = contactKey();
  const card = myCard();
  const urls = relays();
  // Said on a city's board: a card that names none is on no board, so there is nowhere to say it.
  if (!secret || !card || card.region === EARTH || urls.length === 0) return;

  // On the measured clock: a `20914` is ephemeral, and strfry refuses one a minute behind its own.
  const event = buildPublicPresence(secret, card.region, measuredClock.now());
  // Routine: a relay refusing this phone for volume is left alone until it cools down [refusing].
  await sendRoutine(urls, event);
}

/**
 * Republishes on a beat while out.
 *
 * There is no matching "no longer out" message and there does not need to be: the entry
 * ages off the board by itself within `OUT_FOR_SECONDS`. Standing down therefore removes
 * you by omission, and a phone that dies removes you the same way — which is the right
 * behaviour, since a public board saying somebody is out has no business outliving the
 * evidence for it.
 */
export function beatListed(): void {
  stopListed();
  /*
   * On its own clock [relay-lists.md §9, *Fixed alongside*]. It went out in the same second as the
   * peer wraps at sign-on, and its five-minute beat landed on every fifth peer beat all night, so
   * anyone reading the relays could tie a card to an operational key by timestamp. The first goes a
   * random two to ten minutes after sign-on, and each after it five minutes on, give or take one: a
   * listed operator appears on the board a few minutes later than before, and nothing lines up.
   */
  const next = (from: number, spread: number) => {
    beat = setTimeout(() => {
      void announceListed();
      next(LISTED_BEAT_SECONDS - 60, 120);
    }, (from + Math.random() * spread) * 1000);
  };
  next(120, 480);
}

export function stopListed(): void {
  if (beat) clearTimeout(beat);
  beat = null;
}
