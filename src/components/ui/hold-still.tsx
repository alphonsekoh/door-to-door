"use client";

import { Component, createRef, type ReactNode } from "react";
import { heldForRow, holdAnchoring } from "@/lib/anchoring";
import { type CommitHold, joinCommit } from "@/lib/hold-commit";
import {
  ceilingOf,
  clearanceOf,
  commitShift,
  holdShift,
  keepShift,
  measureSlot,
  scrollEndOf,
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
  commit: CommitHold;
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
 * Holds in one commit on one scroller share the frame from before it (#338): each scrolls
 * the page to where the member was plus the changes so far, never past its end, so a
 * browser clamp or move in the commit is not kept as if the member scrolled. The target is
 * absolute, so it also undoes any earlier scroll on its scroller in the same commit: safe for a
 * scroll that runs after it, as HoldReorder's does. The focus a Try again gives "Loaded." scrolls
 * before the rows' own effects: a row's sentence then stays out of the frame (`viewTaken`, #349),
 * but a line in a row still undoes it.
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
    const box = control?.getBoundingClientRect() ?? null;
    const ceiling = ceilingOf(slot, scroller);
    const slotTop = top + scrolledBy(scroller);
    // The last thing that can throw: nothing above it may leak the commit record.
    const commit = joinCommit(scroller ?? document.documentElement, scroll);
    // In the commit's frame: an earlier hold's snapshot may have seen the browser move the page since.
    const toBase = scroll - commit.base;
    return {
      scroller,
      slotTop,
      before: extent,
      commit,
      clearance,
      keeping:
        control === null || box === null
          ? null
          : { control, top: box.top + toBase, bottom: box.bottom + toBase },
      ceiling,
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
    const { commit, scroller } = snapshot;
    try {
      const slot = this.slot.current;
      if (slot === null) return;
      // A control replaced by the change has no place to go back to.
      const keeping = snapshot.keeping?.control.isConnected === true ? snapshot.keeping : null;
      const now = scrollOf(scroller);
      let target: number;
      if (keeping === null) {
        const change = holdShift({
          slotTop: snapshot.slotTop,
          before: snapshot.before,
          after: measureSlot(slot).extent,
          // The view the member left: a clamp or the browser's own move in this commit is not it.
          scroll: commit.base,
          clearance: snapshot.clearance,
          locked: snapshot.locked,
          reach: window.innerHeight,
        });
        if (change === 0) return;
        target = commit.add(change);
      } else {
        target = commit.put(
          now +
            keepShift({
              controlTop: keeping.top,
              controlBottom: keeping.bottom,
              controlNow: keeping.control.getBoundingClientRect().top,
              lineTop: (slot.firstElementChild ?? slot).getBoundingClientRect().top,
              floor: (scroller?.getBoundingClientRect().top ?? 0) + snapshot.clearance,
              ceiling: snapshot.ceiling,
            }),
        );
      }
      const shift = commitShift({ target, now, end: scrollEndOf(scroller) });
      if (shift !== 0) (scroller ?? window).scrollBy({ top: shift, behavior: "instant" });
    } finally {
      commit.leave();
      snapshot.release();
    }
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
