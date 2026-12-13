import { and, asc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import type { Database, DbOrTx } from "@/db/client";
import { households, visits } from "@/db/schema";
import { OUTCOME_ONLY } from "@/lib/visits/outcome-only";

/*
 * What the retention job knows about a unit's visits (D-289): when it last
 * had a visit where someone talked with us (low, medium or high; not an
 * outcome only) and when it was first visited. A grouped subquery to left join: Drizzle renders an interpolated
 * column unqualified, so a correlated one would compare the wrong column.
 */
export function visitDates(db: DbOrTx) {
  return db
    .select({
      householdId: visits.householdId,
      lastTalkedAt:
        sql`max(${visits.createdAt}) filter (where ${notInArray(visits.interestLevel, [...OUTCOME_ONLY])})`
          .mapWith(visits.createdAt)
          .as("last_talked_at"),
      firstVisitAt: sql`min(${visits.createdAt})`.mapWith(visits.createdAt).as("first_visit_at"),
    })
    .from(visits)
    .groupBy(visits.householdId)
    .as("visit_dates");
}

/*
 * Notes and names recorded before an outcome only stopped keeping them
 * (owner, #289), cleared on every run: an exception to D-07-1 and D-07-2 for
 * these fields only. Notes non-zero after the first run means a write path has
 * regressed, hence the log; names may run on (the cap carries them into later
 * runs) or reappear, as an amend can make a unit's identity clearable again.
 *
 * Notes go in one statement; Postgres re-checks the level on a row an amend
 * has locked, so a visit amended to an answer meanwhile is never cleared.
 * No updated_at moves: this is not an edit, and last-write-wins must not
 * see one. A household's identity is cleared only where some visit exists and
 * none was one where someone talked with us, re-read under its lock.
 */
export async function clearOutcomeOnly(
  db: Database,
  now: Date,
  limit: number,
): Promise<{ notes: number; households: number; more: boolean }> {
  const notes = await db
    .update(visits)
    .set({ description: "" })
    .where(and(inArray(visits.interestLevel, [...OUTCOME_ONLY]), sql`${visits.description} <> ''`))
    .returning({ id: visits.id });

  const dates = visitDates(db);
  const holdsIdentity = or(
    isNotNull(households.name),
    isNotNull(households.contact),
    isNotNull(households.religion),
  );
  const listed = await db
    .select({ id: households.id })
    .from(households)
    .innerJoin(dates, eq(dates.householdId, households.id))
    .where(and(isNull(dates.lastTalkedAt), holdsIdentity))
    .orderBy(asc(households.id))
    .limit(limit + 1);

  let cleared = 0;
  for (const { id } of listed.slice(0, limit)) {
    const done = await db.transaction(async (tx) => {
      await tx
        .select({ id: households.id })
        .from(households)
        .where(eq(households.id, id))
        .for("update");
      const fresh = visitDates(tx);
      const stillDue = await tx
        .select({ id: households.id })
        .from(households)
        .innerJoin(fresh, eq(fresh.householdId, households.id))
        .where(and(eq(households.id, id), isNull(fresh.lastTalkedAt), holdsIdentity));
      if (stillDue.length === 0) return false;
      await tx
        .update(households)
        .set({ name: null, contact: null, religion: null, updatedAt: now })
        .where(eq(households.id, id));
      return true;
    });
    if (done) cleared += 1;
  }

  if (notes.length > 0 || cleared > 0) {
    console.info(
      `retention: cleared notes from ${String(notes.length)} visits and names from ${String(cleared)} households where nobody talked with us`,
    );
  }
  return { notes: notes.length, households: cleared, more: listed.length > limit };
}
