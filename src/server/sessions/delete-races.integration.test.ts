import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestPool, truncateAll } from "@/db/testing";
import { requireTestDatabaseUrl } from "@/db/test-env";
import { NotFoundError } from "@/server/http/errors";
import { addSessionHouseholds } from "@/server/sessions/households";
import { deleteDraftSession, transitionSession } from "@/server/sessions/service";
import { createTeam } from "@/server/teams/service";

/*
 * Delete draft against Start, and against the writes that wait on the
 * session's row (D-382-3). A second connection holds the row, the requests
 * park on it in a fixed order, then it is let go: the order decides, with no
 * sleeps. The harness is the one in
 * src/server/teams/placement-races.integration.test.ts.
 */

const pool = createTestPool();
const controller = new Pool({ connectionString: requireTestDatabaseUrl(), max: 3 });
const db = drizzle(pool, { schema }) as unknown as Database;

const ADMIN = "8c8c8c8c-0000-4000-8000-000000000001";
const BLOCK = "8c8c8c8c-0000-4000-8001-000000000001";
const SESSION = "8c8c8c8c-0000-4000-8002-000000000001";
const HOUSEHOLD = "8c8c8c8c-0000-4000-8003-000000000001";
const OTHER_HOUSEHOLD = "8c8c8c8c-0000-4000-8003-000000000002";
const TEAM = "8c8c8c8c-0000-4000-8004-000000000001";
const admin = { id: ADMIN, role: "admin" as const };

const POLL_BUDGET_MS = 4_000;
vi.setConfig({ testTimeout: 15_000 });

const FOR_UPDATE = `%from "outing_sessions"%for update%`;
const FOR_KEY_SHARE = `%"outing_sessions"%for key share%`;

async function waitingOn(pattern: string, count: number): Promise<void> {
  const startedAt = Date.now();
  for (;;) {
    const { rows } = await controller.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database()
         AND pid <> pg_backend_pid() AND query ILIKE $1`,
      [pattern],
    );
    if (rows.length >= count) return;
    if (Date.now() - startedAt > POLL_BUDGET_MS) {
      throw new Error(`no request waited on ${pattern}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const settle = (request: Promise<unknown>) =>
  request.then(
    (value) => ({ ok: value }),
    (error: unknown) => ({ error }),
  );

/*
 * The session's row is held on a second connection; the first request parks
 * on it, then the second parks behind the first (so `first` is served first),
 * then the row is let go. Both are settled before returning, whatever fails.
 */
async function inOrder(
  first: () => Promise<unknown>,
  second: { start: () => Promise<unknown>; waitsOn: string },
) {
  const client = await controller.connect();
  let one: Promise<unknown> | undefined;
  let two: Promise<unknown> | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`SELECT 1 FROM outing_sessions WHERE id = $1 FOR UPDATE`, [SESSION]);
    one = settle(first());
    await waitingOn(FOR_UPDATE, 1);
    two = settle(second.start());
    await waitingOn(second.waitsOn, second.waitsOn === FOR_UPDATE ? 2 : 1);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await Promise.all([one, two]);
  }
  return [await one, await two] as const;
}

const remove = () => deleteDraftSession(db, SESSION);
const start = () => transitionSession(db, SESSION, "start");

const rows = async (sql: string): Promise<unknown[]> => (await pool.query(sql)).rows as unknown[];
const state = async () => ({
  sessions: await rows(`SELECT status FROM outing_sessions WHERE id = '${SESSION}'`),
  teams: (await rows(`SELECT 1 FROM session_teams`)).length,
  picks: (await rows(`SELECT 1 FROM session_households`)).length,
});

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES ($1,'a@t.local','Admin','admin')`,
    [ADMIN],
  );
  await pool.query(`INSERT INTO blocks (id, name, street) VALUES ($1,'123','Test Ave')`, [BLOCK]);
  await pool.query(
    `INSERT INTO households (id, block_id, unit_number) VALUES ($1,$3,'#01-01'), ($2,$3,'#01-02')`,
    [HOUSEHOLD, OTHER_HOUSEHOLD, BLOCK],
  );
  await pool.query(
    `INSERT INTO outing_sessions (id, title, status, created_by) VALUES ($1,'Draft','draft',$2)`,
    [SESSION, ADMIN],
  );
  await pool.query(`INSERT INTO session_blocks (session_id, block_id) VALUES ($1,$2)`, [
    SESSION,
    BLOCK,
  ]);
  await pool.query(
    `INSERT INTO session_teams (id, session_id, name, created_by) VALUES ($1,$2,'Pair',$3)`,
    [TEAM, SESSION, ADMIN],
  );
});

afterAll(async () => {
  await controller.end();
  await pool.end();
});

describe("deleting a draft while it is started", () => {
  it("is refused when Start was first: the session is active, with its team", async () => {
    const [started, deleted] = await inOrder(start, { start: remove, waitsOn: FOR_UPDATE });

    expect(started).toHaveProperty("ok");
    expect(deleted).toMatchObject({ error: { code: "conflict" } });
    expect(await state()).toEqual({ sessions: [{ status: "active" }], teams: 1, picks: 0 });
  });

  it("wins when it was first: Start finds no session, and nothing is left", async () => {
    const [deleted, started] = await inOrder(remove, { start, waitsOn: FOR_UPDATE });

    expect(deleted).toHaveProperty("ok");
    expect(started).toMatchObject({ error: expect.any(NotFoundError) as unknown });
    expect(await state()).toEqual({ sessions: [], teams: 0, picks: 0 });
  });
});

describe("a write that waits behind a delete", () => {
  it("finds no session to form a team on", async () => {
    const [deleted, formed] = await inOrder(remove, {
      start: () => createTeam(db, admin, SESSION, { name: "Late" }),
      waitsOn: FOR_KEY_SHARE,
    });

    expect(deleted).toHaveProperty("ok");
    expect(formed).toMatchObject({ error: expect.any(NotFoundError) as unknown });
    expect((await state()).teams).toBe(0);
  });

  it("finds no session to add households to", async () => {
    await pool.query(`UPDATE outing_sessions SET kind = 'follow_up' WHERE id = $1`, [SESSION]);
    await pool.query(`INSERT INTO session_households (session_id, household_id) VALUES ($1,$2)`, [
      SESSION,
      HOUSEHOLD,
    ]);
    const [deleted, added] = await inOrder(remove, {
      start: () => addSessionHouseholds(db, SESSION, [OTHER_HOUSEHOLD]),
      waitsOn: FOR_UPDATE,
    });

    expect(deleted).toHaveProperty("ok");
    expect(added).toMatchObject({ error: expect.any(NotFoundError) as unknown });
    expect((await state()).picks).toBe(0);
  });
});
