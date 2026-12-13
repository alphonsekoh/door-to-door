import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase } from "@/db/client";
import { createTestPool, signedInAs, truncateAll } from "@/db/testing";

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));

const { GET, POST } = await import("./route");

const pool = createTestPool();
const ADMIN = "eeeeeeee-0000-4000-8000-000000000001";
const MEMBER = "eeeeeeee-0000-4000-8000-000000000002";

const asAdmin = () => auth.mockImplementation(() => signedInAs(pool, { id: ADMIN, role: "admin" }));
const asMember = () =>
  auth.mockImplementation(() => signedInAs(pool, { id: MEMBER, role: "member" }));

const list = (query = "") => new Request(`https://test.local/api/sessions${query}`);
const create = (body: unknown) =>
  new Request("https://test.local/api/sessions", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

beforeEach(async () => {
  await truncateAll(pool);
  await pool.query(
    `INSERT INTO users (id, email, name, role) VALUES ($1,'a@t.local','Admin','admin'), ($2,'m@t.local','Member','member')`,
    [ADMIN, MEMBER],
  );
  vi.clearAllMocks();
});

afterAll(async () => {
  await pool.end();
  await resetDatabase();
});

describe("authorization", () => {
  it("refuses a member listing sessions", async () => {
    /*
     * The acceptance criterion. This calls the handler directly, bypassing the
     * proxy entirely, which is what proves the handler enforces it itself.
     */
    asMember();
    const response = await GET(list());
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("forbidden");
  });

  it("refuses a member creating a session", async () => {
    asMember();
    expect((await POST(create({ title: "Sneaky" }))).status).toBe(403);
  });

  it("refuses an unauthenticated caller", async () => {
    auth.mockResolvedValue(null);
    expect((await GET(list())).status).toBe(401);
  });

  it("refuses a deactivated admin", async () => {
    await pool.query("update users set deactivated_at = now() where id = $1", [ADMIN]);
    asAdmin();
    expect((await GET(list())).status).toBe(403);
  });
});

describe("POST /api/sessions", () => {
  it("creates a draft", async () => {
    asAdmin();
    const response = await POST(create({ title: "March outing" }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { title: string; status: string };
    expect(body).toMatchObject({ title: "March outing", status: "draft" });
  });

  it("rejects a missing title with 400", async () => {
    asAdmin();
    const response = await POST(create({}));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { path: string }[] } };
    expect(body.error.details.map((d) => d.path)).toContain("/title");
  });

  it("is a door-to-door session when no kind is sent", async () => {
    // Older clients send no kind and keep working as before.
    asAdmin();
    const body = (await (await POST(create({ title: "March outing" }))).json()) as {
      kind: string;
    };
    expect(body.kind).toBe("regular");
  });

  it("rejects an unknown kind with 400", async () => {
    asAdmin();
    const response = await POST(create({ title: "Outing", kind: "revisit" }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { path: string }[] } };
    expect(body.error.details.map((d) => d.path)).toContain("/kind");
  });

  it("rejects an unknown block with 404", async () => {
    asAdmin();
    const response = await POST(
      create({ title: "Outing", blockIds: ["eeeeeeee-0000-4000-8001-00000000ffff"] }),
    );
    expect(response.status).toBe(404);
  });

  it("refuses an oversized block list on its length alone, without parsing an id", async () => {
    /*
     * The body is parsed before the role check, so a member reaches this too.
     * Unbounded, every bad id was its own issue, so one huge body could exhaust
     * the server's memory (GHSA-mrhx-c7xc-m3w5, #118).
     */
    asMember();
    const response = await POST(
      create({ title: "Outing", blockIds: Array.from({ length: 51 }, () => "x") }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { path: string }[] } };
    expect(body.error.details.map((d) => d.path)).toEqual(["/blockIds"]);
    const { rows } = await pool.query<{ n: string }>("SELECT count(*) AS n FROM outing_sessions");
    expect(rows[0]?.n).toBe("0");
  });

  it("takes a block list at exactly the limit through to the check that they exist", async () => {
    asAdmin();
    const blockIds = Array.from(
      { length: 50 },
      (_, i) => `eeeeeeee-0000-4000-8001-${String(i).padStart(12, "0")}`,
    );
    const response = await POST(create({ title: "Outing", blockIds }));
    expect(response.status).toBe(404);
  });
});

describe("GET /api/sessions", () => {
  it("returns a paginated envelope", async () => {
    asAdmin();
    await POST(create({ title: "One" }));
    const body = (await (await GET(list())).json()) as {
      data: unknown[];
      pagination: { total: number; hasMore: boolean };
    };
    expect(body.data).toHaveLength(1);
    expect(body.pagination).toMatchObject({ total: 1, hasMore: false });
  });

  it("reports hasMore when a page is cut short", async () => {
    asAdmin();
    await POST(create({ title: "One" }));
    await POST(create({ title: "Two" }));
    const body = (await (await GET(list("?limit=1"))).json()) as {
      pagination: { hasMore: boolean };
    };
    expect(body.pagination.hasMore).toBe(true);
  });

  it("rejects a limit beyond the documented maximum", async () => {
    // Genuinely out of range now that numeric params are coerced - before the
    // fix this passed because "500" was rejected as a string.
    asAdmin();
    const response = await GET(list("?limit=500"));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { path: string }[] } };
    expect(body.error.details.map((d) => d.path)).toContain("/limit");
  });

  it("accepts a limit within range", async () => {
    asAdmin();
    expect((await GET(list("?limit=10&offset=0"))).status).toBe(200);
  });

  it("filters by status", async () => {
    asAdmin();
    await POST(create({ title: "Draft one" }));
    const body = (await (await GET(list("?status=active"))).json()) as { data: unknown[] };
    expect(body.data).toHaveLength(0);
  });
});

describe("each session's size", () => {
  const BLOCK_A = "eeeeeeee-0000-4000-8001-000000000001";
  const BLOCK_B = "eeeeeeee-0000-4000-8001-000000000002";
  const HOUSE_A = "eeeeeeee-0000-4000-8003-000000000001";
  const HOUSE_B = "eeeeeeee-0000-4000-8003-000000000002";
  const BUSY = "eeeeeeee-0000-4000-8002-000000000001";
  const QUIET = "eeeeeeee-0000-4000-8002-000000000002";
  const DRAFT = "eeeeeeee-0000-4000-8002-000000000003";

  type Entry = { id: string; blockCount: number; visitCount: number };
  const sizes = async () => {
    const body = (await (await GET(list())).json()) as { data: Entry[] };
    return Object.fromEntries(
      body.data.map((entry) => [entry.id, [entry.blockCount, entry.visitCount]]),
    );
  };

  beforeEach(async () => {
    await pool.query(
      `INSERT INTO blocks (id, name, street) VALUES ($1,'123','Test Ave'), ($2,'125','Test Ave')`,
      [BLOCK_A, BLOCK_B],
    );
    await pool.query(
      `INSERT INTO households (id, block_id, unit_number) VALUES ($1,$3,'#01-01'), ($2,$4,'#01-01')`,
      [HOUSE_A, HOUSE_B, BLOCK_A, BLOCK_B],
    );
    await pool.query(
      `INSERT INTO outing_sessions (id, title, status, created_by, created_at) VALUES
        ($1,'Busy','ended',$4, now() - interval '3 days'),
        ($2,'Quiet','active',$4, now() - interval '2 days'),
        ($3,'Draft','draft',$4, now() - interval '1 day')`,
      [BUSY, QUIET, DRAFT, ADMIN],
    );
    await pool.query(
      `INSERT INTO session_blocks (session_id, block_id) VALUES ($1,$3), ($1,$4), ($2,$3)`,
      [BUSY, QUIET, BLOCK_A, BLOCK_B],
    );
    await pool.query(
      `INSERT INTO visits (id, household_id, session_id, member_id, interest_level) VALUES
        ('01960000-0000-7000-8283-000000000011',$1,$3,$4,'low'),
        ('01960000-0000-7000-8283-000000000012',$1,$3,$4,'high'),
        ('01960000-0000-7000-8283-000000000013',$2,$3,$5,'medium')`,
      [HOUSE_A, HOUSE_B, BUSY, ADMIN, MEMBER],
    );
    asAdmin();
  });

  it("counts each session's blocks and visits, and not the next session's", async () => {
    expect(await sizes()).toMatchObject({ [BUSY]: [2, 3], [QUIET]: [1, 0] });
  });

  it("counts zero for a draft with nothing attached", async () => {
    expect((await sizes())[DRAFT]).toEqual([0, 0]);
  });

  it("counts a follow-up session's blocks as its picked households' blocks", async () => {
    await pool.query(
      `INSERT INTO follow_ups (household_id, author_id, status, note) VALUES ($1,$2,'listed','Return')`,
      [HOUSE_B, ADMIN],
    );
    const created = await POST(
      create({ title: "Follow", kind: "follow_up", householdIds: [HOUSE_B] }),
    );
    const { id } = (await created.json()) as { id: string };
    expect((await sizes())[id]).toEqual([1, 0]);
  });

  it("keeps the counts when the list is filtered and paged", async () => {
    const body = (await (await GET(list("?status=ended&limit=1"))).json()) as { data: Entry[] };
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ id: BUSY, blockCount: 2, visitCount: 3 });
  });
});
