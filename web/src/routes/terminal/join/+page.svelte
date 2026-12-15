<script lang="ts">
  /**
   * Joining an internal team from one link or QR code [core `join-link.ts`].
   *
   * **Joining is the sign-on.** One screen says, in plain words, who will see what, for how long, and
   * who may pass it on; then one tap joins and starts sharing roughly where you are, or joins without
   * it. A phone with no profile gets one here, named by a single field with a name already in it.
   * Nothing is typed but that name, and nothing is saved until Join.
   *
   * The link's key rides in the fragment, which a browser never sends to the server, and is removed
   * from the address bar and history as soon as it is read: a phone looked through later shows only
   * this page's plain address.
   *
   * The member then waits at the door until a person lets them in (the operator's decision, 15 Dec):
   * the done screen gives them the short code to read out. Their check-ins reach the watch meanwhile,
   * and a `Distress` reaches it whatever happens [invariant 2].
   */
  import { onMount } from 'svelte';
  import { replaceState } from '$app/navigation';
  import { joinCode, joinCodeSpoken, JoinLinkError, parseJoinLink, type JoinLink } from '@navcom/core';
  import { createIdentity, loadIdentity, setCallsign } from '$lib/terminal/identity';
  import { askToKeep } from '$lib/terminal/persist';
  import { ConfigError, loadConfig, saveConfig } from '$lib/terminal/config';
  import { setPrecision } from '$lib/terminal/position.svelte';
  import { operator } from '$lib/terminal/session.svelte';
  import { joinedMission, keepJoined } from '$lib/terminal/internal/mission';

  let link = $state<JoinLink | null>(null);
  let step = $state<'reading' | 'bad' | 'ask' | 'joining' | 'done' | 'not-now'>('reading');
  let problem = $state<string | null>(null);
  let name = $state('');
  let named = $state(false);
  let otherWatch = $state(false);
  let code = $state('');
  let nextBy = $state('');
  /** Who the member reads the numbers to: the people on watch, by the names the link gave. */
  let admitters = $state('');
  let since = $state(0);
  let nowS = $state(Math.floor(Date.now() / 1000));

  /** A name to start from, so joining needs no typing at all. Changeable before Join. */
  const NAMES = ['Kite', 'Wren', 'Heron', 'Lark', 'Swift', 'Tern', 'Finch', 'Plover', 'Linnet', 'Merlin', 'Robin', 'Sparrow'];
  const suggestion = () => `${NAMES[Math.floor(Math.random() * NAMES.length)]} ${10 + Math.floor(Math.random() * 90)}`;

  const day = (s: number) => new Date(s * 1000).toLocaleDateString([], { day: 'numeric', month: 'long' });
  const time = (s: number) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const list = (names: readonly string[]) =>
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

  onMount(() => {
    const text = location.hash.replace(/^#/, '');
    // Read once, then gone from the address bar and from history: it carries the mission's key.
    if (text) {
      try {
        replaceState(location.pathname, {});
      } catch {
        history.replaceState(history.state, '', location.pathname);
      }
    }
    const tick = setInterval(() => (nowS = Math.floor(Date.now() / 1000)), 30_000);
    // Opened again with no link, after joining: back to the same numbers, which nothing else shows twice.
    const joined = joinedMission();
    const me = loadIdentity();
    if (!text && joined && me) {
      code = joinCode(joined.id, me.pubkey);
      admitters = list(joined.holderNames);
      since = joined.joinedAt;
      step = 'done';
      return () => clearInterval(tick);
    }
    try {
      link = parseJoinLink(text);
    } catch (e) {
      problem = e instanceof JoinLinkError ? e.message : 'That link could not be read. Ask for a new one.';
      step = 'bad';
      return () => clearInterval(tick);
    }
    if (link.usableUntil < Date.now() / 1000) {
      problem = `This link stopped working on ${day(link.usableUntil)}. Ask for a new one.`;
      step = 'bad';
      return () => clearInterval(tick);
    }
    named = !!me?.callsign;
    name = me?.callsign ?? suggestion();
    const saved = loadConfig();
    otherWatch = !!saved && saved.pubkey !== link.pubkey;
    step = 'ask';
    return () => clearInterval(tick);
  });

  async function join(share: 'coarse' | 'exact' | 'off') {
    if (!link || step === 'joining') return;
    const callsign = name.trim();
    if (!named && !callsign) {
      problem = 'Pick a name first. Any name you like.';
      return;
    }
    step = 'joining';
    problem = null;
    try {
      let me = loadIdentity();
      if (!me) {
        me = createIdentity(callsign);
        void askToKeep();
      } else if (!me.callsign) setCallsign(callsign);
      saveConfig(link.pubkey, link.relays.join('\n'), link.holders.join('\n'), null);
      keepJoined(link);
      setPrecision(share);
      if (operator.session) await operator.standDown();
      const now = Math.floor(Date.now() / 1000);
      const hours = Math.min(Math.max((link.ends - now) / 3600, 1), 30 * 24);
      await operator.signOn('with the team', hours, link.cadence, null);
      code = joinCode(link.mission, me.pubkey);
      admitters = list(link.holderNames);
      since = now;
      nextBy = time(now + link.cadence * 60);
      step = 'done';
      // The team's sealed area, if the link carries one: fetched and kept in the background, and asked
      // for again from Status and the map if there is no signal now [`internal/team-area.ts`].
      void import('$lib/terminal/internal/team-area').then((m) => m.arriveTeamArea()).catch(() => {});
    } catch (e) {
      problem = e instanceof ConfigError || e instanceof Error ? e.message : 'Joining did not work. Try again.';
      step = 'ask';
    }
  }
</script>

<svelte:head>
  <title>Join your team · Field Terminal</title>
  <meta name="description" content="Join a private team." />
</svelte:head>

<header>
  <h1>Join your team</h1>
</header>

{#if step === 'reading'}
  <section><p>Reading your link…</p></section>
{:else if step === 'bad'}
  <section data-join-bad>
    <p class="error">{problem}</p>
    <p><a href="/terminal/">Open NavCom</a></p>
  </section>
{:else if step === 'not-now' && link}
  <section data-join-not-now>
    <p>Nothing was saved. Open the link again to join, until {day(link.usableUntil)}.</p>
  </section>
{:else if (step === 'ask' || step === 'joining') && link}
  <section data-join-ask>
    <p><strong>You're invited to a private team.</strong></p>
    <ul class="plain" data-join-words>
      <li>
        The people on watch for this team, {list(link.holderNames)}, will see your check-ins and roughly where you
        are (about 500 m).
      </li>
      <li>Only they see it. While you're on this team, nothing about you is posted publicly.</li>
      <li>
        They keep only your latest check-in, and delete it {link.keepDays === 0 ? 'when' : `${link.keepDays} days after`}
        the team's work ends.
      </li>
      <li>
        {#if link.liaison}
          If you go missing, {link.liaison} may give your last check-in to the police. Nobody else will.
        {:else}
          Nobody passes your check-ins on.
        {/if}
      </li>
      <li>You can stop sharing any time with one tap, and leave any time. Leaving costs nothing.</li>
      <li>What you see here stays on your phone. Anyone on the team can keep what they have seen.</li>
    </ul>
    <p class="note">
      You'll check in every {link.cadence} minutes until {day(link.ends)}. This link works once, until {day(link.usableUntil)}.
    </p>
    {#if otherWatch}
      <p class="note" data-join-replaces>This phone's watch becomes your team's watch. You can add the old one back in Setup.</p>
    {/if}
  </section>

  <section class="act">
    {#if !named}
      <label for="join-name">Your name on this team</label>
      <input id="join-name" bind:value={name} autocomplete="off" maxlength="48" data-join-name />
      <p class="note">Any name you like. It doesn't have to be your real one.</p>
    {:else}
      <p>You'll appear as <strong>{name}</strong>.</p>
    {/if}
    <p class="note">When you join, your phone will ask to share your location. Choose <strong>Allow</strong>.</p>
    {#if problem}<p class="error">{problem}</p>{/if}
    <button class="primary" data-join-share disabled={step === 'joining'} onclick={() => join(link?.precision === 'exact' ? 'exact' : 'coarse')}>
      {step === 'joining' ? 'Joining…' : link.precision === 'exact' ? 'Join and share where I am' : 'Join and share roughly'}
    </button>
    <button data-join-quiet disabled={step === 'joining'} onclick={() => join('off')}>Join without sharing where I am</button>
    <button data-join-not-now disabled={step === 'joining'} onclick={() => (step = 'not-now')}>Not now</button>
  </section>
{:else if step === 'done'}
  <section data-join-done>
    <h2>Almost in</h2>
    <p>Read these numbers to {admitters || 'the person who invited you'}:</p>
    <p class="code" data-join-code aria-label={joinCodeSpoken(code)}>{code}</p>
    <p>They see the same numbers on their screen. When they match, they let you in.</p>
    <p class="note">Not with them? Call them and read the numbers. Never send the link to anyone.</p>
    <p data-join-waiting><strong>Waiting for {admitters || 'them'}</strong> · {Math.max(0, Math.round((nowS - since) / 60))} min so far · keep NavCom open</p>
    {#if nextBy}
      <p>Meanwhile you're signed on. Next check-in by {nextBy}: open NavCom and tap <strong>Check in</strong>.</p>
    {/if}
    {#if operator.error}
      <p class="note">The watch hasn't heard you yet: {operator.error} Your next check-in will try again.</p>
    {/if}
    <p><a href="/terminal/" data-join-open>Open NavCom</a> · <a href="/terminal/distress/">Distress</a></p>
  </section>
{/if}

<style>
  .plain {
    padding-inline-start: 1.1em;
  }
  .plain li {
    margin: 0.4em 0;
  }
  .code {
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 2.2rem;
    letter-spacing: 0.08em;
  }
  button {
    display: block;
    width: 100%;
    margin-top: 0.6em;
  }
</style>
