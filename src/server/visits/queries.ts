import { type AnyColumn, and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "@/db/client";
import { blocks, followUps, households, users, visits, type FollowUpStatus } from "@/db/schema";
import { firstOrThrow, getOrThrow } from "@/server/db-utils";
import { liveFollowUp } from "@/server/follow-ups/list-rule";
import type { AttentionSort } from "@/generated/types.gen";
import { NotFoundError } from "@/server/http/errors";
import { attachTeams } from "@/server/teams/access";
import type { HouseholdRow, VisitRow } from "@/server/visits/service";
import { visitColumns } from "@/server/visits/service";

/* Reads over households and their accumulated history. */

export type FollowUpRow = {
  id: string;
  householdId: string;
  blockId: string;
  blockName: string;
  unitNumber: string;
  visitId: string | null;
  status: FollowUpStatus;
  note: string;
  dueDate: Date | null;
  doneAt: Date | null;
  createdAt: Date;
  authorId: string;
  authorName: string | null;
  authorImage: string | null;
  doneById: string | null;
  doneByName: string | null;
  doneByImage: string | null;
  listedAt: Date | null;
  listedById: string | null;
  listedByName: string | null;
  listedByImage: string | null;
  deletedAt: Date | null;
  deletedById: string | null;
  deletedByName: string | null;
  deletedByImage: string | null;
  deleteReason: string | null;
  waitingSuggestionId: string | null;
  waitingById: string | null;
  waitingByName: string | null;
  waitingByImage: string | null;
};

export type HouseholdSummaryRow = {
  household: HouseholdRow;
  visitCount: number;
  outstandingFollowUps: number;
  /* Always one: a unit with no visit is not listed, as an erased one is not (D-279). */
  latestVisit: VisitRow;
};

/*
 * A fixed number of queries regardless of page size (D-20-3): the page of
 * households, the total, each one's visit count and latest visit, those
 * visits, their outstanding follow-up counts, and two to attach teams (none
 * when no visit is stamped). Summarising each household with its own round
 * trip would be N+1 on a block with a hundred units, which is the normal case.
 * Those that need nothing from another run together, in four round trips one
 * after another at most (#252).
 *
 * Only the page's summaries and at most one visit per household reach Node,
 * however many visits a household has (D-126-1).
 */
export async function listHouseholds(
  db: Database,
  options: { blockId: string; sessionId?: string | undefined; limit: number; offset: number },
): Promise<{ rows: HouseholdSummaryRow[]; total: number }> {
  /*
   * Scoped to a session, only units recorded during it are listed: the block
   * unit list shows tonight's work, not every household ever known there.
   */
  /* Unscoped, only units that hold a visit: an erased unit stays as a bare row, and listing it would tell members someone there asked to be erased (D-279). */
  const filter =
    options.sessionId === undefined
      ? and(
          eq(households.blockId, options.blockId),
          sql`exists (select 1 from ${visits} v where v.household_id = ${households.id})`,
        )
      : and(
          eq(households.blockId, options.blockId),
          sql`exists (select 1 from ${visits} v where v.household_id = ${households.id} and v.session_id = ${options.sessionId})`,
        );

  /* A block that is not there has no households either, so its page and
     count are read alongside the check rather than after it. */
  const [blockExists, page, counted] = await Promise.all([
    db.select({ id: blocks.id }).from(blocks).where(eq(blocks.id, options.blockId)).limit(1),
    db
      .select({ id: households.id })
      .from(households)
      .where(filter)
      .orderBy(asc(households.unitNumber))
      .limit(options.limit)
      .offset(options.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(households)
      .where(filter),
  ]);

  if (blockExists.length === 0) {
    throw new NotFoundError("No such block.");
  }

  const total = firstOrThrow(counted, "the household count").total;
  if (page.length === 0) {
    return { rows: [], total };
  }

  const ids = page.map((household) => household.id);
  const inSession =
    options.sessionId === undefined ? undefined : eq(visits.sessionId, options.sessionId);

  /*
   * Summarised in their own query, by id, rather than in the page's: there
   * OFFSET would have Postgres work them out for every row it skips. Lateral
   * subqueries built by Drizzle, not scalar ones in raw SQL, where it would
   * leave the outer column unqualified (R-7). A count always has a row.
   */
  const tally = db
    .select({ visitCount: sql<number>`count(*)::int`.as("visit_count") })
    .from(visits)
    .where(and(eq(visits.householdId, households.id), inSession))
    .as("tally");
  /* Newest first, the id breaking a tie, as the history's first visit (getHouseholdHistory). */
  const latest = db
    .select({ id: visits.id })
    .from(visits)
    .where(and(eq(visits.householdId, households.id), inSession))
    .orderBy(desc(visits.createdAt), desc(visits.id))
    .limit(1)
    .as("latest");

  /* The summaries, then their latest visits, then those visits' teams. */
  const summarised = async () => {
    const summaries = await db
      .select({ household: households, visitCount: tally.visitCount, latestId: latest.id })
      .from(households)
      .crossJoinLateral(tally)
      /* Inner: every unit listed holds a visit (in the session, when scoped), so there is always a latest one (D-279). */
      .innerJoinLateral(latest, sql`true`)
      .where(inArray(households.id, ids))
      .orderBy(asc(households.unitNumber));

    const latestIds = summaries.map((row) => row.latestId);
    const latestVisits = await attachTeams(
      db,
      await db
        .select(visitColumns)
        .from(visits)
        .innerJoin(users, eq(users.id, visits.memberId))
        .where(inArray(visits.id, latestIds)),
    );
    return { summaries, latestVisits };
  };

  const [{ summaries, latestVisits }, outstanding] = await Promise.all([
    summarised(),
    /* Only what is owed: a suggestion is not a promise until an admin lists it. */
    db
      .select({ householdId: followUps.householdId, total: sql<number>`count(*)::int` })
      .from(followUps)
      .where(
        and(
          inArray(followUps.householdId, ids),
          liveFollowUp,
          eq(followUps.status, "listed"),
          isNull(followUps.doneAt),
        ),
      )
      .groupBy(followUps.householdId),
  ]);

  const outstandingByHousehold = new Map(outstanding.map((row) => [row.householdId, row.total]));
  const visitsById = new Map(latestVisits.map((visit) => [visit.id, visit]));

  return {
    rows: summaries.map((row) => ({
      household: row.household,
      visitCount: row.visitCount,
      latestVisit: getOrThrow(visitsById, row.latestId, "the latest visit"),
      outstandingFollowUps: outstandingByHousehold.get(row.household.id) ?? 0,
    })),
    total,
  };
}

export type HouseholdHistoryRows = {
  household: HouseholdRow;
  block: { id: string; name: string; street: string; postalCode: string | null; createdAt: Date };
  visits: VisitRow[];
  /* Every visit at the unit, not only the page's. */
  total: number;
  /* Some visit, on any page, had an answer: "Name not known" rather than nobody yet. */
  answered: boolean;
  followUps: FollowUpRow[];
};

/*
 * A unit and one page of its visits (#160): four queries, or six with a
 * visit on a team, however many visits it holds. The four need nothing from
 * one another, so they run together, and only the page's teams wait, for the
 * page (#252). Only the page goes through attachTeams. Newest first, the id
 * breaking a tie as listHouseholds' latest visit does (D-126-1), so the order
 * is total and a page boundary inside a run of visits stored at one instant
 * neither repeats nor skips one.
 */
export async function getHouseholdHistory(
  db: Database,
  householdId: string,
  page: { limit: number; offset: number },
): Promise<HouseholdHistoryRows> {
  const [found, history, tally, notes] = await Promise.all([
    db
      .select({ household: households, block: blocks })
      .from(households)
      .innerJoin(blocks, eq(blocks.id, households.blockId))
      .where(eq(households.id, householdId))
      .limit(1),
    db
      .select(visitColumns)
      .from(visits)
      .innerJoin(users, eq(users.id, visits.memberId))
      .where(eq(visits.householdId, householdId))
      .orderBy(desc(visits.createdAt), desc(visits.id))
      .limit(page.limit)
      .offset(page.offset)
      .then((rows) => attachTeams(db, rows)),
    db
      .select({
        total: sql<number>`count(*)::int`,
        answered: sql<boolean>`coalesce(bool_or(${visits.interestLevel} <> 'no_response'), false)`,
      })
      .from(visits)
      .where(eq(visits.householdId, householdId)),
    listFollowUpsFor(db, householdId),
  ]);

  const row = found[0];
  if (!row) {
    throw new NotFoundError("No such household.");
  }
  const { total, answered } = firstOrThrow(tally, "the visit tally");

  return {
    household: row.household,
    block: row.block,
    visits: history,
    total,
    answered,
    followUps: notes,
  };
}

/* Aliased so everyone a note names can be joined from the users table. */
const author = alias(users, "author");
const resolver = alias(users, "resolver");
const lister = alias(users, "lister");
const remover = alias(users, "remover");
/* A suggestion waiting at the same door, and who made it. */
const pending = alias(followUps, "pending");
const suggester = alias(users, "suggester");

/*
 * The one SELECT every follow-up read goes through, so the list, a single
 * note and a household's history can never disagree on what a note carries.
 * Callers add their own filter and order, including whether removed notes
 * count (`liveFollowUp`).
 *
 * A listed, live note also carries the suggestion waiting at its household,
 * if any, since reopening it would leave that suggestion beside an owed note.
 * The partial unique index allows at most one, so the join never doubles a
 * row; a suggestion or a removed note joins none.
 */
export function selectFollowUps(db: Database) {
  return db
    .select({
      id: followUps.id,
      householdId: followUps.householdId,
      blockId: households.blockId,
      blockName: blocks.name,
      unitNumber: households.unitNumber,
      visitId: followUps.visitId,
      status: followUps.status,
      note: followUps.note,
      dueDate: followUps.dueDate,
      doneAt: followUps.doneAt,
      createdAt: followUps.createdAt,
      authorId: author.id,
      authorName: author.name,
      authorImage: author.image,
      doneById: resolver.id,
      doneByName: resolver.name,
      doneByImage: resolver.image,
      listedAt: followUps.listedAt,
      listedById: lister.id,
      listedByName: lister.name,
      listedByImage: lister.image,
      deletedAt: followUps.deletedAt,
      deletedById: remover.id,
      deletedByName: remover.name,
      deletedByImage: remover.image,
      deleteReason: followUps.deleteReason,
      waitingSuggestionId: pending.id,
      waitingById: suggester.id,
      waitingByName: suggester.name,
      waitingByImage: suggester.image,
    })
    .from(followUps)
    .innerJoin(households, eq(households.id, followUps.householdId))
    .innerJoin(blocks, eq(blocks.id, households.blockId))
    .innerJoin(author, eq(author.id, followUps.authorId))
    .leftJoin(resolver, eq(resolver.id, followUps.doneBy))
    .leftJoin(lister, eq(lister.id, followUps.listedBy))
    .leftJoin(remover, eq(remover.id, followUps.deletedBy))
    .leftJoin(
      pending,
      and(
        eq(followUps.status, "listed"),
        isNull(followUps.deletedAt),
        eq(pending.householdId, followUps.householdId),
        eq(pending.status, "suggested"),
        isNull(pending.deletedAt),
      ),
    )
    .leftJoin(suggester, eq(suggester.id, pending.authorId));
}

/*
 * Listed notes and pending suggestions alike, so the next member sees both.
 * The id settles a tie, which the plan would otherwise order afresh on each
 * read (#207).
 */
export async function listFollowUpsFor(db: Database, householdId: string): Promise<FollowUpRow[]> {
  return selectFollowUps(db)
    .where(and(eq(followUps.householdId, householdId), liveFollowUp))
    .orderBy(asc(followUps.createdAt), asc(followUps.id));
}

export type HouseholdAttentionRow = {
  household: HouseholdRow;
  block: {
    id: string;
    name: string;
    street: string;
    postalCode: string | null;
    createdAt: Date;
  };
  latestVisit: VisitRow;
  visitCount: number;
  lastVisitedAt: Date;
};

/* medium counts as interest; low and no_response do not. */
const AT_LEAST: Record<"medium" | "high", ("medium" | "high")[]> = {
  medium: ["medium", "high"],
  high: ["high"],
};

/* A door's text in natural order, so block 9 comes before block 10, #05-2
   before #05-12 and A10 before B2: split into its runs of digits and of
   anything else, the digits padded to one width. The text itself breaks a tie. */
function naturalKey(text: AnyColumn) {
  return sql`array(
    select case when t.m[1] ~ '^\\d' then lpad(t.m[1], 24, '0') else t.m[1] end
    from regexp_matches(${text}, '(\\d+|\\D+)', 'g') with ordinality as t(m, i)
    order by t.i
  )`;
}

/*
 * Every order ends on the visit id, so doors that tie keep one place from
 * page to page. `waiting` is oldest first: the longer a yes has been left,
 * the more it has cost.
 */
function attentionOrder(sort: AttentionSort) {
  const waiting = [asc(visits.createdAt), asc(visits.id)];
  switch (sort) {
    case "waiting":
      return waiting;
    case "recent":
      return [desc(visits.createdAt), asc(visits.id)];
    case "door":
      return [
        asc(naturalKey(blocks.name)),
        asc(blocks.name),
        asc(naturalKey(blocks.street)),
        asc(blocks.street),
        asc(naturalKey(households.unitNumber)),
        asc(households.unitNumber),
        asc(visits.id),
      ];
    case "interest":
      return [asc(sql`case ${visits.interestLevel} when 'high' then 0 else 1 end`), ...waiting];
  }
}

/*
 * Doors that said yes and were never gone back to.
 *
 * "Most recent visit" is the whole point: a unit that was high in March and
 * declined in June is not on this list, because the last thing it said is what
 * matters. Comparing against max(created_at) rather than picking any matching
 * visit is what makes that true.
 *
 * A household with an open follow-up is excluded - an unresolved listed note
 * is already someone's job, and a pending suggestion is already in the review
 * queue. Leaving either here would make the list something to scroll past
 * rather than work through. Removed notes do not count.
 */
export async function listHouseholdsNeedingAttention(
  db: Database,
  options: {
    minimumInterest: "medium" | "high";
    blockId?: string | undefined;
    sort?: AttentionSort | undefined;
    limit: number;
    offset: number;
  },
): Promise<{ rows: HouseholdAttentionRow[]; total: number }> {
  const latest = sql`${visits.createdAt} = (
    select max(v2.created_at) from ${visits} v2 where v2.household_id = ${visits.householdId}
  )`;
  const noOpenNote = sql`not exists (
    select 1 from ${followUps} f
    where f.household_id = ${visits.householdId}
      and f.deleted_at is null
      and (f.status = 'suggested' or f.done_at is null)
  )`;

  const conditions = [
    latest,
    noOpenNote,
    inArray(visits.interestLevel, AT_LEAST[options.minimumInterest]),
    ...(options.blockId === undefined ? [] : [eq(households.blockId, options.blockId)]),
  ];
  const filter = and(...conditions);

  /* The page and the total, together (#252). */
  const [rows, counted] = await Promise.all([
    db
      .select({
        ...visitColumns,
        household: households,
        block: blocks,
        visitCount: sql<number>`(
          select count(*)::int from ${visits} v3 where v3.household_id = ${visits.householdId}
        )`,
      })
      .from(visits)
      .innerJoin(users, eq(users.id, visits.memberId))
      .innerJoin(households, eq(households.id, visits.householdId))
      .innerJoin(blocks, eq(blocks.id, households.blockId))
      .where(filter)
      .orderBy(...attentionOrder(options.sort ?? "waiting"))
      .limit(options.limit)
      .offset(options.offset)
      .then((found) => attachTeams(db, found)),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(visits)
      .innerJoin(households, eq(households.id, visits.householdId))
      .where(filter),
  ]);

  return {
    rows: rows.map((row) => ({
      household: row.household,
      block: row.block,
      latestVisit: {
        id: row.id,
        householdId: row.householdId,
        sessionId: row.sessionId,
        teamId: row.teamId,
        team: row.team,
        interestLevel: row.interestLevel,
        description: row.description,
        clientCreatedAt: row.clientCreatedAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        memberId: row.memberId,
        memberName: row.memberName,
        memberImage: row.memberImage,
      },
      visitCount: row.visitCount,
      lastVisitedAt: row.createdAt,
    })),
    total: firstOrThrow(counted, "the attention count").total,
  };
}
