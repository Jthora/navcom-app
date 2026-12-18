<script lang="ts">
  /**
   * An internal mission, on a device holding the watch: start it, give each member their own link, let
   * them in, see each one's latest check-in and fix with its age, Raise, hand off to the liaison, and
   * close it [`$lib/terminal/internal`].
   *
   * Everything here is a holder's own tap. Nothing escalates on a timer [invariant 3], nothing is
   * assigned [invariant 8], and Raise prepares words a person sends; it sends nothing itself.
   */
  import { onMount } from 'svelte';
  import encodeQR from '@paulmillr/qr';
  import { joinCode, joinCodeSpoken, openHandOff, type HandOff } from '@navcom/core';
  import { Why } from '$lib/components/panel';
  import { board } from '$lib/terminal/board.svelte';
  import { loadIdentity } from '$lib/terminal/identity';
  import { night } from '$lib/terminal/watch-night.svelte';
  import { ago } from '$lib/terminal/heard-copy';
  import {
    addMember,
    closeMission,
    deletedAt,
    forgetMission,
    heldMissions,
    MissionError,
    openMission,
    purgeExpired,
    startMission,
    areaFromPaste,
    type HeldMission
  } from '$lib/terminal/internal/mission';
  import { letIn, letInWith, MARK_WORDS, removeMember, rosterOf, usedBy, type RosterEntry } from '$lib/terminal/internal/roster';
  import { fixState, lastKnownOf, type LastKnown } from '$lib/terminal/internal/last-known';
  import { raiseHandOff, raiseText } from '$lib/terminal/internal/raise';
  import { spotsHeard } from '$lib/terminal/internal/watch-side';
  import { handOverText, takeOver } from '$lib/terminal/internal/handover';

  let { relays, holders, holderName }: { relays: string[]; holders: string[]; holderName: string } = $props();

  let mission = $state<HeldMission | null>(null);
  let closed = $state<HeldMission[]>([]);
  let entries = $state<RosterEntry[]>([]);
  let records = $state<LastKnown[]>([]);
  let spots = $state<ReturnType<typeof spotsHeard>>([]);
  let nowS = $state(Math.floor(Date.now() / 1000));
  let error = $state<string | null>(null);

  function refresh() {
    nowS = Math.floor(Date.now() / 1000);
    purgeExpired(nowS);
    mission = openMission();
    closed = heldMissions().filter((m) => m.closedAt !== undefined);
    entries = mission ? rosterOf(mission.id) : [];
    records = mission ? lastKnownOf(mission.id) : [];
    spots = mission ? spotsHeard(nowS) : [];
  }

  onMount(() => {
    refresh();
    // The board writes what it hears; this reads it again on the board's own clock.
    const tick = setInterval(refresh, 15_000);
    return () => clearInterval(tick);
  });

  const dayOf = (s: number) => new Date(s * 1000).toLocaleDateString([], { day: 'numeric', month: 'long' });
  const timeOf = (s: number) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const isoDay = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

  /* Starting one. */
  let label = $state('');
  let endsOn = $state(isoDay(Math.floor(Date.now() / 1000) + 7 * 86400));
  let cadence = $state(60);
  let grace = $state(30);
  let keepDays = $state(7);
  let names = $state('');
  let liaisonName = $state('');
  let liaisonKey = $state('');
  let admitter = $state('');
  let areaRef = $state('');
  let mapRef = $state('');
  $effect(() => {
    if (!names && holderName) names = holderName;
  });

  function start() {
    error = null;
    try {
      startMission({
        label,
        ends: Math.floor(new Date(`${endsOn}T23:59:00`).getTime() / 1000),
        cadence,
        grace,
        keepDays,
        precision: 'coarse',
        holderNames: names.split(','),
        liaisonName,
        liaisonKey,
        admitter,
        ...areaFromPaste(areaRef),
        map: mapRef
      });
      label = '';
      refresh();
    } catch (e) {
      error = e instanceof Error ? e.message : 'That could not be started.';
    }
  }

  let fromHolder = $state('');
  /** Said beside the box it came from, which is below the team once one is open. */
  let importError = $state<string | null>(null);
  function importIt() {
    importError = null;
    try {
      takeOver(fromHolder);
      fromHolder = '';
      refresh();
    } catch (e) {
      importError = e instanceof MissionError ? e.message : 'That could not be added.';
    }
  }

  /* Adding a member. */
  let forWhom = $state('');
  let made = $state<{ url: string; until: number; qr: string } | null>(null);
  let copied = $state<string | null>(null);
  function makeLink() {
    if (!mission) return;
    error = null;
    try {
      const { url, until } = addMember(mission.id, forWhom, { relays, holders });
      made = { url, until, qr: encodeQR(url, 'svg', { ecc: 'medium', border: 4 }) };
      forWhom = '';
      refresh();
    } catch (e) {
      error = e instanceof Error ? e.message : 'No link was made.';
    }
  }
  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
    } catch {
      copied = null;
    }
  }

  /* The team. */
  const team = $derived(entries.filter((e) => e.mark === null || e.mark === 'waiting'));
  const marked = $derived(entries.filter((e) => e.mark !== null && e.mark !== 'waiting'));
  const recordOf = (pubkey: string) => records.find((r) => r.member === pubkey) ?? null;
  /** Due by, and past it once the grace is over. Words only: nothing is raised by it [invariant 3]. */
  function due(r: LastKnown | null, m: HeldMission) {
    if (!r || r.checkedInAt === null) return null;
    const by = r.checkedInAt + m.cadence * 60;
    return { by, past: nowS > by + m.grace * 60 };
  }

  function admit(e: RosterEntry) {
    if (!mission) return;
    letIn(mission.id, e.pubkey, holderName || 'a holder');
    night.note(`Let in ${e.callsign}`);
    refresh();
  }
  /** Not the person who read the numbers: their link is closed at once, and nothing of theirs is kept. */
  let closedFor = $state<string | null>(null);
  function notThem(e: RosterEntry) {
    if (!mission) return;
    removeMember(mission.id, e.pubkey);
    night.note(`Turned away a key at the door as ${e.callsign}`);
    closedFor = e.callsign;
    refresh();
  }
  let confirmRemove = $state<string | null>(null);
  function remove(e: RosterEntry) {
    if (!mission) return;
    removeMember(mission.id, e.pubkey);
    night.note(`Removed ${e.callsign} from the team`);
    confirmRemove = null;
    refresh();
  }
  let hqWord = $state('');
  function admitFromHq() {
    if (!mission) return;
    error = null;
    const who = letInWith(mission, hqWord);
    if (!who) error = 'That is not a letting-in from HQ for this mission, or this watch has not heard that person yet.';
    else hqWord = '';
    refresh();
  }

  let asking = $state<string | null>(null);
  async function ask(pubkey: string) {
    asking = pubkey;
    try {
      await board.askToCheckIn(pubkey);
    } finally {
      asking = null;
    }
  }

  /* Raise, for one member at a time. */
  let raised = $state<{ for: string; text: string; handOff: string | null; qr: string } | null>(null);
  function raise(e: RosterEntry) {
    const me = loadIdentity();
    if (!mission || !me) return;
    const r = recordOf(e.pubkey) ?? { member: e.pubkey, callsign: e.callsign, checkedInAt: null, fix: null, fixAt: null, stoppedSharingAt: null, heardAt: e.lastSignOn };
    const by = holderName || 'a holder';
    const now = Math.floor(Date.now() / 1000);
    const handOff = raiseHandOff(mission, r, me.secretKey, by, now);
    raised = { for: e.pubkey, text: raiseText(mission, r, by, now), handOff, qr: handOff ? encodeQR(handOff, 'svg', { ecc: 'low', border: 4 }) : '' };
    night.note(`Raised ${e.callsign}`);
  }

  /* Handing over to the other holder, and closing. */
  let exported = $state<string | null>(null);
  let confirmClose = $state(false);
  function close() {
    if (!mission) return;
    closeMission(mission.id);
    // The team's area and points go from this laptop's map with it; another team's never do.
    const areaId = mission.area;
    if (areaId) void import('$lib/terminal/internal/team-area').then((m) => m.forgetTeamArea(areaId)).catch(() => {});
    night.note('Closed the internal mission');
    confirmClose = false;
    made = null;
    raised = null;
    refresh();
  }

  /* For a liaison: opening a hand-off made for them. */
  let handOffText = $state('');
  let opened = $state<{ handOff: HandOff; holder: string } | null>(null);
  let openError = $state<string | null>(null);
  function openIt() {
    const me = loadIdentity();
    openError = null;
    opened = null;
    if (!me) return;
    try {
      opened = openHandOff(handOffText, me.secretKey);
    } catch (e) {
      openError = e instanceof Error ? e.message : 'That could not be opened.';
    }
  }
</script>

<section class="act" data-internal-mission>
  <h2>Private team</h2>
  {#if !mission}
    <p>Run this watch for a private team. Each member gets their own link, and nothing about the team is posted publicly while it runs.</p>
    <label for="im-label">Name (only you and the other people on watch see it)</label>
    <input id="im-label" bind:value={label} autocomplete="off" maxlength="80" data-im-label />
    <label for="im-ends">Ends on</label>
    <input id="im-ends" type="date" bind:value={endsOn} />
    <label for="im-cadence">Check in every</label>
    <select id="im-cadence" bind:value={cadence}>
      <option value={30}>30 minutes</option>
      <option value={60}>1 hour</option>
      <option value={120}>2 hours</option>
    </select>
    <label for="im-grace">Marked past their time after</label>
    <select id="im-grace" bind:value={grace}>
      <option value={15}>15 more minutes</option>
      <option value={30}>30 more minutes</option>
    </select>
    <label for="im-keep">Keep each member's last check-in after it ends for</label>
    <select id="im-keep" bind:value={keepDays}>
      <option value={0}>No time: delete at the end</option>
      <option value={7}>7 days</option>
      <option value={30}>30 days</option>
    </select>
    <label for="im-names">Who is on watch, as members will see it</label>
    <input id="im-names" bind:value={names} autocomplete="off" placeholder="names, separated by commas" />
    <label for="im-liaison">The liaison's name</label>
    <input id="im-liaison" bind:value={liaisonName} autocomplete="off" maxlength="48" placeholder="the one person who may talk to the police" />
    <label for="im-liaison-key">The liaison's key</label>
    <input id="im-liaison-key" bind:value={liaisonKey} autocomplete="off" spellcheck="false" placeholder="64 characters, from their NavCom" />
    <Why summary="Letting people in from HQ">
      <label for="im-admitter">HQ's key</label>
      <input id="im-admitter" bind:value={admitter} autocomplete="off" spellcheck="false" placeholder="optional, 64 characters" />
    </Why>
    <Why summary="The team's sealed area and map">
      <p class="note">Optional. Paste the area tool's ticket.json whole, or a 64-character digest or an https address. Each member's link carries it, with the key that opens it.</p>
      <label for="im-area">Area</label>
      <input id="im-area" bind:value={areaRef} autocomplete="off" spellcheck="false" />
      <label for="im-map">Map pack</label>
      <input id="im-map" bind:value={mapRef} autocomplete="off" spellcheck="false" />
    </Why>
    {#if error}<p class="error">{error}</p>{/if}
    <button onclick={start} disabled={!label.trim()} data-im-start>Start the private team</button>
  {:else}
    <p data-im-open>
      <strong>{mission.label}</strong> · ends {dayOf(mission.ends)} · check in every {mission.cadence} minutes
    </p>
    <p class="note">Give each member their own link below, not the code for operators above: a link works once.</p>

    <h3>Add a member</h3>
    <label for="im-for">Who it's for (only you see this)</label>
    <input id="im-for" bind:value={forWhom} autocomplete="off" maxlength="48" data-im-for />
    <button onclick={makeLink} data-im-make-link>Make their link</button>
    {#if made}
      <div class="qr" data-im-link-qr>{@html made.qr}</div>
      <button onclick={() => made && copy('link', made.url)}>{copied === 'link' ? 'Copied' : 'Copy the link'}</button>
      <p class="note">Works once, until {dayOf(made.until)}. Show it in person, or send it by Signal.</p>
    {/if}
    {#if mission.links.length > 0}
      <ul class="plain" data-im-links>
        {#each mission.links as l (l.print)}
          {@const user = usedBy(mission.id, l.print)}
          <li>{l.for || 'A link'} · made {dayOf(l.at)} · {user ? `used by ${user.callsign}` : l.until < nowS ? 'never used, expired' : 'not used yet'}</li>
        {/each}
      </ul>
    {/if}

    <h3>Team</h3>
    {#if team.length === 0}
      <p>Nobody has joined yet.</p>
    {/if}
    {#each team as e (e.pubkey)}
      {@const r = recordOf(e.pubkey)}
      {@const d = due(r, mission)}
      {@const fs = r ? fixState(r, nowS, mission.cadence * 60) : 'unknown'}
      {@const door = joinCode(mission.id, e.pubkey)}
      <div class="member" data-im-member>
        {#if e.mark === 'waiting'}
          <p data-im-waiting><strong>{e.callsign} is at the door</strong> · code <span class="code" aria-label={joinCodeSpoken(door)}>{door}</span></p>
          <p>Let {e.callsign} in only if {e.callsign} read you these same numbers just now.</p>
          <button onclick={() => admit(e)} data-im-let-in>Let {e.callsign} in</button>
          <button onclick={() => notThem(e)} data-im-not-them>Not them</button>
        {:else}
          <p><strong>{e.callsign}</strong>{#if e.admittedBy}{' '}· let in by {e.admittedBy}{/if}</p>
        {/if}
        {#if !r || r.viaHandover}
          <p data-im-not-heard><strong>Not heard on this laptop</strong> · {r?.checkedInAt != null ? `last check-in ${timeOf(r.checkedInAt)}, from the handover` : 'ask the last holder'}</p>
        {/if}
        <p>
          Last check-in: {r?.checkedInAt != null ? `${ago(nowS - r.checkedInAt)} ago, at ${timeOf(r.checkedInAt)}` : 'none yet'}
          {#if d}· {d.past ? `past their time (due ${timeOf(d.by)})` : `next due by ${timeOf(d.by)}`}{/if}
        </p>
        <p data-im-fix={fs}>
          {#if !r?.fix || r.fixAt === null}
            Last position: unknown.
          {:else}
            Last position: {ago(nowS - r.fixAt)} old, {r.fix.precision_m > 0 ? `within about ${Math.round(r.fix.precision_m)} m` : 'exact'}{#if fs === 'stale'}{' '}<strong>· stale, call first</strong>{/if}
          {/if}
          {#if r?.stoppedSharingAt != null}· stopped sharing at {timeOf(r.stoppedSharingAt)}{/if}
        </p>
        {#if d?.past}
          <button onclick={() => ask(e.pubkey)} disabled={asking === e.pubkey}>{board.askedAt(e.pubkey) ? 'Ask again' : 'Ask to check in'}</button>
        {/if}
        <button onclick={() => raise(e)} data-im-raise>Raise</button>
        {#if confirmRemove === e.pubkey}
          <button onclick={() => remove(e)}>Remove {e.callsign} from the team</button>
        {:else}
          <button onclick={() => (confirmRemove = e.pubkey)}>Remove…</button>
        {/if}
        {#if raised?.for === e.pubkey}
          <div data-im-raised>
            <p>For on-call: send this yourself, by text or Signal.</p>
            <textarea readonly rows="5">{raised.text}</textarea>
            <button onclick={() => raised && copy('raise', raised.text)}>{copied === 'raise' ? 'Copied' : 'Copy it'}</button>
            {#if raised.handOff}
              <p>For {mission.liaison?.name ?? 'the liaison'} only, to give to the police: show them this code, or send it.</p>
              <div class="qr long" data-im-handoff-qr>{@html raised.qr}</div>
              <button onclick={() => raised?.handOff && copy('handoff', raised.handOff)}>{copied === 'handoff' ? 'Copied' : 'Copy the hand-off'}</button>
            {:else}
              <p class="note">No liaison key was given when this team started, so there is no sealed hand-off. Give the words above to the liaison yourself.</p>
            {/if}
          </div>
        {/if}
      </div>
    {/each}

    {#if spots.length > 0}
      <h3>Spot reports</h3>
      <ul class="plain" data-im-spots>
        {#each spots as sp (sp.from + sp.spot.seen_at)}
          <li>
            <strong>{sp.spot.tags.join(', ')}</strong>{#if sp.spot.text}{' '}· {sp.spot.text}{/if}
            · from {sp.callsign}, seen {ago(nowS - sp.spot.seen_at)} ago
            {#if sp.spot.position}· near {sp.spot.position.lat.toFixed(3)}, {sp.spot.position.lon.toFixed(3)} (about {Math.round(sp.spot.position.precision_m)} m){/if}
          </li>
        {/each}
      </ul>
      <p class="note">Kept only while this screen is open, for twelve hours at most.</p>
    {/if}

    {#if closedFor}
      <p data-im-closed-link>{closedFor}'s link is closed. Make a new one if it was really {closedFor}.</p>
    {/if}

    {#if marked.length > 0}
      <h3>Heard, not on the team</h3>
      <ul class="plain" data-im-marked>
        {#each marked as e (e.pubkey)}
          <li>
            {e.callsign} · code <span class="code">{joinCode(mission.id, e.pubkey)}</span> · {MARK_WORDS[e.mark!]}
            {#if e.mark === 'removed'}<span class="note">(link closed)</span>{/if}
            <button onclick={() => admit(e)}>Let in anyway</button>
          </li>
        {/each}
      </ul>
      <p class="note">Their signals still show on the board, and a Distress from anybody always does. Nothing of where they are is kept.</p>
    {/if}

    {#if mission.admitter}
      <Why summary="Let in with HQ's word">
        <label for="im-hq">What HQ sent</label>
        <textarea id="im-hq" bind:value={hqWord} rows="2" spellcheck="false"></textarea>
        <button onclick={admitFromHq} disabled={!hqWord.trim()}>Let in</button>
      </Why>
    {/if}
    {#if error}<p class="error">{error}</p>{/if}

    <Why summary="Handing over to the other person on watch">
      <p>They need this watch's key already. This copies the team, who was let in, and everyone's last check-in to their laptop.</p>
      <p>Handing over? Keep holding until the next holder's board shows everyone out.</p>
      {#if exported}
        <textarea readonly rows="3" spellcheck="false">{exported}</textarea>
        <button onclick={() => exported && copy('export', exported)}>{copied === 'export' ? 'Copied' : 'Copy it'}</button>
      {/if}
      <!-- Made again at each press: a copy shown earlier in the night holds the team as it was then. -->
      <button onclick={() => { if (mission) { exported = handOverText(mission.id); copied = null; } }}>Show it</button>
    </Why>

    {#if confirmClose}
      <p>Closing ends the team: no more links, nothing more kept, and every last check-in is deleted {mission.keepDays === 0 ? 'now' : `${mission.keepDays} days from now`}.</p>
      <button onclick={close} data-im-close-confirm>Close the private team</button>
      <button onclick={() => (confirmClose = false)}>Keep it open</button>
    {:else}
      <button onclick={() => (confirmClose = true)} data-im-close>Close the private team…</button>
    {/if}
    <p class="note">While the team is open, the watch tells everyone a person holds it, not who. Retiring the watch key would name you, so close the team first.</p>
  {/if}
  <!--
    With the team open here too (the field bench, 2026-12): a holder who took the team early, to see
    check-ins, takes each later handover the same way, and who the other holder let in is let in here.
    Only this one team while it is open [`importFromHolder`].
  -->
  <Why summary="Taking over from the other person on watch">
    <label for="im-import">What they copied for you</label>
    <textarea id="im-import" bind:value={fromHolder} rows="2" spellcheck="false"></textarea>
    <button onclick={importIt} disabled={!fromHolder.trim()}>Add it</button>
    {#if importError}<p class="error">{importError}</p>{/if}
  </Why>

  {#each closed as c (c.id)}
    <p class="note" data-im-closed>
      Closed: {c.label}. Its last check-ins are deleted on {dayOf(deletedAt(c) ?? c.closedAt ?? 0)}.
      <button onclick={() => { forgetMission(c.id); refresh(); }}>Delete now</button>
    </p>
  {/each}

  <Why summary="A hand-off given to you, as the liaison">
    <label for="im-handoff">Paste it</label>
    <textarea id="im-handoff" bind:value={handOffText} rows="2" spellcheck="false"></textarea>
    <button onclick={openIt} disabled={!handOffText.trim()}>Open it</button>
    {#if openError}<p class="error">{openError}</p>{/if}
    {#if opened}
      {@const h = opened.handOff}
      <div data-im-opened>
        <p><strong>{h.member.callsign}</strong>, handed over by {h.by} on {new Date(h.madeAt * 1000).toUTCString()}.</p>
        <p>Last check-in: {h.checkedInAt !== null ? new Date(h.checkedInAt * 1000).toUTCString() : 'none since joining'}.</p>
        {#if h.fix && h.fixAt !== null}
          <p>
            Last position: {h.fix.lat}, {h.fix.lon}, {h.fix.precision_m > 0 ? `within about ${Math.round(h.fix.precision_m)} m` : 'exact'},
            taken {new Date(h.fixAt * 1000).toUTCString()}.
          </p>
        {:else}
          <p>Last position: unknown.</p>
        {/if}
        {#if h.stoppedSharingAt !== null}<p>They stopped sharing at {new Date(h.stoppedSharingAt * 1000).toUTCString()}.</p>{/if}
      </div>
    {/if}
  </Why>
</section>

<style>
  .member {
    border-top: 1px solid var(--line, currentColor);
    padding: 0.5em 0;
  }
  .code {
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 1.3em;
  }
  .plain {
    padding-inline-start: 1.1em;
  }
  textarea {
    width: 100%;
  }
  /*
   * White ground whatever the screen, and four modules of it around the code (the `border` it is drawn
   * with): a scanner needs the contrast and the quiet zone the format assumes. The code draws black
   * squares on nothing, so on the night screen they sat on near-black and nothing could read them
   * (tutorial capture, 2026-12-15). As the watch screen's own codes are drawn.
   */
  .qr {
    background: #fff;
    padding: 0.4rem;
    width: fit-content;
    max-width: 100%;
    line-height: 0;
  }
  .qr :global(svg) {
    width: min(62vw, 15rem);
    height: auto;
    display: block;
  }
  /* A hand-off is a long code, so drawn as large as the backup code is, or its squares are too small to read. */
  .qr.long :global(svg) {
    width: min(86vw, 26rem);
  }
</style>
