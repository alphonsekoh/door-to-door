"use client";

import { type RefObject, useCallback, useRef, useState } from "react";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { type LeftRow, leftPlace } from "@/lib/lists/left-row";

/* Where a sentence goes among a list's rows, and what it says. */
export type Placed = { at: number; left: LeftRow };

export type LeftRows = {
  notePress: () => void;
  giveBack: ReturnType<typeof usePressFocus>["giveBack"];
  /* The sentence in a row's place: the ref of what names it as the target. */
  line: RefObject<HTMLParagraphElement | null>;
  /* Records that the row left. It is drawn once the list no longer has it. */
  leave: (row: { list: string; id: string; at: number }, words: string) => void;
  /* Where it goes among `ids`, and what it says, or null. */
  placed: (list: string, ids: readonly string[]) => Placed | null;
  clear: () => void;
  /* Called as the sentence is first drawn: focus goes to it from the page. */
  arrived: () => void;
};

/*
 * One per list, serving its refusals too. A row that leaves after a press
 * made in it is replaced by a sentence, which takes focus when the press had
 * it and the control has gone (D-300-5): the same rule as `usePressFocus`,
 * whichever came first, the close of a sheet or the re-read.
 */
export function useLeftRow(): LeftRows {
  const { notePress, giveBack } = usePressFocus();
  const [left, setLeft] = useState<LeftRow | null>(null);
  const line = useRef<HTMLParagraphElement>(null);
  /* A count, so a second leave is a new node and is announced again. */
  const count = useRef(0);

  const leave = useCallback((row: { list: string; id: string; at: number }, words: string) => {
    count.current += 1;
    setLeft({ ...row, words, n: count.current });
  }, []);
  const clear = useCallback(() => {
    setLeft(null);
  }, []);
  const placed = useCallback(
    (list: string, ids: readonly string[]) => {
      const at = leftPlace(left, list, ids);
      return left === null || at === null ? null : { at, left };
    },
    [left],
  );
  const arrived = useCallback(() => {
    giveBack(line);
  }, [giveBack]);

  return { notePress, giveBack, line, leave, placed, clear, arrived };
}
