<script lang="ts">
  /**
   * The floor: who is out, ordered by time.
   *
   * When somebody crosses their window they rise past the others, and **the movement is the
   * event** — nothing needs to be diffed against what you last read, and peripheral vision is
   * best in the world at detecting exactly this and worst at reading text.
   *
   * Two constraints make it honest rather than impressive:
   *
   * - **Names, never a tally.** No "2 out, 1 overdue". A number invites gaming and a name does
   *   not, and provenance by name is the whole model
   * - Movement reads as *what this phone last heard*, never as tracking. The board is built
   *   from received signals and elapsed time — the only two things this device knows — and it
   *   carries a line saying so
   *
   * Ordering is not decided here. It comes from the board the core already derives, so there is
   * one implementation of what "overdue" means rather than a second one drifting in a component.
   */
  import { flip } from 'svelte/animate';
  // The component rather than a hand-rolled `.nc-readout`, which is what this was: it kept
  // its own copy of the markup and so was the one readout in the app that no tone mark
  // could reach. `watch/+page.svelte` already wraps a `Readout` in the `data-` attribute a
  // test looks for, and this now matches it.
  import Readout from './Readout.svelte';

  interface Row {
    operator: string;
    callsign: string;
    /** The team they gave at sign-on, beside the name, where several teams share one board. */
    team?: string | null;
    /** Their key's print, where another row on this board carries the same name [core `keyPrint`]. */
    print?: string | null;
    /** Where their phone runs another build than this screen: what a fix only some phones have needs. */
    build?: 'older' | 'newer' | 'other' | null;
    area: string;
    status: string;
    /**
     * What the right-hand column says, when the status word alone is not the sentence a
     * person needs. "is past the time they gave" is a nudge; "overdue" is a verdict.
     */
    note?: string | null;
    /** Seconds since this device last heard from them. */
    since?: number | null;
    /** A second line under the area: when they were last heard. */
    detail?: string | null;
    /** Where they shared they were, handed off to a street map beside this screen. */
    pin?: { href: string; label: string } | null;
    /** On the board from the private team's record, not heard by this board since it opened. */
    kept?: boolean;
  }

  let {
    entries,
    empty = 'No contact'
  }: { entries: Row[]; empty?: string } = $props();
</script>

{#if entries.length === 0}
  <!-- Rule 6. Silence is a positive readout: nothing has been heard, which differs from
       nothing being wrong and differs again from the app being broken. -->
  <p data-empty-board><Readout value={empty} tone="cold" /></p>
{:else}
  <div class="nc-floor" data-floor>
    {#each entries as e (e.operator)}
      <div class="nc-floor-row" data-status={e.status} data-kept={e.kept ? '' : undefined} animate:flip={{ duration: 320 }}>
        <span class="nc-floor-mark"></span>
        <span>
          <span class="nc-floor-name">{e.callsign}</span>
          {#if e.team}<span class="nc-floor-team" data-floor-team>{e.team}</span>{/if}
          {#if e.print}<span class="nc-floor-where" data-floor-print>{e.print}</span>{/if}
          {#if e.build}<span class="nc-floor-where" data-floor-build={e.build}>{e.build === 'older' ? 'older build: reload' : e.build === 'newer' ? 'newer build than this screen' : 'another build'}</span>{/if}
          <span class="nc-floor-where">{e.area}</span>
          {#if e.detail}<span class="nc-floor-where" data-floor-detail>{e.detail}</span>{/if}
          {#if e.pin}
            <a class="nc-floor-where" data-floor-pin href={e.pin.href} target="_blank" rel="noreferrer">{e.pin.label}</a>
          {/if}
        </span>
        <span class="nc-floor-when">{e.note ?? e.status}</span>
      </div>
    {/each}
  </div>
{/if}
