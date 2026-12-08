import { describe, expect, it } from "vitest";
import { firstRowShift, heldBox, reordered, staying, withLine } from "@/lib/lists/reorder";

describe("withLine", () => {
  it("is the ids when there is no sentence", () => {
    expect(withLine(["a", "b"], null)).toEqual(["a", "b"]);
  });

  it("puts the sentence before the id at its index", () => {
    expect(withLine(["a", "b", "c"], 0)).toHaveLength(4);
    expect(withLine(["a", "b", "c"], 0).slice(1)).toEqual(["a", "b", "c"]);
    const middle = withLine(["a", "b", "c"], 2);
    expect(middle.filter((key) => key !== "a" && key !== "b" && key !== "c")).toHaveLength(1);
    expect(middle.slice(0, 2)).toEqual(["a", "b"]);
    expect(middle[3]).toBe("c");
  });

  it("puts it last when its index is past the end", () => {
    const drawn = withLine(["a"], 5);
    expect(drawn[0]).toBe("a");
    expect(drawn).toHaveLength(2);
  });

  it("leaves the ids it was given alone", () => {
    const ids = ["a"];
    withLine(ids, 0);
    expect(ids).toEqual(["a"]);
  });
});

describe("reordered", () => {
  it("is false for the same order", () => {
    expect(reordered(["a", "b", "c"], ["a", "b", "c"])).toBe(false);
  });

  it("is false when rows are only added or dropped", () => {
    expect(reordered(["a", "b", "c"], ["x", "a", "b", "c"])).toBe(false);
    expect(reordered(["a", "b", "c"], ["a", "c"])).toBe(false);
    expect(reordered(["a", "b", "c"], ["a", "x", "c", "y"])).toBe(false);
  });

  it("is true when a row moves up past others", () => {
    expect(reordered(["a", "b", "c", "d"], ["d", "a", "b", "c"])).toBe(true);
  });

  it("is true when a row moves down", () => {
    expect(reordered(["a", "b", "c"], ["b", "c", "a"])).toBe(true);
  });

  it("is true when the sentence alone changes sides of a row", () => {
    expect(reordered(withLine(["a", "n", "b"], 2), withLine(["a", "n"], 1))).toBe(true);
  });

  it("is false for lists with nothing in common, or empty", () => {
    expect(reordered(["a", "b"], ["c", "d"])).toBe(false);
    expect(reordered([], [])).toBe(false);
  });
});

describe("staying", () => {
  const of = (before: string[], after: string[]) => [...staying(before, after)].sort();

  it("keeps every row when the order is the same", () => {
    expect(of(["a", "b", "c"], ["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("leaves out the one row moved down", () => {
    expect(of(["a", "b", "c", "d"], ["b", "c", "d", "a"])).toEqual(["b", "c", "d"]);
  });

  it("leaves out the one row moved up", () => {
    expect(of(["a", "b", "c", "d"], ["d", "a", "b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("keeps one of two that swapped, the later in the old order", () => {
    expect(of(["a", "b"], ["b", "a"])).toEqual(["b"]);
    expect(of(["a", "b", "c"], ["a", "c", "b"])).toEqual(["a", "c"]);
  });

  it("keeps one row when all are reversed", () => {
    expect(staying(["a", "b", "c", "d"], ["d", "c", "b", "a"]).size).toBe(1);
  });

  it("ignores rows added or dropped", () => {
    expect(of(["a", "x", "b", "c"], ["c", "a", "n", "b"])).toEqual(["a", "b"]);
  });

  it("is empty for nothing, and for lists with no key in common", () => {
    expect(staying([], []).size).toBe(0);
    expect(staying(["a", "b"], ["c", "d"]).size).toBe(0);
  });
});

describe("heldBox", () => {
  const rows = [
    { top: -150, bottom: -50 },
    { top: -50, bottom: 56 },
    { top: 56, bottom: 156 },
  ];
  const view = { clearance: 56, reach: 700 };

  it("holds the focused box when it is in view, before the first row", () => {
    const focused = { top: 200, bottom: 300 };
    expect(heldBox({ focused, rows, listTop: -150, ...view })).toBe("focused");
  });

  it("falls back to the rows when the focused box is above or below the view", () => {
    expect(heldBox({ focused: { top: -300, bottom: -200 }, rows, listTop: -150, ...view })).toBe(2);
    expect(heldBox({ focused: { top: 700, bottom: 800 }, rows, listTop: -150, ...view })).toBe(2);
  });

  it("holds nothing when the list starts in view and nothing is focused", () => {
    expect(heldBox({ focused: null, rows, listTop: 56, ...view })).toBeNull();
  });

  it("still holds the focused box when the list starts in view", () => {
    const focused = { top: 100, bottom: 120 };
    expect(heldBox({ focused, rows, listTop: 60, ...view })).toBe("focused");
  });

  it("holds nothing when no row is in view", () => {
    const above = [
      { top: -300, bottom: -200 },
      { top: -200, bottom: -100 },
    ];
    expect(heldBox({ focused: null, rows: above, listTop: -300, ...view })).toBeNull();
    expect(heldBox({ focused: null, rows: [], listTop: -300, ...view })).toBeNull();
  });

  it("takes the first partly visible row, never one ending exactly at the clearance", () => {
    // The second row ends at 56, the clearance: not in view, so the third is held.
    expect(heldBox({ focused: null, rows, listTop: -150, ...view })).toBe(2);
    const partly = [{ top: -44, bottom: 57 }];
    expect(heldBox({ focused: null, rows: partly, listTop: -44, ...view })).toBe(0);
  });

  it("prefers a row wholly in view over a sliver above it", () => {
    const sliver = [
      { top: 54, bottom: 154 },
      { top: 154, bottom: 254 },
    ];
    expect(heldBox({ focused: null, rows: sliver, listTop: -46, ...view })).toBe(1);
    const whole = [{ top: 56, bottom: 156 }, ...sliver.slice(1)];
    expect(heldBox({ focused: null, rows: whole, listTop: -46, ...view })).toBe(0);
  });

  it("holds a sliver when no row is wholly in view", () => {
    const only = [
      { top: -40, bottom: 60 },
      { top: 700, bottom: 800 },
    ];
    expect(heldBox({ focused: null, rows: only, listTop: -140, ...view })).toBe(0);
  });

  it("holds nothing for a row that begins at the reach", () => {
    const below = [{ top: 700, bottom: 800 }];
    expect(heldBox({ focused: null, rows: below, listTop: -10, ...view })).toBeNull();
  });
});

describe("firstRowShift", () => {
  const view = { clearance: 56, ceiling: 700 };

  it("goes up to the clearance for a row above it", () => {
    expect(firstRowShift({ top: -94, bottom: 6, ...view })).toBe(-150);
  });

  it("is nothing for a row in view", () => {
    expect(firstRowShift({ top: 200, bottom: 300, ...view })).toBe(0);
  });

  it("goes down to the ceiling for a row below it", () => {
    expect(firstRowShift({ top: 650, bottom: 750, ...view })).toBe(50);
  });

  it("is nothing for a row taller than the view whose top is at the clearance", () => {
    expect(firstRowShift({ top: 56, bottom: 900, ...view })).toBe(0);
  });

  it("stops at the clearance for a row below the ceiling and taller than the view", () => {
    expect(firstRowShift({ top: 100, bottom: 900, ...view })).toBe(44);
  });
});
