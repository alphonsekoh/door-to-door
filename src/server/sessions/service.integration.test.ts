import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestPool, truncateAll } from "@/db/testing";
import { ConflictError, NotFoundError } from "@/server/http/errors";
import {
  attachBlocks,
  createSession,
  deleteDraftSession,
  findActiveSession,
  getSession,
  listSessionBlocks,
  listSessions,
  transitionSession,
} from "@/server/sessions/service";

const pool = createTestPool();
const db = drizzle(pool, { schema }) as unknown as Database;

const ADMIN = "dddddddd-0000-4000-8000-000000000001";
const MEMBER = "dddddddd-0000-4000-8000-000000000002";
const BLOCK_A = "dddddddd-0000-4000-8001-000000000001";
const BLOCK_B = "dddddddd-0000-4000-8001-000000000002";

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES
       ($1, 'admin@t.local', 'Admin', 'admin'),
       ($2, 'member@t.local', 'Member', 'member')`,
    [ADMIN, MEMBER],
  );
  await pool.query(
    `INSERT INTO blocks (id, name, street) VALUES ($1, '123', 'Test Ave'), ($2, '125', 'Test Ave')`,
    [BLOCK_A, BLOCK_B],
  );
});

afterAll(async () => {
  await pool.end();
});

const draft = (title = "Outing") => createSession(db, { title, kind: "regular", createdBy: ADMIN });

describe("createSession", () => {
  it("creates a draft, not an active session", async () => {
    // Starting is a separate step, so an admin can prepare an outing quietly.
    expect((await draft()).status).toBe("draft");
  });

  it("attaches blocks supplied up front", async () => {
    const session = await createSession(db, {
      title: "Outing",
      kind: "regular",
      blockIds: [BLOCK_A, BLOCK_B],
      createdBy: ADMIN,
    });
    expect(await listSessionBlocks(db, session.id)).toHaveLength(2);
  });

  it("records who created it", async () => {
    expect((await draft()).createdById).toBe(ADMIN);
  });

  it("rejects the whole request if any block is unknown", async () => {
    await expect(
      createSession(db, {
        title: "Outing",
        kind: "regular",
        blockIds: [BLOCK_A, "dddddddd-0000-4000-8001-00000000ffff"],
        createdBy: ADMIN,
      }),
    ).rejects.toThrow(NotFoundError);

    // All or nothing: the valid block must not have been attached either.
    const { rows } = await pool.query<{ count: string }>(`SELECT count(*) FROM session_blocks`);
    expect(rows[0]?.count).toBe("0");
  });
});

describe("transitions", () => {
  it("starts a draft", async () => {
    const started = await transitionSession(db, (await draft()).id, "start");
    expect(started.status).toBe("active");
    expect(started.startedAt).toBeInstanceOf(Date);
  });

  it("ends an active session", async () => {
    const session = await draft();
    await transitionSession(db, session.id, "start");
    const ended = await transitionSession(db, session.id, "end");
    expect(ended.status).toBe("ended");
    expect(ended.endedAt).toBeInstanceOf(Date);
  });

  it("reopens an ended session and clears its end time", async () => {
    /*
     * The recovery path for a session ended by mistake. A member locked out
     * mid-amendment loses work, so this has to restore full write access.
     */
    const session = await draft();
    await transitionSession(db, session.id, "start");
    await transitionSession(db, session.id, "end");
    const reopened = await transitionSession(db, session.id, "reopen");

    expect(reopened.status).toBe("active");
    expect(reopened.endedAt).toBeNull();
    expect(await findActiveSession(db)).toMatchObject({ id: session.id });
  });

  it("keeps the original start time when reopening", async () => {
    const session = await draft();
    const started = await transitionSession(db, session.id, "start");
    await transitionSession(db, session.id, "end");
    const reopened = await transitionSession(db, session.id, "reopen");
    expect(reopened.startedAt?.toISOString()).toBe(started.startedAt?.toISOString());
  });

  it.each([
    [
      "starting an active session",
      "start",
      "This session is already running, so it cannot be started.",
    ],
    [
      "starting an ended session",
      "start",
      "This session has already ended, so it cannot be started.",
    ],
    ["ending a draft", "end", "This session has not started, so it cannot be ended."],
    ["reopening a draft", "reopen", "This session has not started, so it cannot be reopened."],
    [
      "reopening an active session",
      "reopen",
      "This session is already running, so it cannot be reopened.",
    ],
  ] as const)("refuses %s, and says why", async (label, transition, message) => {
    const session = await draft();
    if (label.includes("active")) {
      await transitionSession(db, session.id, "start");
    }
    if (label.includes("ended")) {
      await transitionSession(db, session.id, "start");
      await transitionSession(db, session.id, "end");
    }
    const refused = transitionSession(db, session.id, transition);
    await expect(refused).rejects.toThrow(ConflictError);
    await expect(refused).rejects.toThrow(message);
  });

  it("refuses a transition on a session that does not exist", async () => {
    await expect(
      transitionSession(db, "dddddddd-0000-4000-8002-00000000ffff", "start"),
    ).rejects.toThrow(NotFoundError);
  });
});

describe("one active session app-wide", () => {
  it("refuses to start a second", async () => {
    await transitionSession(db, (await draft("First")).id, "start");
    await expect(transitionSession(db, (await draft("Second")).id, "start")).rejects.toThrow(
      /Another session is already active/,
    );
  });

  it("reports the clash with a distinct code, not a generic conflict", async () => {
    // A client should be able to say "end the other one first".
    await transitionSession(db, (await draft("First")).id, "start");
    const second = await draft("Second");
    try {
      await transitionSession(db, second.id, "start");
      expect.unreachable();
    } catch (error) {
      expect((error as ConflictError).code).toBe("session_already_active");
    }
  });

  it("refuses to reopen while another is active", async () => {
    const first = await draft("First");
    await transitionSession(db, first.id, "start");
    await transitionSession(db, first.id, "end");
    await transitionSession(db, (await draft("Second")).id, "start");

    await expect(transitionSession(db, first.id, "reopen")).rejects.toThrow(
      /Another session is already active/,
    );
  });

  it("leaves exactly one active session under concurrent starts", async () => {
    /*
     * The acceptance criterion, and the reason the constraint lives in the
     * database: no amount of application-level checking closes this race.
     */
    const sessions = await Promise.all([draft("A"), draft("B"), draft("C"), draft("D")]);
    const results = await Promise.allSettled(
      sessions.map((session) => transitionSession(db, session.id, "start")),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*) FROM outing_sessions WHERE status = 'active'`,
    );
    expect(rows[0]?.count).toBe("1");
  });

  it("allows starting another once the first ends", async () => {
    const first = await draft("First");
    await transitionSession(db, first.id, "start");
    await transitionSession(db, first.id, "end");
    await expect(transitionSession(db, (await draft("Second")).id, "start")).resolves.toMatchObject(
      { status: "active" },
    );
  });
});

describe("listSessions", () => {
  it("returns newest first with a total", async () => {
    await draft("First");
    await draft("Second");
    const { rows, total } = await listSessions(db, { limit: 10, offset: 0 });
    expect(total).toBe(2);
    expect(rows[0]?.title).toBe("Second");
  });

  it("paginates", async () => {
    await draft("First");
    await draft("Second");
    const page = await listSessions(db, { limit: 1, offset: 1 });
    expect(page.rows).toHaveLength(1);
    expect(page.total).toBe(2);
  });

  it("filters by status", async () => {
    await transitionSession(db, (await draft("Active")).id, "start");
    await draft("Draft");
    const { rows, total } = await listSessions(db, { limit: 10, offset: 0, status: "draft" });
    expect(total).toBe(1);
    expect(rows[0]?.title).toBe("Draft");
  });

  it("returns nothing when there are no sessions", async () => {
    expect(await listSessions(db, { limit: 10, offset: 0 })).toEqual({ rows: [], total: 0 });
  });

  it("keeps sessions created at one instant in one order from page to page (#212)", async () => {
    const session = (n: number) => `dddddddd-0000-4000-8003-00000000000${String(n)}`;
    // Stored neither in id order nor its reverse, so only the id lists them 3, 2, 1.
    await pool.query(
      `INSERT INTO outing_sessions (id, title, created_by, created_at) VALUES
        ($1,'Two',$4,$5), ($2,'Three',$4,$5), ($3,'One',$4,$5)`,
      [session(2), session(3), session(1), ADMIN, "2026-03-01T10:00:00Z"],
    );

    const read: string[] = [];
    for (const offset of [0, 1, 2]) {
      const page = await listSessions(db, { limit: 1, offset });
      read.push(...page.rows.map((row) => row.title));
    }
    expect(read).toEqual(["Three", "Two", "One"]);
  });
});

describe("getSession", () => {
  it("throws for an unknown id", async () => {
    await expect(getSession(db, "dddddddd-0000-4000-8002-00000000ffff")).rejects.toThrow(
      NotFoundError,
    );
  });
});

describe("findActiveSession", () => {
  it("returns undefined when none is active", async () => {
    await draft();
    expect(await findActiveSession(db)).toBeUndefined();
  });
});

describe("attachBlocks", () => {
  it("is idempotent", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    await attachBlocks(db, session.id, [BLOCK_A]);
    expect(await listSessionBlocks(db, session.id)).toHaveLength(1);
  });

  it("de-duplicates within one request", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A, BLOCK_A]);
    expect(await listSessionBlocks(db, session.id)).toHaveLength(1);
  });

  it("can add a block to a running session", async () => {
    // Contingency: an admin adds a block mid-outing without ending it.
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    await transitionSession(db, session.id, "start");
    await attachBlocks(db, session.id, [BLOCK_B]);
    expect(await listSessionBlocks(db, session.id)).toHaveLength(2);
  });
});

describe("block progress", () => {
  /*
   * Visits reach a block through households, so this exercises the join that
   * makes the counts right - and the member list the block picker shows.
   */
  const HOUSEHOLD_A = "dddddddd-0000-4000-8003-000000000001";
  const HOUSEHOLD_B = "dddddddd-0000-4000-8003-000000000002";

  async function recordVisit(
    sessionId: string,
    householdId: string,
    visitId: string,
    memberId = MEMBER,
  ): Promise<void> {
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, interest_level)
       VALUES ($1, $2, $3, $4, 'low')`,
      [visitId, householdId, sessionId, memberId],
    );
  }

  beforeEach(async () => {
    await pool.query(
      `INSERT INTO households (id, block_id, unit_number) VALUES ($1, $2, '#01-01'), ($3, $2, '#01-02')`,
      [HOUSEHOLD_A, BLOCK_A, HOUSEHOLD_B],
    );
  });

  it("reports zero for a block nobody has worked", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    const [block] = await listSessionBlocks(db, session.id);
    expect(block).toMatchObject({ visitCount: 0, householdCount: 0, activeMembers: [] });
  });

  it("counts visits and distinct households", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    await recordVisit(session.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000a001");
    await recordVisit(session.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000a002");
    await recordVisit(session.id, HOUSEHOLD_B, "01960000-0000-7000-8000-00000000a003");

    const [block] = await listSessionBlocks(db, session.id);
    // Three knocks across two units.
    expect(block).toMatchObject({ visitCount: 3, householdCount: 2 });
  });

  it("lists who has recorded on the block", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    await recordVisit(session.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000b001", MEMBER);
    await recordVisit(session.id, HOUSEHOLD_B, "01960000-0000-7000-8000-00000000b002", ADMIN);

    const [block] = await listSessionBlocks(db, session.id);
    expect(block?.activeMembers).toHaveLength(2);
    expect(block?.activeMembers.map((m) => m.name).sort()).toEqual(["Admin", "Member"]);
  });

  it("lists a member once however many units they record", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A]);
    await recordVisit(session.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000c001");
    await recordVisit(session.id, HOUSEHOLD_B, "01960000-0000-7000-8000-00000000c002");

    const [block] = await listSessionBlocks(db, session.id);
    expect(block?.activeMembers).toHaveLength(1);
  });

  it("does not count another session's visits", async () => {
    // Blocks are reused across outings; each session shows only its own work.
    const first = await draft("First");
    await attachBlocks(db, first.id, [BLOCK_A]);
    await recordVisit(first.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000d001");

    const second = await draft("Second");
    await attachBlocks(db, second.id, [BLOCK_A]);

    const [block] = await listSessionBlocks(db, second.id);
    expect(block).toMatchObject({ visitCount: 0, activeMembers: [] });
  });

  it("does not attribute a visit to a block it did not happen on", async () => {
    const session = await draft();
    await attachBlocks(db, session.id, [BLOCK_A, BLOCK_B]);
    await recordVisit(session.id, HOUSEHOLD_A, "01960000-0000-7000-8000-00000000e001");

    const rows = await listSessionBlocks(db, session.id);
    expect(rows.find((r) => r.blockId === BLOCK_A)?.visitCount).toBe(1);
    expect(rows.find((r) => r.blockId === BLOCK_B)?.visitCount).toBe(0);
  });
});

describe("deleteDraftSession", () => {
  const HOUSEHOLD = "dddddddd-0000-4000-8003-000000000001";

  const count = async (table: string, where = "true", params: unknown[] = []) =>
    Number(
      (await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`, params))
        .rows[0]?.n,
    );

  /* A draft with blocks, two participants and a team of one, which is what an admin can build. */
  async function furnished(title = "Outing") {
    const session = await createSession(db, {
      title,
      kind: "regular",
      blockIds: [BLOCK_A, BLOCK_B],
      createdBy: ADMIN,
    });
    await pool.query(
      `INSERT INTO session_participants (session_id, user_id) VALUES ($1,$2), ($1,$3)`,
      [session.id, ADMIN, MEMBER],
    );
    const team = await pool.query<{ id: string }>(
      `INSERT INTO session_teams (session_id, name, created_by) VALUES ($1,'Pair',$2) RETURNING id`,
      [session.id, MEMBER],
    );
    await pool.query(
      `INSERT INTO session_team_members (team_id, session_id, user_id) VALUES ($1,$2,$3)`,
      [team.rows[0]?.id, session.id, MEMBER],
    );
    return session;
  }

  const intact = async (id: string) => ({
    session: await count("outing_sessions", "id = $1", [id]),
    blocks: await count("session_blocks", "session_id = $1", [id]),
    participants: await count("session_participants", "session_id = $1", [id]),
    teams: await count("session_teams", "session_id = $1", [id]),
    members: await count("session_team_members", "session_id = $1", [id]),
  });

  it("deletes a draft and what hangs off it, and keeps the blocks and people", async () => {
    const session = await furnished();
    await deleteDraftSession(db, session.id);

    expect(await intact(session.id)).toEqual({
      session: 0,
      blocks: 0,
      participants: 0,
      teams: 0,
      members: 0,
    });
    expect(await count("blocks")).toBe(2);
    expect(await count("users")).toBe(2);
  });

  it("deletes a follow-up draft's picks and leaves the households and their notes", async () => {
    await pool.query(`INSERT INTO households (id, block_id, unit_number) VALUES ($1,$2,'#01-01')`, [
      HOUSEHOLD,
      BLOCK_A,
    ]);
    await pool.query(
      `INSERT INTO follow_ups (household_id, author_id, note, status, listed_at, listed_by)
       VALUES ($1,$2,'Bring the flyer','listed', now(), $2)`,
      [HOUSEHOLD, ADMIN],
    );
    const session = await createSession(db, {
      title: "Return",
      kind: "follow_up",
      householdIds: [HOUSEHOLD],
      createdBy: ADMIN,
    });
    expect(await count("session_households", "session_id = $1", [session.id])).toBe(1);

    await deleteDraftSession(db, session.id);

    expect(await count("session_households")).toBe(0);
    expect(await count("households")).toBe(1);
    expect(await count("follow_ups", "status = 'listed' AND deleted_at IS NULL")).toBe(1);
  });

  it("leaves another draft, and another session's teams, alone", async () => {
    const mine = await furnished("Mine");
    const other = await furnished("Other");
    await deleteDraftSession(db, mine.id);

    expect(await intact(other.id)).toEqual({
      session: 1,
      blocks: 2,
      participants: 2,
      teams: 1,
      members: 1,
    });
  });

  it.each(["active", "ended", "reopened"] as const)(
    "refuses a session that is %s, and changes nothing",
    async (state) => {
      const session = await furnished();
      await transitionSession(db, session.id, "start");
      if (state !== "active") await transitionSession(db, session.id, "end");
      if (state === "reopened") await transitionSession(db, session.id, "reopen");
      const before = await intact(session.id);

      await expect(deleteDraftSession(db, session.id)).rejects.toMatchObject({
        code: "conflict",
        message: expect.stringContaining("has started") as string,
      });
      expect(await intact(session.id)).toEqual(before);
      expect(before.session).toBe(1);
      expect(before.teams).toBe(1);
    },
  );

  it("refuses a draft with a visit, soft-deleted ones too, before it takes the teams", async () => {
    const session = await furnished();
    await pool.query(`INSERT INTO households (id, block_id, unit_number) VALUES ($1,$2,'#01-01')`, [
      HOUSEHOLD,
      BLOCK_A,
    ]);
    // On the team, so only the visit check stands before the team delete (restrict).
    const team = await pool.query<{ id: string }>(
      `SELECT id FROM session_teams WHERE session_id = $1`,
      [session.id],
    );
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, team_id, interest_level, deleted_at)
       VALUES (gen_random_uuid(), $1,$2,$3,$4,'low', now())`,
      [HOUSEHOLD, session.id, MEMBER, team.rows[0]?.id],
    );
    const before = await intact(session.id);

    await expect(deleteDraftSession(db, session.id)).rejects.toThrow(ConflictError);
    await expect(deleteDraftSession(db, session.id)).rejects.toMatchObject({
      message: "This draft has records, so it stays.",
    });
    expect(await intact(session.id)).toEqual(before);
    expect(before.teams).toBe(1);
  });

  it("says an unknown session is not found", async () => {
    await expect(deleteDraftSession(db, "dddddddd-0000-4000-8002-00000000ffff")).rejects.toThrow(
      NotFoundError,
    );
  });
});
