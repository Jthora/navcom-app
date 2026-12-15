<script lang="ts">
  /**
   * The one lit control.
   *
   * Rule 5. Fifteen controls of equal weight is a menu; a panel has one action lit and
   * everything else recessed to a rail.
   *
   * ## Hold
   *
   * `hold` makes it a threshold: the action fires only after the press has been held for its
   * full duration, and releasing early cancels with nothing done. That is for acts that are
   * deliberate and hard to undo — taking the watch, standing down, wiping.
   *
   * The hold logic exists **twice** in this application already, hand-rolled on the wipe screen
   * and again on distress. This is the one implementation, so those two can be converted onto
   * it rather than a third being written. A second implementation of a rule is how the two
   * drift apart.
   *
   * ## Tap
   *
   * An ordinary tap acts on the click, not the press. It acted on the press, so whatever the
   * press put on the screen was under the finger when the same tap's click arrived: "Take part"
   * opened the two visibility choices, and the click landed on "Everyone", publishing an open claim
   * the operator never chose -- and by touch, the sealed choice could not be reached at all. A
   * click is also what a keyboard, a switch and a screen reader send; a press never was [audit
   * 11.S]. The haptic pulse stays on the press, where the hand is.
   */
  import { onDestroy } from 'svelte';
  import { pulse } from '$lib/terminal/haptic';
  import type { Tone } from '$lib/terminal/panel';
  import { holdFor } from '$lib/terminal/hold';

  let {
    label,
    tone = 'neutral',
    hold = 0,
    holdingLabel = 'Keep holding…',
    disabled = false,
    href = null,
    onfire = null
  }: {
    label: string;
    tone?: Tone;
    /** Milliseconds. Zero means an ordinary tap. */
    hold?: number;
    holdingLabel?: string;
    disabled?: boolean;
    /**
     * Renders a link instead of a button.
     *
     * An action that goes somewhere should be a link: it opens in a new tab, it is announced
     * as a link, and it works before this screen's JavaScript has run — which matters here,
     * because every terminal screen is prerendered and tappable before it hydrates.
     */
    href?: string | null;
    onfire?: (() => void) | null;
  } = $props();

  let fill = $state(0);
  let holding = $state(false);
  let frame: number | null = null;
  let started: number | null = null;

  /*
   * The fill is animation; the firing is a timer. They are separate on purpose.
   *
   * Driving completion from `requestAnimationFrame` means the act only happens if frames are
   * delivered — and rAF is throttled hard, or paused outright, in a backgrounded or
   * power-saving page. A threshold that needs animation frames to complete is one that can
   * fail on a phone in low power mode, which is the phone this is written for.
   *
   * So the deadline is a `setTimeout` that does not care whether anything was painted, and the
   * frame loop only moves the bar. The timer is `$lib/terminal/hold`, where a test can hold it.
   */
  function tick() {
    if (started === null) return;
    fill = Math.min(1, (Date.now() - started) / hold);
    frame = requestAnimationFrame(tick);
  }

  const timer = holdFor({
    ms: () => hold,
    onstart: () => {
      pulse('tap');
      holding = true;
      started = Date.now();
      frame = requestAnimationFrame(tick);
    },
    onend: (complete) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      started = null;
      holding = false;
      fill = 0;
      // The threshold fired. Told to the hand, so nobody has to look down to know the hold took.
      if (complete) pulse('committed');
    },
    fire: () => onfire?.()
  });

  function press() {
    if (disabled) return;
    if (!hold) {
      // Confirmation of the press, in the moment of the press. The act itself waits for the click.
      pulse('tap');
      return;
    }
    timer.press();
  }

  /** Space or Enter holds a hold, from a keyboard or a switch [NA-ux P1-3]. A tap control keeps the browser's own. */
  function keydown(e: KeyboardEvent) {
    if (!hold || disabled) return;
    if (timer.keydown(e)) e.preventDefault();
  }
  function keyup(e: KeyboardEvent) {
    if (!hold) return;
    if (timer.keyup(e)) e.preventDefault();
  }

  // Found in robustness audit: this component had no unmount cleanup at all. A hold armed
  // by press() is a real setTimeout in the global queue, not tied to this component's
  // lifetime -- navigating away mid-hold (interrupted before the threshold) left it armed,
  // and it fired seconds later regardless. Used with `hold` for panic wipe and taking over
  // a watch, where a fire nobody is looking at the screen for is not a small thing.
  onDestroy(() => {
    if (frame !== null) cancelAnimationFrame(frame);
    timer.dispose();
  });
</script>

{#if href}
  <a class="nc-act" data-act data-tone={tone} {href}>
    <span class="nc-act-label">{label}</span>
  </a>
{:else}
  <button
    class="nc-act"
    data-act
    data-tone={tone}
    data-holding={holding ? 'true' : undefined}
    data-hold={hold ? '' : undefined}
    {disabled}
    style="--fill: {fill}"
    oncontextmenu={(e) => hold && e.preventDefault()}
    onpointerdown={press}
    onclick={() => !hold && !disabled && onfire?.()}
    onpointerup={() => hold && timer.release()}
    onpointerleave={() => hold && timer.release()}
    onpointercancel={() => hold && timer.release()}
    onkeydown={keydown}
    onkeyup={keyup}
    onblur={() => hold && timer.release()}
  >
    {#if hold}<span class="nc-act-fill"></span>{/if}
    <span class="nc-act-label">{holding ? holdingLabel : label}</span>
  </button>
{/if}
