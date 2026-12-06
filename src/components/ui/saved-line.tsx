"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HoldStill } from "@/components/ui/hold-still";
import { OUT_OF_DATE } from "@/components/ui/list-note";
import { watchScrolling } from "@/lib/hooks/use-press-focus";
import { SLOT_HOST } from "@/lib/hold-still";
import { movedToField, onScreen, stillAt } from "@/lib/still-at";

/* The press the member made last, anywhere: only its row holds a control still. */
type Press = { stop: () => void };
let latest: Press | null = null;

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
/*
 * Where the line goes: before the first button on the pressed button's visual line, so the
 * pressed button keeps its horizontal place as well as its top (the slot is a full flex line of
 * its own). Null, drawn in place, when that is the controls' first button. Read at press time.
 */
function lineStart(row: HTMLElement, pressed: HTMLButtonElement): HTMLElement | null {
  const buttons = [...row.querySelectorAll("button")];
  let at = buttons.indexOf(pressed);
  if (at === -1) return null;
  const top = pressed.getBoundingClientRect().top;
  while (at > 0) {
    const before = buttons[at - 1];
    if (before === undefined || Math.abs(before.getBoundingClientRect().top - top) > 1) break;
    at -= 1;
  }
  return at === 0 ? null : (buttons[at] ?? null);
}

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
  const current = useRef<Press | null>(null);
  const scrolled = useRef(false);
  /* A key press (a click with no pointer, detail 0) must still have focus; a tap leaves it where the sheet it opened left it. */
  const byKey = useRef(false);
  const focusAt = useRef<Element | null>(null);
  const unwatch = useRef<(() => void) | null>(null);
  const said = useRef(words);
  /* Where the line is drawn: in place, above the controls, or in a host just above the pressed button. */
  const [host, setHost] = useState<HTMLElement | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);

  const stop = useCallback(() => {
    unwatch.current?.();
    unwatch.current = null;
    pressed.current = null;
    if (latest === current.current) latest = null;
    current.current = null;
  }, []);

  const placeAbove = useCallback((button: HTMLElement | null) => {
    if (
      button === null ? hostRef.current === null : hostRef.current?.nextElementSibling === button
    ) {
      return;
    }
    hostRef.current?.remove();
    hostRef.current = null;
    if (button !== null) {
      const made = document.createElement("div");
      made.className = "contents";
      made.setAttribute(SLOT_HOST, "");
      button.before(made);
      hostRef.current = made;
    }
    setHost(hostRef.current);
  }, []);

  // The press itself, in the capture phase: a tap on an iPhone focuses no button to read it from.
  useEffect(() => {
    const onPress = (event: Event) => {
      const row = controls.current;
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button === null || !row?.contains(button)) return;
      stop();
      // Another row's wait is over: this press is the one that holds.
      const mine: Press = { stop };
      latest?.stop();
      latest = mine;
      current.current = mine;
      pressed.current = button;
      byKey.current = (event as MouseEvent).detail === 0;
      focusAt.current = document.activeElement;
      scrolled.current = false;
      // Above the first button as it stands; between buttons when a later one was pressed.
      if (said.current === null) placeAbove(lineStart(row, button));
      unwatch.current = watchScrolling(() => {
        scrolled.current = true;
      });
    };
    document.addEventListener("click", onPress, { capture: true });
    return () => {
      document.removeEventListener("click", onPress, { capture: true });
      stop();
      hostRef.current?.remove();
      hostRef.current = null;
      setHost(null);
    };
  }, [controls, stop, placeAbove]);
  // The line is drawn: the wait is over.
  useEffect(() => {
    said.current = words;
    return stop;
  }, [words, stop]);

  const keep = () => {
    const row = controls.current;
    if (row === null || current.current !== latest) return null;
    const button = pressed.current?.isConnected ? pressed.current : null;
    const control = button ?? row.querySelector("button") ?? row;
    const still =
      byKey.current || pressed.current === null
        ? stillAt(control)
        : onScreen(control) && !movedToField(focusAt.current);
    return !scrolled.current && still ? control : null;
  };

  const slot = (
    <HoldStill
      watch={words}
      still
      open={words !== null}
      keep={keep}
      className={host === null ? className : "basis-full pb-1"}
    >
      {words === null ? null : (
        <p className="scroll-clear-nav notice-info">
          {words} {OUT_OF_DATE}
        </p>
      )}
    </HoldStill>
  );
  return host === null ? slot : createPortal(slot, host);
}
