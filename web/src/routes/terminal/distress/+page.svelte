<script lang="ts">
  /**
   * Distress.
   *
   * Three rules shape this screen and none of them are negotiable:
   *
   *  - It is **always deliberate** [invariant 3]. Nothing here fires on a timer, a missed
   *    window or inactivity, which is why sending is a hold rather than a tap.
   *  - It **terminates in a human, or says it could not** [invariant 2]. Every attempt is
   *    on screen, including the ones that never left the phone — and when the watch says
   *    nobody can be reached, that is shown the moment it arrives, in the watch's own words.
   *  - An agent is **never the sole responder** [invariant 5]. An agent answering is shown
   *    as "getting through", not as help. The watch's own escalation ladder is neither a
   *    person nor an agent, and is shown as the watch.
   *
   * Stopping is a hold too, as long as sending. The screen is kept lit while it sends, so it can
   * be in a pocket lit, and a stop that was one tap could be made by the pocket. Sending is never
   * made harder than it was: the same hold, from the same place.
   */
  import { onDestroy } from 'svelte';
  import { retiredWatch } from '$lib/terminal/config';
  import { operator } from '$lib/terminal/session.svelte';
  import { heard } from '$lib/terminal/heard.svelte';
  import { HeardSlot } from '$lib/components/heard';
  import { pulse } from '$lib/terminal/haptic';
  import { Slot, Elapsed, Readout, Action } from '$lib/components/panel';
  import { screenOn } from '$lib/terminal/screen-on.svelte';
  import { gotOut, yourStop } from '$lib/terminal/distress-stop.svelte';
  import { unreachableLine } from '$lib/terminal/distress-clock';
  import {
    callLink,
    distressMessage,
    loadContact,
    smsLink,
    type EmergencyContact
  } from '$lib/terminal/contact';
  import { onMount } from 'svelte';

  const HOLD_MS = 1200;

  let text = $state('');
  let holdStart = $state<number | null>(null);
  let progress = $state(0);
  let frame: number | null = null;
  /**
   * Whether there is anywhere to send this.
   *
   * Read after mount, and it never gates the button. A prerendered page must render some
   * default, and both are wrong: defaulting to "armed" briefly promises what it cannot do,
   * and defaulting to "disarmed" briefly refuses a real emergency during hydration. Letting
   * the press always register removes the choice — the operator's action is never swallowed,
   * and what actually happened is reported the instant they let go.
   */
  let hasWatch = $state(true);
  /** Added, and unreachable from this page: not the same thing as never added. */
  let stranded = $state(false);
  /** Retired by one of its holders: nothing goes there from this phone [config.ts]. */
  let retired = $state(false);
  let contact = $state<EmergencyContact | null>(null);
  let callsign = $state<string | null>(null);
  /**
   * Set once this phone's own state has been read. The count below is about a watch, and a page
   * prerendered for everybody must not show it to an operator who has none [relay-lists §7].
   */
  let mounted = $state(false);
  /**
   * The count this phone already holds, aged on screen [relay-lists §7]. This screen opens no read
   * of its own: `raiseDistress` opens one when a `Distress` starts, only where it goes, and the
   * slot moves with it.
   */
  let nowMs = $state(Date.now());
  let aging: ReturnType<typeof setInterval> | null = null;
  /**
   * Whether this browser can keep the screen lit, read after mount: the prerendered page says only
   * what is true everywhere, and adds *it stays lit by itself* where it is.
   */
  let screenKept = $state(false);

  onMount(() => {
    hasWatch = operator.hasWatch;
    stranded = operator.watchStranded;
    screenKept = screenOn.supported;
    retired = retiredWatch() !== null;
    mounted = true;
    aging = setInterval(() => (nowMs = Date.now()), 15_000);
    contact = loadContact();
    // The early block has done its job. Svelte's version carries the written message and
    // the full wording; leaving both would show the same person twice.
    document.getElementById('reach-early')?.remove();
    callsign = operator.callsign;
  });

  /**
   * Rebuilt on every render rather than captured once, so the time in the message is the
   * time they tapped rather than the time the screen opened.
   */
  const personalMessage = $derived(
    distressMessage({ callsign, area: operator.session?.area ?? null, at: new Date() })
  );

  const phases = $derived(operator.distress);
  const acknowledged = $derived(
    phases.find((p) => p.phase === 'acknowledged') as
      | Extract<(typeof phases)[number], { phase: 'acknowledged' }>
      | undefined
  );

  /**
   * A person answered an **earlier** Distress from this operator — not this one [#0].
   *
   * The watch holds a person's answer for a while and repeats it to a new Distress from the same
   * phone. A run that started after that answer — the app reopened or the phone wiped once that
   * ladder was over, or a new emergency — never sent, or joined, the one they answered. It used to
   * close this run under "Answered" and "Wren has it", though the watch had not escalated this
   * Distress. Shown as what it is, by name and in the watch's words, with the sending still going:
   * only a person answering this one ends it. The latest, because the watch's words say how long
   * ago. (A run started while that ladder was still paging is told it joined it, and ends on the
   * person's answer as its own — core's `sendDistressUntilAcknowledged`.)
   */
  const earlier = $derived.by(() => {
    for (let i = phases.length - 1; i >= 0; i--) {
      const p = phases[i];
      if (p.phase === 'acknowledged-earlier') return p;
    }
    return undefined;
  });

  /**
   * **An answer that says a person has it, which this phone cannot attribute** [G3].
   *
   * The watch names who may end a `Distress`: its executor's own key, or its holders' own
   * signatures. This answer came from neither — the watch key alone, which the daemon beside the
   * agent holds, and so does everybody who ever held the watch. It may be true: a squad member's
   * phone that has not taken the update answers this way. So it is said as it was said, by name and
   * in their words, and **never as "has it"**: the sending goes on, and if the operator can reach
   * that person another way, they should. The latest, as the watch's reports are.
   */
  const unconfirmed = $derived.by(() => {
    for (let i = phases.length - 1; i >= 0; i--) {
      const p = phases[i];
      if (p.phase === 'human-unconfirmed') return p;
    }
    return undefined;
  });

  /**
   * The watch said nobody can be reached — and once it has, that stays said.
   *
   * The ladder's own word, shown when it arrives. Until this existed it was filed under "an
   * agent answered" with its text thrown away, and an operator with nobody on call was told
   * something was still happening for ten minutes.
   *
   * It used to go by the latest report, so a fresh ladder paging again hid it. The phone now
   * sends again as soon as a ladder runs out, so the next ladder's "Paging Wren." arrives within
   * a second and took the panel with it. A watch that has already failed to raise anyone for one
   * whole ladder has not made anybody more likely to come by trying again; the list below says it
   * is trying.
   */
  const watchSaidNobody = $derived.by(() => {
    for (let i = phases.length - 1; i >= 0; i--) {
      const p = phases[i];
      if (p.phase === 'watch-exhausted') return p;
    }
    return undefined;
  });

  /**
   * The device worked out that nobody is coming.
   *
   * This does not mean the sending stopped — it has not, and only the operator can stop it.
   * It means enough time has passed that a working watch would already have said so, and
   * the phone is the only thing left able to tell the operator that.
   */
  const nobodyAnswering = $derived(phases.some((p) => p.phase === 'nobody-answering'));

  /**
   * This run ended because the person here held to stop it, and not some other way [`distress-stop`].
   * Then the watch still sees it, and the words after it say so.
   */
  const stoppedHere = $derived(!operator.distressRunning && yourStop.was(operator.distressRaisedAt));
  const reachedOut = $derived(gotOut(phases));

  /** The stop, held. Recorded before it is made, so the words after it never show the old ones. */
  function stopHere() {
    yourStop.record(operator.distressRaisedAt);
    operator.standDownDistress();
  }

  /**
   * Words from the watch, bounded.
   *
   * Anybody holding the watch key can put text here, and this is the screen nobody reads
   * calmly. Long enough for every sentence the ladder actually sends; short enough that a
   * paragraph cannot push the stand-down control off the screen.
   */
  const WATCH_TEXT_MAX = 280;
  const clip = (s: string | null | undefined): string | null =>
    s ? (s.length > WATCH_TEXT_MAX ? `${s.slice(0, WATCH_TEXT_MAX - 1)}…` : s) : null;

  /*
   * The fill is animation; the firing is a timer.
   *
   * Driving completion from `requestAnimationFrame` means the act only happens if frames are
   * delivered — and rAF is throttled hard, or paused outright, in a backgrounded or
   * power-saving page. **A hold that needs animation frames to complete can fail on a phone in
   * low power mode**, which is the phone this is written for. Found when a handover test
   * failed only under parallel load; it is not a test problem.
   */
  let doneAt: ReturnType<typeof setTimeout> | null = null;

  function tick() {
    if (holdStart === null) return;
    progress = Math.min((Date.now() - holdStart) / HOLD_MS, 1);
    frame = requestAnimationFrame(tick);
  }

  function press() {
    if (operator.distressRunning) return;
    pulse('tap');
    holdStart = Date.now();
    frame = requestAnimationFrame(tick);
    doneAt = setTimeout(() => release(true), HOLD_MS);
  }

  function release(complete = false) {
    if (frame !== null) cancelAnimationFrame(frame);
    if (doneAt !== null) clearTimeout(doneAt);
    frame = null;
    doneAt = null;
    holdStart = null;
    progress = 0;
    // It is away. Somebody holding a phone in the dark under stress should not have to look
    // at the screen to learn that the hold took.
    if (complete) pulse('committed');
    if (complete) operator.raiseDistress(text.trim());
  }

  /**
   * Space or Enter holds it from a keyboard or a switch, as a finger does; the key's own repeat is the
   * same press. It was pointer-only, so somebody who cannot use a touchscreen could not send.
   */
  const holdKey = (e: KeyboardEvent) => e.key === ' ' || e.key === 'Enter';
  function keydown(e: KeyboardEvent) {
    if (!holdKey(e)) return;
    e.preventDefault();
    if (!e.repeat && holdStart === null) press();
  }
  function keyup(e: KeyboardEvent) {
    if (!holdKey(e)) return;
    e.preventDefault();
    release();
  }

  onDestroy(() => {
    if (aging !== null) clearInterval(aging);
    if (frame !== null) cancelAnimationFrame(frame);
    // Found in robustness audit: this cleared the animation frame but never doneAt, so a
    // hold interrupted by navigation before the threshold completed still fired release(true)
    // seconds later — starting a Distress the operator never actually held for, from a
    // screen they had already left. Distinct from the rule below: this is a hold that was
    // abandoned before completing, not a send already underway.
    if (doneAt !== null) clearTimeout(doneAt);
    // Deliberately does NOT cancel a running Distress. Navigating away is not standing down,
    // and the send outlives this screen.
  });

  /** A relay by its host, which is what a person can recognise. */
  const host = (url: string): string => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };

  function describe(p: (typeof phases)[number]): string {
    switch (p.phase) {
      case 'sending': return `Attempt ${p.attempt} — sending`;
      case 'also-sending': return `Attempt ${p.attempt} — also sending to ${p.relays.map(host).join(', ')}`;
      case 'sent': return `Attempt ${p.attempt} — left the phone`;
      // "Never left the phone" was untrue of a relay that refused it, or took it and confirmed too
      // late; the attempt's account says which [G3 phase 1].
      // Refused for this phone's clock: the cause in plain words, and what helps, where more than one
      // relay's word says so; each relay's own words otherwise [`distress-clock.ts`].
      case 'unreachable': return unreachableLine(p);
      case 'accounted': {
        const of = p.took.length + p.refused.length + p.unconfirmed.length + p.unreached.length;
        const heard = p.heard ? `, the watch heard on ${p.heard.length}` : '';
        const unsure = p.unconfirmed.length > 0 ? `; ${p.unconfirmed.length} did not confirm and may have it` : '';
        return `Attempt ${p.attempt} — taken by ${p.took.length} of ${of} relays${heard}${unsure}`;
      }
      case 'no-answer': return `Attempt ${p.attempt} — sent, no answer`;
      // Not "no answer": nothing was listening, so an answer may have come and gone [G3 phase 1].
      case 'could-not-hear': return `Attempt ${p.attempt} — could not hear: no relay was listening for an answer`;
      case 'listening-nowhere':
        return `Listening on no relay: ${p.relays.map((r) => `${host(r.url)} (${clip(r.reason) ?? 'no reason'})`).join(', ')}`;
      case 'listening-again': return `Listening again on ${p.relays.map(host).join(', ')}`;
      case 'agent-holding': return `Attempt ${p.attempt} — an agent answered. Still looking for a human`;
      case 'watch-status':
      case 'watch-exhausted':
        // Marked when it was not signed by whoever runs the ladder: said as said, never relied on.
        return `Attempt ${p.attempt} — the watch${p.unconfirmed ? ' (unconfirmed)' : ''}: ${clip(p.response.text) ?? 'no detail'}`;
      case 'human-unconfirmed':
        return (
          `Attempt ${p.attempt} — ${p.response.responder?.callsign ?? 'Someone'} says they have ` +
          `${p.earlier ? 'an earlier Distress' : 'it'}; this phone cannot confirm that. Still sending`
        );
      case 'nobody-answering':
        return (
          `${Math.round(p.elapsedMs / 60000)} minutes, no human. Still sending` +
          (p.couldNotHear ? `; this phone could not hear for ${p.couldNotHear.attempts} of ${p.couldNotHear.of} attempts` : '')
        );
      case 'acknowledged-earlier':
        return `Attempt ${p.attempt} — ${p.response.responder?.callsign ?? 'A person'} answered an earlier Distress, not this one`;
      case 'acknowledged': return `${p.response.responder?.callsign ?? 'A human'} has it`;
    }
  }
</script>

<svelte:head>
  <title>Distress · Field Terminal</title>
  <meta name="description" content="Raise distress." />
</svelte:head>

<!--
  The hold that sends, once and again: the same control, the same time and the same code, so sending
  again is never easier by accident in a pocket, and never harder than the first time.
-->
{#snippet sendHold(label: string, name: string, small: boolean)}
  <!-- A hold rather than a tap: fast enough under stress, hard to do by accident in a pocket. -->
  <button
    class="raise"
    class:small
    aria-label={name}
    style="--fill: {progress * 100}%"
    oncontextmenu={(e) => e.preventDefault()}
    onpointerdown={press}
    onpointerup={() => release()}
    onpointerleave={() => release()}
    onpointercancel={() => release()}
    onkeydown={keydown}
    onkeyup={keyup}
    onblur={() => release()}
  >
    <span>{progress > 0 ? 'Keep holding…' : label}</span>
  </button>
{/snippet}

<header>
  <p class="eyebrow"><a href="/terminal/">← Status</a></p>
  <h1>Distress</h1>
</header>

<!--
  Filled by the inline script in app.html, before the bundle arrives, and removed by
  `onMount` below once Svelte's own version is on the screen. Deliberately outside every
  `{#if}`: it has to be in the prerendered HTML, because the whole point is that it works
  when nothing has run yet.

  Two copies never show at once -- this one is `hidden` until the script finds a contact, and
  gone by the time the app can render its own.
-->
<section class="person" id="reach-early" hidden>
  <h2>Your person</h2>
  <div class="reach" id="reach-now"></div>
  <p class="cost">You press send.</p>
</section>

{#if contact}
  <!--
    First on the screen, always. For an operator with no watch this is the entire safety
    net, and for one with a watch it is still the fastest thing on the page — a person who
    already knows them, reachable in one tap, while the ladder does whatever it can.
  -->
  <section class="person" data-contact>
    <h2>Your person</h2>
    <div class="reach">
      <a class="action urgent" href={smsLink(contact, personalMessage)}>Text {contact.label}</a>
      <a class="action urgent" href={callLink(contact)}>Call {contact.label}</a>
    </div>
    <p class="cost">Written for you. You press send.</p>
  </section>
{/if}

{#if !hasWatch}
  <!-- Said before the button as well as after, because reading it first is better than
       finding out by holding it. The button still works: see the note on `hasWatch`. -->
  <section data-no-watch>
    <p class="error">
      <strong>There is nowhere to send this.</strong>
      {#if stranded && !retired}Your watch's relays can't be reached. <a href="/terminal/setup/#relays">Fix them</a>.{:else if !retired}No watch is added.{/if}
    </p>
    {#if retired}
      <!-- Retired by a holder [config.ts]: a readout, and the way to the new code. -->
      <Slot k="Watch"><span data-watch-moved><Readout value="Moved" tone="warn" sub="scan its new code" /></span></Slot>
      <a href="/terminal/setup/">Setup</a>
    {/if}
    <!--
      Peers named, because "raise nobody" is true and the person most likely to read past it
      is the one who has paired with somebody. Pairing is mutual *visibility* — a peer sees
      that you are out and that you are past the time you gave. It is not a channel, and
      there is no way to reach one deliberately: the app holds no number for them.

      Stated whether or not this operator has peers yet, so the limit is known before
      somebody pairs rather than discovered after — the same reason unpairing is explained
      above the pairing form.

      The sentence stays on the screen and what pairing *is* moves behind the disclosure. A
      browser test reads this block with `toContainText`, which resolves `textContent` and so
      sees a closed `<details>` too — but it is here for the operator, not the test, and the
      part that changes what they should do next is the first line.
    -->
    <p class="cost"><strong>Peers you have paired with are not told either.</strong></p>
    {#if !contact}
      <p class="cost"><a href="/terminal/setup/#person">Add someone you would call</a>.</p>
    {/if}
    <!--
      One disclosure for the block, not one per paragraph.

      The first version of this conversion gave each moved paragraph its own `Why`, which read
      on the screen as two collapsed accordions stacked with a heading's worth of space between
      them -- fewer words and a worse screen, on the one page nobody is reading calmly. The
      count is not the goal; what a person meets is.
    -->
  </section>
{/if}

{#if mounted && hasWatch && !stranded}
  <!-- Where the watch was last heard, with its age, before and while it sends. -->
  <div data-heard-held>
    <HeardSlot held={heard.last} {nowMs} />
  </div>
{/if}

{#if !operator.distressRunning && phases.length === 0}
  <section>
    <!--
      This paragraph is why `Why` belongs here and not around the person block above.

      The capability it backs is *"Your person, before the app loads"*, and `capabilities.test`
      reads the **prerendered** HTML for its claim. Moving it up beside the Text and Call
      buttons put it inside `{#if contact}`, which is null at prerender -- so the one sentence
      promising that calling works before the app does had itself stopped appearing until the
      app did. A `<details>` here still prerenders its contents, so the claim is in the page
      whether or not anybody opens it.
    -->
    <!-- One line, so the hold sits higher on a small phone. -->
    <label for="d">Words, if you can <span class="opt">(optional)</span></label>
    <input id="d" type="text" bind:value={text} placeholder="two of them, heading east" autocomplete="off" />
  </section>

  {@render sendHold('Hold to send', 'Hold to send Distress', false)}

  <!--
    "Keeps sending until a human answers" was true only while this page kept running: the
    retrying lives in timers in this page, so closing it ends it, and a locked iPhone or a
    backgrounded Android tab pauses or throttles it. Below the hold, so the hold is higher;
    still before anything is sent. The screen is kept lit while it sends, where the browser
    can [`screen-on.svelte.ts`], and the sentence says so only there.
  -->
  <p class="cost" data-keeps-sending>
    Keeps sending until a person answers, while this screen is open.{#if screenKept}{' '}It stays lit by itself.{/if}
  </p>
{/if}

{#if phases.length > 0}
  <section
    class="live nc-panel"
    class:acked={!!acknowledged}
    data-distress={acknowledged ? 'acknowledged' : operator.distressRunning ? 'running' : 'stopped'}
  >
    <header class="nc-panel-head">
      <h2 class="nc-panel-label">Distress</h2>
      <span class="nc-panel-post">
        {acknowledged ? 'Answered' : operator.distressRunning ? 'Sending' : 'Stopped'}
      </span>
    </header>
    <div class="nc-panel-slots">
      {#if operator.distressRaisedAt !== null}
        <!--
          The one readout this screen never had: how long this has been going.

          It climbs and never arrives, because `RESPONSE_WINDOW.distress` is null — a Distress
          has no window and does not expire. A bar that emptied would say the signal resolves
          itself, and a Distress that appears to resolve itself is the silent failure
          invariant 2 exists to forbid. Nothing closes this except a person.
        -->
        <Slot k="Running">
          <Elapsed since={Math.floor(operator.distressRaisedAt / 1000)} label="Raised" />
        </Slot>
      {/if}
      {#if operator.distressRunning}
        <!--
          Whether the screen will stay lit while this sends. An iPhone locks itself after 30 seconds by
          default, and a locked page stops sending; a screen kept on by the browser does not lock.
        -->
        <Slot k="Screen">
          <span data-distress-screen={screenOn.state}>
            {#if screenOn.state === 'kept'}
              <Readout value="Kept on" tone="good" />
            {:else if screenOn.state === 'refused' || screenOn.state === 'unsupported'}
              <Readout value="May sleep" tone="warn" sub="tap it now and then" />
            {:else}
              <Readout value="—" tone="cold" />
            {/if}
          </span>
        </Slot>
      {/if}
      <!-- The newest attempt is said as it arrives, to somebody who cannot look at the screen. -->
      <ol aria-live="polite" aria-relevant="additions">
        {#each phases as p, i (i)}
          <li class={p.phase}>{describe(p)}</li>
        {/each}
      </ol>
    </div>
  </section>

  <!--
    Above the attempt list and above the stand-down control, because it is the only thing on
    this screen that changes what the operator should do next.
  -->
  {#if (watchSaidNobody || nobodyAnswering) && !acknowledged}
    <section class="nobody" role="alert" data-nobody-answering data-watch-exhausted={watchSaidNobody ? 'true' : undefined}>
      <h2>Nobody is coming</h2>
      {#if watchSaidNobody}
        <p><strong>The watch couldn't reach anyone.</strong> Assume no one is on their way.</p>
        {#if clip(watchSaidNobody.response.text)}
          <p class="cost">In the watch's words: <q>{clip(watchSaidNobody.response.text)}</q></p>
        {/if}
        <p class="cost">Still sending.</p>
      {:else}
        <p>No answer in time. <strong>Assume no one is on their way.</strong></p>
        <p class="cost">Still sending.</p>
      {/if}
    </section>
  {/if}

  <!--
    Not "has it", not "Answered", not the station colour: the person answered a Distress this one
    never sent or joined, and the watch has not escalated this one. The watch's own words say when
    the earlier answer was given and what happens next, and the sending below goes on.
  -->
  {#if earlier && !acknowledged}
    <section class="earlier" data-acknowledged-earlier>
      <p>
        <strong>{earlier.response.responder?.callsign ?? 'Someone'}</strong> acknowledged an earlier
        Distress from you, not this one.
      </p>
      {#if clip(earlier.response.text)}<p class="cost">{clip(earlier.response.text)}</p>{/if}
    </section>
  {/if}

  <!--
    Said, and never as "has it": nothing this phone can name stands behind it, so the sending goes
    on. Not the station colour, and not "Answered".
  -->
  {#if unconfirmed && !acknowledged}
    <section class="earlier" data-human-unconfirmed>
      <p>
        <strong>{unconfirmed.response.responder?.callsign ?? 'Someone'}</strong> says they have
        {unconfirmed.earlier ? 'an earlier Distress from you' : 'it'}. This phone cannot confirm who
        sent that, so it is still sending.
      </p>
      {#if clip(unconfirmed.response.text)}<p class="cost">{clip(unconfirmed.response.text)}</p>{/if}
      <p class="cost">If you can reach them another way, do.</p>
    </section>
  {/if}

  {#if acknowledged}
    <section class="answered" role="alert">
      <p><strong>{acknowledged.response.responder?.callsign ?? 'A human'}</strong> has it.</p>
      {#if acknowledged.response.text}<p>{acknowledged.response.text}</p>{/if}
      {#if acknowledged.by === 'watch-key'}
        <!-- The old rule, kept for a box handed over before it named its escalation key, and said. -->
        <p class="cost" data-unattributed>
          This watch doesn't name its escalation key, so this could be the agent.
        </p>
      {/if}
    </section>
  {:else if operator.distressRunning}
    <section>
      <!--
        The panel header directly above already reads `Sending`, so "still going" was the
        third thing on the screen saying so. What is left is the part a readout cannot carry:
        this does not time out, and it goes only while NavCom is open.
      -->
      <p class="cost"><strong>Keep NavCom open.</strong> Sending stops if it is closed.</p>
      <!--
        A hold, as long as sending's. The screen is lit in a pocket while this sends, and a stop
        that was one tap could be made by the pocket.
      -->
      <div class="stand-down" data-stand-down>
        <Action label="Hold to stop — I am safe" holdingLabel="Keep holding…" hold={HOLD_MS} tone="warn" onfire={stopHere} />
      </div>
    </section>
  {:else}
    <section>
      {#if stoppedHere}
        <!--
          Stopped here, and only here: nothing goes to the watch, which still sees the Distress and
          will try to reach them [invariant 2]. Said, so a mistaken Distress is followed by an
          answer to whoever calls, not by silence.
        -->
        <div class="stopped" data-stopped="here" role="status">
          <h2>Stopped on this phone.</h2>
          {#if reachedOut}
            <p><strong>The watch still sees your Distress.</strong> Someone on watch will try to reach you: answer them.</p>
          {:else}
            <p>No relay confirmed taking it. If the watch has it, someone will try to reach you: answer them.</p>
          {/if}
          <p class="cost">If it was a mistake, tell them with <a href="/terminal/query/">Query</a>.</p>
        </div>
      {:else}
        <p class="error" data-stopped="ended">
          <strong>Stopped. Nobody answered.</strong> Anyone already paged wasn't told it stopped.
        </p>
      {/if}
      {@render sendHold('Hold to send again', 'Hold to send Distress again', true)}
    </section>
  {/if}
{/if}

{#if operator.error}
  <p class="error">{operator.error}</p>
{/if}

<style>
  .opt { color: var(--t-faint); font-size: .8rem; }
  input { margin-top: .4rem; }

  .raise {
    position: relative; overflow: hidden;
    min-height: 6rem; font-size: 1.3rem; letter-spacing: .04em;
    border-color: var(--t-dark); color: var(--t-dark); background: var(--t-sunk);
    text-transform: uppercase; touch-action: none; -webkit-user-select: none; user-select: none;
    -webkit-touch-callout: none;
  }
  .raise.small { min-height: 3.5rem; font-size: 1.05rem; }
  /* Fills as the hold completes, so the operator can see how much longer to press. */
  .raise::before {
    content: ''; position: absolute; inset: 0 auto 0 0; width: var(--fill, 0%);
    background: var(--t-dark); opacity: .28;
  }
  .raise span { position: relative; }

  .live { border: 2px solid var(--t-dark); padding: 1rem; }
  .live.acked { border-color: var(--t-station); }
  ol {
    list-style: none; margin: 0; padding: 0;
    display: flex; flex-direction: column; gap: .35rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88rem;
    color: var(--t-muted); line-height: 1.4;
  }
  li.unreachable { color: var(--t-dark); }
  li.agent-holding { color: var(--t-oncall); }
  /*
   * The watch speaking, at full weight. Its reports include "every channel failed" and "nobody
   * could be paged", which escalation.spec requires the operator be told plainly -- not in the
   * muted grey of a routine attempt line.
   */
  li.watch-status { color: var(--t-ink); }
  li.watch-exhausted { color: var(--t-dark); font-weight: 650; }
  li.nobody-answering { color: var(--t-dark); font-weight: 650; }
  /* Somebody, about something else: the colour of "getting through", never of "has it". */
  li.acknowledged-earlier { color: var(--t-oncall); }
  li.human-unconfirmed { color: var(--t-oncall); }
  .earlier { border: 2px solid var(--t-oncall); background: var(--t-raised); padding: 1rem 1.1rem; }
  .earlier p { color: var(--t-ink); }

  .person { border: 2px solid var(--t-station); background: var(--t-raised); padding: 1rem 1.1rem; }
  .person h2 { color: var(--t-station); }
  /*
   * Text and Call side by side while both fit, one above the other when they do not. Two fixed columns
   * could not shrink below their longest word and padding, so at large text a person saved under a long
   * name pushed the whole screen sideways (388 px on a 360 px phone), and the brightness toggle, fixed
   * to that wider page, past the edge with it. A name with no space to break at still wraps.
   */
  .reach { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: .5rem; margin-bottom: .6rem; }
  .reach :global(.action) { width: 100%; overflow-wrap: anywhere; }
  .urgent { border-color: var(--t-station); color: var(--t-station); }

  .nobody { border: 2px solid var(--t-dark); background: var(--t-sunk); padding: 1rem 1.1rem; }
  .nobody h2 { color: var(--t-dark); font-size: 1.1rem; letter-spacing: .02em; }
  li.acknowledged { color: var(--t-station); font-size: 1rem; }

  .answered p { color: var(--t-ink); font-size: 1.1rem; }
  .stand-down { margin-top: .6rem; width: 100%; }
  /* Not the alarm: the person is safe here. The watch's colour, because it is the watch that acts next. */
  .stopped { border: 2px solid var(--t-oncall); background: var(--t-raised); padding: 1rem 1.1rem; margin-bottom: .8rem; }
  .stopped h2 { color: var(--t-oncall); font-size: 1.1rem; letter-spacing: .02em; }
  .stopped p { color: var(--t-ink); }
</style>
