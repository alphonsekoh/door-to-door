"use client";

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { viewTaken } from "@/lib/hold-commit";
import { scrollOf, scrollerOf } from "@/lib/hold-still";

const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", " ", "ArrowUp", "ArrowDown"]);

/* Where a key edits or acts rather than scrolls: a field, or the button a space presses (on a link it scrolls). */
function keyedInControl(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return true;
  return key === " " && target instanceof HTMLButtonElement;
}

/* Marks what is brought into view with the fallback, when it is drawn inside it. */
export const SCROLL_TOGETHER = "data-scroll-together";

/* What the fallback's scroll brings into view: the whole of what holds it with its neighbour, if marked. */
export function scrollTarget(fallback: HTMLElement): HTMLElement {
  return fallback.closest<HTMLElement>(`[${SCROLL_TOGETHER}]`) ?? fallback;
}

/*
 * Gives the fallback the view, and says so if that scrolled: a row's sentence drawn in the same
 * commit must leave the member there (#349). A sheet's body scrolls on focus alone, so `give`
 * holds the focus as well as the scroll.
 */
function takeView(fallback: HTMLElement, give: () => void): void {
  const scroller = scrollerOf(fallback);
  const before = scrollOf(scroller);
  give();
  if (scrollOf(scroller) !== before) viewTaken(scroller ?? document.documentElement);
}

/* A finger on a tap moves a pixel or two; a scroll moves further. */
const TOUCH_SLOP = 10;

/*
 * Whether the member has scrolled since `start`: a wheel, a touch moving, a
 * scroll key, or a drag on the page's own scrollbar. The page's position is
 * not a witness: WebKit moves it itself as a row is removed (#300).
 */
export function watchScrolling(onScroll: () => void): () => void {
  const options = { passive: true, capture: true } as const;
  const key = (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.key) && !keyedInControl(event.target, event.key)) onScroll();
  };
  const bar = (event: PointerEvent) => {
    if (event.target === document.documentElement) onScroll();
  };
  /* No start when the touch began before the press: that one counts. */
  let start: { x: number; y: number } | null = null;
  const touchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    start = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const touchMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (
      !start ||
      !touch ||
      Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > TOUCH_SLOP
    ) {
      onScroll();
    }
  };
  document.addEventListener("wheel", onScroll, options);
  document.addEventListener("touchstart", touchStart, options);
  document.addEventListener("touchmove", touchMove, options);
  document.addEventListener("keydown", key, options);
  document.addEventListener("pointerdown", bar, options);
  return () => {
    document.removeEventListener("wheel", onScroll, options);
    document.removeEventListener("touchstart", touchStart, options);
    document.removeEventListener("touchmove", touchMove, options);
    document.removeEventListener("keydown", key, options);
    document.removeEventListener("pointerdown", bar, options);
  };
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
 * An `owed` fallback takes focus with `preventScroll`, from the page or from
 * whatever holds it, never from a field or another control; the scroll
 * decision is unchanged.
 *
 * A press that noted no button (an iPhone tap focuses nothing) gets no
 * focus, but a fallback that is drawn is still brought into view with
 * `nearest`: where the opener was might have been under the nav or off the
 * screen, and the sentence that replaced it would be cut off or unseen.
 *
 * That scroll is made only if the member has not scrolled since the press
 * (a wheel, a touch moving, a scroll key): one who read on during a slow
 * answer is not carried back to a sentence now above the screen (#155).
 *
 * Without a scroll for a kept button, ahead of the refusal's own scroll into
 * view (D-208-4): call this above the layout effect that does it.
 */
export function usePressFocus(): {
  notePress: () => void;
  /* Whether the member has scrolled since the press. */
  moved: () => boolean;
  /* Stops watching for the member's scrolling: the wait is over. */
  stop: () => void;
  /* Forgets the press, so no later outcome gives focus back for it. */
  forget: () => void;
  giveBack: (
    fallback?: RefObject<HTMLElement | null>,
    options?: { scroll?: boolean; owed?: boolean },
  ) => void;
} {
  const pressed = useRef<HTMLButtonElement | null>(null);
  const fallbackRef = useRef<RefObject<HTMLElement | null> | null>(null);
  const scrollRef = useRef(true);
  const owedRef = useRef(false);
  const scrolled = useRef(false);
  const unwatch = useRef<(() => void) | null>(null);
  /* A count, not a value: an outcome can repeat with nothing else changed. */
  const [outcomes, setOutcomes] = useState(0);

  const stopWatching = useCallback(() => {
    unwatch.current?.();
    unwatch.current = null;
  }, []);
  useEffect(() => stopWatching, [stopWatching]);

  useLayoutEffect(() => {
    const button = pressed.current;
    const fallback = fallbackRef.current?.current ?? null;
    const scroll = scrollRef.current;
    const owed = owedRef.current;
    const stayed = !scrolled.current;
    scrolled.current = false;
    stopWatching();
    pressed.current = null;
    fallbackRef.current = null;
    scrollRef.current = true;
    owedRef.current = false;
    const active = document.activeElement;
    const onPage = active === document.body;
    if (button === null) {
      if (fallback?.isConnected !== true) return;
      // Whatever holds the fallback (the panel a WebKit tap focused) gives it up; a field never does (D-208-7).
      if (owed && active instanceof Element && active.contains(fallback)) {
        fallback.focus({ preventScroll: true });
      }
      /* A member who scrolled on during the wait is not pulled back to it. */
      if (onPage && scroll && stayed) {
        takeView(fallback, () => {
          scrollTarget(fallback).scrollIntoView({ block: "nearest", behavior: "instant" });
        });
      }
      return;
    }
    if (!onPage) return;
    if (button.isConnected && !button.disabled) {
      button.focus({ preventScroll: true });
    } else if (fallback?.isConnected) {
      takeView(fallback, () => {
        fallback.focus({ preventScroll: true });
        if (scroll) scrollTarget(fallback).scrollIntoView({ block: "nearest" });
      });
    }
  }, [outcomes, stopWatching]);

  const notePress = useCallback(() => {
    const focused = document.activeElement;
    pressed.current = focused instanceof HTMLButtonElement ? focused : null;
    scrolled.current = false;
    stopWatching();
    unwatch.current = watchScrolling(() => {
      scrolled.current = true;
    });
  }, [stopWatching]);
  const moved = useCallback(() => scrolled.current, []);
  const forget = useCallback(() => {
    pressed.current = null;
    stopWatching();
  }, [stopWatching]);
  const giveBack = useCallback(
    (
      fallback?: RefObject<HTMLElement | null>,
      { scroll = true, owed = false }: { scroll?: boolean; owed?: boolean } = {},
    ) => {
      fallbackRef.current = fallback ?? null;
      scrollRef.current = scroll;
      owedRef.current = owed;
      setOutcomes((count) => count + 1);
    },
    [],
  );

  return { notePress, moved, stop: stopWatching, forget, giveBack };
}
