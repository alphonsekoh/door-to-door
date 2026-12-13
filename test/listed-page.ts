import type { FollowUp, FollowUpHousehold, FollowUpHouseholdList } from "@/generated/types.gen";

/*
 * What `GET /households/listed` answers for these notes: one entry a
 * household, its notes in the order given, by block then unit as the server
 * sorts. For tests that think in notes.
 */
export function listedPage(
  notes: readonly FollowUp[],
  latestVisits: Readonly<Record<string, FollowUpHousehold["latestVisit"]>> = {},
): FollowUpHouseholdList {
  const entries = new Map<string, FollowUpHousehold>();
  for (const note of notes) {
    const entry = entries.get(note.householdId);
    if (entry !== undefined) {
      entry.notes.push(note);
      continue;
    }
    entries.set(note.householdId, {
      household: {
        id: note.householdId,
        blockId: note.blockId,
        unitNumber: note.unitNumber,
        name: null,
        contact: null,
        religion: null,
        createdAt: note.createdAt,
        updatedAt: note.createdAt,
      },
      block: {
        id: note.blockId,
        name: note.blockName,
        street: "Test Ave",
        postalCode: null,
        createdAt: note.createdAt,
      },
      notes: [note],
      latestVisit: latestVisits[note.householdId] ?? null,
    });
  }
  const numeric = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const data = [...entries.values()].sort(
    (a, b) =>
      numeric(a.block.name, b.block.name) ||
      numeric(a.household.unitNumber, b.household.unitNumber),
  );
  return {
    data,
    pagination: { limit: 100, offset: 0, total: data.length, hasMore: false },
  };
}
