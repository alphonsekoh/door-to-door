import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, type Database } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestPool, signedInAs, truncateAll } from "@/db/testing";

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));

const { GET } = await import("./route");
const { listHouseholdsOnFollowUpList } = await import("@/server/follow-ups/listed-households");
const { eraseHousehold } = await import("@/server/privacy/erasure");
const sessions = await import("@/app/api/sessions/route");

/*
 * The follow-up list a household at a time. The agreement tests hold it to
 * exactly the households a follow-up session may pick.
 */

const pool = createTestPool();
const ADMIN = "d2832832-0000-4000-8000-000000000001";
const ALICE = "d2832832-0000-4000-8000-000000000002";
const BEN = "d2832832-0000-4000-8000-000000000003";
const BLOCK_11 = "d2832832-0000-4000-8001-000000000001";
const BLOCK_12_ELM = "d2832832-0000-4000-8001-000000000002";
const BLOCK_12_OAK = "d2832832-0000-4000-8001-000000000003";
const SESSION = "d2832832-0000-4000-8002-000000000001";
const TEAM = "d2832832-0000-4000-8003-000000000001";

/* Listed and owed: on the list. */
const ELEVEN_02 = "d2832832-0000-4000-8004-000000000001";
const ELEVEN_10 = "d2832832-0000-4000-8004-000000000002";
const TWELVE_ELM = "d2832832-0000-4000-8004-000000000003";
const TWELVE_OAK = "d2832832-0000-4000-8004-000000000004";
/* Not on the list, each for its own reason. */
const SUGGESTED = "d2832832-0000-4000-8004-000000000005";
const RESOLVED = "d2832832-0000-4000-8004-000000000006";
const REMOVED = "d2832832-0000-4000-8004-000000000007";
const NO_NOTE = "d2832832-0000-4000-8004-000000000008";
/* Had a listed note until its unit's records were erased (D-279-1). */
const ERASED = "d2832832-0000-4000-8004-000000000009";
const OFF_LIST = [SUGGESTED, RESOLVED, REMOVED, NO_NOTE, ERASED];

const asAdmin = () => auth.mockImplementation(() => signedInAs(pool, { id: ADMIN, role: "admin" }));
const asMember = () =>
  auth.mockImplementation(() => signedInAs(pool, { id: ALICE, role: "member" }));

const call = (query = "") => GET(new Request(`https://test.local/api/households/listed${query}`));

type Entry = {
  household: { id: string; unitNumber: string };
  block: { name: string; street: string };
  notes: { note: string; status: string }[];
  latestVisit: { id: string; interestLevel: string; team: { name: string } | null } | null;
};
type Page = { data: Entry[]; pagination: { total: number; hasMore: boolean } };
const page = async (response: Response) => (await response.json()) as Page;
const ids = (list: Page) => list.data.map((entry) => entry.household.id);

const createFollowUp = (householdIds: string[]) =>
  sessions.POST(
    new Request("https://test.local/api/sessions", {
      method: "POST",
      body: JSON.stringify({ title: "Follow-up", kind: "follow_up", householdIds }),
      headers: { "content-type": "application/json" },
    }),
  );

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES
      ($1,'a@t.local','Admin','admin'), ($2,'alice@t.local','Alice','member'),
      ($3,'ben@t.local','Ben','member')`,
    [ADMIN, ALICE, BEN],
  );
  await pool.query(
    `INSERT INTO blocks (id, name, street) VALUES
      ($1,'11','Test Ave'), ($2,'12','Elm Rd'), ($3,'12','Oak Rd')`,
    [BLOCK_11, BLOCK_12_ELM, BLOCK_12_OAK],
  );
  await pool.query(
    `INSERT INTO households (id, block_id, unit_number) VALUES
      ($1,$9,'#02-01'), ($2,$9,'#10-01'), ($3,$10,'#01-01'), ($4,$11,'#01-01'),
      ($5,$9,'#03-01'), ($6,$9,'#04-01'), ($7,$9,'#05-01'), ($8,$9,'#06-01')`,
    [
      ELEVEN_02,
      ELEVEN_10,
      TWELVE_ELM,
      TWELVE_OAK,
      SUGGESTED,
      RESOLVED,
      REMOVED,
      NO_NOTE,
      BLOCK_11,
      BLOCK_12_ELM,
      BLOCK_12_OAK,
    ],
  );
  await pool.query(
    `INSERT INTO follow_ups (household_id, author_id, status, note, done_at, deleted_at, due_date) VALUES
      ($1,$8,'listed','Later', null, null, now() + interval '9 days'),
      ($1,$8,'listed','Undated', null, null, null),
      ($1,$8,'listed','Soonest', null, null, now() + interval '1 day'),
      ($1,$8,'listed','Already done', now() - interval '3 days', null, null),
      ($2,$8,'listed','Second door', null, null, null),
      ($3,$8,'listed','Elm', null, null, null),
      ($4,$8,'listed','Oak', null, null, null),
      ($5,$9,'suggested','Only suggested', null, null, null),
      ($6,$8,'listed','Resolved', now() - interval '3 days', null, null),
      ($7,$8,'listed','Removed', null, now(), null)`,
    [ELEVEN_02, ELEVEN_10, TWELVE_ELM, TWELVE_OAK, SUGGESTED, RESOLVED, REMOVED, ADMIN, ALICE],
  );
  await pool.query(
    `INSERT INTO households (id, block_id, unit_number, name) VALUES ($1,$2,'#07-01','Mr Tan')`,
    [ERASED, BLOCK_11],
  );
  await pool.query(
    `INSERT INTO follow_ups (household_id, author_id, status, note) VALUES ($1,$2,'listed','Call back')`,
    [ERASED, ADMIN],
  );
  await eraseHousehold(drizzle(pool, { schema }) as unknown as Database, ERASED, new Date());
  vi.clearAllMocks();
});

afterAll(async () => {
  await pool.end();
  await resetDatabase();
});

describe("GET /api/households/listed", () => {
  it("refuses a member", async () => {
    asMember();
    const response = await call();
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("forbidden");
  });

  it("refuses a signed-out caller", async () => {
    auth.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("refuses a deactivated admin", async () => {
    await pool.query("update users set deactivated_at = now() where id = $1", [ADMIN]);
    asAdmin();
    expect((await call()).status).toBe(403);
  });

  it("orders by block name, street, then unit, two blocks sharing a name apart", async () => {
    asAdmin();
    expect(ids(await page(await call()))).toEqual([ELEVEN_02, ELEVEN_10, TWELVE_ELM, TWELVE_OAK]);
  });

  it("lists only households with an owed, listed, live note", async () => {
    asAdmin();
    const list = await page(await call());
    for (const id of OFF_LIST) expect(ids(list)).not.toContain(id);
  });

  it("gives a household with several notes one entry, owed notes soonest due first, undated last", async () => {
    asAdmin();
    const list = await page(await call());
    expect(list.data.filter((entry) => entry.household.id === ELEVEN_02)).toHaveLength(1);
    expect(list.data[0]?.notes.map((note) => note.note)).toEqual(["Soonest", "Later", "Undated"]);
    expect(list.pagination.total).toBe(4);
  });

  it("has no latest visit for a door never visited", async () => {
    asAdmin();
    expect((await page(await call())).data[0]?.latestVisit).toBeNull();
  });

  it("carries the latest visit, a tie going to the higher id, with its team", async () => {
    await pool.query(
      `INSERT INTO outing_sessions (id, title, status, created_by, started_at)
       VALUES ($1,'Past','ended',$2, now() - interval '2 days')`,
      [SESSION, ADMIN],
    );
    await pool.query(
      `INSERT INTO session_teams (id, session_id, name, created_by) VALUES ($1,$2,'Ann & Ben',$3)`,
      [TEAM, SESSION, ADMIN],
    );
    await pool.query(
      `INSERT INTO session_team_members (team_id, session_id, user_id) VALUES ($1,$2,$3), ($1,$2,$4)`,
      [TEAM, SESSION, ALICE, BEN],
    );
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, team_id, interest_level, created_at) VALUES
        ('01960000-0000-7000-8283-000000000001',$1,$2,$3,null,'low','2026-03-01T10:00:00Z'),
        ('01960000-0000-7000-8283-000000000002',$1,$2,$3,$4,'high','2026-03-01T10:00:00Z'),
        ('01960000-0000-7000-8283-000000000003',$5,$2,$3,null,'medium','2026-02-01T10:00:00Z')`,
      [ELEVEN_02, SESSION, ALICE, TEAM, ELEVEN_10],
    );
    asAdmin();
    const list = await page(await call());
    expect(list.data[0]?.latestVisit).toMatchObject({
      id: "01960000-0000-7000-8283-000000000002",
      interestLevel: "high",
      team: { name: "Ann & Ben" },
    });
    expect(list.data[1]?.latestVisit?.interestLevel).toBe("medium");
    expect(list.data[2]?.latestVisit).toBeNull();
  });

  it("pages, and counts households rather than notes", async () => {
    asAdmin();
    const first = await page(await call("?limit=3&offset=0"));
    expect(ids(first)).toEqual([ELEVEN_02, ELEVEN_10, TWELVE_ELM]);
    expect(first.pagination).toMatchObject({ total: 4, hasMore: true });
    const second = await page(await call("?limit=3&offset=3"));
    expect(ids(second)).toEqual([TWELVE_OAK]);
    expect(second.pagination).toMatchObject({ total: 4, hasMore: false });
  });

  it("answers an empty list when nothing is on it", async () => {
    await pool.query("delete from follow_ups");
    asAdmin();
    const list = await page(await call());
    expect(list.data).toEqual([]);
    expect(list.pagination.total).toBe(0);
  });

  it("rejects a limit beyond the maximum and a negative offset", async () => {
    asAdmin();
    expect((await call("?limit=101")).status).toBe(400);
    expect((await call("?offset=-1")).status).toBe(400);
  });
});

describe("agreement with a follow-up session's picks", () => {
  it("accepts every household it returns", async () => {
    asAdmin();
    const listed = ids(await page(await call()));
    expect(listed.length).toBeGreaterThan(0);
    const response = await createFollowUp(listed);
    expect(response.status).toBe(201);
  });

  it("refuses every household it leaves out", async () => {
    asAdmin();
    for (const id of OFF_LIST) {
      const response = await createFollowUp([id]);
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "not_on_follow_up_list",
      );
    }
  });

  it("drops a household from the list the moment its last note is resolved", async () => {
    await pool.query(`update follow_ups set done_at = now() where household_id = $1`, [TWELVE_ELM]);
    asAdmin();
    const listed = ids(await page(await call()));
    expect(listed).not.toContain(TWELVE_ELM);
    expect((await createFollowUp([TWELVE_ELM])).status).toBe(409);
  });
});

/*
 * Runs `before` ahead of the query a builder sends, however it was chained,
 * so a test can change the data between two of a service's reads.
 */
function pausedBefore<T extends object>(builder: T, before: () => Promise<unknown>): T {
  return new Proxy(builder, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (property === "then" && typeof value === "function") {
        return (resolve: unknown, reject: unknown) =>
          before().then((): unknown => Reflect.apply(value, target, [resolve, reject]));
      }
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(value, target, args);
        return typeof result === "object" && result !== null
          ? pausedBefore(result, before)
          : result;
      };
    },
  });
}

describe("a note resolved between the page and its notes", () => {
  it("leaves the household out rather than answer it with no notes", async () => {
    const real = drizzle(pool, { schema }) as unknown as Database;
    let selects = 0;
    const racing = new Proxy(real, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property, target);
        if (property !== "select" || typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const builder = Reflect.apply(value, target, args) as object;
          selects += 1;
          /* The fourth select is the notes': after the owed-households
             subquery, the page and the total. */
          return selects === 4
            ? pausedBefore(builder, () =>
                pool.query(`update follow_ups set done_at = now() where household_id = $1`, [
                  ELEVEN_10,
                ]),
              )
            : builder;
        };
      },
    });
    const { rows } = await listHouseholdsOnFollowUpList(racing, { limit: 100, offset: 0 });
    expect(selects).toBeGreaterThanOrEqual(4);
    expect(rows.map((row) => row.household.id)).toEqual([ELEVEN_02, TWELVE_ELM, TWELVE_OAK]);
    expect(rows.every((row) => row.notes.length > 0)).toBe(true);
  });
});
