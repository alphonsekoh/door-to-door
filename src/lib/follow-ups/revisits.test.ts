import { describe, expect, it } from "vitest";
import type { RevisitEntry } from "@/generated/types.gen";
import {
  groupByBlock,
  heldOffListKey,
  listedUnitsIn,
  progress,
  revisitState,
  stateOnPhone,
  unitGate,
} from "@/lib/follow-ups/revisits";
import { buildQueuedVisit } from "@/lib/sync/enqueue";
import type { QueuedVisit } from "@/lib/sync/types";

const STAMP = "2026-10-20T18:00:00.000Z";

function entry(
  blockId: string,
  unitNumber: string,
  { done = [false], visited = false }: { done?: boolean[]; visited?: boolean } = {},
): RevisitEntry {
  const householdId = `${blockId}-${unitNumber}`;
  return {
    household: {
      id: householdId,
      blockId,
      unitNumber,
      name: null,
      contact: null,
      religion: null,
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    block: { id: blockId, name: blockId, street: "Ave 3", postalCode: null, createdAt: STAMP },
    notes: done.map((resolved, i) => ({
      id: `${householdId}-${String(i)}`,
      householdId,
      blockId,
      blockName: blockId,
      unitNumber,
      visitId: null,
      status: "listed",
      author: { id: "admin", name: "Admin", image: null },
      note: "Go back",
      dueDate: null,
      doneAt: resolved ? STAMP : null,
      doneBy: null,
      listedAt: STAMP,
      listedBy: null,
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
      waitingSuggestionBy: null,
      createdAt: STAMP,
    })),
    latestVisit: null,
    visitedInSession: visited,
  };
}

const list = [
  entry("123", "#01-01"),
  entry("123", "#02-02", { visited: true }),
  entry("125", "#01-01", { done: [true, true] }),
];

describe("groupByBlock", () => {
  it("keeps the server's order, one group per block", () => {
    expect(
      groupByBlock(list).map((group) => [
        group.block.id,
        group.entries.map((e) => e.household.unitNumber),
      ]),
    ).toEqual([
      ["123", ["#01-01", "#02-02"]],
      ["125", ["#01-01"]],
    ]);
    expect(groupByBlock([])).toEqual([]);
  });
});

describe("revisitState and progress", () => {
  it("is done once every note is resolved, else visited or still to visit", () => {
    expect(list.map(revisitState)).toEqual(["to_visit", "visited", "done"]);
    expect(revisitState(entry("123", "#03-03", { done: [true, false], visited: true }))).toBe(
      "visited",
    );
  });

  it("counts visited and done households against the whole list, as the rows say", () => {
    // One visited, one marked done without a knock: neither is still to visit.
    expect(progress(list)).toBe("2 of 3 visited or done");
    expect(progress([])).toBe("0 of 0 visited or done");
  });
});

describe("stateOnPhone", () => {
  /* A record this phone holds, as the offline shell's queue lists it. */
  const recorded = (blockId: string, unitNumber: string, sessionId = "s1"): QueuedVisit =>
    buildQueuedVisit(
      {
        blockId,
        unitNumber,
        interestLevel: "high",
        description: "",
        name: "",
        contact: "",
        religion: "",
        sessionId,
      },
      "u1",
      Date.parse(STAMP),
    );

  it("reads a household recorded on this phone in this session as visited", () => {
    const [toVisit] = list;
    if (toVisit === undefined) throw new Error("expected an entry");
    // Typed loosely at the door, as the form allows.
    expect(stateOnPhone(toVisit, [recorded("123", "01-01")], "s1")).toBe("visited");
    expect(progress(list, (e) => stateOnPhone(e, [recorded("123", "#01-01")], "s1"))).toBe(
      "3 of 3 visited or done",
    );
  });

  it("does not count an erased stub as a visit", () => {
    const [toVisit] = list;
    if (toVisit === undefined) throw new Error("expected an entry");
    const stub: QueuedVisit = {
      ...recorded("123", "#01-01"),
      state: "synced",
      lastError: { code: "household_erased" },
    };
    expect(stateOnPhone(toVisit, [stub], "s1")).toBe("to_visit");
  });

  it("goes by the list for any other record, or none", () => {
    const [toVisit, , done] = list;
    if (toVisit === undefined || done === undefined) throw new Error("expected entries");
    expect(stateOnPhone(toVisit, [], "s1")).toBe("to_visit");
    expect(
      stateOnPhone(
        toVisit,
        [recorded("125", "#01-01"), recorded("123", "#02-02"), recorded("123", "#01-01", "s0")],
        "s1",
      ),
    ).toBe("to_visit");
    // Done stays done, whatever the phone holds.
    expect(stateOnPhone(done, [recorded("125", "#01-01")], "s1")).toBe("done");
  });
});

describe("listedUnitsIn", () => {
  it("lists one block's units with their state", () => {
    expect(listedUnitsIn(list, "123")).toEqual([
      { householdId: "123-#01-01", unitNumber: "#01-01", state: "to_visit" },
      { householdId: "123-#02-02", unitNumber: "#02-02", state: "visited" },
    ]);
    expect(listedUnitsIn(list, "999")).toEqual([]);
  });
});

describe("unitGate", () => {
  it.each<[string, string, string, RevisitEntry[] | null | undefined, string]>([
    ["a listed unit", "#01-01", "123", list, "ok"],
    ["a listed unit typed loosely", " 01-01 ", "123", list, "ok"],
    ["the same unit in another block", "#02-02", "125", list, "off_list"],
    ["an unlisted unit", "#09-09", "123", list, "off_list"],
    ["a block with nothing on the list", "#01-01", "999", list, "off_list"],
    ["a list that could not be read", "#09-09", "123", null, "ok"],
    ["a list still being read", "#09-09", "123", undefined, "ok"],
    ["nothing typed yet", "  ", "123", list, "ok"],
  ])("%s", (_case, unit, blockId, revisits, expected) => {
    expect(unitGate(unit, blockId, revisits)).toBe(expected);
  });
});

describe("heldOffListKey", () => {
  const record = (id: string, state: QueuedVisit["state"], code: string | null): QueuedVisit => ({
    ...buildQueuedVisit(
      {
        blockId: "123",
        unitNumber: "#01-01",
        interestLevel: "high",
        description: "",
        name: "",
        contact: "",
        religion: "",
        sessionId: "s1",
      },
      "u1",
      Date.parse(STAMP),
      () => id,
    ),
    state,
    lastError: code === null ? null : { code },
  });

  it("names only the records the server held as off the list", () => {
    expect(
      heldOffListKey([
        record("a", "held", "not_on_follow_up_list"),
        record("b", "held", "session_not_active"),
        record("c", "queued", null),
        record("d", "synced", null),
        record("e", "held", "not_on_follow_up_list"),
      ]),
    ).toBe("a e");
    expect(heldOffListKey([])).toBe("");
  });
});
