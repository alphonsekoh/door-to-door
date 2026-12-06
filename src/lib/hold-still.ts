/* A panel's body scrolls from lg; anywhere else the page does. */
export function scrollerOf(row: Element): HTMLElement | null {
  return row.closest<HTMLElement>("[data-sheet-body]");
}

/* How far the scroller has scrolled: what a content coordinate loses to reach the view. */
export function scrollOf(scroller: HTMLElement | null): number {
  return scroller === null ? window.scrollY : scroller.scrollTop;
}

/* What adds a box's viewport position up to its position in the scroller. */
export function scrolledBy(scroller: HTMLElement | null): number {
  return scroller === null
    ? window.scrollY
    : scroller.scrollTop - scroller.getBoundingClientRect().top;
}

/* A slot that is not drawn has no box to measure from, so what follows it is the measure. */
function nextShown(slot: HTMLElement): Element | null {
  let next = slot.nextElementSibling;
  while (next instanceof HTMLElement && next.hidden) next = next.nextElementSibling;
  return next;
}

/*
 * Where a slot starts in the viewport and how far it reaches: from its top to
 * the next element's top, which counts the margin it collapses with, or its own
 * height when nothing follows. Only this slot, so two slots changing in one
 * commit never count each other. A slot not drawn reaches 0 and starts where
 * what follows it does.
 */
export function measureSlot(slot: HTMLElement): { top: number; extent: number } {
  const next = nextShown(slot);
  const own = slot.hidden ? null : slot.getBoundingClientRect();
  if (own === null) return { top: next?.getBoundingClientRect().top ?? 0, extent: 0 };
  return { top: own.top, extent: (next?.getBoundingClientRect().top ?? own.bottom) - own.top };
}

/* What a line must clear at the top: the banner and the sync row on the page; a sheet's body has none. */
export function clearanceOf(slot: HTMLElement, scroller: HTMLElement | null): number {
  return scroller === null ? parseFloat(getComputedStyle(slot).scrollMarginTop) || 0 : 0;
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
}: {
  slotTop: number;
  before: number;
  after: number;
  scroll: number;
  clearance: number;
}): number {
  if (slotTop - scroll >= clearance) return 0;
  const change = after - before;
  return Math.abs(change) > 0.5 ? change : 0;
}
