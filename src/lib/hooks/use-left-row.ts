"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { type LeftRow, leftPlace, leftRowElement } from "@/lib/lists/left-row";

/* Where a sentence goes among a list's rows, and what it says. */
export type Placed = { at: number; left: LeftRow };

export type LeftRows = {
  notePress: () => void;
  giveBack: ReturnType<typeof usePressFocus>["giveBack"];
  /* The sentence itself: a sheet's `returnFocus`, to name it as where focus goes on close. */
  line: RefObject<HTMLParagraphElement | null>;
  /*
   * Records that the row left. It is drawn once the list no longer has it.
   * The row is the element marked with `leftRowAttr(list, id)`, which is
   * what the sentence takes the place of. `replaced` says the list was read
   * again, not patched: the row's old place means nothing in the new rows, so
   * the sentence keeps nothing still.
   */
  leave: (
    row: { list: string; id: string; at: number; replaced?: true },
    words: string,
    tone?: "info",
  ) => void;
  /* Where it goes among `ids`, and what it says, or null. */
  placed: (list: string, ids: readonly string[]) => Placed | null;
  /* Forgets the sentence: a refusal whose row stayed, or a new press. */
  clear: () => void;
  /*
   * The list's re-read landed with `ids` drawn from `list`. If the row that
   * left is still among them (a refusal that kept it), its sentence is never
   * drawn: forget it, with the wait it set up.
   */
  landed: (list: string, ids: readonly string[]) => void;
  /*
   * The list's re-read failed: no sentence is coming, so end the wait. If the
   * press is then given back, or was a tap that focused nothing, the sentence
   * a later read draws is drawn with no scroll: the press is spent, and the
   * member has long since moved on. A press that kept its button still has
   * the focus scroll of a sentence that takes its place.
   */
  failed: () => void;
  /*
   * Called as sentence number `n` is drawn, with the element that holds it:
   * focus goes to it from the page, and a tap that noted nothing is given the
   * scroll the row's going took. Once per `n`, whatever remounts it.
   */
  arrived: (n: number, held: HTMLElement | null) => void;
};

/* Where the row sat in its scroller, which stays put as the member scrolls. */
type Measured = {
  /* Both in the scroller's own coordinates: a scroll since changes nothing here. */
  top: number;
  bottom: number;
  scroller: HTMLElement | null;
};

/* A panel's body scrolls from lg; anywhere else the page does. */
function scrollerOf(row: Element): HTMLElement | null {
  return row.closest<HTMLElement>("[data-sheet-body]");
}

/* How far the scroller has scrolled: what a content coordinate loses to reach the view. */
function scrollOf(scroller: HTMLElement | null): number {
  return scroller === null ? window.scrollY : scroller.scrollTop;
}

/* What adds a box's viewport position up to its position in the scroller. */
function scrolledBy(scroller: HTMLElement | null): number {
  return scroller === null
    ? window.scrollY
    : scroller.scrollTop - scroller.getBoundingClientRect().top;
}

/*
 * One per list, serving its refusals too. A row that leaves after a press
 * made in it is replaced by a sentence, which takes focus when the press had
 * it and the control has gone (D-300-5): the same rule as `usePressFocus`,
 * whichever came first, the close of a sheet or the re-read.
 *
 * A press that noted no button (an iPhone tap focuses nothing) is given the
 * screen back instead (D-300-17): a row that began above the top of the page
 * leaves the next row where it was, the sentence in the tapped row's place.
 * A noted press needs none: its focus scrolls the sentence into view, and
 * Chromium anchors the rest.
 *
 * WebKit anchors some of the time (a row's going held the page for a row
 * among a household's notes and not for the last), so anchoring is off for
 * the wait: two scrolls, the browser's and this one, would add up to twice
 * what the row took. It comes back as the sentence is drawn.
 */
export function useLeftRow(): LeftRows {
  const { notePress: notePressed, moved, stop, giveBack: giveBackPress } = usePressFocus();
  const [left, setLeft] = useState<LeftRow | null>(null);
  /* What `left` is now, for a re-read that lands between renders. */
  const current = useRef<LeftRow | null>(null);
  const line = useRef<HTMLParagraphElement>(null);
  /* A count, so a second leave is a new node and is announced again. */
  const count = useRef(0);
  /* The newest sentence already acted on, so a remount does not act twice. */
  const acted = useRef(0);
  /* A press was made since the last leave: only a row the member pressed in is kept still. */
  const pressed = useRef(false);
  /* The press focused a button, so its focus scrolls the sentence into view. */
  const noted = useRef(false);
  /* Where the pressed row sat as it left, read once by the sentence that replaces it. */
  const measured = useRef<Measured | null>(null);
  /* The re-read failed. */
  const failedRead = useRef(false);
  /* The press was given back to its control. Both set, the press has nothing left to scroll for. */
  const gaveBack = useRef(false);
  /* What had its scroll anchoring turned off for the wait. */
  const unanchored = useRef<HTMLElement | null>(null);

  const anchorAgain = useCallback(() => {
    unanchored.current?.style.removeProperty("overflow-anchor");
    unanchored.current = null;
  }, []);
  useEffect(() => anchorAgain, [anchorAgain]);

  const giveBack = useCallback<typeof giveBackPress>(
    (...args) => {
      gaveBack.current = true;
      giveBackPress(...args);
    },
    [giveBackPress],
  );

  const notePress = useCallback(() => {
    failedRead.current = false;
    gaveBack.current = false;
    notePressed();
    anchorAgain();
    pressed.current = true;
    noted.current = document.activeElement instanceof HTMLButtonElement;
  }, [notePressed, anchorAgain]);

  const leave = useCallback(
    (
      { replaced, ...row }: { list: string; id: string; at: number; replaced?: true },
      words: string,
      tone?: "info",
    ) => {
      const wasPressed = pressed.current;
      pressed.current = false;
      failedRead.current = false;
      gaveBack.current = false;
      const element =
        wasPressed && replaced === undefined ? leftRowElement(row.list, row.id) : null;
      if (element === null) {
        measured.current = null;
      } else {
        // Before the re-read, while the row is still where the member saw it.
        const scroller = scrollerOf(element);
        const box = element.getBoundingClientRect();
        measured.current = {
          top: box.top + scrolledBy(scroller),
          bottom: box.bottom + scrolledBy(scroller),
          scroller,
        };
        if (!noted.current) {
          anchorAgain();
          unanchored.current = scroller ?? document.documentElement;
          unanchored.current.style.setProperty("overflow-anchor", "none");
        }
      }
      count.current += 1;
      current.current = {
        ...row,
        words,
        n: count.current,
        ...(tone === undefined ? {} : { tone }),
      };
      setLeft(current.current);
    },
    [anchorAgain],
  );
  /* Not `stop`: a press site clears right after `notePress`, which is watching. */
  const clear = useCallback(() => {
    anchorAgain();
    measured.current = null;
    current.current = null;
    setLeft(null);
  }, [anchorAgain]);
  const landed = useCallback(
    (list: string, ids: readonly string[]) => {
      const sentence = current.current;
      if (sentence?.list === list && ids.includes(sentence.id)) {
        clear();
        stop();
      }
    },
    [clear, stop],
  );
  const failed = useCallback(() => {
    failedRead.current = true;
    anchorAgain();
    stop();
    measured.current = null;
  }, [anchorAgain, stop]);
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
      const sentence = line.current;
      /* The member read on during the wait: the sentence is not theirs to be taken to. */
      const scrolledOn = moved();
      if (held !== null && sentence !== null && before !== null && !noted.current) {
        const { scroller } = before;
        // Under a banner or the sync row, a row is as hidden as above the screen.
        const clearance =
          scroller === null ? parseFloat(getComputedStyle(sentence).scrollMarginTop) || 0 : 0;
        // Against the scroll now, not at the press: the member may have read on past the row.
        if (before.top - scrollOf(scroller) < clearance) {
          // Keep what followed the row where it was: the sentence's foot at its old foot.
          const shift = held.getBoundingClientRect().bottom + scrolledBy(scroller) - before.bottom;
          if (Math.abs(shift) > 0.5) {
            (scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
          }
        }
      }
      anchorAgain();
      const spent = failedRead.current && (gaveBack.current || !noted.current);
      failedRead.current = false;
      gaveBack.current = false;
      giveBackPress(line, { scroll: !scrolledOn && !spent });
    },
    [giveBackPress, anchorAgain, moved],
  );

  return { notePress, giveBack, line, leave, placed, clear, landed, failed, arrived };
}
