"use client";

import { Component, createRef, type ReactNode } from "react";
import { heldForRow, holdAnchoring } from "@/lib/anchoring";
import {
  ceilingOf,
  clearanceOf,
  holdShift,
  keepShift,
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
  /*
   * The control a member pressed, while they are still at it: the line drawn
   * above it leaves it where it was (D-315-13), instead of holding what is
   * above the view. Null when they are not, and it is asked before the change.
   */
  keep?: (() => HTMLElement | null) | undefined;
  className?: string | undefined;
  children: ReactNode;
};

type Snapshot = {
  scroller: HTMLElement | null;
  slotTop: number;
  before: number;
  scroll: number;
  clearance: number;
  keeping: { control: HTMLElement; top: number; bottom: number } | null;
  ceiling: number;
  locked: boolean;
  release: () => void;
};

/*
 * A slot for a line that comes and goes above rows (D-315-1). One that appears,
 * changes or goes above what the member can see scrolls the scroller by its own
 * change in height, so nothing in view moves; one in view behind a panel does
 * too, as the page cannot be scrolled from under the member (D-315-14). It
 * takes no focus. Given a control to `keep`, it holds that one still instead
 * (D-315-13): the control goes back to its place and the rows above shift, and
 * the line is nudged into view only if that leaves it above the top, and never
 * so far that the control ends under the nav (the control's clearance wins).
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
    const control = this.props.open ? (this.props.keep?.() ?? null) : null;
    return {
      scroller,
      slotTop: top + scrolledBy(scroller),
      before: extent,
      scroll,
      clearance,
      keeping:
        control === null
          ? null
          : {
              control,
              top: control.getBoundingClientRect().top,
              bottom: control.getBoundingClientRect().bottom,
            },
      ceiling: ceilingOf(slot, scroller),
      // The page behind a panel is inert: nobody can scroll it from under the member.
      locked: scroller === null && slot.closest("[inert]") !== null,
      release: holdAnchoring(scroller ?? document.documentElement, "line"),
    };
  }

  override componentDidUpdate(
    _prev: Readonly<Props>,
    _state: Readonly<Record<string, never>>,
    snapshot: Snapshot | null,
  ): void {
    if (snapshot === null) return;
    const slot = this.slot.current;
    if (slot !== null) {
      // A control replaced by the change has no place to go back to.
      const keeping = snapshot.keeping?.control.isConnected === true ? snapshot.keeping : null;
      const shift =
        keeping === null
          ? holdShift({
              slotTop: snapshot.slotTop,
              before: snapshot.before,
              after: measureSlot(slot).extent,
              scroll: snapshot.scroll,
              clearance: snapshot.clearance,
              locked: snapshot.locked,
              reach: window.innerHeight,
            })
          : keepShift({
              controlTop: keeping.top,
              controlBottom: keeping.bottom,
              controlNow: keeping.control.getBoundingClientRect().top,
              lineTop: (slot.firstElementChild ?? slot).getBoundingClientRect().top,
              floor: (snapshot.scroller?.getBoundingClientRect().top ?? 0) + snapshot.clearance,
              ceiling: snapshot.ceiling,
            });
      if (shift !== 0) (snapshot.scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
    }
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
