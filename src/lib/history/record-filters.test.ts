import { describe, expect, it } from "vitest";
import type { HistoryEntry } from "@/generated/types.gen";
import {
  DEFAULT_RECORD_SORT,
  EMPTY_FILTERS,
  sortRecords,
  type RecordSort,
  hasAnyFilter,
  hasServerFilter,
  matchesSearch,
  parseFilters,
  serverSearch,
  toHistoryQuery,
  toSearchParams,
  type RecordFilters,
} from "@/lib/history/record-filters";

const filters = (overrides: Partial<RecordFilters> = {}): RecordFilters => ({
  ...EMPTY_FILTERS,
  ...overrides,
});

const AT = "2026-03-14T11:00:00.000Z";
const TEAM = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

function entry(unitNumber: string, name: string | null = null, contact: string | null = null) {
  return {
    visit: {
      id: "v1",
      householdId: "h1",
      sessionId: "s1",
      member: { id: "u1", name: "Alice", image: null },
      interestLevel: "low",
      description: "",
      clientCreatedAt: AT,
      createdAt: AT,
      updatedAt: AT,
    },
    household: {
      id: "h1",
      blockId: "b1",
      unitNumber,
      name,
      contact,
      religion: null,
      createdAt: AT,
      updatedAt: AT,
    },
    block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
    session: {
      id: "s1",
      title: "June outing",
      status: "active",
      startedAt: null,
      endedAt: null,
      createdBy: { id: "admin", name: "Admin", image: null },
      createdAt: AT,
    },
  } as HistoryEntry;
}

describe("parseFilters", () => {
  it("reads every filter from the URL, and never the search term", () => {
    // A name or a phone number in an old link is not taken up (#130).
    const parsed = parseFilters(
      new URLSearchParams("blockId=b1&memberId=u1&interestLevel=high&q=tan"),
    );
    expect(parsed).toEqual({
      blockId: "b1",
      memberId: "u1",
      teamId: "",
      interestLevel: "high",
      q: "",
      sort: DEFAULT_RECORD_SORT,
    });
  });

  it("keeps a team id only when it is shaped like one", () => {
    expect(parseFilters(new URLSearchParams(`teamId=${TEAM}`)).teamId).toBe(TEAM);
    // An edited URL must not turn the whole list into a 400.
    expect(parseFilters(new URLSearchParams("teamId=north-pair")).teamId).toBe("");
    expect(parseFilters(new URLSearchParams(`teamId=${TEAM}x`)).teamId).toBe("");
  });

  it("returns empty filters for a bare URL", () => {
    expect(parseFilters(new URLSearchParams())).toEqual(EMPTY_FILTERS);
  });

  it("drops an interest level the contract does not know", () => {
    // A URL is editable; sending it on would come back a 400, not an empty list.
    expect(parseFilters(new URLSearchParams("interestLevel=maybe")).interestLevel).toBe("");
  });

  it("accepts every level the contract does know", () => {
    for (const level of ["low", "medium", "high", "no_response", "declined"]) {
      expect(parseFilters(new URLSearchParams(`interestLevel=${level}`)).interestLevel).toBe(level);
    }
  });
});

describe("toSearchParams", () => {
  it("writes only the filters that are set", () => {
    expect(toSearchParams(filters({ blockId: "b1" }))).toBe("blockId=b1");
  });

  it("writes nothing when nothing is filtered", () => {
    expect(toSearchParams(EMPTY_FILTERS)).toBe("");
  });

  it("round-trips through parseFilters", () => {
    const original = filters({
      blockId: "b1",
      memberId: "u1",
      teamId: TEAM,
      interestLevel: "high",
    });
    expect(parseFilters(new URLSearchParams(toSearchParams(original)))).toEqual(original);
  });

  it("never writes the search term", () => {
    // A query string reaches the server, its logs and a sign-in's callbackUrl (#130).
    expect(toSearchParams(filters({ q: "Mr Tan 91234567" }))).toBe("");
    expect(toSearchParams(filters({ blockId: "b1", q: "tan" }))).toBe("blockId=b1");
  });
});

describe("toHistoryQuery", () => {
  it("always scopes to the outing", () => {
    expect(toHistoryQuery(EMPTY_FILTERS, "s1", 100)).toBe("sessionId=s1&limit=100");
  });

  it("passes the filters the API understands", () => {
    const query = toHistoryQuery(
      filters({ blockId: "b1", memberId: "u1", teamId: TEAM, interestLevel: "high" }),
      "s1",
      100,
    );
    expect(query).toBe(
      `sessionId=s1&limit=100&blockId=b1&memberId=u1&teamId=${TEAM}&interestLevel=high`,
    );
  });

  it("keeps the search term out of the request", () => {
    // /history has no text parameter; the page is already in memory.
    expect(toHistoryQuery(filters({ q: "tan" }), "s1", 100)).toBe("sessionId=s1&limit=100");
  });
});

describe("matchesSearch", () => {
  it("matches everything on an empty term", () => {
    expect(matchesSearch(entry("#05-123"), "  ")).toBe(true);
  });

  it("matches part of the unit number", () => {
    expect(matchesSearch(entry("#05-123"), "123")).toBe(true);
  });

  it("matches a unit typed without punctuation", () => {
    expect(matchesSearch(entry("#05-123"), "05123")).toBe(true);
  });

  it("matches the name and the contact, regardless of case", () => {
    expect(matchesSearch(entry("#05-123", "Mr Tan", "91234567"), "TAN")).toBe(true);
    expect(matchesSearch(entry("#05-123", "Mr Tan", "91234567"), "9123")).toBe(true);
  });

  it("does not match an unrelated term", () => {
    expect(matchesSearch(entry("#05-123"), "zzz")).toBe(false);
  });
});

describe("hasAnyFilter", () => {
  it("is false when nothing is set", () => {
    expect(hasAnyFilter(EMPTY_FILTERS)).toBe(false);
  });

  it("is true once anything is", () => {
    expect(hasAnyFilter(filters({ memberId: "u1" }))).toBe(true);
  });

  it("counts a search term, which is not in the URL, and not one of spaces", () => {
    expect(hasAnyFilter(filters({ q: "tan" }))).toBe(true);
    expect(hasAnyFilter(filters({ q: "   " }))).toBe(false);
  });
});

describe("serverSearch", () => {
  const FILTERS = {
    blockId: "b1",
    memberId: "u1",
    teamId: TEAM,
    interestLevel: "high",
  } as const;
  const KEYS = ["recorded", "door", "interest", "member"] as const;
  const DIRECTIONS = ["ascending", "descending"] as const;

  it.each(KEYS.flatMap((key) => DIRECTIONS.map((direction) => ({ key, direction }))))(
    "leaves the order out, sorted by $key $direction",
    (sort) => {
      expect(serverSearch(filters({ ...FILTERS, sort }))).toBe(
        `blockId=b1&memberId=u1&teamId=${TEAM}&interestLevel=high`,
      );
      expect(serverSearch(filters({ sort }))).toBe("");
    },
  );

  it("never writes the term", () => {
    expect(serverSearch(filters({ blockId: "b1", q: "tan" }))).toBe("blockId=b1");
  });

  it("is the same question whichever way the rows are ordered", () => {
    const door: RecordSort = { key: "door", direction: "ascending" };
    expect(serverSearch(filters({ interestLevel: "low", sort: door }))).toBe(
      serverSearch(filters({ interestLevel: "low" })),
    );
  });
});

describe("hasServerFilter", () => {
  it("counts what the server filters on, not the local search", () => {
    expect(hasServerFilter(EMPTY_FILTERS)).toBe(false);
    expect(hasServerFilter(filters({ q: "tan" }))).toBe(false);
    for (const key of ["blockId", "memberId", "teamId"] as const) {
      expect(hasServerFilter(filters({ [key]: "x" }))).toBe(true);
    }
    expect(hasServerFilter(filters({ interestLevel: "high" }))).toBe(true);
  });
});

describe("the sort", () => {
  const sorted = (key: RecordSort["key"], direction: RecordSort["direction"]): RecordSort => ({
    key,
    direction,
  });

  it("is the server's order, and nothing is written for it", () => {
    expect(parseFilters(new URLSearchParams()).sort).toEqual(DEFAULT_RECORD_SORT);
    expect(toSearchParams(EMPTY_FILTERS)).toBe("");
    expect(toSearchParams(filters({ blockId: "b1" }))).toBe("blockId=b1");
  });

  it("is written with the filters, with a direction only when it is not the key's first", () => {
    expect(toSearchParams(filters({ sort: sorted("door", "ascending") }))).toBe("sort=door");
    expect(toSearchParams(filters({ sort: sorted("door", "descending") }))).toBe(
      "sort=door&dir=desc",
    );
    expect(toSearchParams(filters({ sort: sorted("interest", "ascending") }))).toBe(
      "sort=interest&dir=asc",
    );
    expect(toSearchParams(filters({ blockId: "b1", sort: sorted("member", "ascending") }))).toBe(
      "blockId=b1&sort=member",
    );
    expect(toSearchParams(filters({ sort: sorted("recorded", "ascending") }))).toBe(
      "sort=recorded&dir=asc",
    );
  });

  it.each(["recorded", "door", "interest", "member"] as const)(
    "round-trips %s both ways",
    (key) => {
      for (const direction of ["ascending", "descending"] as const) {
        const original = filters({ sort: sorted(key, direction) });
        expect(parseFilters(new URLSearchParams(toSearchParams(original)))).toEqual(original);
      }
    },
  );

  it("reads an edited address's unknown key or direction as the default's", () => {
    expect(parseFilters(new URLSearchParams("sort=colour")).sort).toEqual(DEFAULT_RECORD_SORT);
    expect(parseFilters(new URLSearchParams("sort=door&dir=up")).sort).toEqual(
      sorted("door", "ascending"),
    );
    expect(parseFilters(new URLSearchParams("dir=asc")).sort).toEqual(
      sorted("recorded", "ascending"),
    );
  });

  it("is not a filter, so it is not asked of the server and not cleared with them", () => {
    expect(hasAnyFilter(filters({ sort: sorted("door", "ascending") }))).toBe(false);
    expect(toHistoryQuery(filters({ sort: sorted("door", "ascending") }), "s1", 100)).toBe(
      "sessionId=s1&limit=100",
    );
  });
});

describe("sortRecords", () => {
  function at(
    unit: string,
    options: {
      block?: string;
      street?: string;
      member?: string | null;
      level?: "low" | "medium" | "high" | "declined" | "no_response";
      when?: string;
    } = {},
  ): HistoryEntry {
    const base = entry(unit);
    return {
      ...base,
      block: { ...base.block, name: options.block ?? "123", street: options.street ?? "Test Ave" },
      visit: {
        ...base.visit,
        id: `${unit}-${options.when ?? AT}`,
        member: {
          id: "u",
          name: options.member === undefined ? "Alice" : options.member,
          image: null,
        },
        interestLevel: options.level ?? "low",
        createdAt: options.when ?? AT,
      },
    };
  }
  const units = (rows: HistoryEntry[]) => rows.map((row) => row.household.unitNumber);
  const by = (key: RecordSort["key"], direction: RecordSort["direction"]) => ({ key, direction });

  it("orders by when it was recorded either way, ties keeping the server's order", () => {
    const rows = [
      at("#01", { when: "2026-03-03T10:00:00Z" }),
      at("#02", { when: "2026-03-02T10:00:00Z" }),
      at("#03", { when: "2026-03-02T10:00:00Z" }),
    ];
    expect(units(sortRecords(rows, by("recorded", "descending")))).toEqual(["#01", "#02", "#03"]);
    expect(units(sortRecords(rows, by("recorded", "ascending")))).toEqual(["#02", "#03", "#01"]);
  });

  it("orders by door in natural order: block, street, then unit", () => {
    const rows = [
      at("#10-5", { block: "10" }),
      at("#2-5", { block: "9" }),
      at("#2-5", { block: "10", street: "Beta St" }),
      at("#2-5", { block: "10", street: "Alpha St" }),
      at("#2-10", { block: "9" }),
    ];
    expect(
      sortRecords(rows, by("door", "ascending")).map(
        (row) => `${row.block.name} ${row.block.street} ${row.household.unitNumber}`,
      ),
    ).toEqual([
      "9 Test Ave #2-5",
      "9 Test Ave #2-10",
      "10 Alpha St #2-5",
      "10 Beta St #2-5",
      "10 Test Ave #10-5",
    ]);
    expect(sortRecords(rows, by("door", "descending")).at(0)?.household.unitNumber).toBe("#10-5");
  });

  it("orders by interest, high above declined above no answer", () => {
    const rows = [
      at("#01", { level: "no_response" }),
      at("#02", { level: "high" }),
      at("#03", { level: "low" }),
      at("#04", { level: "medium" }),
      at("#05", { level: "declined" }),
    ];
    expect(units(sortRecords(rows, by("interest", "descending")))).toEqual([
      "#02",
      "#04",
      "#03",
      "#05",
      "#01",
    ]);
    expect(units(sortRecords(rows, by("interest", "ascending")))).toEqual([
      "#01",
      "#05",
      "#03",
      "#04",
      "#02",
    ]);
  });

  it("orders by who recorded it, by the name shown, an unnamed member under the fallback", () => {
    const rows = [
      at("#01", { member: "Ben" }),
      at("#02", { member: null }),
      at("#03", { member: "Alice" }),
    ];
    const order = units(sortRecords(rows, by("member", "ascending")));
    expect(order.indexOf("#03")).toBeLessThan(order.indexOf("#01"));
    expect(units(sortRecords(rows, by("member", "descending")))).toEqual([...order].reverse());
  });

  it("leaves the rows it was given as they were", () => {
    const rows = [
      at("#02", { when: "2026-03-02T10:00:00Z" }),
      at("#01", { when: "2026-03-01T10:00:00Z" }),
    ];
    sortRecords(rows, by("recorded", "ascending"));
    expect(units(rows)).toEqual(["#02", "#01"]);
  });
});
