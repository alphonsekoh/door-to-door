import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";
import { createTestPool, truncateAll } from "@/db/testing";
import type { Clock } from "@/lib/clock";
import { getHouseholdHistory, listHouseholdsNeedingAttention } from "@/server/visits/queries";
import { createVisit, updateVisit } from "@/server/visits/service";
import { syncVisits, type SyncItem } from "@/server/visits/sync";

/*
 * A visit nobody answered, or the person declined, keeps the outcome only
 * (#289, D-289-2 to D-289-5): on every write path, applied and never refused.
 */

const pool = createTestPool();
const db = drizzle(pool, { schema }) as unknown as Database;

const ADMIN = "28928902-0000-4000-8000-000000000001";
const ALICE = "28928902-0000-4000-8000-000000000002";
const BLOCK = "28928902-0000-4000-8001-000000000001";
const SESSION = "28928902-0000-4000-8002-000000000001";

const V = (n: number) => `01960000-0000-7000-8289-${String(n).padStart(12, "0")}`;
const NOW = new Date("2026-03-14T12:00:00.000Z");
const clock: Clock = { now: NOW, toleranceMs: 300_000 };
const T1 = "2026-03-14T10:00:00.000Z";
const T2 = "2026-03-14T11:00:00.000Z";
const member = { id: ALICE, role: "member" as const };

const identity = { name: "Mr Lim", contact: "91234567", religion: "hindu" as const };
const record = (n: number, unit: string, interestLevel: schema.InterestLevel, extra = {}) =>
  createVisit(
    db,
    {
      id: V(n),
      blockId: BLOCK,
      unitNumber: unit,
      interestLevel,
      description: "Asked us to leave",
      memberId: ALICE,
      ...identity,
      ...extra,
    },
    clock,
  );
const item = (n: number, interestLevel: SyncItem["interestLevel"], over: Partial<SyncItem> = {}) =>
  ({
    id: V(n),
    blockId: BLOCK,
    unitNumber: "#05-123",
    interestLevel,
    description: "Asked us to leave",
    clientCreatedAt: T1,
    updatedAt: T1,
    ...over,
  }) satisfies SyncItem;

const unit = async (unitNumber: string) =>
  (
    await pool.query<{ name: string | null; contact: string | null; religion: string | null }>(
      `SELECT name, contact, religion FROM households WHERE unit_number = $1`,
      [unitNumber],
    )
  ).rows[0];
const description = async (n: number) =>
  (
    await pool.query<{ description: string }>(`SELECT description FROM visits WHERE id = $1`, [
      V(n),
    ])
  ).rows[0]?.description;

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES
      ($1,'a@t.local','Admin','admin'), ($2,'alice@t.local','Alice','member')`,
    [ADMIN, ALICE],
  );
  await pool.query(`INSERT INTO blocks (id, name, street) VALUES ($1,'123','Test Ave')`, [BLOCK]);
  await pool.query(
    `INSERT INTO outing_sessions (id, title, status, created_by, started_at)
     VALUES ($1,'Outing','active',$2,'2026-03-14T08:00:00Z')`,
    [SESSION, ADMIN],
  );
  await pool.query(`INSERT INTO session_blocks (session_id, block_id) VALUES ($1,$2)`, [
    SESSION,
    BLOCK,
  ]);
});

afterAll(async () => {
  await pool.end();
});

describe("recording a visit", () => {
  it.each(["no_response", "declined"] as const)(
    "stores %s with no notes, and the household learns nothing",
    async (level) => {
      const visit = await record(1, "#05-123", level);
      expect(visit).toMatchObject({ interestLevel: level, description: "" });
      expect(await unit("#05-123")).toEqual({ name: null, contact: null, religion: null });
    },
  );

  it.each(["no_response", "declined"] as const)(
    "leaves what a known unit holds as it was after a %s knock",
    async (level) => {
      await record(1, "#05-123", "low", { description: "Polite" });
      const before = (await pool.query(`SELECT updated_at FROM households`)).rows;
      await record(2, "#05-123", level, { name: "Someone Else", contact: "88888888" });
      expect(await unit("#05-123")).toEqual({
        name: "Mr Lim",
        contact: "91234567",
        religion: "hindu",
      });
      expect((await pool.query(`SELECT updated_at FROM households`)).rows).toEqual(before);
      expect(await description(2)).toBe("");
    },
  );

  it("keeps an answered visit's notes and identity as before", async () => {
    const visit = await record(1, "#05-123", "low");
    expect(visit.description).toBe("Asked us to leave");
    expect(await unit("#05-123")).toEqual({
      name: "Mr Lim",
      contact: "91234567",
      religion: "hindu",
    });
  });

  it("counts Declined as an answer in the unit's history, and drops it from the attention list", async () => {
    const declined = await record(1, "#05-123", "declined");
    const history = await getHouseholdHistory(db, declined.householdId, { limit: 10, offset: 0 });
    expect(history.answered).toBe(true);

    await record(2, "#05-124", "high", { description: "Keen" });
    await record(3, "#05-125", "high", { description: "Keen" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await record(4, "#05-125", "declined");
    const { rows } = await listHouseholdsNeedingAttention(db, {
      minimumInterest: "high",
      limit: 10,
      offset: 0,
    });
    expect(rows.map((row) => row.household.unitNumber)).toEqual(["#05-124"]);
  });
});

describe("amending a visit", () => {
  it("empties the notes when it becomes outcome only, and sends no identity to the household", async () => {
    await record(1, "#05-123", "low", { description: "Polite" });
    const amended = await updateVisit(
      db,
      V(1),
      { interestLevel: "no_response", description: "still typed", name: "Changed" },
      member,
    );
    expect(amended).toMatchObject({ interestLevel: "no_response", description: "" });
    expect((await unit("#05-123"))?.name).toBe("Mr Lim");
  });

  it("empties the notes of a visit that was already outcome only, whatever is sent", async () => {
    await record(1, "#05-123", "declined");
    await pool.query(`UPDATE visits SET description = 'older phone'`);
    const amended = await updateVisit(db, V(1), { description: "Typed again" }, member);
    expect(amended.description).toBe("");
  });

  it("ignores identity sent for a visit that stays outcome only", async () => {
    await record(1, "#05-123", "low");
    await record(2, "#05-123", "no_response");
    await updateVisit(db, V(2), { name: "Someone Else", contact: "1" }, member);
    expect(await unit("#05-123")).toEqual({
      name: "Mr Lim",
      contact: "91234567",
      religion: "hindu",
    });
  });

  it("keeps the notes and identity when the level it ends on is an answer", async () => {
    await record(1, "#05-123", "no_response");
    const amended = await updateVisit(
      db,
      V(1),
      { interestLevel: "medium", description: "On reflection, keen", name: "Mrs Lim" },
      member,
    );
    expect(amended).toMatchObject({ interestLevel: "medium", description: "On reflection, keen" });
    expect((await unit("#05-123"))?.name).toBe("Mrs Lim");
  });
});

describe("syncing a queued record", () => {
  it.each(["no_response", "declined"] as const)(
    "applies an older phone's %s record without its notes or identity, and its replay is unchanged",
    async (level) => {
      const sent = item(1, level, { ...identity });
      const [first] = await syncVisits(db, [sent], { id: ALICE }, clock);
      expect(first).toMatchObject({ status: "applied", visit: { description: "" } });
      expect(await unit("#05-123")).toEqual({ name: null, contact: null, religion: null });

      const [replay] = await syncVisits(db, [sent], { id: ALICE }, clock);
      expect(replay?.status).toBe("unchanged");
      expect(await description(1)).toBe("");
    },
  );

  it("folds a run at one unit as the stripped items say: an answer's name wins over a no answer's", async () => {
    const results = await syncVisits(
      db,
      [
        item(1, "low", { name: "A", contact: null, religion: null }),
        item(2, "no_response", { name: "B", clientCreatedAt: T2, updatedAt: T2 }),
      ],
      { id: ALICE },
      clock,
    );
    expect(results.map((result) => result.status)).toEqual(["applied", "applied"]);
    expect((await unit("#05-123"))?.name).toBe("A");
  });

  it("amends an answered visit to an outcome only without its notes or identity", async () => {
    await syncVisits(db, [item(1, "low", { name: "A" })], { id: ALICE }, clock);
    const [amend] = await syncVisits(
      db,
      [item(1, "no_response", { name: "B", description: "typed", updatedAt: T2 })],
      { id: ALICE },
      clock,
    );
    expect(amend).toMatchObject({
      status: "applied",
      visit: { interestLevel: "no_response", description: "" },
    });
    expect((await unit("#05-123"))?.name).toBe("A");
  });

  it("amends a declined visit with notes to empty", async () => {
    await syncVisits(db, [item(1, "declined")], { id: ALICE }, clock);
    await pool.query(`UPDATE visits SET description = 'older phone'`);
    const [amend] = await syncVisits(
      db,
      [item(1, "declined", { description: "typed", updatedAt: T2 })],
      { id: ALICE },
      clock,
    );
    expect(amend?.status).toBe("applied");
    expect(await description(1)).toBe("");
  });
});
