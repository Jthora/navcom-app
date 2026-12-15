<script lang="ts">
  /**
   * The mission area, under the live map: what it is and how old, whether its street map is on this
   * phone, how far the border line is and the nearest crossings, official warnings, and the points this
   * member dropped [mission-area.spec.md].
   *
   * Everything here is worked out on the phone from the area kept there. The only thing that leaves is
   * a tap on a link, which opens the other site in its own tab with no referrer, and says first who
   * learns what. Distances name the source that drew the line and never a side [map.md §3].
   */
  import { Slot, Readout } from '$lib/components/panel';
  import { distance } from '$lib/terminal/lookup';
  import type { KeptArea, PackState } from '$lib/areas/store';
  import { fromBorder, nearestCrossings } from '$lib/areas/measure';
  import { SPOT_TEXT_MAX, SPOT_WORDS, type DroppedPoint } from '$lib/areas/points';
  import { areaWarnings, meteoalarmPage, METEOALARM_CREDIT, warnCodes, warnCountries, type AreaWarning, type WarningsCopy } from '$lib/areas/warnings';

  let {
    kept,
    pack,
    from,
    points,
    canDrop,
    canSend,
    warnings,
    now,
    onframe,
    onretry,
    ondrop,
    onremove
  }: {
    kept: KeptArea & { expired: boolean };
    pack: PackState;
    /** Where distances are from: this phone's own fix if it shares one, otherwise the middle of the map. */
    from: { lat: number; lon: number; mine: boolean } | null;
    points: readonly DroppedPoint[];
    /** Whether the streets are drawn, so the middle of the map is somewhere a person chose. */
    canDrop: boolean;
    canSend: boolean;
    warnings: WarningsCopy | null;
    now: number;
    onframe: () => void;
    onretry: () => void;
    ondrop: (tag: string, text: string) => string | null;
    onremove: (id: string) => void;
  } = $props();

  const area = $derived(kept.area);
  const header = $derived(area.area);
  const day = (iso: string | undefined | null) => (iso ? iso.slice(0, 10) : null);
  const border = $derived(from ? fromBorder(area, from) : null);
  const crossings = $derived(from ? nearestCrossings(area, from) : []);
  const codes = $derived(warnCodes(area));
  const countries = $derived(warnCountries(codes));
  const official = $derived<AreaWarning[]>(warnings ? areaWarnings(warnings, codes, now) : []);
  const crossingName = (names: Record<string, string>) => {
    const local = Object.entries(names).find(([l]) => l !== 'en')?.[1];
    return local && names['en'] && local !== names['en'] ? `${local} · ${names['en']}` : (local ?? names['en'] ?? 'A crossing');
  };
  const sourcesLine = $derived(header.sources.map((s) => `${s.credit} (read ${s.read})`).join('; '));

  let dropping = $state(false);
  let tag = $state<string>('');
  let text = $state('');
  let dropFailed = $state<string | null>(null);
  function drop() {
    dropFailed = ondrop(tag, text);
    if (dropFailed === null) {
      dropping = false;
      tag = '';
      text = '';
    }
  }
</script>

<section class="area" data-mission-area aria-label="Mission area">
  <Slot k="Area">
    <span data-area-state>
      {#if kept.expired}
        <Readout value="Expired, still drawn" tone="warn" sub={`${header.label ?? 'this area'}, valid until ${day(header.valid_until)}`} />
      {:else}
        <Readout value={header.label ?? 'Mission area'} verbatim tone="neutral" sub={`built ${day(header.built)}${header.valid_until ? `, valid until ${day(header.valid_until)}` : ''}`} />
      {/if}
    </span>
    <button onclick={onframe} data-area-frame>Show the whole area</button>
  </Slot>

  <Slot k="Team map">
    <span data-area-pack={pack.state}>
      {#if !header.pack}
        <Readout value="None with this area" tone="cold" sub="the radar works without one" />
      {:else if pack.state === 'saved'}
        <Readout value="Saved on this phone" tone="good" sub={`streets of ${header.pack.built}, for use without signal`} />
      {:else if pack.state === 'fetching'}
        <Readout value="Saving" tone="neutral" sub={`${pack.done} of ${pack.total} MB, in the background`} />
      {:else if pack.state === 'failed'}
        <Readout value="Not saved yet" tone="warn" sub={pack.why === 'refused' ? 'the file was not this team’s map' : 'carries on from where it stopped, with signal'} />
        <button onclick={onretry} data-area-pack-retry>Try again</button>
      {:else}
        <Readout value="Not saved yet" tone="warn" sub={`${Math.round(header.pack.bytes / 1_000_000)} MB, saved in the background with signal`} />
        <button onclick={onretry} data-area-pack-retry>Save it now</button>
      {/if}
    </span>
  </Slot>

  {#if border}
    <Slot k="Border">
      <span data-area-border>
        <Readout value={`About ${distance(border.metres)}`} tone="neutral" sub={`from the state border ${from?.mine ? 'where you are' : 'at the middle of the map'}, as ${border.credit} draws it`} />
      </span>
    </Slot>
  {/if}

  {#if crossings.length > 0}
    <Slot k="Crossings">
      <ul class="list" data-area-crossings>
        {#each crossings as c (c.id ?? c.metres)}
          <li>
            <span class="name">{crossingName(c.names)}</span>
            <span class="far">{distance(c.metres)}</span>
            {#if c.modes.length > 0}<span class="modes">{c.modes.join(', ')}</span>{/if}
            {#if c.link}<a href={c.link} target="_blank" rel="noreferrer">Its page</a>{/if}
          </li>
        {/each}
      </ul>
    </Slot>
  {/if}

  {#if codes.length > 0}
    <Slot k="Warnings">
      <div data-area-warnings>
        {#if warnings && official.length === 0}
          <Readout value="None in force" tone="good" sub={`MeteoAlarm, read ${Math.max(0, Math.round((now - warnings.read_at) / 60_000))} min ago`} />
        {:else if warnings}
          <ul class="list">
            {#each official as w (w.id)}
              <li data-warning-level={w.level ?? 'unknown'}>
                <span class="name">{w.level ? `${w.level[0]!.toUpperCase()}${w.level.slice(1)}` : 'Level unknown'}: {w.headline ?? w.event}</span>
                <span class="far">{w.regions.join(', ')}{w.expires ? `, until ${w.expires.slice(0, 16).replace('T', ' ')}` : ''}</span>
                {#if w.issuer}<span class="modes">{w.issuer}</span>{/if}
              </li>
            {/each}
          </ul>
          <span class="credit">{METEOALARM_CREDIT}, read {Math.max(0, Math.round((now - warnings.read_at) / 60_000))} min ago</span>
        {:else}
          <!-- Said before the tap, as every outside ask here is: who learns what. -->
          <Readout value="Not read here yet" tone="cold" sub="MeteoAlarm learns this phone’s address if opened" />
          {#each countries as c (c)}
            <a href={meteoalarmPage(c)} target="_blank" rel="noreferrer" data-meteoalarm={c}>MeteoAlarm, {c}</a>
          {/each}
        {/if}
      </div>
    </Slot>
  {/if}

  <Slot k="Your points">
    <div data-area-points>
      {#if points.length === 0}
        <Readout value="None yet" tone="cold" sub="words about places, for your team’s watch" />
      {:else}
        <ul class="list">
          {#each points as p (p.id)}
            <li data-point={p.id} data-point-sent={p.sent !== null}>
              <span class="name">{p.tag}</span>
              {#if p.text}<span class="modes">{p.text}</span>{/if}
              <span class="far">{p.sent !== null ? 'sent to your watch' : canSend ? 'waiting for signal' : 'kept on this phone, not sent yet'}</span>
              <button onclick={() => onremove(p.id)} aria-label="Remove this point">Remove</button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if !dropping}
        <button onclick={() => (dropping = true)} disabled={!canDrop} data-point-start>{canDrop ? 'Drop a point at the middle of the map' : 'Open Streets to drop a point'}</button>
      {:else}
        <fieldset class="drop" data-point-form>
          <legend>What is there</legend>
          <div class="words">
            {#each SPOT_WORDS as w (w)}
              <label><input type="radio" name="spot-word" value={w} bind:group={tag} /> {w}</label>
            {/each}
          </div>
          <label class="text">A line, if you want <input type="text" maxlength={SPOT_TEXT_MAX} bind:value={text} autocomplete="off" /></label>
          <button onclick={drop} disabled={tag === ''} data-point-drop>Drop it</button>
          <button onclick={() => (dropping = false)}>Cancel</button>
          {#if dropFailed}<span data-point-failed><Readout value="Not dropped" tone="warn" sub={dropFailed} /></span>{/if}
        </fieldset>
      {/if}
    </div>
  </Slot>

  <p class="credit" data-area-sources>{sourcesLine}{header.pack ? `; streets ${header.pack.credit}` : ''}</p>
</section>

<style>
  .area {
    display: grid;
    gap: 0.25rem;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.35rem;
  }
  .list li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
  }
  .far,
  .modes,
  .credit {
    color: var(--t-muted, #8a8f98);
    font-size: 0.85em;
  }
  .drop {
    display: grid;
    gap: 0.5rem;
    border: 1px solid var(--t-muted, #8a8f98);
    padding: 0.5rem;
  }
  .words {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
  }
  .text {
    display: grid;
    gap: 0.25rem;
  }
  button,
  a {
    min-height: 44px;
  }
</style>
