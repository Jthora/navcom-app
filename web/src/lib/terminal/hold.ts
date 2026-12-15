/**
 * A press that has to be held, as a timer and nothing else.
 *
 * The act happens only once the press has been held for the whole time; letting go early, sliding
 * off, a cancelled pointer or the control losing focus does nothing at all. That is what makes an
 * act deliberate rather than a brush of a pocket: taking the watch, wiping, and stopping a
 * `Distress` [invariant 3].
 *
 * **The firing is a timer, never animation frames**, which a backgrounded or power-saving page
 * throttles or pauses: a hold that needs frames to complete can fail on the phone this is written
 * for. Whatever draws the fill runs beside this and decides nothing.
 *
 * **A keyboard holds too** [NA-ux P1-3]: Space or Enter pressed starts it and released lets go, with
 * the key's own auto-repeat ignored. A switch or a keyboard on a holder's laptop could not take the
 * watch before this, because the hold listened for pointers only.
 */

export interface Hold {
  /** True from the press until it fires or is let go. */
  readonly holding: boolean;
  /** A pointer went down. Ignored while already holding. */
  press(): void;
  /** Let go, early or late: early does nothing, and after it fired there is nothing to undo. */
  release(): void;
  /** A key went down. True when it is this hold's key, so the caller stops the browser's own act. */
  keydown(e: { key: string; repeat?: boolean }): boolean;
  /** A key came up. True when it is this hold's key. */
  keyup(e: { key: string }): boolean;
  /** Nothing armed is left behind: for a control taken off the screen mid-hold. */
  dispose(): void;
}

export interface HoldOptions {
  /** How long, in milliseconds, read at each press. */
  ms: () => number;
  /** The act. Called once per completed hold, and never for a short one. */
  fire: () => void;
  /** The press began: for the haptic pulse and the fill. */
  onstart?: () => void;
  /** The press ended, `complete` when it fired. Called before `fire`. */
  onend?: (complete: boolean) => void;
}

const isHoldKey = (key: string): boolean => key === ' ' || key === 'Enter' || key === 'Spacebar';

export function holdFor(o: HoldOptions): Hold {
  let armed: ReturnType<typeof setTimeout> | null = null;
  let byKey = false;

  function end(complete: boolean): void {
    if (armed === null) return;
    clearTimeout(armed);
    armed = null;
    byKey = false;
    o.onend?.(complete);
    if (complete) o.fire();
  }

  const hold: Hold = {
    get holding() {
      return armed !== null;
    },
    press() {
      if (armed !== null) return;
      armed = setTimeout(() => end(true), o.ms());
      o.onstart?.();
    },
    release() {
      end(false);
    },
    keydown(e) {
      if (!isHoldKey(e.key)) return false;
      // A held key repeats its keydown: that is the same press, not another one.
      if (!e.repeat && armed === null) {
        hold.press();
        byKey = armed !== null;
      }
      return true;
    },
    keyup(e) {
      if (!isHoldKey(e.key)) return false;
      if (byKey) end(false);
      return true;
    },
    dispose() {
      if (armed !== null) clearTimeout(armed);
      armed = null;
      byKey = false;
    }
  };
  return hold;
}
