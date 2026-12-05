import { describe, expect, it } from "vitest";
import type { HistoryEntry, Visit } from "@/generated/types.gen";
import { afterAmend, amendTakes, withAmend } from "@/lib/history/amended";

function entry(id: string, household: string, over: Partial<HistoryEntry["household"]> = {}) {
  return {
    visit: { id, householdId: household, interestLevel: "high", description: "" },
    household: { id: household, name: null, contact: null, religion: null, ...over },
    block: { id: "b1" },
    session: { id: "s1" },
  } as unknown as HistoryEntry;
}

const answer = (id: string, interestLevel: Visit["interestLevel"] = "medium", householdId = "h2") =>
  ({ id, householdId, interestLevel, description: "new notes" }) as Visit;

const all = () => true;

describe("withAmend", () => {
  it("replaces the amended visit by id and no other", () => {
    const entries = [entry("v1", "h1"), entry("v2", "h2")];
    const result = withAmend(entries, { visit: answer("v2"), identity: {} });
    expect(result[0]).toBe(entries[0]);
    expect(result[1]?.visit).toEqual(answer("v2"));
  });

  it("puts the identity on every record of the household and on no other", () => {
    const entries = [entry("v1", "h1"), entry("v2", "h2"), entry("v3", "h1", { name: "Old" })];
    const result = withAmend(entries, {
      visit: answer("v1", "medium", "h1"),
      identity: { name: "Ann", religion: "hindu" },
    });
    expect(result[0]?.household).toMatchObject({ name: "Ann", religion: "hindu", contact: null });
    expect(result[2]?.household).toMatchObject({ name: "Ann", religion: "hindu" });
    expect(result[1]).toBe(entries[1]);
  });

  it("leaves a household's fields alone where none was sent", () => {
    const entries = [entry("v1", "h1", { name: "Kept", contact: "123" })];
    const result = withAmend(entries, {
      visit: answer("v1", "medium", "h1"),
      identity: { contact: "999" },
    });
    expect(result[0]?.household).toMatchObject({ name: "Kept", contact: "999" });
  });

  it("changes nothing in the household for an empty identity", () => {
    const entries = [entry("v1", "h1", { name: "Kept" })];
    const result = withAmend(entries, { visit: answer("v1", "medium", "h1"), identity: {} });
    expect(result[0]?.household).toEqual(entries[0]?.household);
  });

  it("puts the identity on its household's loaded records when the visit itself is not loaded", () => {
    const entries = [entry("v1", "h1"), entry("v2", "h2")];
    const result = withAmend(entries, {
      visit: answer("v9", "medium", "h1"),
      identity: { name: "Ann" },
    });
    expect(result[0]?.household.name).toBe("Ann");
    expect(result[0]?.visit.id).toBe("v1");
    expect(result[1]).toBe(entries[1]);
  });
});

describe("amendTakes", () => {
  it("takes everything with no filter", () => {
    expect(amendTakes(entry("v1", "h1"), {})).toBe(true);
    expect(amendTakes(entry("v1", "h1"), { interestLevel: "", religion: "" })).toBe(true);
  });

  it("checks the interest level", () => {
    expect(amendTakes(entry("v1", "h1"), { interestLevel: "high" })).toBe(true);
    expect(amendTakes(entry("v1", "h1"), { interestLevel: "low" })).toBe(false);
  });

  it("checks the household's religion", () => {
    expect(amendTakes(entry("v1", "h1", { religion: "hindu" }), { religion: "hindu" })).toBe(true);
    expect(amendTakes(entry("v1", "h1", { religion: null }), { religion: "hindu" })).toBe(false);
  });
});

describe("afterAmend", () => {
  const page = () => ({
    entries: [entry("v1", "h1"), entry("v2", "h2"), entry("v3", "h3")],
    total: 250,
  });

  it("keeps the order and the total when the record is still taken and shown", () => {
    const result = afterAmend(
      page(),
      { visit: answer("v2", "high"), identity: {} },
      { taken: all, shown: all },
    );
    expect(result.entries.map((e) => e.visit.id)).toEqual(["v1", "v2", "v3"]);
    expect(result.entries[1]?.visit.interestLevel).toBe("high");
    expect(result.total).toBe(250);
    expect(result.gone).toBe(false);
  });

  it("removes a record the filters no longer take and lowers the total", () => {
    const result = afterAmend(
      page(),
      { visit: answer("v2", "medium"), identity: {} },
      { taken: (e) => amendTakes(e, { interestLevel: "high" }), shown: all },
    );
    expect(result.entries.map((e) => e.visit.id)).toEqual(["v1", "v3"]);
    expect(result.total).toBe(249);
    expect(result.gone).toBe(true);
  });

  it("removes every loaded record of a household whose religion left the filter", () => {
    const entries = [
      entry("v1", "h1", { religion: "hindu" }),
      entry("v2", "h2", { religion: "hindu" }),
      entry("v3", "h1", { religion: "hindu" }),
    ];
    const result = afterAmend(
      { entries, total: 10 },
      { visit: answer("v1", "high", "h1"), identity: { religion: "christian" } },
      { taken: (e) => amendTakes(e, { religion: "hindu" }), shown: all },
    );
    expect(result.entries.map((e) => e.visit.id)).toEqual(["v2"]);
    expect(result.total).toBe(8);
    expect(result.gone).toBe(true);
  });

  it("is gone, but keeps the record and the total, when only the search hides it", () => {
    const result = afterAmend(
      page(),
      { visit: answer("v2", "high"), identity: { name: "Zed" } },
      { taken: all, shown: (e) => e.household.name !== "Zed" },
    );
    expect(result.entries).toHaveLength(3);
    expect(result.total).toBe(250);
    expect(result.gone).toBe(true);
  });

  it("is not gone when the amended record was never loaded", () => {
    const result = afterAmend(
      page(),
      { visit: answer("v9", "low", "h1"), identity: { name: "Ann" } },
      { taken: all, shown: all },
    );
    expect(result.gone).toBe(false);
    expect(result.entries[0]?.household.name).toBe("Ann");
    expect(result.total).toBe(250);
  });
});
