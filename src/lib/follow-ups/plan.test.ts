import { describe, expect, it } from "vitest";
import type { FollowUp, FollowUpHousehold, InterestLevel } from "@/generated/types.gen";
import {
  DEFAULT_PLAN_SORT,
  FIRST_DIRECTION,
  NO_FILTERS,
  type PlanRow,
  type PlanSortKey,
  blocksOf,
  filterPlanRows,
  filtersSet,
  groupByBlock,
  moreNotes,
  sortPlanRows,
  tickShown,
  toPlanRows,
} from "@/lib/follow-ups/plan";

const NOW = new Date("2026-10-15T12:00:00");

function note(id: string, dueDate: string | null, householdId = "h"): FollowUp {
  return {
    id,
    householdId,
    blockId: "b",
    blockName: "1",
    unitNumber: "#1",
    visitId: null,
    status: "listed",
    author: { id: "a", name: "Admin", image: null },
    note: `Note ${id}`,
    dueDate,
    doneAt: null,
    doneBy: null,
    listedAt: null,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

type Spec = {
  id: string;
  block: string;
  street?: string;
  unit: string;
  interest?: InterestLevel | null;
  visited?: string | null;
  due?: string | null;
  notes?: number;
  name?: string | null;
};

function entry(spec: Spec): FollowUpHousehold {
  const notes = Array.from({ length: spec.notes ?? 1 }, (_, index) =>
    note(`${spec.id}-${String(index)}`, index === 0 ? (spec.due ?? null) : null, spec.id),
  );
  return {
    household: {
      id: spec.id,
      blockId: `b-${spec.block}-${spec.street ?? "Ave"}`,
      unitNumber: spec.unit,
      name: spec.name ?? null,
      contact: null,
      religion: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    block: {
      id: `b-${spec.block}-${spec.street ?? "Ave"}`,
      name: spec.block,
      street: spec.street ?? "Ave",
      postalCode: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    notes,
    latestVisit:
      spec.interest == null
        ? null
        : ({
            id: `v-${spec.id}`,
            interestLevel: spec.interest,
            createdAt: spec.visited ?? "2026-09-01T00:00:00.000Z",
          } as FollowUpHousehold["latestVisit"]),
  };
}

const rows = (specs: Spec[]) => toPlanRows(specs.map(entry), NOW);
const ids = (list: readonly PlanRow[]) => list.map((row) => row.householdId);

describe("toPlanRows", () => {
  it("carries what the planner shows of a household", () => {
    const [row] = rows([
      {
        id: "h1",
        block: "123",
        street: "Test Ave",
        unit: "#05-12",
        interest: "high",
        visited: "2026-09-02T00:00:00.000Z",
        due: "2026-10-01T00:00:00.000Z",
        notes: 3,
      },
    ]);
    expect(row).toMatchObject({
      householdId: "h1",
      blockName: "123",
      street: "Test Ave",
      unitNumber: "#05-12",
      interest: "high",
      lastVisitAt: "2026-09-02T00:00:00.000Z",
      due: "2026-10-01T00:00:00.000Z",
      overdue: true,
      notes: 3,
    });
    expect(row?.first.id).toBe("h1-0");
  });

  it("has no interest or last visit for a door never visited, and no overdue without a due day", () => {
    const [row] = rows([{ id: "h1", block: "1", unit: "#1" }]);
    expect(row).toMatchObject({ interest: null, lastVisitAt: null, due: null, overdue: false });
  });

  it("is not overdue until the due day has passed", () => {
    const [today, later] = rows([
      { id: "a", block: "1", unit: "#1", due: "2026-10-15T00:00:00" },
      { id: "b", block: "1", unit: "#2", due: "2026-10-20T00:00:00" },
    ]);
    expect(today?.overdue).toBe(false);
    expect(later?.overdue).toBe(false);
  });

  it("leaves out a household with no owed note, which the list never sends", () => {
    const empty = { ...entry({ id: "h1", block: "1", unit: "#1" }), notes: [] };
    expect(toPlanRows([empty], NOW)).toEqual([]);
  });
});

describe("moreNotes", () => {
  it("counts the notes beyond the first, and says nothing for one", () => {
    expect(moreNotes({ notes: 3 })).toBe("+2 more");
    expect(moreNotes({ notes: 1 })).toBeNull();
  });
});

describe("sortPlanRows", () => {
  const specs: Spec[] = [
    {
      id: "a",
      block: "125",
      unit: "#01-01",
      interest: "low",
      visited: "2026-09-10T00:00:00.000Z",
      due: "2026-10-20T00:00:00.000Z",
    },
    {
      id: "b",
      block: "9",
      unit: "#10-01",
      interest: "high",
      visited: "2026-08-01T00:00:00.000Z",
      due: "2026-10-05T00:00:00.000Z",
    },
    {
      id: "c",
      block: "9",
      unit: "#02-01",
      interest: "medium",
      visited: "2026-09-20T00:00:00.000Z",
    },
    { id: "d", block: "123", unit: "#01-01" },
    {
      id: "e",
      block: "123",
      unit: "#01-01",
      street: "Aaa Rd",
      interest: "no_response",
      visited: "2026-07-01T00:00:00.000Z",
    },
  ];
  const sorted = (key: PlanSortKey, direction: "ascending" | "descending") =>
    ids(sortPlanRows(rows(specs), { key, direction }));

  it("sorts by block by number, then street, then unit by number", () => {
    expect(sorted("block", "ascending")).toEqual(["c", "b", "e", "d", "a"]);
  });

  it("reverses the whole place order", () => {
    expect(sorted("block", "descending")).toEqual(["a", "d", "e", "b", "c"]);
  });

  it("puts the keenest first when interest runs descending, and no visits last", () => {
    expect(sorted("interest", "descending")).toEqual(["b", "c", "a", "e", "d"]);
  });

  it("puts the coolest first when interest runs ascending, and still no visits last", () => {
    expect(sorted("interest", "ascending")).toEqual(["e", "a", "c", "b", "d"]);
  });

  it("ranks a declined door above one nobody answered and below a low one", () => {
    const levels: Spec[] = (["no_response", "declined", "low", "medium"] as const).map(
      (interest) => ({ id: interest, block: "1", unit: "#01-01", interest }),
    );
    expect(ids(sortPlanRows(rows(levels), { key: "interest", direction: "descending" }))).toEqual([
      "medium",
      "low",
      "declined",
      "no_response",
    ]);
    expect(ids(filterPlanRows(rows(levels), { ...NO_FILTERS, interest: "medium" }))).toEqual([
      "medium",
    ]);
  });

  it("puts a level this build does not know after every other, whichever way it runs (#297)", () => {
    const levels: Spec[] = (["maybe", "no_response", "high"] as const).map((interest) => ({
      id: interest,
      block: "1",
      unit: "#01-01",
      interest: interest as InterestLevel,
    }));
    const by = (direction: "ascending" | "descending") =>
      ids(sortPlanRows(rows(levels), { key: "interest", direction }));
    expect(by("descending")).toEqual(["high", "no_response", "maybe"]);
    expect(by("ascending")).toEqual(["no_response", "high", "maybe"]);
    // It ranks below any wanted level, so a filter drops it rather than throwing.
    expect(ids(filterPlanRows(rows(levels), { ...NO_FILTERS, interest: "medium" }))).toEqual([
      "high",
    ]);
  });

  it("puts the longest unvisited first, then the latest, nulls last both ways", () => {
    expect(sorted("lastVisit", "ascending")).toEqual(["e", "b", "a", "c", "d"]);
    expect(sorted("lastVisit", "descending")).toEqual(["c", "a", "b", "e", "d"]);
  });

  it("puts the soonest due first, then the latest, undated last both ways", () => {
    expect(sorted("due", "ascending")).toEqual(["b", "a", "c", "e", "d"]);
    expect(sorted("due", "descending")).toEqual(["a", "b", "c", "e", "d"]);
  });

  it("breaks a tie by block then unit, whichever way it runs", () => {
    const tied = rows([
      { id: "x", block: "2", unit: "#01-01", interest: "high" },
      { id: "y", block: "1", unit: "#02-01", interest: "high" },
      { id: "z", block: "1", unit: "#01-01", interest: "high" },
    ]);
    expect(ids(sortPlanRows(tied, { key: "interest", direction: "descending" }))).toEqual([
      "z",
      "y",
      "x",
    ]);
    expect(ids(sortPlanRows(tied, { key: "interest", direction: "ascending" }))).toEqual([
      "z",
      "y",
      "x",
    ]);
  });

  it("does not change the rows it was given", () => {
    const list = rows(specs);
    const before = ids(list);
    sortPlanRows(list, { key: "interest", direction: "descending" });
    expect(ids(list)).toEqual(before);
  });

  it("starts each column the way the plan says", () => {
    expect(DEFAULT_PLAN_SORT).toEqual({ key: "block", direction: "ascending" });
    expect(FIRST_DIRECTION).toEqual({
      block: "ascending",
      interest: "descending",
      lastVisit: "ascending",
      due: "ascending",
    });
  });
});

describe("filterPlanRows", () => {
  const list = rows([
    {
      id: "a",
      block: "123",
      unit: "#05-12",
      interest: "high",
      due: "2026-10-01T00:00:00",
      name: "Mrs Tan",
    },
    { id: "b", block: "125", unit: "#06-01", interest: "medium" },
    { id: "c", block: "125", unit: "#07-01", interest: "low", due: "2026-12-01T00:00:00" },
    { id: "d", block: "125", unit: "#08-01" },
  ]);
  const filtered = (change: Partial<typeof NO_FILTERS>) =>
    ids(filterPlanRows(list, { ...NO_FILTERS, ...change }));

  it("keeps everything when nothing is set", () => {
    expect(filtered({})).toEqual(["a", "b", "c", "d"]);
  });

  it("searches a name, and a unit without its punctuation", () => {
    expect(filtered({ q: "tan" })).toEqual(["a"]);
    expect(filtered({ q: "0612" })).toEqual([]);
    expect(filtered({ q: "0601" })).toEqual(["b"]);
  });

  it("keeps one block", () => {
    expect(filtered({ blockId: "b-123-Ave" })).toEqual(["a"]);
  });

  it("keeps medium or higher, or high only, and drops a door never visited", () => {
    expect(filtered({ interest: "medium" })).toEqual(["a", "b"]);
    expect(filtered({ interest: "high" })).toEqual(["a"]);
  });

  it("keeps overdue only", () => {
    expect(filtered({ overdueOnly: true })).toEqual(["a"]);
  });

  it("holds every filter at once", () => {
    expect(filtered({ blockId: "b-125-Ave", interest: "medium", overdueOnly: true })).toEqual([]);
    expect(filtered({ blockId: "b-125-Ave", interest: "medium" })).toEqual(["b"]);
  });
});

describe("tickShown", () => {
  const list = rows([
    { id: "a", block: "1", unit: "#1" },
    { id: "b", block: "1", unit: "#2" },
    { id: "c", block: "1", unit: "#3" },
  ]);

  it("ticks only the rows shown, keeping the ticks already made out of sight", () => {
    expect([...tickShown(new Set(["c"]), list.slice(0, 2), true)].sort()).toEqual(["a", "b", "c"]);
  });

  it("unticks only the rows shown", () => {
    expect([...tickShown(new Set(["a", "b", "c"]), list.slice(0, 2), false)]).toEqual(["c"]);
  });

  it("does not change the set it was given", () => {
    const ticked = new Set(["a"]);
    tickShown(ticked, list, false);
    expect([...ticked]).toEqual(["a"]);
  });
});

describe("groupByBlock", () => {
  it("groups neighbours of one block and meets a block again when the order breaks it up", () => {
    const list = rows([
      { id: "a", block: "1", unit: "#1" },
      { id: "b", block: "1", unit: "#2" },
      { id: "c", block: "2", unit: "#1" },
      { id: "d", block: "1", unit: "#3" },
    ]);
    const groups = groupByBlock(list);
    expect(groups.map((group) => ids(group.rows))).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(groups[0]).toMatchObject({ blockName: "1", street: "Ave" });
  });

  it("is empty for no rows", () => {
    expect(groupByBlock([])).toEqual([]);
  });
});

describe("blocksOf", () => {
  it("names each block once, in block order, two sharing a name apart by street", () => {
    const list = rows([
      { id: "a", block: "10", unit: "#1" },
      { id: "b", block: "9", unit: "#1" },
      { id: "c", block: "10", unit: "#2", street: "Aaa Rd" },
      { id: "d", block: "10", unit: "#3" },
    ]);
    expect(blocksOf(list).map((block) => `${block.blockName} ${block.street}`)).toEqual([
      "9 Ave",
      "10 Aaa Rd",
      "10 Ave",
    ]);
  });
});

describe("filtersSet", () => {
  it("is false for no filters, and true for each one alone", () => {
    expect(filtersSet(NO_FILTERS)).toBe(false);
    expect(filtersSet({ ...NO_FILTERS, q: "tan" })).toBe(true);
    // Spaces alone narrow nothing: the search ignores them.
    expect(filtersSet({ ...NO_FILTERS, q: "   " })).toBe(false);
    expect(filtersSet({ ...NO_FILTERS, blockId: "b" })).toBe(true);
    expect(filtersSet({ ...NO_FILTERS, interest: "high" })).toBe(true);
    expect(filtersSet({ ...NO_FILTERS, overdueOnly: true })).toBe(true);
  });
});
