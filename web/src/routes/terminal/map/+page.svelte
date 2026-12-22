<script lang="ts">
  /**
   * The live map: blips for the people out, and where somebody is going (the owner's map decisions,
   * 2026-11-03).
   *
   * On the phone or laptop holding the watch, everybody on its board who shares where they are; on an
   * operator's phone, themselves, the peers they paired with who share, and their destination. Nobody
   * else, ever, and never anybody being served [invariant 1]. Drawn by this app as a radar, which needs
   * no tiles and no network; turn-by-turn is the phone's own map app, handed a pin [map.md §2].
   */
  import { onMount, untrack } from 'svelte';
  import { page } from '$app/state';
  import { Panel, Slot, Readout } from '$lib/components/panel';
  import Radar from '$lib/components/map/Radar.svelte';
  import { ageWords, freshness, operatorBlips, ownFix, watchBlips, type Blip, type Destination } from '$lib/map/blips';
  import { bearing, compassPoint, metresApart, middle, turning, type LatLon } from '$lib/map/geometry';
  import { frameBlips, type Frame, type FramePoint, type Size } from '$lib/map/framing';
  import { canDrawStreets } from '$lib/map/webgl';
  import { directionsTo } from '$lib/map/directions';
  import { compass } from '$lib/map/compass.svelte';
  import { placeById } from '$lib/map/places';
  import { board } from '$lib/terminal/board.svelte';
  import { watchKey } from '$lib/terminal/watch-key';
  import { presence, type PeerPresence } from '$lib/terminal/presence.svelte';
  import { position } from '$lib/terminal/position.svelte';
  import { operator } from '$lib/terminal/session.svelte';
  import { distance } from '$lib/terminal/lookup';
  import { ago } from '$lib/terminal/heard-copy';
  import { areaAt, areasAt, offersAt, saveArea, savedAreas, savedAt, STREET_AREAS, STREETS_COVER, type StreetArea } from '$lib/map/tiles';
  import { OPENFREEMAP } from '$lib/outside';
  import type { Streets, PackArchive } from '$lib/grid/layers/streets';
  // Types only: the area's code arrives by import() once the screen mounts, so first paint is unchanged.
  import type { KeptArea, PackState } from '$lib/areas/store';
  import type { DroppedPoint } from '$lib/areas/points';
  import type { WarningsCopy } from '$lib/areas/warnings';

  let watching = $state(false);
  let ready = $state(false);
  let nowS = $state(Math.floor(Date.now() / 1000));
  let destination = $state<Destination | null>(null);
  let selected = $state<string | null>(null);
  let following = $state<string | null>(null);
  /** The person moved the streets themselves while following: the camera holds still until Follow again. */
  let followPaused = $state(false);
  let compassOn = $state(false);

  onMount(() => {
    // Reloaded on this screen mid-patrol, the phone follows where it is again [session `resume`].
    operator.resume();
    watching = watchKey() !== null;
    if (watching) board.start();
    else presence.start();
    const id = page.url.searchParams.get('place');
    if (id) {
      void placeById(id).then((d) => {
        destination = d;
        if (d) selected = d.id;
      });
    }
    // Asked before anything is drawn or offered: a phone that cannot draw streets is not offered them to save (M10).
    if (!canDrawStreets()) streetsFailed = true;
    ready = true;
    const ticking = setInterval(() => (nowS = Math.floor(Date.now() / 1000)), 5_000);
    return () => {
      clearInterval(ticking);
      if (!watching) presence.stop();
      compass.stop();
    };
  });

  const blips = $derived<Blip[]>(
    !ready
      ? []
      : watching
        ? watchBlips(board.entriesAt(nowS), [...board.distress, ...board.waiting]).map((b) => ({ ...b, trail: board.trailOf(b.id, nowS) }))
        : // Everybody heard tonight, not only those heard in the last three minutes: a phone that stopped stays where it was, hollow, with its time (map audit LC4).
          operatorBlips(position.current, nowS, presence.lastHeard, (p) => presence.stateOf(p as PeerPresence, nowS), destination)
  );
  /*
   * The mission area this phone holds, if it joined a team that has one [$lib/areas/store]: kept in the
   * Wipeable tier, drawn only here, never sent. Read once the screen mounts.
   */
  let mission = $state<(KeptArea & { expired: boolean }) | null>(null);
  let packState = $state<PackState>({ state: 'none' });
  let points = $state<DroppedPoint[]>([]);
  let warningsCopy = $state<WarningsCopy | null>(null);
  let canSend = $state(false);
  let areaBox = $state<[number, number, number, number] | null>(null);
  let AreaPanel = $state<typeof import('$lib/components/map/AreaPanel.svelte').default | null>(null);
  // The team's area code is one entry, loaded once the screen mounts and only then [$lib/areas/team].
  const teamArea = () => import('$lib/areas/team');
  const areas = async () => (await teamArea()).store;
  const pointsModule = async () => (await teamArea()).points;

  const me = $derived(blips.find((b) => b.kind === 'self') ?? null);
  /**
   * This phone's own fix, when it is refused, not coming, or old: said in so many words, since the
   * page read none of it and drew *You* where the phone had been as if it were there now (map audit
   * LC3). The operator's own: the watch's map draws nobody as *You*.
   */
  const own = $derived(
    watching ? null : ownFix({ denied: position.denied, unavailable: position.unavailable, at: me?.at ?? null }, nowS)
  );
  const followed = $derived(following ? (blips.find((b) => b.id === following) ?? null) : null);
  /** With nobody on the map yet, a team's area still opens on its middle. */
  const areaMiddle = $derived<LatLon | null>(areaBox ? { lat: (areaBox[1] + areaBox[3]) / 2, lon: (areaBox[0] + areaBox[2]) / 2 } : null);
  const centre = $derived<LatLon | null>(followed ?? me ?? middle(blips) ?? areaMiddle);
  const inBox = (p: LatLon | null, b: readonly [number, number, number, number] | null | undefined, pad = 0) =>
    !!p && !!b && p.lon >= b[0] - pad && p.lon <= b[2] + pad && p.lat >= b[1] - pad && p.lat <= b[3] + pad;
  const chosen = $derived(selected ? (blips.find((b) => b.id === selected) ?? null) : null);
  /** Nearest the middle first: on a phone, whoever is closest to you. */
  const listed = $derived(centre ? [...blips].sort((a, b) => metresApart(centre!, a) - metresApart(centre!, b)) : blips);
  const way = $derived(me && chosen && chosen.id !== me.id ? bearing(me, chosen) : null);
  /** Go's arrow, carried on from its last turn so it never spins the long way round past north [turning]. */
  const turnArrow = turning();
  const arrow = $derived(turnArrow(way === null ? null : way - (compassOn && compass.heading !== null ? compass.heading : 0)) ?? 0);

  function deselect() {
    selected = null;
    following = null;
    followPaused = false;
  }
  function follow(id: string) {
    if (following === id && !followPaused) following = null;
    else {
      following = id;
      followPaused = false;
    }
  }

  /*
   * Where the streets open, and what Show everyone shows [$lib/map/framing]: everybody where they can
   * all be read at once; where they cannot, every Distress and the nearest to it, so a Distress is
   * never opened off screen (audit M7). On a phone, the person holding it, and where they are going,
   * in place of a Distress.
   */
  const isDistress = (b: Blip) => b.asking === 'distress' || b.state === 'distress';
  const framePoints = (bs: readonly Blip[]): FramePoint[] =>
    bs.map((b) => ({ lat: b.lat, lon: b.lon, must: isDistress(b) || b.kind === 'self' || b.kind === 'place' }));
  const frameFor = (size: Size, everyone = false): Frame | null => frameBlips(framePoints(untrack(() => blips)), size, { everyone });
  /** Fewer than everybody in view, said so, with the way to the rest; gone once the map is moved. */
  let framed = $state<{ shown: number; of: number } | null>(null);
  /** The person has moved the streets themselves since they opened: nothing reframes them unasked but a new Distress. */
  let cameraTouched = false;
  function frameOn(s: Streets, everyone = false) {
    const f = frameFor(s.size(), everyone);
    if (!f) return;
    s.view(f);
    framed = f.shown < f.of ? { shown: f.shown, of: f.of } : null;
  }
  function showEveryone() {
    if (!streets) return;
    frameOn(streets, true);
    followPaused = true;
  }

  async function useCompass() {
    compassOn = await compass.start();
  }
  const ageOf = (b: Blip) => ageWords(b, nowS);
  const stateWord = (b: Blip) => (b.asking === 'distress' ? 'Distress' : b.state === 'overdue' ? 'past their time' : b.asking === 'assist' ? 'Assist' : null);

  /*
   * Two views of the same blips: streets, drawn by MapLibre from our own extracts, where this phone can
   * draw them and an extract covers where everybody is; the radar everywhere else, and whenever asked.
   */
  let view = $state<'streets' | 'radar'>('streets');
  let streetsEl = $state<HTMLDivElement | null>(null);
  let streets = $state<Streets | null>(null);
  /** No WebGL2: this phone cannot draw streets at all [$lib/map/webgl]. */
  let streetsFailed = $state(false);
  /**
   * The engine or the streets could not be reached, which with no signal is what happens, whatever the
   * browser says: `navigator.onLine` reads true on a jammed cell, and under the suite's own offline. The
   * radar until they can be, asked again in the background so the view does not flicker.
   */
  let unreachable = $state(false);
  /** The areas saved on this phone, by id; null until the cache has been read. */
  let saved = $state<string[] | null>(null);
  let saving = $state<string | null>(null);
  let saveFailed = $state<string | null>(null);
  /*
   * With no signal, an area not saved has no streets to draw, so the radar shows the same blips rather
   * than a blank map that looks like a broken one (the stint's UX fallbacks, 2026-11-03).
   */
  // Read as the screen starts, not once it has mounted: opened with no signal, the streets began
  // loading before the screen knew, failed, and said they could not be drawn here at all [scenarios.spec.ts].
  let online = $state(typeof navigator === 'undefined' || navigator.onLine);
  const mb = (a: StreetArea) => Math.round(a.bytes / 1_000_000);
  /**
   * The areas the map opens in: where everybody is, or wherever this phone is. Every one whose box holds
   * it, since the boxes overlap and each has the streets there; named by the deepest [tiles.ts areasAt].
   */
  const hereAreas = $derived(centre ? areasAt(centre) : []);
  const here = $derived(hereAreas[0] ?? null);
  const hereNames = $derived(hereAreas.map((a) => a.name).join(' or '));
  /** A saved area with the streets here, whichever borough its box is more in: Manhattan saved has the Financial District. */
  const savedHere = $derived(centre && saved !== null ? savedAt(centre, saved) : null);
  /** The team's own street map, saved whole on this phone and covering where the map opens. */
  const teamPack = $derived(mission?.area.area.pack ?? null);
  const inPack = $derived(packState.state === 'saved' && inBox(centre, teamPack?.bbox));
  /**
   * Inside the team's area OpenFreeMap is not offered at all: it would learn which streets of the area
   * this phone looks at, which is the one thing the area's sealing exists to keep [what-leaves.md].
   */
  const inTeamArea = $derived(mission !== null && inBox(centre, areaBox, 0.2));
  const inStreets = $derived(here !== null || inPack);
  const hereSaved = $derived(savedHere !== null || inPack);
  /** Every area that would have the streets here, when none saved does: the deepest first, not one guessed. */
  const offers = $derived(centre && saved !== null && !inPack && !streetsFailed ? offersAt(centre, saved) : []);
  /**
   * OpenFreeMap's streets, where ours stop, chosen for this visit to the map and never stored, so a
   * reload asks nobody. Its requests say where you are looking, and the screen says so first
   * [what-leaves.md; outside.ts OPENFREEMAP].
   */
  let elsewhere = $state(false);
  const drawStreets = $derived(view === 'streets' && ((inStreets && (hereSaved || online)) || (elsewhere && !inTeamArea)) && !streetsFailed && !unreachable);
  /** Whether the streets on screen were drawn with the team's pack in them: when it lands later, they are drawn again. */
  let mountedWithPack = false;

  const hasCentre = $derived(centre !== null);
  $effect(() => {
    if (!drawStreets || !streetsEl || streets || !hasCentre) return;
    /*
     * Where to open, read once and not followed: this read the centre itself, so every position heard
     * while the engine was still loading started another map and threw the last away — nine engines
     * built on a phone for one screen as a busy board's positions came in [watch-map.spec.ts]. Where
     * the blips go after is the draw's and the follow's.
     */
    const at = untrack(() => centre)!;
    const el = streetsEl;
    let gone = false;
    void (async () => {
      if (!canDrawStreets()) {
        streetsFailed = true;
        return;
      }
      try {
        const [{ mountStreets }, blobs] = await Promise.all([import('$lib/grid/layers/streets'), savedAreas()]);
        saved = [...blobs.keys()];
        const pack = untrack(() => (inPack ? teamPack : null));
        const packSource = pack ? await (await areas()).areaPackSource() : null;
        const packs: PackArchive[] = pack && packSource ? [{ id: 'team', bbox: pack.bbox, maxzoom: pack.maxzoom, source: packSource }] : [];
        mountedWithPack = packs.length > 0;
        const source =
          areaAt(at) || packs.length > 0
            ? ({ kind: 'ours', areas: STREET_AREAS, saved: blobs, packs } as const)
            : ({ kind: 'openfreemap', style: OPENFREEMAP.style } as const);
        cameraTouched = false;
        const made = await mountStreets(el, {
          source,
          centre: at,
          opening: (size) => frameFor(size),
          onselect: (id) => (selected = id),
          ondeselect: deselect,
          ongesture: () => {
            followPaused = true;
            cameraTouched = true;
            framed = null;
          }
        });
        if (gone) made.destroy();
        else {
          // Everybody heard while the engine loaded, unless the person has already moved the map.
          if (!cameraTouched) frameOn(made);
          streets = made;
        }
      } catch {
        unreachable = true;
      }
    })();
    return () => {
      gone = true;
    };
  });
  $effect(() => {
    if (!drawStreets && streets) {
      streets.destroy();
      streets = null;
    }
  });
  $effect(() => {
    streets?.draw(blips, (b) => freshness(b, nowS), selected, me);
  });
  $effect(() => {
    streets?.area(mission?.area ?? null, points);
  });
  // The team's map finished saving while other streets were on screen: draw them again, with it.
  $effect(() => {
    if (inPack && streets && !mountedWithPack) {
      streets.destroy();
      streets = null;
    }
  });
  $effect(() => {
    if (streets && followed && !followPaused) streets.follow(followed);
  });
  /*
   * A Distress heard while the streets are open, and off the screen: the camera goes to it, as it would
   * have opened, once. Following stops for it; Follow again picks it back up.
   */
  const distressSeen = new Set<string>();
  $effect(() => {
    const s = streets;
    const asking = blips.filter(isDistress);
    if (!s) return;
    const fresh = asking.filter((b) => !distressSeen.has(b.id));
    for (const b of fresh) distressSeen.add(b.id);
    if (fresh.some((b) => !s.shows(b))) {
      frameOn(s);
      followPaused = true;
    }
  });
  onMount(() => {
    let unwatch: (() => void) | null = null;
    let gone = false;
    void (async () => {
      const loaded = await teamArea();
      const [store, pts, warn] = [loaded.store, loaded.points, loaded.warnings];
      if (gone) return;
      // A pack left behind by a wipe in a tab that never loaded the area goes now.
      await store.sweep();
      // A member's points go to the watch from here; the team's area comes if the join had no signal.
      const wire = await import('$lib/terminal/internal/team-area');
      await wire.wireTeamPoints();
      void wire.arriveTeamArea().catch(() => {});
      const { areaBounds } = loaded;
      unwatch = store.watchArea((kept, pack) => {
        mission = kept;
        areaBox = kept ? areaBounds(kept.area) : null;
        packState = pack;
      });
      points = pts.keptPoints();
      canSend = pts.canSend();
      AreaPanel = loaded.AreaPanel;
      const state = await store.readPackState();
      // A download cut last time carries on from where it stopped, in the background.
      if (store.keptArea()?.area.area.pack && state.state !== 'saved' && navigator.onLine) void store.fetchAreaPack();
      warningsCopy = await warn.warningsCopy();
    })();
    return () => {
      gone = true;
      unwatch?.();
    };
  });

  async function retryPack() {
    void (await areas()).fetchAreaPack();
  }
  function frameArea() {
    view = 'streets';
    if (areaBox) streets?.frame(areaBox);
  }
  async function dropAt(tag: string, text: string): Promise<string | null> {
    if (!streets || !mission) return 'open Streets first';
    const pts = await pointsModule();
    const at = streets.middle();
    const got = pts.dropPoint({ ...at, tag, text, area: mission.area.area.id });
    if (!got.ok) return got.why;
    points = pts.keptPoints();
    // Shown as sent once a relay took it, not only on the next visit.
    void pts.sendKept().then(() => (points = pts.keptPoints()));
    return null;
  }
  async function removeAt(id: string) {
    const pts = await pointsModule();
    pts.removePoint(id);
    points = pts.keptPoints();
  }
  let dropResult = $state<string | null>(null);

  onMount(() => {
    void savedAreas().then((m) => (saved = [...m.keys()]));
    online = navigator.onLine;
    const on = () => {
      online = true;
      unreachable = false;
    };
    const off = () => (online = false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // Whether the streets can be reached again, asked quietly: the view changes only once they can.
    const retry = setInterval(() => {
      if (unreachable) void import('$lib/grid/layers/streets').then((m) => m.preload()).then((ok) => ok && (unreachable = false)).catch(() => {});
    }, 30_000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      clearInterval(retry);
      streets?.destroy();
    };
  });

  async function save(a: StreetArea) {
    saving = a.id;
    saveFailed = null;
    try {
      if (await saveArea(a)) {
        saved = [...(saved ?? []), a.id];
        // And the engine that draws them, for a night the map is first opened with no signal.
        void import('$lib/grid/layers/streets').then((m) => m.preload()).catch(() => {});
        const blob = (await savedAreas()).get(a.id);
        if (blob) streets?.saved(a, blob);
      } else saveFailed = a.id;
    } finally {
      saving = null;
    }
  }
</script>

<svelte:head>
  <title>Map · Field Terminal</title>
  <meta name="description" content="Where the people out are, and the way to them." />
</svelte:head>

<header>
  <p class="eyebrow"><a href={watching ? '/terminal/watch/' : '/terminal/'}>← {watching ? 'Watch' : 'Status'}</a></p>
  <h1>Map</h1>
</header>

<section data-live-map data-mode={watching ? 'watch' : 'operator'}>
  {#if ready && own}
    <Slot k="Position"><span data-own-fix><Readout value={own.value} tone={own.tone} sub={own.sub} /></span></Slot>
  {/if}
  {#if !ready}
    <Slot k="Map"><Readout value="Loading" tone="cold" /></Slot>
  {:else if (blips.length === 0 && !mission) || !centre}
    <Slot k="Map">
      <span data-map-empty>
        <Readout value="Nobody to show" tone="cold" sub={watching ? 'nobody on the board shares where they are' : 'nobody you paired with shares where they are'} />
      </span>
    </Slot>
  {:else}
    <div class="views" role="group" aria-label="View">
      <button aria-pressed={view === 'streets'} onclick={() => (view = 'streets')} data-view="streets">Streets</button>
      <button aria-pressed={view === 'radar'} onclick={() => (view = 'radar')} data-view="radar">Radar</button>
      {#if drawStreets && streets && blips.length > 1}
        <button class="everyone" onclick={showEveryone} data-show-everyone>Show everyone</button>
      {/if}
    </div>
    {#if drawStreets}
      <!-- MapLibre draws into the inner box, whose classes are its own: Svelte set the outer one's, and took MapLibre's away. -->
      <div class="streets" data-streets data-drawn={streets !== null}>
        <div bind:this={streetsEl} style="position: absolute; inset: 0;"></div>
        {#if !streets}<div class="loading" data-streets-loading><Readout value="Loading" tone="cold" sub="the street map" /></div>{/if}
      </div>
      {#if framed && streets}
        <!-- A readout, not a sentence: what the opening frame holds, and the control beside it brings in the rest [panel.md]. -->
        <Slot k="In view"><span data-framed><Readout value="{framed.shown} of {framed.of}" tone="neutral" sub={watching ? 'the Distress first, then nearest' : 'you first, then nearest'} /></span></Slot>
      {/if}
    {:else}
      <Radar {blips} {centre} {selected} heading={compassOn ? compass.heading : null} now={nowS} onselect={(id) => (selected = id)} />
    {/if}
    <Slot k="Streets">
      <span data-streets-state>
        {#if streetsFailed}
          <!-- Before anything else: a phone that cannot draw streets has none to choose between or save. -->
          <Readout value="Cannot draw them here" tone="warn" sub="this phone has no WebGL2, so no streets to draw or save; the radar shows the same" />
        {:else if view === 'streets' && inPack}
          <Readout value="Your team’s map" tone="good" sub={`saved on this phone, streets of ${teamPack?.built}`} />
        {:else if view === 'streets' && !inStreets && inTeamArea}
          <Readout value="Not saved yet" tone="warn" sub="your team’s map is saving; the radar until then" />
        {:else if view === 'streets' && !inStreets && elsewhere}
          <Readout value="From OpenFreeMap" tone="warn" sub="it sees the streets you look at" />
        {:else if view === 'streets' && !inStreets}
          <Readout value="Not here" tone="cold" sub={`${STREETS_COVER} only; the radar shows the rest`} />
        {:else if here && hereSaved}
          <Readout value="Saved on this phone" tone="good" sub={`${(savedHere ?? here).name}, ${(savedHere ?? here).built}`} />
        {:else if here && (!online || unreachable)}
          <Readout value="Not saved" tone="warn" sub={`${hereNames}: no signal, so the radar`} />
        {:else if here}
          <Readout value="Not saved" tone="neutral" sub={`${hereNames}, read from navcom.app while there is signal`} />
        {/if}
      </span>
      {#if view === 'streets' && !inStreets && !elsewhere && !inTeamArea && !streetsFailed}
        <!-- Said before the press, as every outside ask here is: who learns what. -->
        <button onclick={() => (elsewhere = true)} data-openfreemap>Streets from OpenFreeMap</button>
        <span data-openfreemap-cost><Readout value="OpenFreeMap" tone="neutral" sub="learns this phone’s address and which streets you look at" /></span>
      {/if}
      {#each offers as a (a.id)}
        <button onclick={() => save(a)} disabled={saving !== null} data-save-streets={a.id}>{saving === a.id ? 'Saving…' : `Save ${a.name} for tonight · ${mb(a)} MB`}</button>
      {/each}
      {#if saveFailed}<span data-save-failed><Readout value="Not saved" tone="warn" sub="try again with signal" /></span>{/if}
      {#if here && saved !== null && !streetsFailed}
        <!-- The rest of the city, for a phone that patrols two boroughs or a laptop holding the watch for all of them. -->
        <details class="areas" data-street-areas>
          <summary>Other areas</summary>
          {#each STREET_AREAS.filter((a) => !offers.includes(a)) as a (a.id)}
            <div class="area" data-area={a.id}>
              <span>{a.name} · {mb(a)} MB</span>
              {#if saved.includes(a.id)}
                <span data-area-saved>Saved</span>
              {:else}
                <button onclick={() => save(a)} disabled={saving !== null}>{saving === a.id ? 'Saving…' : 'Save'}</button>
              {/if}
            </div>
          {/each}
        </details>
      {/if}
    </Slot>

    {#if mission && AreaPanel}
      <AreaPanel
        kept={mission}
        pack={packState}
        from={me ? { lat: me.lat, lon: me.lon, mine: true } : centre ? { ...centre, mine: false } : null}
        {points}
        canDrop={streets !== null && drawStreets}
        {canSend}
        warnings={warningsCopy}
        now={nowS * 1000}
        onframe={frameArea}
        onretry={retryPack}
        ondrop={(tag, text) => {
          dropResult = null;
          void dropAt(tag, text).then((why) => (dropResult = why));
          return null;
        }}
        onremove={(id) => void removeAt(id)}
      />
      {#if dropResult}<span data-point-failed><Readout value="Not dropped" tone="warn" sub={dropResult} /></span>{/if}
    {/if}

    {#if chosen}
      <Panel label={chosen.label}>
        {#if chosen.team}<Slot k="Team"><Readout value={chosen.team} verbatim tone="neutral" /></Slot>{/if}
        {#if stateWord(chosen)}<Slot k="Now"><Readout value={stateWord(chosen)!} tone={chosen.asking === 'distress' ? 'alarm' : 'warn'} /></Slot>{/if}
        {#if me && way !== null}
          <Slot k="Distance"><span data-go-distance><Readout value={distance(metresApart(me, chosen))} tone="neutral" sub={compassPoint(way)} /></span></Slot>
          <Slot k="Way">
            <span class="arrow" data-go-arrow style="transform: rotate({arrow}deg)">↑</span>
            {#if compass.supported && !compassOn}<button onclick={useCompass} data-use-compass>Use compass</button>{/if}
          </Slot>
        {/if}
        <Slot k="Heard">
          <Readout
            value={ageOf(chosen) ?? (chosen.kind === 'place' ? 'a place on record' : 'unknown')}
            tone={freshness(chosen, nowS) === 'stale' ? 'warn' : 'neutral'}
            sub={chosen.precision_m > 0 ? `within ${distance(chosen.precision_m)}` : null}
          />
        </Slot>
      </Panel>
      <div class="acts">
        <button data-follow onclick={() => follow(chosen.id)} aria-pressed={following === chosen.id && !followPaused}>
          {following === chosen.id ? (followPaused ? 'Follow again' : 'Stop following') : 'Follow'}
        </button>
        <button data-deselect onclick={deselect}>Close</button>
        {#if chosen.kind !== 'self'}
          <!-- Turn-by-turn is the phone's own map app: tapped, never automatic, and never with a referrer. -->
          {#each directionsTo(chosen, chosen.kind === 'place' ? chosen.label : null) as h (h.label)}
            <a href={h.href} target="_blank" rel="noreferrer" data-directions={h.label}>{h.label}</a>
          {/each}
        {/if}
      </div>
    {/if}

    <ul class="blips" data-blip-list>
      {#each listed as b (b.id)}
        <li data-listed={b.id} data-state={b.asking ?? b.state ?? b.kind}>
          <button onclick={() => (selected = b.id)} aria-pressed={selected === b.id}>{b.label}</button>
          {#if b.team}<span class="team">{b.team}</span>{/if}
          {#if me && b.id !== me.id}<span class="far">{distance(metresApart(me, b))}</span>{/if}
          {#if ageOf(b)}<span class="age">{ageOf(b)}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  /* A column that can shrink: an unbroken callsign in the list below widened the map past the screen. */
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.9rem; }
  .views { display: flex; gap: 0.4rem; }
  .views button { min-height: 2.4rem; font-size: 0.85rem; padding: 0 0.8rem; border-color: var(--t-line); color: var(--t-faint); }
  .views button[aria-pressed='true'] { border-color: var(--t-ink); color: var(--t-ink); }
  .views .everyone { margin-inline-start: auto; color: var(--t-muted); }
  .streets { position: relative; overflow: hidden; width: 100%; height: min(70vh, 36rem); min-height: 20rem; border: 1px solid var(--t-line); }
  .streets .loading { position: absolute; inset: 0; margin: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; font: 0.8rem var(--font-mono); color: var(--t-muted); }
  /* MapLibre's own controls, in the terminal's colours: white boxes are the brightest thing on a dark street. */
  .streets :global(.maplibregl-ctrl-group) { background: var(--t-raised); border: 1px solid var(--t-line); box-shadow: none; }
  .streets :global(.maplibregl-ctrl-group button + button) { border-top-color: var(--t-line); }
  .streets :global(.maplibregl-ctrl-icon) { filter: invert(0.85); }
  .streets :global(.maplibregl-ctrl-attrib) { background: var(--t-ground); color: var(--t-muted); font: 0.62rem var(--font-mono); }
  .streets :global(.maplibregl-ctrl-attrib a) { color: var(--t-muted); }
  .streets :global(.maplibregl-ctrl-attrib-button) { filter: invert(0.85); background-color: transparent; }
  .acts { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .acts a { font-size: 0.85rem; }
  .arrow { display: inline-block; font-size: 1.6rem; line-height: 1; transition: transform 0.25s; }
  .blips { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.3rem; }
  .blips li > * { min-width: 0; overflow-wrap: anywhere; }
  .blips li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; font-family: var(--font-mono); font-size: 0.72rem; color: var(--t-muted); }
  .blips li button { min-height: 2.4rem; max-width: 100%; overflow-wrap: anywhere; font-size: 0.85rem; padding: 0 0.8rem; }
  .blips li[data-state='distress'] button { border-color: var(--t-alarm); color: var(--t-alarm); }
  .blips li[data-state='overdue'] button { border-color: var(--t-oncall); }
  .areas summary { cursor: pointer; font-size: 0.85rem; color: var(--t-muted); min-height: 2.4rem; display: flex; align-items: center; }
  .area { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; font-family: var(--font-mono); font-size: 0.72rem; color: var(--t-muted); padding: 0.2rem 0; }
  .area button { min-height: 2.4rem; font-size: 0.8rem; padding: 0 0.8rem; }
</style>
