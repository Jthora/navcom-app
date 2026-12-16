<script lang="ts">
  /**
   * Sharing with the watch while the screen is off: the choice, in plain words, and the one-tap Stop.
   * Inside the installed Android app only, and only while signed on; on the web this is never loaded.
   *
   * Nothing starts until the person taps Share, after the words saying what it does, who sees it, that
   * Android shows a notification with Stop the whole time, and that it does not check them in. Once on,
   * Stop is here and on the notification, and the readout says when the last fix went, or why none did.
   */
  import { onMount } from 'svelte';
  import { Slot, Readout, Why } from '$lib/components/panel';
  import { operator } from '$lib/terminal/session.svelte';
  import { precision } from '$lib/terminal/position.svelte';
  import { loadConfig } from '$lib/terminal/config';
  import { onInternalTeam } from '$lib/terminal/internal/api';
  import { nativeSharing, cadenceMinutes } from './native-sharing.svelte';
  import type { SharingStatus } from './sharing';

  const s = $derived(nativeSharing.status);
  const p = $derived(precision());
  const shares = $derived(p === 'coarse' || p === 'exact');
  /** What it runs at once on, which a debug build's test gap can shorten; otherwise the sign-on's interval. */
  const minutes = $derived(
    s?.running && s.cadenceMin ? s.cadenceMin : s?.testMinutes ? s.testMinutes : cadenceMinutes(operator.session?.routineInterval)
  );
  const every = $derived(minutes % 60 === 0 ? (minutes === 60 ? 'every hour' : `every ${minutes / 60} hours`) : minutes === 1 ? 'every minute' : `every ${minutes} minutes`);
  /** A watch held on phones or laptops: a box shows no fix on any screen, so there is nothing to share with. */
  const held = $derived(operator.session !== null && (loadConfig()?.holders.length ?? 0) > 0);
  /** On an internal mission's team, the watch is the team's. */
  const whose = $derived(operator.session !== null && onInternalTeam() ? "your team's watch" : 'your watch');
  const how = $derived(p === 'exact' ? 'exactly where you are' : 'roughly where you are (about 500 m)');

  const clock = (unix: number | null) =>
    unix ? new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';

  /** Why it ended, when it was not the person's own Stop. */
  const STOPPED: Record<string, string> = {
    restart: 'the phone restarted',
    system: 'NavCom was closed',
    permission: "location isn't allowed",
    'stood-down': 'you stood down',
    wipe: 'a wipe'
  };

  function sub(st: SharingStatus): string {
    const parts = [st.location === 'approximate' ? 'approximate' : st.precision === 'exact' ? 'exact' : 'about 500 m'];
    if (st.lastSentAt) parts.push(`last sent ${clock(st.lastSentAt)}`);
    else parts.push('nothing sent yet');
    if (st.lastOutcome === 'failed') parts.push('no signal, trying again');
    if (st.lastOutcome === 'no-fix') parts.push('no location last time');
    if (st.lastOutcome === 'location-off') parts.push('location is off');
    return parts.join(' · ');
  }

  onMount(() => {
    void nativeSharing.refresh();
    // Back from Android's settings or its battery question: read what changed.
    const back = () => document.visibilityState === 'visible' && void nativeSharing.refresh();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  });
</script>

{#if nativeSharing.available && operator.session && (held || nativeSharing.status?.running)}
  <section class="native-sharing" data-native-sharing>
    {#if s?.running}
      <Slot k="Screen off">
        <span data-native-sharing-on>
          <Readout value="Sharing {every}" tone="warn" sub={sub(s)} />
        </span>
      </Slot>
      <button type="button" data-native-sharing-stop disabled={nativeSharing.busy} onclick={() => nativeSharing.stop()}>Stop sharing</button>
      {#if s.notifications !== 'granted'}
        <p class="note" data-native-sharing-no-notice>
          Android isn't showing the notification, so Stop is here, and in Android's list of apps running.
        </p>
      {/if}
      {#if s.location === 'approximate'}
        <p class="note">Android lets NavCom have only an approximate location, so your watch sees about 2 km.</p>
      {/if}
      {#if !s.batteryUnrestricted}
        <p class="note">
          Some phones stop apps in the background to save battery. If sharing stops by itself:
          <button type="button" class="link" onclick={() => nativeSharing.askUnrestrictedBattery()}>let NavCom run in the background</button>
        </p>
      {/if}
      {#if !s.exactAlarms}
        <p class="note">Android may send these a few minutes late on this phone.</p>
      {/if}
    {:else if shares}
      {#if s?.stoppedBy && s.stoppedBy !== 'member' && s.stoppedAt}
        <Slot k="Screen off">
          <span data-native-sharing-stopped>
            <Readout value="Stopped" tone="warn" sub="at {clock(s.stoppedAt)}: {STOPPED[s.stoppedBy] ?? 'stopped'}" />
          </span>
        </Slot>
      {/if}
      <div class="offer" data-native-sharing-offer>
        <p class="lead">Also share where you are {every}, with the screen off?</p>
        <ul>
          <li>The people holding {whose} get {how} {every}, even with the phone locked. Only they can read it.</li>
          <li>Nothing about it is posted publicly.</li>
          <li>Android shows a notification the whole time, with Stop on it. Stop is here too.</li>
          <li>It doesn't check you in. Check in yourself, as now: a phone sending its location doesn't say you're OK.</li>
        </ul>
        <p class="note">Android will ask to allow location, and to show notifications.</p>
        <button type="button" data-native-sharing-start disabled={nativeSharing.busy} onclick={() => nativeSharing.start()}>
          Share {every}
        </button>
        {#if nativeSharing.error}
          <p class="note" data-native-sharing-error>{nativeSharing.error}</p>
        {/if}
      </div>
    {:else}
      <Why summary="Screen off">
        <p>
          You chose not to share where you are when you signed on, so there is nothing to send with the screen
          off. Check-ins work as always.
        </p>
      </Why>
    {/if}
  </section>
{/if}

<style>
  .native-sharing {
    display: grid;
    gap: 0.5rem;
    margin-block: 0.75rem;
  }
  .offer ul {
    margin: 0.25rem 0 0.5rem;
    padding-inline-start: 1.2rem;
  }
  .lead {
    margin: 0;
    font-weight: 600;
  }
  .note {
    margin: 0;
    opacity: 0.85;
    font-size: 0.9em;
  }
  .link {
    background: none;
    border: none;
    padding: 0;
    text-decoration: underline;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
</style>
