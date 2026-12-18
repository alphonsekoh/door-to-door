"use client";

import { Fragment, type ReactNode, useCallback, useLayoutEffect, useRef } from "react";
import { SCROLL_TOGETHER } from "@/lib/hooks/use-press-focus";
import type { LeftRows, Placed } from "@/lib/hooks/use-left-row";
import type { LeftRow } from "@/lib/lists/left-row";

/* A key no row id can be: the sentence keeps its node as rows shift around it. */
const LEFT_LINE_KEY = "left-line";

const CLEAR = {
  nav: "scroll-clear-sentence",
  chrome: "scroll-clear-chrome",
};

/* Whole class strings, so Tailwind finds them. */
const TABLE = {
  list: {
    row: "block border-b border-border last:border-b-0 list-table:table-row",
    cell: "block px-4 py-3 list-table:table-cell list-table:px-3 list-table:py-2",
    line: "scroll-clear-list-head scroll-clear-sentence-bottom",
  },
  wide: {
    row: "block wide-table:table-row wide-table:border-b wide-table:border-border",
    cell: "block wide-table:table-cell wide-table:px-3 wide-table:py-2",
    line: "scroll-clear-sentence",
  },
};

/*
 * The sentence that replaces a row which left its list (D-300-2). Only a
 * line, never a control, so Enter on it does nothing. Polite, and a new node
 * each time it changes (`key`), so it is read out again.
 *
 * It is drawn once the row has gone, so focus moves as it is drawn
 * (`arrived`), whichever came first, the sheet's close or the re-read. As a
 * `tr` it is one cell across the table's columns, padded as the table's are
 * (`table`: the lists' tables clear a sticky head; the Sessions table, a
 * table from 46rem with none, does not).
 */
export function LeftLine({
  rows,
  left,
  as = "li",
  colSpan = 1,
  tone = "success",
  clear = "nav",
  table = "list",
}: {
  rows: LeftRows;
  left: LeftRow;
  as?: "li" | "tr" | "div";
  colSpan?: number;
  tone?: "success" | "info";
  clear?: "nav" | "chrome";
  /* Which table a `tr` sits in: the Sessions table turns to one at 46rem and has no sticky head (D-382-14). */
  table?: "list" | "wide";
}) {
  const { arrived, line: place } = rows;
  const held = useRef<HTMLElement | null>(null);
  const hold = useCallback((element: HTMLElement | null) => {
    held.current = element;
  }, []);
  useLayoutEffect(() => {
    arrived(left.n, held.current);
  }, [arrived, left.n]);

  const line = (
    <p
      key={left.n}
      ref={place}
      tabIndex={-1}
      data-left-line=""
      role="status"
      className={`${as === "tr" ? TABLE[table].line : CLEAR[clear]} ${(left.tone ?? tone) === "info" ? "notice-info" : "notice-success"}`}
    >
      {left.words}
    </p>
  );
  if (as === "tr") {
    return (
      /* Drawn as the list's own rows are: a block under the cards a phone
         has, and a row of one spanning cell where the list is a table. */
      <tr ref={hold} role="row" className={TABLE[table].row}>
        <td role="cell" colSpan={colSpan} className={TABLE[table].cell}>
          {line}
        </td>
      </tr>
    );
  }
  return as === "li" ? <li ref={hold}>{line}</li> : <div ref={hold}>{line}</div>;
}

/*
 * An empty list's line, with the sentence that may be drawn above it. The
 * focus scroll takes the pair into view together (`SCROLL_TOGETHER`), clear of
 * the nav and any banner, whatever the text size makes of the line's height.
 */
export function EmptyUnderLine({ children }: { children: ReactNode }) {
  return (
    <div {...{ [SCROLL_TOGETHER]: "" }} className="scroll-clear-nav space-y-4">
      {children}
    </div>
  );
}

/*
 * The rows, with the sentence drawn before the one at its place, or after the
 * last. One flat keyed list, the sentence under a key of its own: rows added
 * above or below it shift its index, and a sentence nested in the row that
 * happens to be there would be remounted, losing focus and being read out
 * again.
 */
export function withLeftLine<T>(
  items: readonly T[],
  gone: Placed | null,
  key: (item: T) => string,
  row: (item: T, index: number) => ReactNode,
  line: (left: LeftRow) => ReactNode,
): ReactNode {
  const nodes = items.map((item, index) => <Fragment key={key(item)}>{row(item, index)}</Fragment>);
  if (gone !== null) {
    nodes.splice(gone.at, 0, <Fragment key={LEFT_LINE_KEY}>{line(gone.left)}</Fragment>);
  }
  return nodes;
}
