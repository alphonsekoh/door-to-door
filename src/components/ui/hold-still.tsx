"use client";

import { Component, createRef, type ReactNode } from "react";
import { heldForRow, holdAnchoring } from "@/lib/anchoring";
import {
  clearanceOf,
  holdShift,
  measureSlot,
  scrollOf,
  scrolledBy,
  scrollerOf,
} from "@/lib/hold-still";

type Props = {
  /* What the slot says: a new value is a change to hold still for. */
  watch: unknown;
  /* False where the change is not this slot's to hold (a pick failure is the list's, D-301-23). */
  still: boolean;
  open: boolean;
  className?: string | undefined;
  children: ReactNode;
};

type Snapshot = {
  scroller: HTMLElement | null;
  slotTop: number;
  before: number;
  scroll: number;
  clearance: number;
  release: () => void;
};

/*
 * A slot for a line that comes and goes above rows (D-315-1). One that appears,
 * changes or goes above what the member can see scrolls the scroller by its own
 * change in height, so nothing in view moves. It never brings itself into view
 * and takes no focus.
 *
 * A class, for `getSnapshotBeforeUpdate`: the only lifecycle that runs before
 * the DOM changes (D-315-2). Two lines changing in one commit, on the page and
 * in a panel, must each switch anchoring off before either forces a layout, or
 * the browser anchors one and the hold doubles it. Not drawn while `open` is
 * false, so it adds no box and no gap: never put it last in a `space-y-*`
 * parent, where a hidden last child still counts as `:last-child`.
 */
export class HoldStill extends Component<Props, Record<string, never>, Snapshot | null> {
  private slot = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(prev: Readonly<Props>): Snapshot | null {
    const { watch, still } = this.props;
    const slot = this.slot.current;
    if (slot === null || prev.watch === watch || !prev.still || !still) return null;
    const scroller = scrollerOf(slot);
    // A leaving row's keep-still holds the page: its sentence's arrival accounts for this line.
    if (heldForRow(scroller ?? document.documentElement)) return null;
    // Measured before anchoring goes off, so changes already pending are still anchored as usual.
    const { top, extent } = measureSlot(slot);
    const scroll = scrollOf(scroller);
    const clearance = clearanceOf(slot, scroller);
    return {
      scroller,
      slotTop: top + scrolledBy(scroller),
      before: extent,
      scroll,
      clearance,
      release: holdAnchoring(scroller ?? document.documentElement, "line"),
    };
  }

  override componentDidUpdate(
    _prev: Readonly<Props>,
    _state: Readonly<Record<string, never>>,
    snapshot: Snapshot | null,
  ): void {
    const slot = this.slot.current;
    if (snapshot === null || slot === null) return;
    const shift = holdShift({
      slotTop: snapshot.slotTop,
      before: snapshot.before,
      after: measureSlot(slot).extent,
      scroll: snapshot.scroll,
      clearance: snapshot.clearance,
    });
    if (shift !== 0) (snapshot.scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
    snapshot.release();
  }

  override render(): ReactNode {
    const { open, className, children } = this.props;
    return (
      <div
        ref={this.slot}
        hidden={!open}
        className={className === undefined ? "scroll-clear-nav" : `scroll-clear-nav ${className}`}
      >
        {children}
      </div>
    );
  }
}
