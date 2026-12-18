import type { FollowUp, FollowUpHousehold, FollowUpHouseholdList } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { loadAllFollowUps } from "@/lib/follow-ups/pages";

/*
 * Every note still owed on the follow-up list, so a block with listed
 * households is never missed because it fell on the second page.
 */
export async function loadAllListed({
  pageSize = 100,
  query = {},
}: { pageSize?: number; query?: Readonly<Record<string, string>> } = {}): Promise<FollowUp[]> {
  return loadAllFollowUps({ status: "listed", outstanding: "true", ...query }, pageSize);
}

export type ListedHousehold = {
  householdId: string;
  blockName: string;
  unitNumber: string;
  notes: FollowUp[];
};

/*
 * The follow-up list by household, as a session picks it and counts it: a
 * household with two listed notes is one entry. Households keep the order
 * of their first note, soonest due; notes keep the server's order within.
 */
export function groupListedByHousehold(notes: readonly FollowUp[]): ListedHousehold[] {
  const households = new Map<string, ListedHousehold>();
  for (const note of notes) {
    const household = households.get(note.householdId);
    if (household === undefined) {
      households.set(note.householdId, {
        householdId: note.householdId,
        blockName: note.blockName,
        unitNumber: note.unitNumber,
        notes: [note],
      });
    } else {
      household.notes.push(note);
    }
  }
  return [...households.values()];
}

/*
 * Every household on the follow-up list, for an admin planning a session: all
 * the pages of `GET /households/listed`, each kept once where it first came
 * (offset paging over a list that changes can hand one back twice). Stops on
 * the server's say-so or an empty page. A failed page fails the whole read.
 */
export async function loadAllListedHouseholds(pageSize = 100): Promise<FollowUpHousehold[]> {
  const households = new Map<string, FollowUpHousehold>();
  let offset = 0;
  for (;;) {
    const page = await apiFetch<FollowUpHouseholdList>(
      `/households/listed?limit=${String(pageSize)}&offset=${String(offset)}`,
    );
    for (const entry of page.data) households.set(entry.household.id, entry);
    offset += page.data.length;
    if (!page.pagination.hasMore || page.data.length === 0) return [...households.values()];
  }
}
