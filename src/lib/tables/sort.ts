/*
 * Sorting a table by its column headers: which way a click turns the order,
 * and what `aria-sort` says of each header.
 */

export type SortDirection = "ascending" | "descending";

export type Sort<Key extends string> = { key: Key; direction: SortDirection };

/* A column new to the order starts the way its data is most useful first; the
   column already in order reverses. */
export function nextSort<Key extends string>(
  current: Sort<Key>,
  key: Key,
  firstDirection: SortDirection,
): Sort<Key> {
  if (current.key !== key) return { key, direction: firstDirection };
  return { key, direction: current.direction === "ascending" ? "descending" : "ascending" };
}

export function ariaSort<Key extends string>(current: Sort<Key>, key: Key): SortDirection | "none" {
  return current.key === key ? current.direction : "none";
}
