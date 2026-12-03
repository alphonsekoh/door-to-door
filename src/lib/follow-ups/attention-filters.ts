import type { AttentionSort } from "@/generated/types.gen";
import { asUuid } from "@/lib/history/record-filters";
import type { Sort } from "@/lib/tables/sort";

/*
 * Filters for Needs a return visit, held in the address so Back from a
 * household keeps them (D-29-4). The search term is the screen's alone and
 * never read or written here (D-129-7, D-163-5): it runs over the loaded rows.
 *
 * The block is checked on the way in, as an edited address with a malformed
 * id would come back a 400 and take the whole list with it.
 */

export type AttentionFilters = {
  blockId: string;
  includeMedium: boolean;
  sort: AttentionSort;
};

export const DEFAULT_ATTENTION_SORT: AttentionSort = "waiting";

const SORTS: AttentionSort[] = ["waiting", "recent", "door", "interest"];

/*
 * The server's four orders, read as the table's headers show them: the Last
 * visit column turns between the longest waiting and the newest, and the other
 * two orders have the one way each.
 */
export type AttentionColumn = "door" | "interest" | "lastVisit";

const COLUMN_SORTS: Record<AttentionSort, Sort<AttentionColumn>> = {
  waiting: { key: "lastVisit", direction: "ascending" },
  recent: { key: "lastVisit", direction: "descending" },
  door: { key: "door", direction: "ascending" },
  interest: { key: "interest", direction: "descending" },
};

export function columnSort(sort: AttentionSort): Sort<AttentionColumn> {
  return COLUMN_SORTS[sort];
}

/* What pressing a head asks for. A press on the order already shown asks for
   the opposite where there is one, and otherwise for the default. */
export function sortAfterPress(current: AttentionSort, column: AttentionColumn): AttentionSort {
  if (column === "lastVisit") return current === "waiting" ? "recent" : "waiting";
  return current === column ? DEFAULT_ATTENTION_SORT : column;
}

export function parseAttentionFilters(params: URLSearchParams): AttentionFilters {
  return {
    blockId: asUuid(params.get("blockId")),
    includeMedium: params.get("minimumInterest") === "medium",
    sort: SORTS.find((sort) => sort === params.get("sort")) ?? DEFAULT_ATTENTION_SORT,
  };
}

/* Only what is set, so the address stays short. */
export function toAttentionSearch(filters: AttentionFilters): string {
  const params = new URLSearchParams();
  if (filters.blockId !== "") params.set("blockId", filters.blockId);
  if (filters.includeMedium) params.set("minimumInterest", "medium");
  if (filters.sort !== DEFAULT_ATTENTION_SORT) params.set("sort", filters.sort);
  return params.toString();
}

export function toAttentionRequest(
  filters: AttentionFilters,
  page: { limit: number; offset: number },
): string {
  const params = new URLSearchParams({
    limit: String(page.limit),
    offset: String(page.offset),
  });
  if (filters.includeMedium) params.set("minimumInterest", "medium");
  if (filters.blockId !== "") params.set("blockId", filters.blockId);
  if (filters.sort !== DEFAULT_ATTENTION_SORT) params.set("sort", filters.sort);
  return params.toString();
}

/* The medium toggle widens the list rather than narrowing it, so it is not a
   filter here: an empty list under it still means nothing is waiting. */
export function hasAttentionFilter(filters: AttentionFilters, q: string): boolean {
  return filters.blockId !== "" || q.trim() !== "";
}
