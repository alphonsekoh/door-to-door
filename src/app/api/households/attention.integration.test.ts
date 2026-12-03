import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase } from "@/db/client";
import { createTestPool, signedInAs, truncateAll } from "@/db/testing";

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));

const { GET } = await import("./attention/route");

const pool = createTestPool();
const ADMIN = "abababab-0000-4000-8000-000000000001";
const ALICE = "abababab-0000-4000-8000-000000000002";
const BLOCK_A = "abababab-0000-4000-8001-000000000001";
const BLOCK_B = "abababab-0000-4000-8001-000000000002";
const MARCH = "abababab-0000-4000-8002-000000000001";
const JUNE = "abababab-0000-4000-8002-000000000002";

/* Named for what each unit is meant to prove. */
const KEEN = "abababab-0000-4000-8003-000000000001";
const COOLED = "abababab-0000-4000-8003-000000000002";
const WARMED = "abababab-0000-4000-8003-000000000003";
const CHASED = "abababab-0000-4000-8003-000000000004";
const DONE = "abababab-0000-4000-8003-000000000005";
const MIDDLING = "abababab-0000-4000-8003-000000000006";
const OTHER_BLOCK = "abababab-0000-4000-8003-000000000007";

const asAdmin = () => auth.mockImplementation(() => signedInAs(pool, { id: ADMIN, role: "admin" }));
const asMember = () =>
  auth.mockImplementation(() => signedInAs(pool, { id: ALICE, role: "member" }));

const call = (q = "") => GET(new Request(`https://test.local/api/households/attention${q}`));

type Row = {
  household: { id: string; unitNumber: string };
  block: { name: string };
  latestVisit: { id: string; interestLevel: string };
  visitCount: number;
  lastVisitedAt: string;
};
const rows = async (response: Response) => ((await response.json()) as { data: Row[] }).data;
const units = async (response: Response) =>
  (await rows(response)).map((row) => row.household.unitNumber);

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES
      ($1,'admin@t.local','Admin','admin'), ($2,'alice@t.local','Alice','member')`,
    [ADMIN, ALICE],
  );
  await pool.query(
    `INSERT INTO blocks (id, name, street) VALUES ($1,'123','Test Ave'), ($2,'125','Test Ave')`,
    [BLOCK_A, BLOCK_B],
  );
  await pool.query(
    `INSERT INTO outing_sessions (id, title, status, created_by) VALUES
      ($1,'March outing','ended',$3), ($2,'June outing','ended',$3)`,
    [MARCH, JUNE, ADMIN],
  );
  await pool.query(
    `INSERT INTO households (id, block_id, unit_number) VALUES
      ($1,$8,'#01-01'), ($2,$8,'#02-02'), ($3,$8,'#03-03'),
      ($4,$8,'#04-04'), ($5,$8,'#05-05'), ($6,$8,'#06-06'), ($7,$9,'#07-07')`,
    [KEEN, COOLED, WARMED, CHASED, DONE, MIDDLING, OTHER_BLOCK, BLOCK_A, BLOCK_B],
  );

  await pool.query(
    `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at) VALUES
      -- high in March, never seen again: the case this list exists for
      ('01960000-0000-7000-8020-000000000001',$1,$8,$10,'high','2026-03-01T10:00:00Z'),
      -- high in March, declined in June: the last word is what counts
      ('01960000-0000-7000-8020-000000000002',$2,$8,$10,'high','2026-03-01T10:00:00Z'),
      ('01960000-0000-7000-8020-000000000003',$2,$9,$10,'low','2026-06-01T10:00:00Z'),
      -- silent in March, high in June: belongs on the list
      ('01960000-0000-7000-8020-000000000004',$3,$8,$10,'no_response','2026-03-01T10:00:00Z'),
      ('01960000-0000-7000-8020-000000000005',$3,$9,$10,'high','2026-06-01T10:00:00Z'),
      -- high, but someone already owes a follow-up
      ('01960000-0000-7000-8020-000000000006',$4,$8,$10,'high','2026-03-02T10:00:00Z'),
      -- high, and the follow-up was resolved: back on the list
      ('01960000-0000-7000-8020-000000000007',$5,$8,$10,'high','2026-03-03T10:00:00Z'),
      -- medium only
      ('01960000-0000-7000-8020-000000000008',$6,$8,$10,'medium','2026-03-04T10:00:00Z'),
      -- high on the other block
      ('01960000-0000-7000-8020-000000000009',$7,$8,$10,'high','2026-03-05T10:00:00Z')`,
    [KEEN, COOLED, WARMED, CHASED, DONE, MIDDLING, OTHER_BLOCK, MARCH, JUNE, ALICE],
  );

  await pool.query(
    `INSERT INTO follow_ups (id, household_id, author_id, note, done_at) VALUES
      ('abababab-0000-4000-8004-000000000001',$1,$3,'Bring the book back',null),
      ('abababab-0000-4000-8004-000000000002',$2,$3,'Already done',now())`,
    [CHASED, DONE, ALICE],
  );
  vi.clearAllMocks();
});

afterAll(async () => {
  await pool.end();
  await resetDatabase();
});

describe("GET /api/households/attention", () => {
  it("refuses a member", async () => {
    asMember();
    expect((await call()).status).toBe(403);
  });

  it("refuses an unauthenticated caller", async () => {
    auth.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("lists a door that said yes and was never gone back to", async () => {
    asAdmin();
    expect(await units(await call())).toContain("#01-01");
  });

  it("leaves out a household whose interest has since cooled", async () => {
    // High in March, low in June. The last thing it said is what matters.
    asAdmin();
    expect(await units(await call())).not.toContain("#02-02");
  });

  it("includes a household that only became interested later", async () => {
    asAdmin();
    expect(await units(await call())).toContain("#03-03");
  });

  it("leaves out a household somebody already owes a follow-up", async () => {
    // It is already someone's job; repeating it makes the list scrollable-past.
    asAdmin();
    expect(await units(await call())).not.toContain("#04-04");
  });

  it("brings back a household once its follow-up is resolved", async () => {
    asAdmin();
    expect(await units(await call())).toContain("#05-05");
  });

  it("counts only high interest by default", async () => {
    asAdmin();
    expect(await units(await call())).not.toContain("#06-06");
  });

  it("widens to medium when asked", async () => {
    asAdmin();
    expect(await units(await call("?minimumInterest=medium"))).toContain("#06-06");
  });

  it("still excludes low and no-response when widened", async () => {
    asAdmin();
    const listed = await units(await call("?minimumInterest=medium"));
    expect(listed).not.toContain("#02-02");
  });

  it("puts the longest-neglected door first", async () => {
    asAdmin();
    const listed = await units(await call());
    expect(listed[0]).toBe("#01-01");
    expect(listed.at(-1)).toBe("#03-03");
  });

  it("narrows to a block", async () => {
    asAdmin();
    const listed = await units(await call(`?blockId=${BLOCK_B}`));
    expect(listed).toEqual(["#07-07"]);
  });

  it("carries the block, the visit and how many times the door was knocked", async () => {
    asAdmin();
    const [first] = await rows(await call(`?blockId=${BLOCK_B}`));
    expect(first?.block.name).toBe("125");
    expect(first?.latestVisit.interestLevel).toBe("high");
    expect(first?.visitCount).toBe(1);
    expect(first?.lastVisitedAt).toBe("2026-03-05T10:00:00.000Z");
  });

  it("counts every visit to the door, not only the qualifying one", async () => {
    asAdmin();
    const listed = await rows(await call());
    expect(listed.find((row) => row.household.unitNumber === "#03-03")?.visitCount).toBe(2);
  });

  it("counts what the filter matched when paginating", async () => {
    asAdmin();
    const body = (await (await call("?limit=1")).json()) as {
      data: unknown[];
      pagination: { total: number; hasMore: boolean };
    };
    expect(body.data).toHaveLength(1);
    expect(body.pagination).toMatchObject({ total: 4, hasMore: true });
  });

  describe("narrowed to a block (#246)", () => {
    it("combines the block with the medium toggle", async () => {
      asAdmin();
      const listed = await units(await call(`?blockId=${BLOCK_A}&minimumInterest=medium`));
      expect(listed).toContain("#06-06");
      expect(listed).not.toContain("#07-07");
      // The list rule still holds inside the block.
      expect(listed).not.toContain("#02-02");
      expect(listed).not.toContain("#04-04");
    });

    it("counts only that block's doors when paging", async () => {
      asAdmin();
      const body = (await (await call(`?blockId=${BLOCK_A}&limit=1`)).json()) as {
        data: unknown[];
        pagination: { total: number; hasMore: boolean };
      };
      expect(body.data).toHaveLength(1);
      // #01-01, #03-03 and #05-05; the other block's #07-07 is not counted.
      expect(body.pagination).toMatchObject({ total: 3, hasMore: true });
    });

    it("gives an empty list for a block that does not exist, as a filter does", async () => {
      asAdmin();
      const response = await call("?blockId=abababab-0000-4000-8001-0000000000ff");
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: unknown[];
        pagination: { total: number; hasMore: boolean };
      };
      expect(body.data).toEqual([]);
      expect(body.pagination).toMatchObject({ total: 0, hasMore: false });
    });

    it("rejects a block id that is not one", async () => {
      asAdmin();
      expect((await call("?blockId=125")).status).toBe(400);
    });

    it("still refuses a member", async () => {
      asMember();
      expect((await call(`?blockId=${BLOCK_A}`)).status).toBe(403);
    });
  });

  it("keeps doors whose last visits tie in one order from page to page (#207)", async () => {
    const home = (n: number) => `abababab-0000-4000-8003-${String(n).padStart(12, "0")}`;
    const visit = (n: number) => `01960000-0000-7000-8021-${String(n).padStart(12, "0")}`;
    await pool.query(
      `INSERT INTO households (id, block_id, unit_number) VALUES
        ($1,$4,'#08-08'), ($2,$4,'#09-09'), ($3,$4,'#10-10')`,
      [home(8), home(9), home(10), BLOCK_B],
    );
    // Stored neither in visit id order nor its reverse, nor are their units,
    // so only the visit id gives #10-10 (visit 1), #08-08 (2), #09-09 (3).
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at)
       VALUES ($1,$4,$7,$8,'high',$9), ($2,$5,$7,$8,'high',$9), ($3,$6,$7,$8,'high',$9)`,
      [
        visit(2),
        visit(3),
        visit(1),
        home(8),
        home(9),
        home(10),
        MARCH,
        ALICE,
        "2026-02-01T10:00:00Z",
      ],
    );
    asAdmin();

    const read: string[] = [];
    for (const offset of ["0", "1", "2"]) {
      read.push(...(await units(await call(`?blockId=${BLOCK_B}&limit=1&offset=${offset}`))));
    }
    expect(read).toEqual(["#10-10", "#08-08", "#09-09"]);
  });

  describe("sort (#283)", () => {
    const WIDE = "&minimumInterest=medium";

    it("is the longest waiting first without one", async () => {
      asAdmin();
      const expected = ["#01-01", "#05-05", "#06-06", "#07-07", "#03-03"];
      expect(await units(await call(`?${WIDE.slice(1)}`))).toEqual(expected);
      expect(await units(await call(`?sort=waiting${WIDE}`))).toEqual(expected);
    });

    it("recent puts the newest last visit first", async () => {
      asAdmin();
      expect(await units(await call(`?sort=recent${WIDE}`))).toEqual([
        "#03-03",
        "#07-07",
        "#06-06",
        "#05-05",
        "#01-01",
      ]);
    });

    it("interest puts high before medium, each the longest waiting first", async () => {
      asAdmin();
      expect(await units(await call(`?sort=interest${WIDE}`))).toEqual([
        "#01-01",
        "#05-05",
        "#07-07",
        "#03-03",
        "#06-06",
      ]);
    });

    it("door orders by block, street and unit in natural order", async () => {
      const home = (n: number) => `abababab-0000-4000-8003-${String(n + 20).padStart(12, "0")}`;
      const visit = (n: number) => `01960000-0000-7000-8022-${String(n).padStart(12, "0")}`;
      const NINE = "abababab-0000-4000-8001-000000000009";
      const TEN = "abababab-0000-4000-8001-000000000010";
      const TEN_B = "abababab-0000-4000-8001-000000000011";
      await pool.query(
        `INSERT INTO blocks (id, name, street) VALUES ($1,'9','Zed Rd'), ($2,'10','Alpha St'), ($3,'10','Beta St')`,
        [NINE, TEN, TEN_B],
      );
      await pool.query(
        `INSERT INTO households (id, block_id, unit_number) VALUES
          ($1,$5,'#10-05'), ($2,$5,'#2-05'), ($3,$6,'#01-01'), ($4,$7,'#01-01')`,
        [home(1), home(2), home(3), home(4), NINE, TEN, TEN_B],
      );
      await pool.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at)
         VALUES ($1,$5,$9,$10,'high','2026-02-01T10:00:00Z'), ($2,$6,$9,$10,'high','2026-02-02T10:00:00Z'),
                ($3,$7,$9,$10,'high','2026-02-03T10:00:00Z'), ($4,$8,$9,$10,'high','2026-02-04T10:00:00Z')`,
        // Beta street's household has the lower visit id, so only the street puts Alpha first.
        [visit(1), visit(2), visit(4), visit(3), home(1), home(2), home(3), home(4), MARCH, ALICE],
      );
      asAdmin();

      const found = await rows(await call("?sort=door&limit=100"));
      expect(found.map((row) => row.household.id)).toEqual([
        home(2), // 9 #2-05
        home(1), // 9 #10-05
        home(3), // 10 Alpha St #01-01
        home(4), // 10 Beta St #01-01
        KEEN,
        WARMED,
        DONE,
        OTHER_BLOCK,
      ]);
    });

    it("reads a block's letters as text and its numbers as numbers", async () => {
      const home = (n: number) => `abababab-0000-4000-8003-${String(n + 40).padStart(12, "0")}`;
      const visit = (n: number) => `01960000-0000-7000-8023-${String(n).padStart(12, "0")}`;
      const ids = ["A10", "B2", "A9"].map(
        (_, i) => `abababab-0000-4000-8001-0000000001${String(i).padStart(2, "0")}`,
      );
      await pool.query(
        `INSERT INTO blocks (id, name, street) VALUES ($1,'A10','Lane'), ($2,'B2','Lane'), ($3,'A9','Lane')`,
        ids,
      );
      await pool.query(
        `INSERT INTO households (id, block_id, unit_number) VALUES ($1,$4,'#01-01'), ($2,$5,'#01-01'), ($3,$6,'#01-01')`,
        [home(1), home(2), home(3), ...ids],
      );
      await pool.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at)
         VALUES ($1,$4,$7,$8,'high',now()), ($2,$5,$7,$8,'high',now()), ($3,$6,$7,$8,'high',now())`,
        [visit(1), visit(2), visit(3), home(1), home(2), home(3), MARCH, ALICE],
      );
      asAdmin();

      const found = (await rows(await call("?sort=door&limit=100"))).map((row) => row.block.name);
      expect(found.filter((name) => /^[AB]/.test(name))).toEqual(["A9", "A10", "B2"]);
    });

    it("keeps each order whole across pages", async () => {
      asAdmin();
      for (const sort of ["waiting", "recent", "door", "interest"]) {
        const whole = await units(await call(`?sort=${sort}${WIDE}`));
        const paged: string[] = [];
        for (const offset of ["0", "2", "4"]) {
          paged.push(...(await units(await call(`?sort=${sort}${WIDE}&limit=2&offset=${offset}`))));
        }
        expect(paged).toEqual(whole);
      }
    });

    it("ends doors that tie on the visit id, under recent and under door", async () => {
      const home = (n: number) => `abababab-0000-4000-8003-${String(n + 60).padStart(12, "0")}`;
      const visit = (n: number) => `01960000-0000-7000-8024-${String(n).padStart(12, "0")}`;
      const LANE = "abababab-0000-4000-8001-000000000020";
      await pool.query(`INSERT INTO blocks (id, name, street) VALUES ($1,'777','Tie Lane')`, [
        LANE,
      ]);
      await pool.query(
        `INSERT INTO households (id, block_id, unit_number) VALUES
          ($1,$4,'#01-01'), ($2,$4,'#02-02'), ($3,$4,'#03-03'), ($5,$4,'#04-04')`,
        [home(1), home(2), home(3), LANE, home(4)],
      );
      // Three households whose last visits tie to the instant, stored out of
      // visit id order: only the id gives #01-01 (1), #02-02 (2), #03-03 (3).
      await pool.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at)
         VALUES ($1,$4,$7,$8,'high',$9), ($2,$5,$7,$8,'high',$9), ($3,$6,$7,$8,'high',$9)`,
        [
          visit(2),
          visit(3),
          visit(1),
          home(2),
          home(3),
          home(1),
          MARCH,
          ALICE,
          "2026-07-01T10:00:00Z",
        ],
      );
      asAdmin();
      const paged = async (sort: string, blockId: string, count: number) => {
        const read: string[] = [];
        for (const offset of Array.from({ length: count }, (_, at) => String(at))) {
          const page = await rows(
            await call(`?sort=${sort}&blockId=${blockId}&limit=1&offset=${offset}`),
          );
          read.push(...page.map((row) => row.latestVisit.id));
        }
        return read;
      };

      expect(await paged("recent", LANE, 3)).toEqual([visit(1), visit(2), visit(3)]);

      // A door can tie only with itself: two visits at one instant are both
      // its latest, so the id is all that separates the two rows.
      await pool.query(
        `INSERT INTO visits (id, household_id, session_id, member_id, interest_level, created_at)
         VALUES ($1,$3,$4,$5,'high',$6), ($2,$3,$4,$5,'high',$6)`,
        [visit(9), visit(8), home(4), MARCH, ALICE, "2026-07-02T10:00:00Z"],
      );
      expect((await paged("door", LANE, 5)).slice(-2)).toEqual([visit(8), visit(9)]);
    });

    it("rejects a sort outside the contract", async () => {
      asAdmin();
      expect((await call("?sort=sideways")).status).toBe(400);
    });

    it("still refuses a member whichever the sort", async () => {
      asMember();
      expect((await call("?sort=door")).status).toBe(403);
    });
  });

  it("rejects an interest level outside the contract", async () => {
    asAdmin();
    expect((await call("?minimumInterest=warm")).status).toBe(400);
  });

  it("treats a level that is not interest as high, rather than lying", async () => {
    // The enum has four values; only two of them mean interest.
    asAdmin();
    expect(await units(await call("?minimumInterest=no_response"))).not.toContain("#06-06");
  });
});
