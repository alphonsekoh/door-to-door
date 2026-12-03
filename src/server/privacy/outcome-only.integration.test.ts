import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestPool, truncateAll } from "@/db/testing";
import type { Clock } from "@/lib/clock";
import { getHouseholdHistory } from "@/server/visits/queries";
import { createErasureRequest, eraseRequest } from "@/server/privacy/requests";
import { MAX_ERASURES_PER_RUN, runRetention } from "@/server/privacy/retention";
import { syncVisits } from "@/server/visits/sync";

/*
 * What the retention job does with outcome-only visits (#289, D-289-14 to
 * D-289-20): clears what older phones stored on them, never lets them restart
 * a household's 24 months, keeps recent ones through an age erasure, and
 * deletes them 24 months after they were stored where nothing else is held.
 */

const pool = createTestPool();
const db = drizzle(pool, { schema }) as unknown as Database;
const watcher = createTestPool();

const ADMIN = "28928901-0000-4000-8000-000000000001";
const ALICE = "28928901-0000-4000-8000-000000000002";
const BLOCK = "28928901-0000-4000-8001-000000000001";
const SESSION = "28928901-0000-4000-8002-000000000001";
const H1 = "28928901-0000-4000-8003-000000000001";
const H2 = "28928901-0000-4000-8003-000000000002";

const NOW = new Date("2026-11-25T18:00:00.000Z");
const clock: Clock = { now: NOW, toleranceMs: 0 };
const CUTOFF = new Date("2024-11-25T18:00:00.000Z");
const day = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const MONTHS_25 = new Date("2024-10-25T18:00:00.000Z");
const MONTHS_26 = new Date("2024-09-25T18:00:00.000Z");
const MONTHS_23 = new Date("2024-12-25T18:00:00.000Z");
const MONTHS_30 = new Date("2024-05-25T18:00:00.000Z");
const MONTHS_10 = new Date("2026-01-25T18:00:00.000Z");
const LAST_WEEK = day(7);

const V = (n: number) => `01960000-0000-7000-8289-${String(n).padStart(12, "0")}`;

async function untilBlocked(): Promise<void> {
  const startedAt = Date.now();
  for (;;) {
    const { rows } = await watcher.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database() AND pid <> pg_backend_pid()`,
    );
    if (rows.length > 0) return;
    if (Date.now() - startedAt > 10_000) throw new Error("nothing waited on a lock");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const count = async (table: string, where = "true"): Promise<number> =>
  Number(
    (await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).rows[0]
      ?.n,
  );
const visit = (n: number, household: string, level: string, at: Date, description = "") =>
  pool.query(
    `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, description,
                         client_created_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$7)`,
    [V(n), household, SESSION, ALICE, level, description, at],
  );
const household = (id: string, unit: string, name: string | null = "Mr Tan") =>
  pool.query(
    `INSERT INTO households (id, block_id, unit_number, name, contact, religion, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      BLOCK,
      unit,
      name,
      name === null ? null : "91234567",
      name === null ? null : "hindu",
      new Date("2020-01-01T00:00:00Z"),
    ],
  );
const note = (householdId: string, at: Date) =>
  pool.query(
    `INSERT INTO follow_ups (household_id, author_id, note, status, created_at, updated_at)
     VALUES ($1,$2,'Bring the flyer','listed',$3,$3)`,
    [householdId, ADMIN, at],
  );
const stored = async (household: string) =>
  (
    await pool.query<{ id: string }>(
      `SELECT id FROM visits WHERE household_id = $1 ORDER BY created_at`,
      [household],
    )
  ).rows.map((row) => row.id);
const row = async (id: string) =>
  (await pool.query(`SELECT * FROM households WHERE id = $1`, [id])).rows[0] as {
    name: string | null;
    contact: string | null;
    religion: string | null;
    erased_at: Date | null;
    updated_at: Date;
  };

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES
      ($1,'admin@t.local','Admin','admin'), ($2,'alice@t.local','Alice','member')`,
    [ADMIN, ALICE],
  );
  await pool.query(`INSERT INTO blocks (id, name, street) VALUES ($1,'123','Test Ave')`, [BLOCK]);
  await pool.query(
    `INSERT INTO outing_sessions (id, title, status, created_by, started_at)
     VALUES ($1,'Live','active',$2,'2020-01-01T00:00:00Z')`,
    [SESSION, ADMIN],
  );
  await pool.query(`INSERT INTO session_blocks (session_id, block_id) VALUES ($1,$2)`, [
    SESSION,
    BLOCK,
  ]);
});

afterAll(async () => {
  await watcher.end();
  await pool.end();
});

/* A unit answered long ago, with outcome-only knocks on both sides of the cutoff. */
async function agedUnit(): Promise<void> {
  await household(H1, "#01-01");
  await visit(1, H1, "medium", MONTHS_25, "Keen");
  await note(H1, MONTHS_25);
  await visit(2, H1, "no_response", MONTHS_26);
  await visit(3, H1, "declined", MONTHS_23);
  await visit(4, H1, "no_response", LAST_WEEK);
}

describe("an age erasure", () => {
  it("keeps the unit's outcome-only visits from the last 24 months, and nothing else", async () => {
    await agedUnit();

    const run = await runRetention(db, clock);

    expect(run).toMatchObject({ households: 1, more: false });
    const unit = await row(H1);
    expect([unit.name, unit.contact, unit.religion]).toEqual([null, null, null]);
    expect(unit.erased_at).toEqual(CUTOFF);
    expect(unit.updated_at).toEqual(NOW);
    expect(await stored(H1)).toEqual([V(3), V(4)]);
    expect(await count("follow_ups")).toBe(0);
    expect(await count("erasure_requests")).toBe(0);
    const kept = (
      await pool.query(
        `SELECT member_id, session_id, interest_level, description, created_at FROM visits ORDER BY created_at`,
      )
    ).rows;
    expect(kept).toEqual([
      {
        member_id: ALICE,
        session_id: SESSION,
        interest_level: "declined",
        description: "",
        created_at: MONTHS_23,
      },
      {
        member_id: ALICE,
        session_id: SESSION,
        interest_level: "no_response",
        description: "",
        created_at: LAST_WEEK,
      },
    ]);
  });

  it("keeps none, and dates the erasure at the run, when a request was open", async () => {
    await agedUnit();
    await pool.query(
      `INSERT INTO erasure_requests (household_id, requested_at, logged_by) VALUES ($1,$2,$3)`,
      [H1, new Date("2026-11-20T00:00:00Z"), ALICE],
    );

    await runRetention(db, clock);

    expect((await row(H1)).erased_at).toEqual(NOW);
    expect(await stored(H1)).toEqual([]);
    expect(
      (await pool.query(`SELECT erased_at FROM erasure_requests`)).rows[0] as { erased_at: Date },
    ).toEqual({ erased_at: NOW });
  });

  it("is not restarted by a knock nobody answered, but is by an answer or a note", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "medium", MONTHS_25, "Keen");
    await visit(2, H1, "no_response", LAST_WEEK);
    await household(H2, "#01-02");
    await visit(3, H2, "medium", MONTHS_25, "Keen");
    await visit(4, H2, "low", day(30), "Back again");
    expect((await runRetention(db, clock)).households).toBe(1);
    expect((await row(H1)).erased_at).not.toBeNull();
    expect((await row(H2)).erased_at).toBeNull();

    await pool.query(`DELETE FROM visits WHERE id = $1`, [V(4)]);
    await note(H2, day(30));
    expect((await runRetention(db, { now: day(-1), toleranceMs: 0 })).households).toBe(0);
  });

  it("leaves the unit alone next run, then prunes the 23-month visit when it turns 24 months", async () => {
    await agedUnit();
    await runRetention(db, clock);

    const again = await runRetention(db, {
      now: new Date(NOW.getTime() + 3_600_000 * 2),
      toleranceMs: 0,
    });
    expect(again).toMatchObject({ households: 0 });
    expect((await row(H1)).erased_at).toEqual(CUTOFF);
    expect(await stored(H1)).toEqual([V(3), V(4)]);

    // Two months on, the declined knock is past 24 months; last week's is not.
    const later = await runRetention(db, {
      now: new Date("2027-01-25T18:00:00.000Z"),
      toleranceMs: 0,
    });
    expect(later).toMatchObject({ households: 0 });
    expect(await stored(H1)).toEqual([V(4)]);
    expect((await row(H1)).erased_at).toEqual(CUTOFF);
  });

  it("still lets an erasure request on that unit through, which deletes every visit", async () => {
    await agedUnit();
    await runRetention(db, clock);

    const { request } = await createErasureRequest(
      db,
      { kind: "household", id: H1 },
      { id: ADMIN, role: "admin" },
      clock,
    );
    await eraseRequest(db, request.id, { id: ADMIN, role: "admin" }, NOW);
    expect(await stored(H1)).toEqual([]);
  });

  it("deletes every visit, recent outcome-only ones included, for an erasure on request", async () => {
    await agedUnit();
    const { request } = await createErasureRequest(
      db,
      { kind: "household", id: H1 },
      { id: ADMIN, role: "admin" },
      clock,
    );
    await eraseRequest(db, request.id, { id: ADMIN, role: "admin" }, NOW);
    expect(await stored(H1)).toEqual([]);
  });

  it("shows the kept visits in the unit's history, declined as an answer", async () => {
    await agedUnit();
    await runRetention(db, clock);

    const history = await getHouseholdHistory(db, H1, { limit: 20, offset: 0 });
    expect(history.visits.map((entry) => entry.id)).toEqual([V(4), V(3)]);
    expect(history.total).toBe(2);
    expect(history.answered).toBe(true);
  });

  it("takes a late record stamped after the cutoff, and answers a kept visit's replay as unchanged", async () => {
    await agedUnit();
    await runRetention(db, clock);

    const base = {
      blockId: BLOCK,
      unitNumber: "#01-01",
      interestLevel: "no_response" as const,
    };
    const late = await syncVisits(
      db,
      [
        {
          ...base,
          id: V(9),
          clientCreatedAt: day(10).toISOString(),
          updatedAt: day(10).toISOString(),
        },
        {
          ...base,
          id: V(4),
          clientCreatedAt: LAST_WEEK.toISOString(),
          updatedAt: LAST_WEEK.toISOString(),
        },
      ],
      { id: ALICE },
      clock,
    );
    expect(late.map((outcome) => outcome.status)).toEqual(["applied", "unchanged"]);
  });
});

describe("a unit holding no personal data", () => {
  it("deletes each outcome-only visit 24 months after it was stored, and erases nothing", async () => {
    await household(H1, "#01-01", null);
    await visit(1, H1, "no_response", MONTHS_30);
    await visit(2, H1, "declined", MONTHS_10);

    const run = await runRetention(db, clock);

    expect(run).toMatchObject({ households: 0, more: false });
    expect(await stored(H1)).toEqual([V(2)]);
    expect((await row(H1)).erased_at).toBeNull();
    const again = await runRetention(db, {
      now: new Date(NOW.getTime() + 7_200_000),
      toleranceMs: 0,
    });
    expect(again.households).toBe(0);
    expect(await stored(H1)).toEqual([V(2)]);
  });

  it("leaves the unit as a bare unit once its last visit is pruned, never listed again", async () => {
    await household(H1, "#01-01", null);
    await visit(1, H1, "no_response", MONTHS_30);
    await runRetention(db, clock);
    expect(await stored(H1)).toEqual([]);
    expect(await count("households")).toBe(1);
    expect(
      await runRetention(db, { now: new Date(NOW.getTime() + 7_200_000), toleranceMs: 0 }),
    ).toMatchObject({
      households: 0,
    });
  });

  it("counts prunes toward the run's limit and says there is more", async () => {
    await pool.query(
      `INSERT INTO households (block_id, unit_number, created_at)
       SELECT $1, '#' || g, $2 FROM generate_series(1, $3::int) g`,
      [BLOCK, new Date("2020-01-01T00:00:00Z"), MAX_ERASURES_PER_RUN + 1],
    );
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, description,
                           client_created_at, created_at, updated_at)
       SELECT gen_random_uuid(), id, $1, $2, 'no_response', '', $3, $3, $3 FROM households`,
      [SESSION, ALICE, MONTHS_30],
    );
    const first = await runRetention(db, clock);
    expect(first).toMatchObject({ households: 0, more: true });
    expect(await count("visits")).toBe(1);
    expect(
      await runRetention(db, { now: new Date(NOW.getTime() + 7_200_000), toleranceMs: 0 }),
    ).toMatchObject({
      more: false,
    });
    expect(await count("visits")).toBe(0);
  });

  /* The household's lock is held while the job lists it, and let go once an answer is stored. */
  const answeredWhileParked = async (householdId: string): Promise<void> => {
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(`SELECT id FROM households WHERE id = $1 FOR UPDATE`, [householdId]);
      const run = runRetention(db, clock);
      await untilBlocked();
      await holder.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level,
                             client_created_at, created_at, updated_at)
         VALUES ($5,$1,$2,$3,'low',$4,$4,$4)`,
        [householdId, SESSION, ALICE, NOW, V(99)],
      );
      await holder.query("COMMIT");
      await run;
    } finally {
      holder.release(true);
    }
  };

  it("is not pruned when an answer was stored between the list and the lock", async () => {
    await household(H1, "#01-01", null);
    await visit(1, H1, "no_response", MONTHS_30);
    await answeredWhileParked(H1);
    expect(await stored(H1)).toEqual([V(1), V(99)]);
  });

  it("is not erased when an answer was stored between the list and the lock", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "medium", MONTHS_30, "Keen");
    await answeredWhileParked(H1);
    expect(await stored(H1)).toEqual([V(1), V(99)]);
    expect((await row(H1)).erased_at).toBeNull();
  });
});

describe("what older phones stored on an outcome-only visit", () => {
  it("empties its notes without moving updated_at", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "medium", day(3), "Keen");
    await visit(2, H1, "no_response", day(2), "Nobody home");
    await visit(3, H1, "declined", day(1), "Shut the door");

    const before = (await pool.query(`SELECT id, updated_at FROM visits ORDER BY id`)).rows;
    await runRetention(db, clock);

    const after = (await pool.query(`SELECT id, description, updated_at FROM visits ORDER BY id`))
      .rows as { id: string; description: string; updated_at: Date }[];
    expect(after.map((visit) => visit.description)).toEqual(["Keen", "", ""]);
    expect(after.map((visit) => visit.updated_at)).toEqual(
      before.map((visit) => (visit as { updated_at: Date }).updated_at),
    );
  });

  it("empties a unit's identity where nobody ever answered, and keeps it where someone did", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "no_response", day(3));
    await household(H2, "#01-02");
    await visit(2, H2, "no_response", day(3));
    await visit(3, H2, "low", day(2), "Polite");
    const quiet = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await runRetention(db, clock);

    const cleared = await row(H1);
    expect([cleared.name, cleared.contact, cleared.religion]).toEqual([null, null, null]);
    expect(cleared.updated_at).toEqual(NOW);
    const kept = await row(H2);
    expect([kept.name, kept.contact, kept.religion]).toEqual(["Mr Tan", "91234567", "hindu"]);
    expect(quiet).toHaveBeenCalledWith(expect.stringContaining("names from 1 households"));
    quiet.mockRestore();
  });

  it("leaves a unit with an identity and no visit at all to the 24 months", async () => {
    await household(H1, "#01-01");
    await runRetention(db, { now: new Date("2020-06-01T00:00:00Z"), toleranceMs: 0 });
    expect((await row(H1)).name).toBe("Mr Tan");
  });

  it("changes nothing on a second run, and says nothing", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "no_response", day(3), "Nobody home");
    const quiet = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await runRetention(db, clock);
    expect(quiet).toHaveBeenCalledTimes(1);
    const first = (await pool.query(`SELECT * FROM households`)).rows;

    await runRetention(db, { now: new Date(NOW.getTime() + 7_200_000), toleranceMs: 0 });

    expect(quiet).toHaveBeenCalledTimes(1);
    expect((await pool.query(`SELECT * FROM households`)).rows).toEqual(first);
    quiet.mockRestore();
  });

  it("spares a unit that was answered between the list and its lock", async () => {
    await household(H1, "#01-01");
    await visit(1, H1, "no_response", day(3));
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(`SELECT id FROM households WHERE id = $1 FOR UPDATE`, [H1]);
      const run = runRetention(db, clock);
      await untilBlocked();
      await holder.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level,
                             client_created_at, created_at, updated_at)
         VALUES ($5,$1,$2,$3,'high',$4,$4,$4)`,
        [H1, SESSION, ALICE, NOW, V(98)],
      );
      await holder.query("COMMIT");
      await run;
    } finally {
      holder.release(true);
    }
    expect((await row(H1)).name).toBe("Mr Tan");
  });

  it("clears at most a run's worth of units and says there is more", async () => {
    await pool.query(
      `INSERT INTO households (block_id, unit_number, name, created_at)
       SELECT $1, '#' || g, 'Name ' || g, $2 FROM generate_series(1, $3::int) g`,
      [BLOCK, day(10), MAX_ERASURES_PER_RUN + 1],
    );
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, description,
                           client_created_at, created_at, updated_at)
       SELECT gen_random_uuid(), id, $1, $2, 'no_response', '', $3, $3, $3 FROM households`,
      [SESSION, ALICE, day(3)],
    );
    const quiet = vi.spyOn(console, "info").mockImplementation(() => undefined);
    expect(await runRetention(db, clock)).toMatchObject({ more: true });
    expect(await count("households", "name IS NOT NULL")).toBe(1);
    quiet.mockRestore();
  });
});
