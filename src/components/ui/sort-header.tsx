import { ariaSort, type Sort } from "@/lib/tables/sort";

/*
 * A table's column heads, for the tables that are a table only where there is
 * room (D-283-14). Sticky under the pinned sync row; below that the whole head
 * row is folded away, and with it the sort buttons. `tabular` tables (the
 * picker) and `list-table` ones (the admin lists) differ in how wide a box they
 * ask for.
 */
export const HEAD_CELL =
  "tabular:table-cell tabular:sticky tabular:sticky-below-sync tabular:z-10 tabular:border-b tabular:border-border tabular:bg-surface tabular:px-3 tabular:text-start tabular:text-caption tabular:font-semibold tabular:text-foreground-muted";

export const LIST_HEAD_CELL =
  "list-table:table-cell list-table:sticky list-table:sticky-below-sync list-table:z-10 list-table:border-b list-table:border-border list-table:bg-surface list-table:px-3 list-table:text-start list-table:text-caption list-table:font-semibold list-table:text-foreground-muted";

/* A head whose button sorts the rows. 44px square at least, as every control. */
export function SortHeader<Key extends string>({
  label,
  sortKey,
  sort,
  onSort,
  cell = HEAD_CELL,
}: {
  label: string;
  sortKey: Key;
  sort: Sort<Key>;
  onSort: (key: Key) => void;
  cell?: string;
}) {
  const direction = ariaSort(sort, sortKey);
  return (
    <th role="columnheader" scope="col" aria-sort={direction} className={cell}>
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
