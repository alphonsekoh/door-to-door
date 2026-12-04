"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { type LeftRow, leftPlace } from "@/lib/lists/left-row";

/* Where a sentence goes among a list's rows, and what it says. */
export type Placed = { at: number; left: LeftRow };

export type LeftRows = {
  notePress: () => void;
  giveBack: ReturnType<typeof usePressFocus>["giveBack"];
  /* The sentence itself: a sheet's `returnFocus`, to name it as where focus goes on close. */
  line: RefObject<HTMLParagraphElement | null>;
  /* Records that the row left. It is drawn once the list no longer has it. */
  leave: (row: { list: string; id: string; at: number }, words: string) => void;
  /* Where it goes among `ids`, and what it says, or null. */
  placed: (list: string, ids: readonly string[]) => Placed | null;
  clear: () => void;
  /*
   * Called as sentence number `n` is drawn, with the element that holds it:
   * focus goes to it from the page, and a tap that noted nothing is given the
   * scroll the row's going took. Once per `n`, whatever remounts it.
   */
  arrived: (n: number, held: HTMLElement | null) => void;
};

/*
 * One per list, serving its refusals too. A row that leaves after a press
 * made in it is replaced by a sentence, which takes focus when the press had
 * it and the control has gone (D-300-5): the same rule as `usePressFocus`,
 * whichever came first, the close of a sheet or the re-read.
 *
 * A press that noted no button (an iPhone tap focuses nothing, and WebKit has
 * no scroll anchoring) is given the screen back instead (D-300-12): a row
 * that began above the top of the page leaves the next row where it was,
 * the sentence in the tapped row's place. A noted press needs none: its
 * focus scrolls the sentence into view, and Chromium anchors the rest.
 */
export function useLeftRow(): LeftRows {
  const { notePress: notePressed, giveBack } = usePressFocus();
  const [left, setLeft] = useState<LeftRow | null>(null);
  const line = useRef<HTMLParagraphElement>(null);
  /* A count, so a second leave is a new node and is announced again. */
  const count = useRef(0);
  const acted = useRef(0);
  /* What the last click landed on, which a press handler runs inside of. */
  const clicked = useRef<EventTarget | null>(null);
  /* The row of the latest press, then where it sat as it left. */
  const pressedRow = useRef<Element | null>(null);
  const noted = useRef(false);
  const measured = useRef<{ top: number; bottom: number } | null>(null);

  useEffect(() => {
    const record = (event: Event) => {
      clicked.current = event.target;
    };
    document.addEventListener("click", record, true);
    return () => {
      document.removeEventListener("click", record, true);
    };
  }, []);

  const notePress = useCallback(() => {
    notePressed();
    noted.current = document.activeElement instanceof HTMLButtonElement;
    const row = clicked.current instanceof Element ? clicked.current.closest("li, tr") : null;
    if (row !== null) pressedRow.current = row;
  }, [notePressed]);

  const leave = useCallback((row: { list: string; id: string; at: number }, words: string) => {
    const pressed = pressedRow.current;
    pressedRow.current = null;
    // Before the re-read, while the row is still where the member saw it.
    const box = pressed?.isConnected === true ? pressed.getBoundingClientRect() : null;
    measured.current = box === null ? null : { top: box.top, bottom: box.bottom };
    count.current += 1;
    setLeft({ ...row, words, n: count.current });
  }, []);
  const clear = useCallback(() => {
    measured.current = null;
    setLeft(null);
  }, []);
  const placed = useCallback(
    (list: string, ids: readonly string[]) => {
      const at = leftPlace(left, list, ids);
      return left === null || at === null ? null : { at, left };
    },
    [left],
  );
  const arrived = useCallback(
    (n: number, held: HTMLElement | null) => {
      if (acted.current === n) return;
      acted.current = n;
      const before = measured.current;
      measured.current = null;
      if (held !== null && before !== null && !noted.current && before.top < 0) {
        // Keep what followed the row where it was: the sentence's foot at its old foot.
        const shift = held.getBoundingClientRect().bottom - before.bottom;
        if (Math.abs(shift) > 0.5) window.scrollBy(0, shift);
      }
      giveBack(line);
    },
    [giveBack],
  );

  return { notePress, giveBack, line, leave, placed, clear, arrived };
}
