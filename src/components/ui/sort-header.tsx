import { ariaSort, type Sort } from "@/lib/tables/sort";

/*
 * A table's column heads, for the tables that are a table only where there is
 * room (D-283-14). Sticky under the pinned sync row; below that the whole head
 * row is folded away, and with it the sort buttons.
 */
export const HEAD_CELL =
  "tabular:table-cell tabular:sticky tabular:sticky-below-sync tabular:z-10 tabular:border-b tabular:border-border tabular:bg-surface tabular:px-3 tabular:text-start tabular:text-caption tabular:font-semibold tabular:text-foreground-muted";

/* A head whose button sorts the rows. 44px square at least, as every control. */
export function SortHeader<Key extends string>({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: Key;
  sort: Sort<Key>;
  onSort: (key: Key) => void;
}) {
  const direction = ariaSort(sort, sortKey);
  return (
    <th role="columnheader" scope="col" aria-sort={direction} className={HEAD_CELL}>
      <button
        type="button"
        onClick={() => {
          onSort(sortKey);
        }}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 font-semibold"
      >
        {label}
        <span aria-hidden="true">
          {direction === "ascending" ? "▲" : direction === "descending" ? "▼" : ""}
        </span>
      </button>
    </th>
  );
}
