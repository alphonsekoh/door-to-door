/*
 * Rows whose change saved, kept until their list is read whole (D-315-7). A
 * row is said only once a re-read has failed: until then the list is about to
 * be drawn afresh, and a line there would only be taken away again.
 */
export type SavedRows = ReadonlyMap<string, { words: string; shown: boolean }>;

export const NO_SAVED_ROWS: SavedRows = new Map();

/* A row saved again keeps its line standing, with the new words. */
export function savedRow(rows: SavedRows, key: string, words: string): SavedRows {
  return new Map(rows).set(key, { words, shown: rows.get(key)?.shown ?? false });
}

/* The re-read failed: every row saved so far is said. */
export function readFailed(rows: SavedRows): SavedRows {
  if ([...rows.values()].every((row) => row.shown)) return rows;
  return new Map([...rows].map(([key, row]) => [key, { ...row, shown: true }]));
}

/* The list was read whole: what was saved is shown by the read itself. */
export function readWhole(rows: SavedRows): SavedRows {
  return rows.size === 0 ? rows : NO_SAVED_ROWS;
}

export function sayAt(rows: SavedRows, key: string): string | null {
  const row = rows.get(key);
  return row?.shown ? row.words : null;
}
