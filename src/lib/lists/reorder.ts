/*
 * What a list holds still when a poll reorders the rows it keeps (#331): the
 * pure parts of `HoldReorder`. React leaves one row in place and moves the rows
 * it passed, and the browser anchors on the row React left, so the page goes with it.
 */

/* Stands for a left row's sentence among row ids: no id can be this. */
const LINE = "\u0000line";

/* The ids as drawn, with the sentence where it goes, or without one for `null`. */
export function withLine(ids: readonly string[], at: number | null): string[] {
  const drawn = [...ids];
  if (at !== null) drawn.splice(Math.min(at, ids.length), 0, LINE);
  return drawn;
}

/* Whether the keys present in both lists appear in a different relative order: adds and drops do not count. */
export function reordered(before: readonly string[], after: readonly string[]): boolean {
  const now = new Set(after);
  const was = new Set(before);
  const kept = before.filter((key) => now.has(key));
  const then = after.filter((key) => was.has(key));
  return kept.some((key, index) => key !== then[index]);
}

/*
 * The keys that kept their relative order: a longest increasing subsequence of
 * the new indices, in the old order. On a tie, the one that ends latest in the
 * old order (patience sorting's replacement rule).
 */
export function staying(before: readonly string[], after: readonly string[]): Set<string> {
  const place = new Map(after.map((key, index) => [key, index]));
  type Node = { key: string; at: number; prev: Node | null };
  const tails: Node[] = [];
  for (const key of before) {
    const at = place.get(key);
    if (at === undefined) continue;
    const found = tails.findIndex((tail) => tail.at >= at);
    const low = found < 0 ? tails.length : found;
    tails[low] = { key, at, prev: tails[low - 1] ?? null };
  }
  const keys = new Set<string>();
  for (let node = tails[tails.length - 1] ?? null; node !== null; node = node.prev)
    keys.add(node.key);
  return keys;
}

export type Box = { top: number; bottom: number };

/*
 * What to hold still, from boxes measured from the scroller's top: the focused
 * element when it is in view; else, when the list begins above the view, the
 * first row wholly in view (its top at or below `clearance`), else the first
 * partly in view, as its index in `rows`; else nothing, as what is above a list
 * that begins in view does not move. A sliver under the sticky head is a poor
 * anchor: when the row below it moves, every row after it rises a full row. A
 * box is in view when it ends below `clearance` and begins above `reach`.
 */
export function heldBox({
  focused,
  rows,
  listTop,
  clearance,
  reach,
}: {
  focused: Box | null;
  rows: readonly Box[];
  listTop: number;
  clearance: number;
  reach: number;
}): "focused" | number | null {
  const seen = (box: Box) => box.bottom > clearance && box.top < reach;
  if (focused !== null && seen(focused)) return "focused";
  if (listTop >= clearance) return null;
  const whole = rows.findIndex((box) => seen(box) && box.top >= clearance);
  const first = whole < 0 ? rows.findIndex(seen) : whole;
  return first < 0 ? null : first;
}

/*
 * How far to scroll to bring a list's first row into view as
 * `scrollIntoView({ block: "nearest" })` would, in viewport px. The caller
 * reads the margins from the row rather than calling `scrollIntoView`, which
 * an engine may not honour on a table row. A row covering the whole view gets
 * its top aligned.
 */
export function firstRowShift({
  top,
  bottom,
  clearance,
  ceiling,
}: {
  top: number;
  bottom: number;
  clearance: number;
  ceiling: number;
}): number {
  if (top < clearance) return top - clearance;
  if (bottom > ceiling) return Math.min(bottom - ceiling, top - clearance);
  return 0;
}
