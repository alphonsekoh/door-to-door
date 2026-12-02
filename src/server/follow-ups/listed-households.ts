import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { blocks, followUps, households, users, visits } from "@/db/schema";
import type { BlockRow } from "@/server/blocks/service";
import { firstOrThrow } from "@/server/db-utils";
import { byBlockThenUnit, byNoteOwedThenResolved, owedOnList } from "@/server/follow-ups/list-rule";
import { attachTeams } from "@/server/teams/access";
import { type FollowUpRow, selectFollowUps } from "@/server/visits/queries";
import type { HouseholdRow, VisitRow } from "@/server/visits/service";
import { visitColumns } from "@/server/visits/service";

export type ListedHouseholdRow = {
  household: HouseholdRow;
  block: BlockRow;
  notes: FollowUpRow[];
  latestVisit: VisitRow | null;
};

/*
 * The follow-up list a household at a time: every household with a note
 * that is owed on the list (`owedOnList`, the rule a follow-up session's
 * picks are held to), by block, street, then unit. Uncorrelated, so no
 * column is compared with a same-named one of the outer query.
 *
 * A fixed number of queries however long the list (D-20-3): the page and the
 * household total together, then the page's owed notes and latest visits
 * together (plus two to attach teams).
 */
export async function listHouseholdsOnFollowUpList(
  db: Database,
  options: { limit: number; offset: number },
): Promise<{ rows: ListedHouseholdRow[]; total: number }> {
  const owedHouseholds = db.select({ id: followUps.householdId }).from(followUps).where(owedOnList);

  const [places, counted] = await Promise.all([
    db
      .select({ household: households, block: blocks })
      .from(households)
      .innerJoin(blocks, eq(blocks.id, households.blockId))
      .where(inArray(households.id, owedHouseholds))
      .orderBy(...byBlockThenUnit, households.id)
      .limit(options.limit)
      .offset(options.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(households)
      .where(inArray(households.id, owedHouseholds)),
  ]);
  const total = firstOrThrow(counted, "the listed household count").total;
  if (places.length === 0) {
    return { rows: [], total };
  }
  const ids = places.map((place) => place.household.id);

  const [notes, latest] = await Promise.all([
    selectFollowUps(db)
      .where(and(inArray(followUps.householdId, ids), owedOnList))
      .orderBy(...byNoteOwedThenResolved),
    db
      .selectDistinctOn([visits.householdId], visitColumns)
      .from(visits)
      .innerJoin(users, eq(users.id, visits.memberId))
      .where(inArray(visits.householdId, ids))
      /* A tie goes to the higher id, the visit the unit's history puts first. */
      .orderBy(visits.householdId, desc(visits.createdAt), desc(visits.id)),
  ]);
  const latestByHousehold = new Map(
    (await attachTeams(db, latest)).map((visit) => [visit.householdId, visit]),
  );

  /*
   * The page and its notes are separate reads, so a note resolved between
   * them can leave a household with none, which the contract forbids. It is
   * left out, and a page one short is fine, rather than a repeatable-read
   * transaction on every read of a list nobody edits in bulk.
   */
  const rows = places
    .map(({ household, block }) => ({
      household,
      block,
      notes: notes.filter((note) => note.householdId === household.id),
      latestVisit: latestByHousehold.get(household.id) ?? null,
    }))
    .filter((row) => row.notes.length > 0);
  return { rows, total };
}
