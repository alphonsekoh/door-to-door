"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { holdAnchoring } from "@/lib/anchoring";
import {
  aboveShift,
  ceilingOf,
  clearanceOf,
  commitShift,
  holdShift,
  scrollEndOf,
  inViewShift,
  pinnedFoot,
  scrollOf,
  scrolledBy,
  scrollerOf,
  tapFloor,
  tapOf,
} from "@/lib/hold-still";
import { rejoinCommit } from "@/lib/hold-commit";
import { modalsOpened } from "@/lib/hooks/use-modal";
import { scrollTarget, usePressFocus } from "@/lib/hooks/use-press-focus";
import type { Read } from "@/lib/lists/held";
import { type LeftRow, drawnRows, groupOf, leftPlace, leftRowElement } from "@/lib/lists/left-row";
import {
  NO_SAVED_ROWS,
  type SavedRows,
  readFailed,
  readWhole,
  savedRow,
  sayAt,
} from "@/lib/lists/saved-rows";
import { EDITABLE, fieldFocused, movedToField } from "@/lib/still-at";

/* Where a sentence goes among a list's rows, and what it says. */
export type Placed = { at: number; left: LeftRow };

export type LeftRows = {
  /* Must run synchronously inside the press's click, or the tap is dropped and the foot rule applies. */
  notePress: () => void;
  giveBack: ReturnType<typeof usePressFocus>["giveBack"];
  /* The sentence itself: a sheet's `returnFocus`, to name it as where focus goes on close. */
  line: RefObject<HTMLParagraphElement | null>;
  /*
   * Records that the row left. It is drawn once the list no longer has it.
   * The row is the element marked with `leftRowAttr(list, id)`, which is
   * what the sentence takes the place of, and whose neighbours at this moment
   * place it among the rows drawn later. `replaced` says the list was read
   * again, not patched: the row's old place and neighbours mean nothing in
   * the new rows, so it is placed by `at` and keeps nothing still.
   */
  leave: (
    row: { list: string; id: string; at: number; replaced?: true },
    words: string,
    tone?: "info",
  ) => void;
  /* Where it goes among `ids` (before that index), and what it says, or null. */
  placed: (list: string, ids: readonly string[]) => Placed | null;
  /* Forgets the sentence: a refusal whose row stayed, or a new press. Not the saved rows. */
  clear: () => void;
  /*
   * The list's re-read landed with `ids` drawn from `list`. If the row that
   * left is still among them (a refusal that kept it), its sentence is never
   * drawn: forget it, with the wait it set up.
   */
  landed: (list: string, ids: readonly string[]) => void;
  /*
   * The list's re-read failed: no sentence is coming, so end the wait, but not
   * the watch for the member's scroll (#338). If the press is then given back,
   * or was a tap that focused nothing, the sentence a later read draws is drawn
   * with no scroll: the press is spent, and the member has long since moved on.
   * A press that kept its button scrolls to the sentence that takes its place
   * only if the member has not scrolled since, including after the failure.
   *
   * It also says every row that saved a change: "what is shown may be out of
   * date" (D-315-5). Not after a poll, which says nothing (D-301-3). With no
   * `read`, as the lists that have no such line call it, the rows are said
   * all the same, to nothing.
   */
  failed: (read?: Read) => void;
  /* A whole read landed (any but a page): the saved rows are shown by it, so forget them (D-315-7). */
  fresh: () => void;
  /* What the row `leave` named says once a re-read has failed, or null. */
  said: (list: string, id: string) => string | null;
  /*
   * Called as sentence number `n` is drawn, with the element that holds it:
   * focus goes to it from the page, and a press that noted nothing, or tapped the row, is given
   * the screen back: the scroll the row's going took, or after a tap the
   * sentence under the thumb. Once per `n`, whatever remounts it.
   */
  arrived: (n: number, held: HTMLElement | null) => void;
};

/* Where the row sat in its scroller, which stays put as the member scrolls. */
type Measured = {
  /* Both in the scroller's own coordinates: a scroll since changes nothing here. */
  top: number;
  bottom: number;
  scroller: HTMLElement | null;
  /* The scroll the member was looking at as the row left. */
  scroll: number;
  /* A field had focus as the row left: its keyboard goes during the wait. */
  typing: boolean;
  /* Where the pointer pressed, in the scroller's own coordinates, or null: a key press, or none seen. */
  tap: number | null;
  /* Kept still at arrival: the press focused no button (D-300-17), or tapped the row's own button (#339). */
  still: boolean;
  /* What had focus at the press, to tell a member who went to a field from one who did not. */
  focusAt: Element | null;
};

/*
 * One per list, serving its refusals too. A row that leaves after a press
 * made in it is replaced by a sentence, which takes focus when the press had
 * it and the control has gone (D-300-5): the same rule as `usePressFocus`,
 * whichever came first, the close of a sheet or the re-read.
 *
 * A press that noted no button (an iPhone tap focuses nothing) is given the
 * screen back instead (D-300-17): a row that began above the top of the page
 * puts the sentence in the tapped row's place. After a tap the sentence
 * lands under the thumb, even in the top band the clearance sets aside, unless
 * the row's foot rule already holds the tap, and then the next row stays
 * where it was (D-332-1). A row that began in view keeps the sentence's top at the row's
 * when that holds the tap, and otherwise puts its middle on the tap point, its foot above the
 * nav (#340). A noted key press needs none: its focus scrolls the
 * sentence into view, and Chromium anchors the rest. A tap that focused its button, as
 * Chromium's does, is kept still too, and then focus goes to the sentence (#339).
 *
 * WebKit anchors some of the time (a row's going held the page for a row
 * among a household's notes and not for the last), so anchoring is off for
 * the wait: two scrolls, the browser's and this one, would add up to twice
 * what the row took. It comes back as the sentence is drawn. The hold is the
 * shared one (`holdAnchoring`), which a line above the rows (`HoldStill`) stands
 * aside for while this one is out: the sentence's arrival accounts for it, and
 * keeps its top where the row's was when the row began in view (D-315-3,
 * D-315-4). A scroll the browser lowered during the wait (a page that got shorter)
 * is undone unless the member scrolled: the row is read against the view they left.
 *
 * A press that opened a sheet or confirm owes focus back: its sentence takes it as it is
 * drawn, tapped or keyed, with no scroll of its own (D-350-1).
 *
 * It also keeps the rows whose change saved, for a row to say once the list's
 * re-read has failed (D-315-5), until a whole read lands (D-315-7).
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
  /* The press focused a button: the sentence takes its focus (D-300-5), and a key press is left to its scroll. */
  const noted = useRef(false);
  /* The modal count at the last press, and whether one opened in the press's own commit: a sheet
     that did took focus, and owes it back (D-350-2). Latched in a timeout after the commit, so a
     sheet opened later from elsewhere on the page is not the press's. */
  const opensAtPress = useRef(0);
  const opened = useRef(false);
  const latch = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latched = useCallback(() => {
    if (latch.current === null) return;
    clearTimeout(latch.current);
    latch.current = null;
    opened.current = modalsOpened() > opensAtPress.current;
  }, []);
  /* The row left through a modal opened by its press: its sentence takes focus however it is drawn. */
  const owed = useRef(false);
  /* Where the pressed row sat as it left, read once by the sentence that replaces it. */
  const measured = useRef<Measured | null>(null);
  /* The re-read failed. */
  const failedRead = useRef(false);
  /* The press was given back to its control. Both set, the press has nothing left to scroll for. */
  const gaveBack = useRef(false);
  /* What had its scroll anchoring turned off for the wait. */
  const unanchored = useRef<(() => void) | null>(null);
  /* A field took focus since the press; its listener, which `leave` or the unmount removes. */
  const fieldWasFocused = useRef(false);
  /* The newest click, seen in the capture phase before the row control's own handler (D-315-13). */
  const click = useRef<MouseEvent | null>(null);
  /* The last press: where it landed, and what had focus. Not reset by `clear`, which follows it. */
  const press = useRef<{ tap: ReturnType<typeof tapOf>; focusAt: Element | null }>({
    tap: null,
    focusAt: null,
  });
  const watching = useRef<(() => void) | null>(null);
  /* What a sentence replaces after a failed re-read, as the render doing so saw it (#349). */
  const stale = useRef<{
    n: number;
    top: number;
    height: number;
    scroller: HTMLElement | null;
  } | null>(null);
  /* Rows whose change saved, said only once a re-read has failed (D-315-7). */
  const [saved, setSaved] = useState<SavedRows>(NO_SAVED_ROWS);

  const anchorAgain = useCallback(() => {
    unanchored.current?.();
    unanchored.current = null;
  }, []);
  useEffect(() => anchorAgain, [anchorAgain]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      click.current = event;
    };
    document.addEventListener("click", onClick, { capture: true, passive: true });
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
    };
  }, []);

  const unwatch = useCallback(() => {
    watching.current?.();
    watching.current = null;
  }, []);
  useEffect(() => unwatch, [unwatch]);
  useEffect(
    () => () => {
      if (latch.current !== null) clearTimeout(latch.current);
    },
    [],
  );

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
    opensAtPress.current = modalsOpened();
    opened.current = false;
    if (latch.current !== null) clearTimeout(latch.current);
    latch.current = setTimeout(latched, 0);
    owed.current = false;
    unwatch();
    fieldWasFocused.current = false;
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(EDITABLE)) {
        fieldWasFocused.current = true;
      }
    };
    document.addEventListener("focusin", onFocus);
    watching.current = () => {
      document.removeEventListener("focusin", onFocus);
    };
    noted.current = document.activeElement instanceof HTMLButtonElement;
    press.current = { tap: tapOf(click.current), focusAt: document.activeElement };
  }, [notePressed, anchorAgain, unwatch, latched]);

  const leave = useCallback(
    (
      { replaced, ...row }: { list: string; id: string; at: number; replaced?: true },
      words: string,
      tone?: "info",
    ) => {
      const wasPressed = pressed.current;
      pressed.current = false;
      // An answer faster than the timeout reads the count now: nothing else has run since.
      latched();
      owed.current = wasPressed && opened.current;
      unwatch();
      failedRead.current = false;
      gaveBack.current = false;
      const found = replaced === undefined ? leftRowElement(row.list, row.id) : null;
      const element = wasPressed ? found : null;
      if (element === null) {
        measured.current = null;
      } else {
        // Before the re-read, while the row is still where the member saw it.
        const scroller = scrollerOf(element);
        const box = element.getBoundingClientRect();
        const { tap, focusAt } = press.current;
        // The row's own button: in a sheet flow it is the opener, not the sheet's confirm.
        const inRow =
          tap !== null && element.contains(tap.control)
            ? tap.control.getBoundingClientRect().top + tap.offset + scrolledBy(scroller)
            : null;
        // Chromium's tap focuses its button, and its anchoring then lands Edit under the thumb:
        // a tap on the row is kept still whatever had focus. A key press has no point to keep.
        const still = !noted.current || inRow !== null;
        measured.current = {
          top: box.top + scrolledBy(scroller),
          bottom: box.bottom + scrolledBy(scroller),
          scroller,
          scroll: scrollOf(scroller),
          // D-315-21: on a phone the keyboard was up during this press, and goes around the tap,
          // maybe after the row left; a tap on the sheet's button has already moved focus off the
          // field. A sheet never sits in a panel's body.
          typing: scroller === null && (fieldWasFocused.current || fieldFocused()),
          tap: inRow,
          still,
          focusAt,
        };
        if (still) {
          anchorAgain();
          unanchored.current = holdAnchoring(scroller ?? document.documentElement, "row");
        }
      }
      if (tone !== "info") setSaved((rows) => savedRow(rows, `${row.list}:${row.id}`, words));
      count.current += 1;
      current.current = {
        ...row,
        // Read now, while the page still draws the row among its neighbours (D-328-3).
        drawn: found === null ? [] : drawnRows(row.list),
        group: found === null ? null : groupOf(found),
        words,
        n: count.current,
        ...(tone === undefined ? {} : { tone }),
      };
      setLeft(current.current);
    },
    [anchorAgain, unwatch, latched],
  );
  /* Not `stop`: a press site clears right after `notePress`, which is watching. */
  const clear = useCallback(() => {
    owed.current = false;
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
  const failed = useCallback(
    (read?: Read) => {
      failedRead.current = true;
      owed.current = false;
      anchorAgain();
      measured.current = null;
      if (read !== "poll") setSaved(readFailed);
    },
    [anchorAgain],
  );
  const fresh = useCallback(() => {
    setSaved(readWhole);
  }, []);
  const said = useCallback((list: string, id: string) => sayAt(saved, `${list}:${id}`), [saved]);
  const placed = useCallback(
    (list: string, ids: readonly string[]) => {
      const at = leftPlace(left, list, ids);
      // Still drawn: this render has not committed. Measured here as it is the last time it is.
      if (at !== null && left !== null && failedRead.current && stale.current?.n !== left.n) {
        // Its whole group, when that left with it: the sentence stands where the group was.
        const gone = left.group?.list === list ? left.group : left;
        const row = leftRowElement(list, gone.id);
        if (row !== null) {
          const scroller = scrollerOf(row);
          const box = row.getBoundingClientRect();
          stale.current = {
            n: left.n,
            top: box.top + scrolledBy(scroller),
            height: box.height,
            scroller,
          };
        }
      }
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
      const row = stale.current;
      stale.current = null;
      // A row nothing kept still, replaced in a commit where a line holds the page: that hold
      // turns anchoring off, so the row's going is ours to hold if it began above the view.
      if (before === null && row?.n === n && held !== null && sentence !== null) {
        const hold = rejoinCommit(row.scroller ?? document.documentElement);
        if (hold !== null) {
          try {
            const change = holdShift({
              slotTop: row.top,
              before: row.height,
              after: held.getBoundingClientRect().height,
              scroll: hold.base,
              clearance: clearanceOf(sentence, row.scroller),
            });
            if (change !== 0) {
              const now = scrollOf(row.scroller);
              const shift = commitShift({
                target: hold.add(change),
                now,
                end: scrollEndOf(row.scroller),
              });
              if (shift !== 0)
                (row.scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
            }
          } finally {
            hold.leave();
          }
        }
      }
      /* The member read on during the wait: the sentence is not theirs to be taken to. */
      const scrolledOn = moved();
      // The floor a kept tap on the page set above the clearance, in view px: the sentence's
      // scroll margin, so a later nearest scroll stops there too (D-300-18, a sheet's return focus).
      let band: number | null = null;
      if (held !== null && sentence !== null && before?.still === true) {
        const { scroller } = before;
        // Under a banner or the sync row, a row is as hidden as above the screen.
        const clearance =
          scroller === null ? parseFloat(getComputedStyle(sentence).scrollMarginTop) || 0 : 0;
        const box = held.getBoundingClientRect();
        const scrolled = scrollOf(scroller);
        // A page that got shorter lowers its own scroll with no wheel, touch or key. With
        // none of the member's since the press, the view is still the one they left (#330).
        const drift = scrolledOn || before.typing ? 0 : Math.min(0, scrolled - before.scroll);
        const view = scrolled - drift;
        // Against the member's view now: their own scroll since counts, the browser's lowering does not.
        const above = before.top - view < clearance;
        // A row that began below the view moved nothing in it, whatever went above it.
        const reach = scroller === null ? window.innerHeight : scroller.clientHeight;
        const below = before.top - view >= reach;
        const toContent = scrolledBy(scroller) - drift;
        // A lowering kept for the keyboard moved the view under the thumb: the tap, measured
        // against the old scroll, is now that much further up the content (#340).
        const kept = before.typing ? Math.min(0, scrolled - before.scroll) : 0;
        const tap =
          scrolledOn || movedToField(before.focusAt) || before.tap === null
            ? null
            : before.tap + kept;
        const top = box.top + toContent;
        const bottom = box.bottom + toContent;
        // A click that reached the row's button was under no banner at the press: the sentence
        // may rise to it, with TAP_MARGIN of sentence above the tap and never above what is
        // pinned now (a bar can arrive during the wait). Panels have no pinned chrome to count.
        const floor =
          tap === null
            ? view + clearance
            : tapFloor({
                view,
                clearance,
                tap,
                pinned: scroller === null ? pinnedFoot(sentence) : -Infinity,
              });
        // The margin sits on the sentence, which a `tr`'s padding puts below the row's top.
        band =
          scroller === null && floor < view + clearance
            ? Math.floor(
                floor - view + (scrollTarget(sentence).getBoundingClientRect().top - box.top),
              )
            : null;
        const ceiling = ceilingOf(sentence, scroller) + toContent;
        // Above: keep what followed the row where it was, the sentence's foot at its old foot,
        // unless that leaves the old tap point above the sentence's middle (D-332-1). A member
        // who scrolled or went to a field keeps their view (D-315-13, D-315-21).
        // In view: keep the sentence's top at the row's, which a line going in the same
        // commit would otherwise have moved (D-315-4); after a tap that top does not hold,
        // the sentence's middle goes on the tap point, its foot clear of the nav (#340).
        const shift = below
          ? 0
          : above
            ? aboveShift({ top, bottom, rowBottom: before.bottom, tap, floor, ceiling })
            : inViewShift({
                top,
                bottom,
                rowTop: before.top,
                tap,
                floor,
                ceiling,
              });
        // Never past the end: WebKit has honoured a scroll past a page that just got shorter,
        // leaving a blank band below the content until the next scroll.
        const room = Math.max(
          0,
          scroller === null
            ? document.documentElement.scrollHeight - window.innerHeight - window.scrollY
            : scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
        );
        const asked = shift > 0 ? Math.min(shift, room) : shift;
        if (Math.abs(asked) > 0.5) {
          (scroller ?? window).scrollBy({ top: asked, behavior: "instant" });
        }
      }
      anchorAgain();
      // On every arrival, so an emptied list's pair, which outlives a sentence, is reset.
      if (sentence !== null) {
        scrollTarget(sentence).style.scrollMarginTop = band === null ? "" : `${String(band)}px`;
      }
      const spent = failedRead.current && (gaveBack.current || !noted.current);
      failedRead.current = false;
      gaveBack.current = false;
      const owe = owed.current;
      owed.current = false;
      giveBackPress(line, { scroll: !scrolledOn && !spent, owed: owe });
    },
    [giveBackPress, anchorAgain, moved],
  );

  return {
    notePress,
    giveBack,
    line,
    leave,
    placed,
    clear,
    landed,
    failed,
    fresh,
    said,
    arrived,
  };
}
