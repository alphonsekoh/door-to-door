"use client";

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

/* Where the page and every panel's body were scrolled, to tell whether the member has moved on. */
type Scrolled = { page: number; bodies: [HTMLElement, number][] };

function scrolledNow(): Scrolled {
  return {
    page: window.scrollY,
    bodies: Array.from(document.querySelectorAll<HTMLElement>("[data-sheet-body]"), (body) => [
      body,
      body.scrollTop,
    ]),
  };
}

const STILL = 2;

function movedSince(at: Scrolled | null): boolean {
  if (at === null) return false;
  return (
    Math.abs(window.scrollY - at.page) > STILL ||
    // A sheet closed since reads 0, which is not the member scrolling.
    at.bodies.some(([body, top]) => body.isConnected && Math.abs(body.scrollTop - top) > STILL)
  );
}

/*
 * A button disabled while its request is out loses focus: the browser moves
 * it to the page, and leaves it there whatever the answer (R-200, R-213). A
 * keyboard member then starts again from the top. This gives it back, the
 * rule #211 set on sign-in (D-208-3), on success as well as refusal
 * (D-233-2).
 *
 * `notePress()` goes at the press, before anything is disabled; it notes the
 * button the press focused, and a tap on an iPhone focuses none. `giveBack()`
 * goes on every outcome, beside the update that re-enables the button. As
 * that is drawn, focus goes back to the button only if it is still on the
 * page: never out of where the member has put it since, nor off a sheet's
 * panel. Everything outside the top modal is inert, so the page is the only
 * place outside one that focus can fall to.
 *
 * Where the button has left with its form or been replaced by a sentence,
 * the optional `fallback` takes focus instead, then is brought into view
 * with `nearest` (D-233-4): it took the place of what left.
 *
 * `{ scroll: false }` leaves the fallback where it is: an end line replaces
 * the button that read the rows now above it, and a scroll would carry the
 * member past them (D-300-8).
 *
 * A press that noted no button (an iPhone tap focuses nothing) gets no
 * focus, but a fallback that is drawn is still brought into view with
 * `nearest`: where the opener was might have been under the nav or off the
 * screen, and the sentence that replaced it would be cut off or unseen.
 *
 * That scroll is made only if neither the page nor a panel has scrolled
 * since the press: a member who read on during a slow answer is not carried
 * back to a sentence now above the screen (#155).
 *
 * Without a scroll for a kept button, ahead of the refusal's own scroll into
 * view (D-208-4): call this above the layout effect that does it.
 */
export function usePressFocus(): {
  notePress: () => void;
  /* Whether the page or a panel has scrolled since the press (or the last `rebase`). */
  moved: () => boolean;
  /* Takes the present scroll as the one the press was made at, after a scroll of our own. */
  rebase: () => void;
  /* Forgets the press, so no later outcome gives focus back for it. */
  forget: () => void;
  giveBack: (fallback?: RefObject<HTMLElement | null>, options?: { scroll?: boolean }) => void;
} {
  const pressed = useRef<HTMLButtonElement | null>(null);
  const fallbackRef = useRef<RefObject<HTMLElement | null> | null>(null);
  const scrollRef = useRef(true);
  const pressedAt = useRef<Scrolled | null>(null);
  /* A count, not a value: an outcome can repeat with nothing else changed. */
  const [outcomes, setOutcomes] = useState(0);

  useLayoutEffect(() => {
    const button = pressed.current;
    const fallback = fallbackRef.current?.current ?? null;
    const scroll = scrollRef.current;
    const stayed = !movedSince(pressedAt.current);
    pressed.current = null;
    fallbackRef.current = null;
    scrollRef.current = true;
    if (document.activeElement !== document.body) return;
    if (button === null) {
      /* A member who scrolled on during the wait is not pulled back to it. */
      if (scroll && stayed && fallback?.isConnected) {
        fallback.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
      return;
    }
    if (button.isConnected && !button.disabled) {
      button.focus({ preventScroll: true });
    } else if (fallback?.isConnected) {
      fallback.focus({ preventScroll: true });
      if (scroll) fallback.scrollIntoView({ block: "nearest" });
    }
  }, [outcomes]);

  const notePress = useCallback(() => {
    const focused = document.activeElement;
    pressed.current = focused instanceof HTMLButtonElement ? focused : null;
    pressedAt.current = scrolledNow();
  }, []);
  const moved = useCallback(() => movedSince(pressedAt.current), []);
  const rebase = useCallback(() => {
    pressedAt.current = scrolledNow();
  }, []);
  const forget = useCallback(() => {
    pressed.current = null;
  }, []);
  const giveBack = useCallback(
    (fallback?: RefObject<HTMLElement | null>, { scroll = true }: { scroll?: boolean } = {}) => {
      fallbackRef.current = fallback ?? null;
      scrollRef.current = scroll;
      setOutcomes((count) => count + 1);
    },
    [],
  );

  return { notePress, moved, rebase, forget, giveBack };
}
