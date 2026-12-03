import { describe, expect, it } from "vitest";
import { type LeftRow, leftPlace } from "@/lib/lists/left-row";

const left = (at: number, list = "mine"): LeftRow => ({
  list,
  id: "gone",
  at,
  words: "Marked done.",
  n: 1,
});
const ids = ["a", "b", "c"];

describe("leftPlace", () => {
  it("has nowhere to put a sentence when no row left", () => {
    expect(leftPlace(null, "mine", ids)).toBeNull();
  });

  it("leaves another list's sentence out", () => {
    expect(leftPlace(left(1, "review"), "mine", ids)).toBeNull();
  });

  it("waits while the row is still drawn", () => {
    expect(leftPlace(left(1), "mine", ["a", "gone", "b"])).toBeNull();
  });

  it("goes where the row was: the first, a middle and the last", () => {
    expect(leftPlace(left(0), "mine", ids)).toBe(0);
    expect(leftPlace(left(1), "mine", ids)).toBe(1);
    expect(leftPlace(left(3), "mine", ids)).toBe(3);
  });

  it("goes after the last row when the list is now shorter than it was", () => {
    expect(leftPlace(left(9), "mine", ids)).toBe(3);
  });

  it("goes in an empty list", () => {
    expect(leftPlace(left(2), "mine", [])).toBe(0);
  });
});
