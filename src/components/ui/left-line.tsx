"use client";

import { Fragment, type ReactNode, useLayoutEffect } from "react";
import type { LeftRows, Placed } from "@/lib/hooks/use-left-row";
import type { LeftRow } from "@/lib/lists/left-row";

/*
 * The sentence that replaces a row which left its list (D-300-2). Only a
 * line, never a control, so Enter on it does nothing. Polite, and a new node
 * each time it changes (`key`), so it is read out again.
 *
 * It is drawn once the row has gone, so focus moves as it is drawn
 * (`arrived`), whichever came first, the sheet's close or the re-read. As a
 * `tr` it is one cell across the table's columns.
 */
export function LeftLine({
  rows,
  left,
  as = "li",
  colSpan = 1,
  tone = "success",
  clear = "nav",
}: {
  rows: LeftRows;
  left: LeftRow;
  as?: "li" | "tr" | "div";
  colSpan?: number;
  tone?: "success" | "info";
  clear?: "nav" | "chrome";
}) {
  const { arrived, line: place } = rows;
  useLayoutEffect(() => {
    arrived();
  }, [arrived, left.n]);

  const line = (
    <p
      key={left.n}
      ref={place}
      tabIndex={-1}
      role="status"
      className={`${clear === "nav" ? "scroll-clear-nav" : "scroll-clear-chrome"} ${tone === "info" ? "notice-info" : "notice-success"}`}
    >
      {left.words}
    </p>
  );
  if (as === "tr") {
    return (
      /* Drawn as the list's own rows are: a block under the cards a phone
         has, and a row of one spanning cell where the list is a table. */
      <tr role="row" className="block list-table:table-row">
        <td role="cell" colSpan={colSpan} className="block px-4 py-3 list-table:table-cell">
          {line}
        </td>
      </tr>
    );
  }
  return as === "li" ? <li>{line}</li> : <div>{line}</div>;
}

/* The rows, with the sentence drawn before the one at its place, or after the last. */
export function withLeftLine<T>(
  items: readonly T[],
  gone: Placed | null,
  key: (item: T) => string,
  row: (item: T, index: number) => ReactNode,
  line: (left: LeftRow) => ReactNode,
): ReactNode {
  return (
    <>
      {items.map((item, index) => (
        <Fragment key={key(item)}>
          {gone?.at === index ? line(gone.left) : null}
          {row(item, index)}
        </Fragment>
      ))}
      {gone?.at === items.length ? line(gone.left) : null}
    </>
  );
}
