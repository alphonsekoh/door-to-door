import type { FollowUp, FollowUpHousehold, Household, InterestLevel } from "@/generated/types.gen";
import { isOverdue } from "@/lib/history/follow-ups";
import { matchesHouseholdSearch } from "@/lib/households/search";
import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { type Sort, type SortDirection } from "@/lib/tables/sort";

/*
 * Planning a follow-up session on a wide screen: the follow-up list a
 * household at a time, sorted and filtered on the device (D-283-17). The rows
 * are the server's households as they stand; nothing here is sent.
 */

export type PlanRow = {
  householdId: string;
  household: Household;
  blockId: string;
  blockName: string;
  street: string;
  unitNumber: string;
  /* Its first owed note, the soonest due, says what the visit is for. */
  first: FollowUp;
  notes: number;
  /* The latest visit's interest, or null for a door never visited. */
  interest: InterestLevel | null;
  lastVisitAt: string | null;
  /* The soonest due day among its owed notes, or null when none is dated. */
  due: string | null;
  overdue: boolean;
};

export function toPlanRows(households: readonly FollowUpHousehold[], now: Date): PlanRow[] {
  return households.flatMap((entry) => {
    const [first] = entry.notes;
    if (first === undefined) return [];
    return [
      {
        householdId: entry.household.id,
        household: entry.household,
        blockId: entry.block.id,
        blockName: entry.block.name,
        street: entry.block.street,
        unitNumber: entry.household.unitNumber,
        first,
        notes: entry.notes.length,
        interest: entry.latestVisit?.interestLevel ?? null,
        lastVisitAt: entry.latestVisit?.createdAt ?? null,
        due: first.dueDate,
        overdue: entry.notes.some((note) => isOverdue(note, now)),
      },
    ];
  });
}

/* The first note says what the visit is for; the rest are counted. */
export function moreNotes(row: Pick<PlanRow, "notes">): string | null {
  const more = row.notes - 1;
  return more > 0 ? `+${String(more)} more` : null;
}

export type PlanSortKey = "block" | "interest" | "lastVisit" | "due";
export type PlanSort = Sort<PlanSortKey>;

export const DEFAULT_PLAN_SORT: PlanSort = { key: "block", direction: "ascending" };

/* The way a first click turns each column: block A to Z, the keenest door
   first, the longest unvisited first, the soonest due first. */
export const FIRST_DIRECTION: Record<PlanSortKey, SortDirection> = {
  block: "ascending",
  interest: "descending",
  lastVisit: "ascending",
  due: "ascending",
};

/* From the one best-first list, so a new outcome cannot be left unranked.
   A level this build does not know has no rank (#297). */
const INTEREST_RANK = Object.fromEntries(
  INTEREST_OUTCOMES.map((outcome, index) => [outcome.value, INTEREST_OUTCOMES.length - 1 - index]),
) as Record<InterestLevel, number>;

const rankOf = (level: string): number | undefined =>
  (INTEREST_RANK as Partial<Record<string, number>>)[level];

const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function byPlace(a: PlanRow, b: PlanRow): number {
  return (
    numeric(a.blockName, b.blockName) ||
    numeric(a.street, b.street) ||
    numeric(a.unitNumber, b.unitNumber)
  );
}

/* Null when the row has nothing in this column, or a level with no rank:
   such rows stay last either way. */
function valueOf(row: PlanRow, key: Exclude<PlanSortKey, "block">): number | null {
  switch (key) {
    case "interest":
      return row.interest === null ? null : (rankOf(row.interest) ?? null);
    case "lastVisit":
      return row.lastVisitAt === null ? null : Date.parse(row.lastVisitAt);
    case "due":
      return row.due === null ? null : Date.parse(row.due);
  }
}

/* Ties fall back to block and unit, always ascending, so a sort never shuffles. */
export function sortPlanRows(rows: readonly PlanRow[], sort: PlanSort): PlanRow[] {
  const sign = sort.direction === "ascending" ? 1 : -1;
  const { key } = sort;
  return [...rows].sort((a, b) => {
    if (key === "block") return sign * byPlace(a, b);
    const left = valueOf(a, key);
    const right = valueOf(b, key);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
      return byPlace(a, b);
    }
    return sign * (left - right) || byPlace(a, b);
  });
}

export type PlanFilters = {
  q: string;
  /* "" is every block. */
  blockId: string;
  interest: "any" | "medium" | "high";
  overdueOnly: boolean;
};

export const NO_FILTERS: PlanFilters = { q: "", blockId: "", interest: "any", overdueOnly: false };

export function filterPlanRows(rows: readonly PlanRow[], filters: PlanFilters): PlanRow[] {
  return rows.filter((row) => {
    if (!matchesHouseholdSearch(row.household, filters.q)) return false;
    if (filters.blockId !== "" && row.blockId !== filters.blockId) return false;
    if (filters.interest !== "any") {
      const wanted = INTEREST_RANK[filters.interest === "high" ? "high" : "medium"];
      if (row.interest === null || (rankOf(row.interest) ?? -1) < wanted) return false;
    }
    return !filters.overdueOnly || row.overdue;
  });
}

/* Whether any filter narrows the list. */
export function filtersSet(filters: PlanFilters): boolean {
  return (
    filters.q.trim() !== "" ||
    filters.blockId !== "" ||
    filters.interest !== "any" ||
    filters.overdueOnly
  );
}

/* Tick all and Untick all touch only the rows shown, never one a filter hides. */
export function tickShown(
  ticked: ReadonlySet<string>,
  shown: readonly PlanRow[],
  tick: boolean,
): Set<string> {
  const next = new Set(ticked);
  for (const row of shown) {
    if (tick) next.add(row.householdId);
    else next.delete(row.householdId);
  }
  return next;
}

export type PlanGroup = { blockId: string; blockName: string; street: string; rows: PlanRow[] };

/* Neighbouring rows of one block, in the order given. */
export function groupByBlock(rows: readonly PlanRow[]): PlanGroup[] {
  const groups: PlanGroup[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.blockId === row.blockId) {
      last.rows.push(row);
    } else {
      groups.push({
        blockId: row.blockId,
        blockName: row.blockName,
        street: row.street,
        rows: [row],
      });
    }
  }
  return groups;
}

/* The blocks the list is in, for the block filter, in block order. */
export function blocksOf(rows: readonly PlanRow[]): PlanGroup[] {
  return groupByBlock(sortPlanRows(rows, DEFAULT_PLAN_SORT));
}
