"use client";

import { Component, type ReactNode } from "react";
import { heldForRow, holdAnchoring } from "@/lib/anchoring";
import { ceilingOf, clearanceOf, scrollerOf } from "@/lib/hold-still";
import { leftRowAttr, leftRowElement } from "@/lib/lists/left-row";
import {
  type Box,
  firstRowShift,
  heldBox,
  reordered,
  staying,
  withLine,
} from "@/lib/lists/reorder";

type Props = {
  list: string;
  /* The row ids in drawn order. */
  ids: readonly string[];
  /* Where the list's sentence is drawn, if it has one. */
  at: number | null;
  /* What the list says: a new value is a change that may reorder rows. */
  watch: unknown;
  /*
   * The order the member asked for: a change brings the list's first row into
   * view instead of holding a place (#342).
   */
  order: string;
  /* False where the change was asked for (a sort, an amend, a pick), not a poll's answer. */
  still: boolean;
  children: ReactNode;
};

type Snapshot =
  | {
      kind: "hold";
      element: HTMLElement;
      top: number;
      scroller: HTMLElement | null;
      release: () => void;
    }
  | { kind: "first"; scroller: HTMLElement | null; offset: number; release: () => void };

const offsetOf = (scroller: HTMLElement | null): number =>
  scroller === null ? window.scrollY : scroller.scrollTop;

/*
 * Holds what the member is looking at across a poll that reorders the rows a
 * list keeps (#331): the focused element when it is in view, else the topmost
 * staying row in view (one that kept its place among the others, wholly in
 * view if any is) while the list begins above it. React moves the rows a moved
 * row passes, the sentence among them, and the browser then re-anchors on the
 * row React left in place, so the page follows it; this scrolls back by how far
 * the held element moved. React restores focus within the commit, so it takes none.
 * A change of `order` is the member's own sort, a new question: no place is
 * held, and the new first row is brought into view instead (#342).
 * A class, for `getSnapshotBeforeUpdate` (D-315-2). Draws no box of its own.
 */
export class HoldReorder extends Component<Props, Record<string, never>, Snapshot | null> {
  override getSnapshotBeforeUpdate(prev: Readonly<Props>): Snapshot | null {
    const { list, ids, at, watch, still, order } = this.props;
    if (prev.order !== order) {
      const was = prev.ids[0];
      const row = was === undefined ? null : leftRowElement(list, was);
      const scroller = row === null ? null : scrollerOf(row);
      return {
        kind: "first",
        scroller,
        // WebKit moves the page itself when anchoring goes off on <body>: the shift is measured from here.
        offset: offsetOf(scroller),
        release: holdAnchoring(scroller ?? document.documentElement, "line"),
      };
    }
    if (prev.watch === watch || !still) return null;
    if (!reordered(withLine(prev.ids, prev.at), withLine(ids, at))) return null;
    const first = prev.ids[0];
    const firstRow = first === undefined ? null : leftRowElement(list, first);
    const container = firstRow?.parentElement;
    if (firstRow === null || container === null || container === undefined) return null;
    const scroller = scrollerOf(firstRow);
    // A leaving row's keep-still holds the page: its sentence's arrival accounts for this.
    if (heldForRow(scroller ?? document.documentElement)) return null;

    const origin = scroller?.getBoundingClientRect().top ?? 0;
    const boxOf = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top - origin, bottom: rect.bottom - origin };
    };
    // A row the poll moved is no place to hold: the page would follow it through the list.
    const stay = staying(prev.ids, ids);
    const kept = new Set(
      ids.filter((id) => stay.has(id)).map((id) => leftRowAttr(list, id)["data-left-row"]),
    );
    const rows = Array.from(container.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && kept.has(child.dataset["leftRow"] ?? ""),
    );
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && container.contains(active) ? active : null;
    const inStayingRow = inside !== null && rows.some((row) => row.contains(inside));
    const inAnyRow =
      inside !== null &&
      Array.from(container.children).some(
        (child) =>
          child instanceof HTMLElement &&
          child.hasAttribute("data-left-row") &&
          child.contains(inside),
      );
    const focused = inside !== null && (inStayingRow || (!inAnyRow && at !== null)) ? inside : null;

    const picked = heldBox({
      focused: focused === null ? null : boxOf(focused),
      rows: rows.map(boxOf),
      listTop: boxOf(container.firstElementChild ?? container).top,
      clearance: clearanceOf(firstRow, scroller),
      reach: scroller?.clientHeight ?? window.innerHeight,
    });
    const element = picked === "focused" ? focused : picked === null ? null : rows[picked];
    if (element === null || element === undefined) return null;
    // Measured before anchoring goes off, so changes already pending are still anchored as usual.
    const top = element.getBoundingClientRect().top;
    return {
      kind: "hold",
      element,
      top,
      scroller,
      release: holdAnchoring(scroller ?? document.documentElement, "line"),
    };
  }

  override componentDidUpdate(
    _prev: Readonly<Props>,
    _state: Readonly<Record<string, never>>,
    snapshot: Snapshot | null,
  ): void {
    if (snapshot === null) return;
    const { list, ids } = this.props;
    const { scroller } = snapshot;
    let shift = 0;
    if (snapshot.kind === "hold") {
      shift = snapshot.element.getBoundingClientRect().top - snapshot.top;
    } else {
      const id = ids[0];
      const row = id === undefined ? null : leftRowElement(list, id);
      if (row !== null) {
        const rect = row.getBoundingClientRect();
        // The row's box as it would be had the page not moved since the snapshot.
        const moved = offsetOf(scroller) - snapshot.offset;
        shift =
          firstRowShift({
            top: rect.top + moved,
            bottom: rect.bottom + moved,
            clearance: (scroller?.getBoundingClientRect().top ?? 0) + clearanceOf(row, scroller),
            ceiling: ceilingOf(row, scroller),
          }) - moved;
      }
    }
    if (Math.abs(shift) > 0.5) (scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
    snapshot.release();
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
