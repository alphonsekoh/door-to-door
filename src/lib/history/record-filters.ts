import type { HistoryEntry, InterestLevel } from "@/generated/types.gen";
import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { matchesHouseholdSearch } from "@/lib/households/search";
import type { Sort, SortDirection } from "@/lib/tables/sort";
import { displayName } from "@/lib/teams/team-ui";

/*
 * Filters for the admin record list, held in the URL so a view can be sent to
 * someone else.
 *
 * That is also why the values are validated on the way in: a URL is editable,
 * and an interest level the contract does not know would come back as a 400
 * rather than an empty list.
 *
 * The search term is the exception: the screen holds it, and it is never
 * written to the URL. An old link's `q` is the screen's to take and drop
 * (useSearchTerm), as in history-filters.
 */

export type RecordSortKey = "recorded" | "door" | "interest" | "member";

export type RecordSort = Sort<RecordSortKey>;

/* The server's own order, newest first, so the default asks nothing of the list. */
export const DEFAULT_RECORD_SORT: RecordSort = { key: "recorded", direction: "descending" };

/* The way a first press turns each column: the newest, the keenest door and
   A to Z for the rest. */
export const FIRST_RECORD_DIRECTION: Record<RecordSortKey, SortDirection> = {
  recorded: "descending",
  door: "ascending",
  interest: "descending",
  member: "ascending",
};

export function isDefaultSort(sort: RecordSort): boolean {
  return sort.key === DEFAULT_RECORD_SORT.key && sort.direction === DEFAULT_RECORD_SORT.direction;
}

export type RecordFilters = {
  blockId: string;
  memberId: string;
  teamId: string;
  interestLevel: InterestLevel | "";
  q: string;
  /* How the rows are ordered on the device: not a filter, and kept with them
     in the address (D-283-22). */
  sort: RecordSort;
};

export const EMPTY_FILTERS: RecordFilters = {
  blockId: "",
  memberId: "",
  teamId: "",
  interestLevel: "",
  q: "",
  sort: DEFAULT_RECORD_SORT,
};

const SORT_KEYS = Object.keys(FIRST_RECORD_DIRECTION) as RecordSortKey[];

const LEVELS = INTEREST_OUTCOMES.map((outcome) => outcome.value);

function asInterestLevel(value: string | null): InterestLevel | "" {
  return LEVELS.find((level) => level === value) ?? "";
}

/* The API takes a uuid; anything else in an edited URL would come back a 400
   and take the whole list with it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asUuid(value: string | null): string {
  return value !== null && UUID.test(value) ? value : "";
}

export function parseFilters(params: URLSearchParams): RecordFilters {
  return {
    blockId: params.get("blockId") ?? "",
    memberId: params.get("memberId") ?? "",
    teamId: asUuid(params.get("teamId")),
    interestLevel: asInterestLevel(params.get("interestLevel")),
    q: "",
    sort: parseSort(params),
  };
}

/* An edited address's unknown key or direction is the default's, not an error:
   the order is the screen's own. */
function parseSort(params: URLSearchParams): RecordSort {
  const key = SORT_KEYS.find((candidate) => candidate === params.get("sort")) ?? "recorded";
  const dir = params.get("dir");
  const direction =
    dir === "asc" ? "ascending" : dir === "desc" ? "descending" : FIRST_RECORD_DIRECTION[key];
  return { key, direction };
}

/* Only the filters that are set, so the URL stays readable and short. */
export function toSearchParams(filters: RecordFilters): string {
  const params = new URLSearchParams();
  if (filters.blockId !== "") params.set("blockId", filters.blockId);
  if (filters.memberId !== "") params.set("memberId", filters.memberId);
  if (filters.teamId !== "") params.set("teamId", filters.teamId);
  if (filters.interestLevel !== "") params.set("interestLevel", filters.interestLevel);
  if (!isDefaultSort(filters.sort)) {
    const { key, direction } = filters.sort;
    params.set("sort", key);
    if (direction !== FIRST_RECORD_DIRECTION[key]) {
      params.set("dir", direction === "ascending" ? "asc" : "desc");
    }
  }
  return params.toString();
}

/*
 * The search term is applied here rather than sent: /history has no text
 * parameter, and adding one for a screen that already holds the page in memory
 * would be a contract change earning nothing.
 */
export function toHistoryQuery(filters: RecordFilters, sessionId: string, limit: number): string {
  const params = new URLSearchParams({ sessionId, limit: String(limit) });
  if (filters.blockId !== "") params.set("blockId", filters.blockId);
  if (filters.memberId !== "") params.set("memberId", filters.memberId);
  if (filters.teamId !== "") params.set("teamId", filters.teamId);
  if (filters.interestLevel !== "") params.set("interestLevel", filters.interestLevel);
  return params.toString();
}

export function matchesSearch(entry: HistoryEntry, q: string): boolean {
  return matchesHouseholdSearch(entry.household, q);
}

/* Filters the server applies: with any of these set, an empty page says
   nothing about whether the outing has records. */
export function hasServerFilter(filters: RecordFilters): boolean {
  return [filters.blockId, filters.memberId, filters.teamId, filters.interestLevel].some(
    (value) => value !== "",
  );
}

/* What a read asks, as the address writes it: the four server filters, not
   the order or the term. The order is applied on the device, so a change of
   it is not a new question (D-283-22). */
export function serverSearch(filters: RecordFilters): string {
  return toSearchParams({ ...filters, sort: DEFAULT_RECORD_SORT });
}

/* The order is not a filter: it hides nothing, so it is not cleared with them. */
export function hasAnyFilter(filters: RecordFilters): boolean {
  return serverSearch(filters) !== "" || filters.q.trim() !== "";
}

/* From the one best-first list, so a new outcome cannot be left unranked. */
const RANK = Object.fromEntries(
  INTEREST_OUTCOMES.map((outcome, index) => [outcome.value, INTEREST_OUTCOMES.length - 1 - index]),
) as Record<InterestLevel, number>;

const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function compare(a: HistoryEntry, b: HistoryEntry, key: RecordSortKey): number {
  switch (key) {
    case "recorded":
      return Date.parse(a.visit.createdAt) - Date.parse(b.visit.createdAt);
    case "door":
      return (
        numeric(a.block.name, b.block.name) ||
        numeric(a.block.street, b.block.street) ||
        numeric(a.household.unitNumber, b.household.unitNumber)
      );
    case "interest":
      return RANK[a.visit.interestLevel] - RANK[b.visit.interestLevel];
    case "member":
      return displayName(a.visit.member.name).localeCompare(displayName(b.visit.member.name));
  }
}

/* The rows on the device, in the order asked for. Rows that tie keep the
   server's order (newest first), whichever way the column turns. */
export function sortRecords(entries: readonly HistoryEntry[], sort: RecordSort): HistoryEntry[] {
  const sign = sort.direction === "ascending" ? 1 : -1;
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => sign * compare(a.entry, b.entry, sort.key) || a.index - b.index)
    .map(({ entry }) => entry);
}
