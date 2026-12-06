"use client";

import { type RefObject, useCallback, useEffect, useRef } from "react";
import { HoldStill } from "@/components/ui/hold-still";
import { OUT_OF_DATE } from "@/components/ui/list-note";
import { watchScrolling } from "@/lib/hooks/use-press-focus";
import { onScreen, stillAt } from "@/lib/still-at";

/*
 * What a row says when its change saved and the list's re-read then failed:
 * "<what was done> What is shown may be out of date.", just above the row's
 * controls, which stay as read. A plain line: no role, no focus, and no
 * control in it, so what lands under a thumb that tapped is never a control
 * (D-300-3). The list's own line stays the announcement (D-196-25).
 *
 * The button the member pressed stays exactly where it was (D-315-13): the line
 * appears just above it, the rows above shift up, and a press again repeats
 * that row's own action, never another row's. Only while the member is still at
 * it: focus not moved on and no scrolling since the press (D-213-3). The line
 * is nudged into view if it would land above the top.
 */
export function SavedLine({
  words,
  controls,
  className,
}: {
  words: string | null;
  /* The row's controls, which the line sits above. */
  controls: RefObject<HTMLElement | null>;
  className?: string | undefined;
}) {
  const pressed = useRef<HTMLElement | null>(null);
  const scrolled = useRef(false);
  /* A key press (a click with no pointer, detail 0) must still have focus; a tap leaves it where the sheet it opened left it. */
  const byKey = useRef(false);
  const unwatch = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    unwatch.current?.();
    unwatch.current = null;
    pressed.current = null;
  }, []);

  // The press itself, in the capture phase: a tap on an iPhone focuses no button to read it from.
  useEffect(() => {
    const press = (event: Event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button === null || !controls.current?.contains(button)) return;
      stop();
      pressed.current = button;
      byKey.current = (event as MouseEvent).detail === 0;
      scrolled.current = false;
      unwatch.current = watchScrolling(() => {
        scrolled.current = true;
      });
    };
    document.addEventListener("click", press, { capture: true });
    return () => {
      document.removeEventListener("click", press, { capture: true });
      stop();
    };
  }, [controls, stop]);
  // The line is drawn: the wait is over.
  useEffect(() => stop, [words, stop]);

  const keep = () => {
    const row = controls.current;
    if (row === null) return null;
    const button = pressed.current?.isConnected ? pressed.current : null;
    const control = button ?? row.querySelector("button") ?? row;
    const still = byKey.current || pressed.current === null ? stillAt(control) : onScreen(control);
    return !scrolled.current && still ? control : null;
  };

  return (
    <HoldStill watch={words} still open={words !== null} keep={keep} className={className}>
      {words === null ? null : (
        <p className="scroll-clear-nav notice-info">
          {words} {OUT_OF_DATE}
        </p>
      )}
    </HoldStill>
  );
}
