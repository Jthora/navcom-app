<script lang="ts">
  /**
   * The radar: where everybody is from the middle, by bearing and distance, drawn by this app with no
   * tiles and no network (2026-11-03). The map's fallback when there are no streets to draw, and on
   * its own the view that answers *which way, how far* in a crowd where the streets are shut.
   *
   * North up, or heading up where the phone has a compass. Every blip says how old it is: fading from a
   * minute, then hollow once nothing has been heard for five, with the time it was last heard beside its
   * name [invariant 7; blips.ts BLIP_STALE_SECONDS].
   *
   * A Distress is the exception, and comes first: never faded and never hollow, its colour and ring set
   * on the marks themselves, where no rule in the sheet can restyle them; an old one's ring is broken,
   * and its time is beside its name [blips.ts inDistress].
   */
  import { freshness, inDistress, ringOf, stampOf, trailLine, type Blip } from '$lib/map/blips';
  import { hitRadius, metresApart, onRadar, ringsFor, type LatLon } from '$lib/map/geometry';
  import { distance } from '$lib/terminal/lookup';

  let {
    blips,
    centre,
    selected = null,
    heading = null,
    now,
    onselect
  }: {
    blips: Blip[];
    centre: LatLon;
    selected?: string | null;
    heading?: number | null;
    now: number;
    onselect: (id: string) => void;
  } = $props();

  const R = 92;
  const rings = $derived(ringsFor(Math.max(0, ...blips.map((b) => metresApart(centre, b)))));
  const outer = $derived(rings[rings.length - 1]!);
  const k = $derived(R / outer);
  const turn = $derived(heading ?? 0);

  // Past the last ring, held at its edge, still saying which way.
  const place = (b: LatLon): { x: number; y: number } => onRadar(centre, b, heading, k, R);
  const initials = (team: string | null) => (team ? team.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() : '');
  const mid = $derived(blips.find((b) => b.kind === 'self'));
  /**
   * How wide the radar is drawn, so each blip's tap target is 24 CSS px across at any size (WCAG 2.5.8).
   * Its precision disc was the target, up to the radar's whole radius, so overlapping 500 m discs took
   * taps meant for the blips under them (map audit RC41).
   */
  let width = $state(0);
  const hit = $derived(hitRadius(width));
</script>

<svg class="radar" viewBox="-100 -100 200 200" role="group" aria-label="Radar" data-radar data-heading-up={heading !== null} bind:clientWidth={width}>
  {#each rings as ring, i (ring)}
    <circle class="ring" r={(R * ring) / outer} />
    <text class="ring-label" x="2" y={-(R * ring) / outer + 5}>{distance(ring)}</text>
    {#if i === 0}<circle class="hub" r="1.2" />{/if}
  {/each}
  <g transform="rotate({-turn})"><text class="north" x="0" y={-R - 2} text-anchor="middle">N</text></g>
  {#if selected && mid}
    {@const s = blips.find((b) => b.id === selected)}
    {#if s && s.id !== mid.id}
      {@const p = place(s)}
      <line class="go" x1="0" y1="0" x2={p.x} y2={p.y} />
    {/if}
  {/if}
  <!-- How far each may be from where it is drawn: decoration under every blip, never a target nor a node of its own. -->
  <g class="spreads" aria-hidden="true" pointer-events="none">
    {#each blips.filter((b) => ringOf(b) !== null) as b (b.id)}
      {@const p = place(b)}
      <circle class="spread" data-spread={b.id} cx={p.x} cy={p.y} r={Math.min(R, (ringOf(b) ?? 0) * k)} />
    {/each}
  </g>
  {#each blips.filter((b) => b.trail && b.trail.length > 0) as b (b.id)}
    <!-- The last ten minutes, on the watch only, under every blip. -->
    <polyline class="trail" data-trail={b.id} points={trailLine(b).map((t) => { const q = place(t); return `${q.x},${q.y}`; }).join(' ')} />
  {/each}
  {#each blips as b (b.id)}
    {@const p = place(b)}
    {@const f = freshness(b, now)}
    {@const stamp = stampOf(b, f, now)}
    {@const alarm = inDistress(b)}
    <g
      class="blip"
      transform="translate({p.x} {p.y})"
      data-blip={b.id}
      data-kind={b.kind}
      data-state={b.state ?? b.kind}
      data-fresh={f}
      data-alarm={alarm || undefined}
      data-selected={b.id === selected}
      role="button"
      tabindex="0"
      aria-label={`${b.label}${b.team ? `, ${b.team}` : ''}`}
      onclick={() => onselect(b.id)}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselect(b.id)}
    >
      <circle class="hit" r={hit} />
      {#if b.kind === 'place'}
        <rect class="mark" x="-3" y="-3" width="6" height="6" />
      {:else}
        <circle class="mark" r={b.kind === 'self' ? 2.6 : 3.4} style:fill={alarm ? 'var(--t-alarm)' : undefined} />
      {/if}
      {#if b.asking === 'distress'}<circle class="alarm" r="6" style:stroke="var(--t-alarm)" data-broken={f === 'stale' || undefined} />{/if}
      <text class="label" x="5.5" y="1.8">{b.label}{#if b.team}<tspan class="team" dx="1.6">{initials(b.team)}</tspan>{/if}{#if stamp}<tspan class="when" dx="1.6" data-stamp>{stamp}</tspan>{/if}</text>
    </g>
  {/each}
</svg>

<style>
  .radar { width: 100%; max-width: 32rem; aspect-ratio: 1; display: block; margin-inline: auto; background: var(--t-sunk); border: 1px solid var(--t-line); }
  .ring { fill: none; stroke: var(--t-line-strong); stroke-width: 0.4; }
  .trail { fill: none; stroke: var(--t-ink); stroke-width: 0.9; stroke-opacity: 0.45; stroke-linecap: round; stroke-linejoin: round; }
  .hub { fill: var(--t-faint); }
  .ring-label, .north { fill: var(--t-faint); font: 4px var(--font-mono); }
  .north { fill: var(--t-muted); font-size: 5px; }
  .go { stroke: var(--t-ink); stroke-width: 0.6; stroke-dasharray: 2 1.5; }
  .blip { cursor: pointer; outline: none; }
  .blip .mark { fill: var(--t-station); stroke: var(--t-ground); stroke-width: 0.8; }
  .blip[data-kind='self'] .mark { fill: var(--t-ink); }
  .blip[data-kind='place'] .mark { fill: none; stroke: var(--t-ink); stroke-width: 1; }
  .blip[data-state='overdue'] .mark { fill: var(--t-oncall); }
  /* Its colour is on the element, for a Distress; an old one is broken into eight, each wider than the whole ring's stroke. */
  .blip .alarm { fill: none; stroke-width: 0.8; }
  .blip .alarm[data-broken] { stroke-width: 1.4; stroke-dasharray: 2.356 2.356; }
  .spread { fill: var(--t-station); fill-opacity: 0.08; stroke: var(--t-station); stroke-opacity: 0.3; stroke-width: 0.3; }
  /* Painted, so it takes the tap, and drawn in nothing. */
  .blip .hit { fill: transparent; stroke: none; }
  .blip[data-fresh='aging']:not([data-alarm]) { opacity: 0.7; }
  .blip[data-fresh='stale']:not([data-alarm]) .mark { fill: var(--t-ground); stroke: var(--t-muted); stroke-width: 1; }
  .blip[data-fresh='stale']:not([data-alarm]) { opacity: 0.6; }
  .blip[data-selected='true'] .mark, .blip:focus-visible .mark { stroke: var(--t-ink); stroke-width: 1.4; }
  .label { fill: var(--t-ink); font: 4.4px var(--font-mono); }
  .label .team, .label .when { fill: var(--t-muted); }
</style>
