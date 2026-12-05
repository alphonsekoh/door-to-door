import type { HistoryEntry, InterestLevel, Religion, Visit } from "@/generated/types.gen";

/*
 * What an amendment changed, as the screen that sent it learns it: the
 * server's answer for the visit, and the identity that was sent. The server
 * puts a name, contact or religion on the household only where it was sent
 * (D-07-1), so only those fields are merged.
 */
export type Amended = {
  visit: Visit;
  identity: { name?: string; contact?: string; religion?: Religion };
};

/* What takes a record's place when an amendment leaves it off its list (owner, 2026-12-04). */
export const AMENDED_GONE = "Amended. It no longer matches these filters.";

type Page = { entries: HistoryEntry[]; total: number };

/* The amended record replaced by its id, and the identity on every loaded record of its household. */
export function withAmend(entries: readonly HistoryEntry[], amended: Amended): HistoryEntry[] {
  const { visit, identity } = amended;
  const household = visit.householdId;
  return entries.map((entry) => {
    if (entry.visit.id === visit.id) {
      return { ...entry, visit, household: { ...entry.household, ...identity } };
    }
    if (entry.household.id === household) {
      return { ...entry, household: { ...entry.household, ...identity } };
    }
    return entry;
  });
}

/* Only the fields an amend can change count: an empty filter takes everything. */
export function amendTakes(
  entry: HistoryEntry,
  filters: { interestLevel?: InterestLevel | ""; religion?: Religion | "" },
): boolean {
  const { interestLevel = "", religion = "" } = filters;
  return (
    (interestLevel === "" || entry.visit.interestLevel === interestLevel) &&
    (religion === "" || entry.household.religion === religion)
  );
}

/*
 * The list after an amendment, with its pages and order as they were. A record
 * the server's filters no longer take is removed and `total` drops by as many,
 * so the next page's offset (the rows loaded) still matches the server's list.
 * `gone` is whether the amended record was drawn and no longer is: removed, or
 * hidden by the search. One that was never loaded leaves nothing to replace.
 */
export function afterAmend(
  page: Page,
  amended: Amended,
  filters: { taken: (entry: HistoryEntry) => boolean; shown: (entry: HistoryEntry) => boolean },
): Page & { gone: boolean } {
  const patched = withAmend(page.entries, amended);
  const entries = patched.filter(filters.taken);
  const own = entries.find((entry) => entry.visit.id === amended.visit.id);
  return {
    entries,
    total: page.total - (patched.length - entries.length),
    gone:
      page.entries.some((entry) => entry.visit.id === amended.visit.id) &&
      (own === undefined || !filters.shown(own)),
  };
}
