import type { HistoryEntry, InterestLevel, Religion } from "@/generated/types.gen";
import { dayAfterToInstant, dueDayToInstant } from "@/lib/history/follow-ups";
import { asUuid } from "@/lib/history/record-filters";
import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { matchesHouseholdSearch } from "@/lib/households/search";

/*
 * Filters for the admin's long-term history view, held in the URL, apart from
 * the search term, which the screen holds itself.
 *
 * Kept apart from record-filters, which covers the running outing: that one is
 * always scoped to one session and offers a narrower set. Merging them would
 * mean a shape where half the fields are meaningless on either screen.
 */

export type HistoryFilters = {
  blockId: string;
  sessionId: string;
  memberId: string;
  teamId: string;
  interestLevel: InterestLevel | "";
  religion: Religion | "";
  from: string;
  to: string;
  q: string;
};

export const EMPTY_HISTORY_FILTERS: HistoryFilters = {
  blockId: "",
  sessionId: "",
  memberId: "",
  teamId: "",
  interestLevel: "",
  religion: "",
  from: "",
  to: "",
  q: "",
};

const LEVELS = INTEREST_OUTCOMES.map((outcome) => outcome.value);
const RELIGIONS: Religion[] = ["buddhist", "christian", "hindu", "freethinker", "others"];

/* A date input gives YYYY-MM-DD; anything else in the URL is discarded. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function asDate(value: string | null): string {
  return value !== null && DATE.test(value) ? value : "";
}

/*
 * A team only means something inside its outing - two outings can each have
 * an "Ann & Ben" - so the team filter is offered, and kept, only once an
 * outing is chosen.
 *
 * The search term is never written to the URL, and these filters never read
 * it: it is a name or a phone number, and a query string goes to the server,
 * its logs, the phone's history and a sign-in's callbackUrl. The search runs
 * on what is already loaded (D-30-6), so nothing needs it there. An old
 * link's `q` is the screen's to take and drop (useSearchTerm).
 */
export function parseHistoryFilters(params: URLSearchParams): HistoryFilters {
  const sessionId = params.get("sessionId") ?? "";
  return {
    blockId: params.get("blockId") ?? "",
    sessionId,
    memberId: params.get("memberId") ?? "",
    teamId: sessionId === "" ? "" : asUuid(params.get("teamId")),
    interestLevel: LEVELS.find((level) => level === params.get("interestLevel")) ?? "",
    religion: RELIGIONS.find((religion) => religion === params.get("religion")) ?? "",
    from: asDate(params.get("from")),
    to: asDate(params.get("to")),
    q: "",
  };
}

export function toHistorySearch(filters: HistoryFilters): string {
  const params = new URLSearchParams();
  for (const key of [
    "blockId",
    "sessionId",
    "memberId",
    "teamId",
    "interestLevel",
    "religion",
    "from",
    "to",
  ] as const) {
    if (filters[key] !== "") params.set(key, filters[key]);
  }
  return params.toString();
}

/*
 * The API takes instants; the inputs give days, read in the viewer's own time
 * zone (D-363-6: a day is local midnight to local midnight, as in Needs a
 * return visit). `from` is the start of its day. The API's `to` is inclusive,
 * so `to` is the last millisecond before the next local midnight, or a range
 * of one day would match nothing recorded after midnight.
 */
export function toHistoryRequest(
  filters: HistoryFilters,
  page: { limit: number; offset: number },
): string {
  const params = new URLSearchParams({
    limit: String(page.limit),
    offset: String(page.offset),
  });
  for (const key of [
    "blockId",
    "sessionId",
    "memberId",
    "teamId",
    "interestLevel",
    "religion",
  ] as const) {
    if (filters[key] !== "") params.set(key, filters[key]);
  }
  const from = dueDayToInstant(filters.from);
  if (from !== null) params.set("from", from);
  const after = dayAfterToInstant(filters.to);
  if (after !== null) params.set("to", new Date(Date.parse(after) - 1).toISOString());
  return params.toString();
}

export function matchesHistorySearch(entry: HistoryEntry, q: string): boolean {
  return matchesHouseholdSearch(entry.household, q);
}

export function hasHistoryFilter(filters: HistoryFilters): boolean {
  return toHistorySearch(filters) !== "" || filters.q.trim() !== "";
}

export type HouseholdGroup = {
  key: string;
  /* Every entry for a door carries the same household and block. */
  household: HistoryEntry["household"];
  block: HistoryEntry["block"];
  entries: HistoryEntry[];
};

/*
 * One row per door, carrying every visit in the current page.
 *
 * This is the household-centric view: a unit knocked on in March and again in
 * August is one line with two visits, not two unrelated rows. The trajectory
 * reads oldest first, which is the direction interest moves in.
 *
 * A door's visits arrive newest first and are turned round before a stable
 * sort, so visits in one millisecond keep the server's order: it orders by
 * the microseconds the API's times drop, and a batch's records are stored a
 * microsecond apart (D-251-7).
 */
export function groupByHousehold(entries: HistoryEntry[]): HouseholdGroup[] {
  const groups = new Map<string, HouseholdGroup>();
  for (const entry of entries) {
    const group = groups.get(entry.household.id);
    if (group) {
      group.entries.push(entry);
    } else {
      groups.set(entry.household.id, {
        key: entry.household.id,
        household: entry.household,
        block: entry.block,
        entries: [entry],
      });
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    entries: [...group.entries]
      .reverse()
      .sort(
        (a, b) => new Date(a.visit.createdAt).getTime() - new Date(b.visit.createdAt).getTime(),
      ),
  }));
}
