/*
 * Switches a scroller's scroll anchoring off while something measured before a
 * change keeps the view still by hand: the browser anchoring too would move it
 * twice (D-300-20, D-315-3). Counted, as a row's keep-still and a line's hold
 * can be out on one scroller at once; it comes back with the last release.
 */
export type HoldKind = "row" | "line";

type Holds = Record<HoldKind, number>;

const holds = new WeakMap<HTMLElement, Holds>();

export function holdAnchoring(element: HTMLElement, kind: HoldKind): () => void {
  const counts = holds.get(element) ?? { row: 0, line: 0 };
  holds.set(element, counts);
  counts[kind] += 1;
  element.style.setProperty("overflow-anchor", "none");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    counts[kind] -= 1;
    if (counts.row + counts.line === 0) element.style.removeProperty("overflow-anchor");
  };
}

/* A row's keep-still holds this scroller: its sentence's arrival accounts for what is above it. */
export function heldForRow(element: HTMLElement): boolean {
  return (holds.get(element)?.row ?? 0) > 0;
}
