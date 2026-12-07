import { describe, expect, it } from "vitest";
import { type LeftRow, leftPlace } from "@/lib/lists/left-row";

const left = (at: number, list = "mine"): LeftRow => ({
  list,
  id: "gone",
  at,
  drawn: [],
  group: null,
  words: "Marked done.",
  n: 1,
});
/* The row `X` left a list that drew `drawn` (X among them). */
const leftFrom = (drawn: string, at = drawn.split(" ").indexOf("X")): LeftRow => ({
  ...left(at),
  id: "X",
  drawn: drawn.split(" "),
});
const place = (drawn: string, now: string, at?: number) =>
  leftPlace(leftFrom(drawn, at), "mine", now === "" ? [] : now.split(" "));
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

  describe("by the row's neighbours (D-328-1)", () => {
    it("goes between its neighbours when a row above it left too", () => {
      expect(place("1 2 3 X 5 6", "1 2 5 6")).toBe(2);
    });

    it("goes between them when a row below it left", () => {
      expect(place("a X b c", "a c")).toBe(1);
    });

    it("goes between them when rows left on both sides", () => {
      expect(place("a b X c d", "a d")).toBe(1);
    });

    it("goes last when it was last and the row above it left", () => {
      expect(place("a b X", "a")).toBe(1);
      expect(place("a b X", "b")).toBe(1);
    });

    it("goes first when it was first", () => {
      expect(place("X a b", "a b")).toBe(0);
      expect(place("X a b", "b")).toBe(0);
    });

    it("goes before the next row when new rows came in between its neighbours", () => {
      expect(place("a X b", "a n m b")).toBe(3);
    });

    it("goes right after its predecessor when no follower is drawn, not at the end", () => {
      expect(place("a b X c", "a b n m")).toBe(2);
    });

    it("goes after a shorter first page's last predecessor", () => {
      expect(place("r0 r1 r2 r3 r4 X r6 r7 r8 r9", "r0 r1 r3 r4 r6")).toBe(4);
    });

    it("goes after its last neighbour when everything after it left", () => {
      expect(place("a X b", "a")).toBe(1);
    });

    it("goes before its follower when that follower alone is left", () => {
      expect(place("a X b", "b")).toBe(0);
    });
  });

  describe("when the order changed", () => {
    it("keeps to the predecessors when a follower moved up", () => {
      expect(place("a b X c d", "c a b d")).toBe(3);
    });

    it("keeps to the followers when a predecessor moved down", () => {
      expect(place("a b X c d", "a c d b")).toBe(1);
    });

    it("goes before the follower on a tie", () => {
      expect(place("a X b", "b a")).toBe(0);
    });
  });

  describe("with no neighbour to go by", () => {
    it("goes by its old index when none survives", () => {
      expect(place("a b X c d", "p q r", 2)).toBe(2);
    });

    it("goes after the last row when its old index is past the end", () => {
      expect(place("a b X c d", "p", 2)).toBe(1);
    });

    it("goes above an empty list", () => {
      expect(place("a b X c d", "")).toBe(0);
    });

    it("goes by index when the row was not among those drawn", () => {
      expect(leftPlace({ ...left(1), drawn: ["a", "b"] }, "mine", ["a", "b", "c"])).toBe(1);
    });

    it("goes by index when nothing was recorded", () => {
      expect(leftPlace(left(2), "mine", ids)).toBe(2);
    });
  });

  describe("among the groups when its group left (D-328-6)", () => {
    const inGroup = (): LeftRow => ({
      ...left(1, "door:d2"),
      id: "n2",
      drawn: ["n1", "n2"],
      group: { list: "doors", id: "d2", at: 1, drawn: ["d1", "d2", "d3"] },
    });

    it("goes among the groups, where its group was", () => {
      expect(leftPlace(inGroup(), "doors", ["d1", "d3"])).toBe(1);
    });

    it("waits for the groups' list while the group is still drawn", () => {
      expect(leftPlace(inGroup(), "doors", ["d1", "d2", "d3"])).toBeNull();
    });

    it("leaves a list that is neither the row's nor its group's out", () => {
      expect(leftPlace(inGroup(), "other", ["d1"])).toBeNull();
    });

    it("is placed by its own list while that list draws it", () => {
      expect(leftPlace(inGroup(), "door:d2", ["n1", "n2"])).toBeNull();
      expect(leftPlace(inGroup(), "door:d2", ["n1"])).toBe(1);
    });
  });
});
