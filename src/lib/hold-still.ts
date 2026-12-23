/* A panel's body scrolls from lg; anywhere else the page does. */
export function scrollerOf(row: Element): HTMLElement | null {
  return row.closest<HTMLElement>("[data-sheet-body]");
}

/* How far the scroller has scrolled: what a content coordinate loses to reach the view. */
export function scrollOf(scroller: HTMLElement | null): number {
  return scroller === null ? window.scrollY : scroller.scrollTop;
}

/* The furthest the scroller can scroll now: the page's foot, or a panel body's. */
export function scrollEndOf(scroller: HTMLElement | null): number {
  const end =
    scroller === null
      ? document.documentElement.scrollHeight - window.innerHeight
      : scroller.scrollHeight - scroller.clientHeight;
  return Math.max(0, end);
}

/*
 * How far to scroll to put the scroller at `target` (D-338-2), never past its end: a browser
 * clamp already moved the page, and asking for the change again would move it twice.
 */
export function commitShift({
  target,
  now,
  end,
}: {
  target: number;
  now: number;
  end: number;
}): number {
  // A page already past its end (the iOS keyboard) is not scrolled back by the overshoot.
  const shift = Math.min(target, Math.max(end, now)) - now;
  return Math.abs(shift) > 0.5 ? shift : 0;
}

/* What adds a box's viewport position up to its position in the scroller. */
export function scrolledBy(scroller: HTMLElement | null): number {
  return scroller === null
    ? window.scrollY
    : scroller.scrollTop - scroller.getBoundingClientRect().top;
}

/*
 * A slot inside a row's controls sits in a box-less host (`display: contents`,
 * `data-slot-host`): what follows it is what follows the host.
 */
export const SLOT_HOST = "data-slot-host";

/* A slot that is not drawn has no box to measure from, so what follows it is the measure. */
function nextShown(slot: HTMLElement): Element | null {
  let next = slot.nextElementSibling;
  while (next instanceof HTMLElement && next.hidden) next = next.nextElementSibling;
  return next;
}

/* Where a slot not drawn and last in its parent would start: after what is drawn before it, else at the parent's content. */
function endOfParent(slot: HTMLElement): number {
  let before = slot.previousElementSibling;
  while (before instanceof HTMLElement && before.hidden) before = before.previousElementSibling;
  if (before !== null) return before.getBoundingClientRect().bottom;
  const parent = slot.parentElement;
  if (parent === null) return 0;
  const style = getComputedStyle(parent);
  return (
    parent.getBoundingClientRect().top +
    (parseFloat(style.borderTopWidth) || 0) +
    (parseFloat(style.paddingTop) || 0)
  );
}

/*
 * Where a slot starts in the viewport and how far it reaches: from its top to
 * the next element's top, which counts the margin it collapses with, or its own
 * height when nothing follows. A slot opens with the gap the next element had
 * above it, as a margin and not padding: the reach runs to the next's top, so
 * padding above the line would count that gap a second time. Only this slot, so
 * two slots changing in one commit never count each other. A slot not drawn
 * reaches 0 and starts where what follows it does, or where its parent's drawn
 * content ends when nothing does.
 */
export function measureSlot(slot: HTMLElement): { top: number; extent: number } {
  const parent = slot.parentElement;
  const anchor = parent?.hasAttribute(SLOT_HOST) ? parent : slot;
  const next = nextShown(anchor);
  const own = slot.hidden ? null : slot.getBoundingClientRect();
  if (own === null) {
    return {
      top: next === null ? endOfParent(anchor) : next.getBoundingClientRect().top,
      extent: 0,
    };
  }
  return { top: own.top, extent: (next?.getBoundingClientRect().top ?? own.bottom) - own.top };
}

/* What a line must clear at the top: the banner and the sync row on the page; a sheet's body has none. */
export function clearanceOf(slot: HTMLElement, scroller: HTMLElement | null): number {
  return scroller === null ? parseFloat(getComputedStyle(slot).scrollMarginTop) || 0 : 0;
}

/* What a control must clear at the bottom: the nav and its banner on the page; a sheet's body has none. */
export function ceilingOf(slot: HTMLElement, scroller: HTMLElement | null): number {
  if (scroller !== null) return scroller.getBoundingClientRect().bottom;
  return window.innerHeight - (parseFloat(getComputedStyle(slot).scrollMarginBottom) || 0);
}

/*
 * What `scrollIntoView({ block: "nearest" })` keeps clear around a row, in viewport px: on the
 * page the row's scroll margins; in a sheet's body also the body's edges and scroll padding
 * (its docked actions sit in the bottom padding).
 */
export function roomOf(
  row: HTMLElement,
  scroller: HTMLElement | null,
): { clearance: number; ceiling: number } {
  const margin = getComputedStyle(row);
  const above = parseFloat(margin.scrollMarginTop) || 0;
  const below = parseFloat(margin.scrollMarginBottom) || 0;
  if (scroller === null) return { clearance: above, ceiling: window.innerHeight - below };
  const body = scroller.getBoundingClientRect();
  const padding = getComputedStyle(scroller);
  return {
    clearance: body.top + (parseFloat(padding.scrollPaddingTop) || 0) + above,
    ceiling: body.bottom - (parseFloat(padding.scrollPaddingBottom) || 0) - below,
  };
}

/*
 * How far to scroll for a line that changed from `before` to `after` tall
 * (D-315-1): its own change, when it began above what the member can see. All
 * in the scroller's content coordinates, as D-300-17's are.
 */
export function holdShift({
  slotTop,
  before,
  after,
  scroll,
  clearance,
  locked = false,
  reach = 0,
}: {
  slotTop: number;
  before: number;
  after: number;
  scroll: number;
  clearance: number;
  /* A page held inert behind a panel: nobody can scroll it, so a line in view moves it too. */
  locked?: boolean;
  /* How far down the view goes, for a locked page. */
  reach?: number;
}): number {
  const at = slotTop - scroll;
  if (locked ? at >= reach : at >= clearance) return 0;
  const change = after - before;
  return Math.abs(change) > 0.5 ? change : 0;
}

/*
 * How far to scroll to put the control a member pressed back where it was
 * after a line was drawn above it (D-315-13): by how far it moved down. When
 * that would leave the line's top above `floor` (the view's top and what the
 * banner covers), the smallest scroll that brings it into view, and the control
 * is left that far lower, but never below `ceiling`.
 */
export function keepShift({
  controlTop,
  controlBottom,
  controlNow,
  lineTop,
  floor,
  ceiling,
}: {
  controlTop: number;
  controlBottom: number;
  controlNow: number;
  lineTop: number;
  floor: number;
  /* The lowest the control may end: above the nav and what sits over the bottom. */
  ceiling: number;
}): number {
  const back = controlNow - controlTop;
  // The control's clearance wins: a line that cannot then fit is left above the floor.
  const room = Math.max(0, ceiling - controlBottom);
  const nudge = Math.max(Math.min(0, lineTop - back - floor), -room);
  const shift = back + nudge;
  return Math.abs(shift) > 0.5 ? shift : 0;
}

/*
 * Where a pointer press landed on its button, read from its click while that is still being
 * dispatched (D-332-2). Null for a key press (detail 0), a click already over, or a press on
 * no button.
 */
export function tapOf(
  click: MouseEvent | null,
): { control: HTMLButtonElement; offset: number } | null {
  if (click === null || click.eventPhase === Event.NONE || click.detail === 0) return null;
  const control = click.target instanceof Element ? click.target.closest("button") : null;
  return control === null
    ? null
    : { control, offset: click.clientY - control.getBoundingClientRect().top };
}

/*
 * How far to scroll for a sentence that took the place of a row that began above the view
 * (D-300-17's "above" arm, after a tap, D-332-1). All in the scroller's content coordinates.
 * The sentence's foot goes to the row's old foot, unless that leaves the old tap point above
 * the sentence's middle: then its middle goes on the tap point, or its top on `floor` when
 * that puts the middle lower. The foot still wins when it asks for the larger scroll, and the
 * top may then sit above `floor`. After a tap its foot also goes no lower than `ceiling` (which
 * binds only where both landings would leave it lower), unless that lifts its top above `floor`
 * (#340). `alone`, the foot does not win past `floor`: no nearest scroll follows to bring the
 * top back (#353).
 */
export function aboveShift({
  top,
  bottom,
  rowBottom,
  tap,
  floor,
  ceiling,
  alone = false,
}: {
  /* The sentence as drawn. */
  top: number;
  bottom: number;
  /* The row's foot as it left. */
  rowBottom: number;
  /* The old tap point, or null when there is none to keep. */
  tap: number | null;
  /* The view's top plus what the banner covers, or 12px above the tap point if that is higher, never above what is pinned. */
  floor: number;
  /* The lowest the sentence's foot may go: above the nav, or a panel body's foot. */
  ceiling: number;
  /* Nothing scrolls the sentence after this: a kept tap in a sheet's body (#353). */
  alone?: boolean;
}): number {
  const foot = bottom - rowBottom;
  if (tap === null) return foot;
  const clear = Math.min(bottom - ceiling, top - floor);
  const half = (bottom - top) / 2;
  const shift = Math.max(foot, top + half - Math.max(tap, floor + half), clear);
  return alone ? Math.min(shift, top - floor) : shift;
}

/*
 * At least 12px of sentence either side of the tap, so a fingertip does not reach the control
 * above. It does not keep the top clear of a pinned bar: `tapFloor` bounds that.
 */
export const TAP_MARGIN = 12;

/* The sync row while a summary pins it (globals.css's :root:has() reads it too). */
export const SYNC_PINNED = "data-sync-pinned";

/*
 * How far down the view what is pinned over the page's top reaches now: the update banner
 * (`--banner-top` on <html>, 0 when none), the pinned sync row under it, and the head of the
 * sentence's table (sticky on wide screens; `display: none` as cards, so 0). The banner's 0 keeps
 * it from going above the view's top.
 */
export function pinnedFoot(sentence?: Element | null): number {
  const banner = parseFloat(document.documentElement.style.getPropertyValue("--banner-top")) || 0;
  const sync = document.querySelector(`[${SYNC_PINNED}]`)?.getBoundingClientRect().bottom ?? 0;
  const head = sentence?.closest("table")?.querySelector("th")?.getBoundingClientRect().bottom ?? 0;
  return Math.max(banner, sync, head);
}

/*
 * The floor after a kept tap, in content coordinates (D-332-10): the clearance, or TAP_MARGIN
 * above the tap where that is higher, but never above `pinned` (view px) below `view`.
 */
export function tapFloor({
  view,
  clearance,
  tap,
  pinned,
}: {
  view: number;
  clearance: number;
  tap: number;
  pinned: number;
}): number {
  return Math.min(view + clearance, Math.max(tap - TAP_MARGIN, view + pinned));
}

/*
 * How far to scroll for a sentence that took the place of a row that began in view
 * (D-300-17's in-view arm, D-315-4, after a tap, #340). All in the scroller's content
 * coordinates. Top to top when that holds the tap with TAP_MARGIN either side, or when there
 * is no tap to keep; otherwise the sentence's middle goes on the tap, its foot no lower than
 * `ceiling` and its top no higher than `floor`, which wins when both cannot hold. A held
 * sentence is left to the nearest scroll that follows; `alone`, none does, so its foot is
 * lifted to `ceiling` here, which keeps the tap in it (#353).
 */
export function inViewShift({
  top,
  bottom,
  rowTop,
  tap,
  floor,
  ceiling,
  alone = false,
}: {
  /* The sentence as drawn. */
  top: number;
  bottom: number;
  /* The row's top as it left. */
  rowTop: number;
  /* The old tap point, or null when there is none to keep. */
  tap: number | null;
  /* As `aboveShift`'s. */
  floor: number;
  /* The lowest the sentence's foot may go: above the nav, or a panel body's foot. */
  ceiling: number;
  /* As `aboveShift`'s. */
  alone?: boolean;
}): number {
  const kept = top - rowTop;
  if (tap === null) return kept;
  const height = bottom - top;
  const held = tap >= rowTop + TAP_MARGIN && tap <= rowTop + height - TAP_MARGIN;
  if (held && !alone) return kept;
  return top - Math.max(floor, Math.min(held ? rowTop : tap - height / 2, ceiling - height));
}
