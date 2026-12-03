/*
 * A row that left its list after a change made from it is replaced, where it
 * was, by a sentence saying what happened (D-300-2). `at` is the row's index
 * when it was pressed; the list re-reads, perhaps from its first page, so the
 * place is found again among the rows now drawn (D-300-4).
 */
export type LeftRow = { list: string; id: string; at: number; words: string; n: number };

/*
 * Where the sentence goes among `ids`, the rows of `list` now drawn: before
 * the row at that index, or after the last. Null when there is nothing to
 * place: no sentence, another list's, or the row is still drawn.
 */
export function leftPlace(
  left: LeftRow | null,
  list: string,
  ids: readonly string[],
): number | null {
  if (left?.list !== list || ids.includes(left.id)) return null;
  return Math.min(left.at, ids.length);
}
