import { describe, expect, it } from "vitest";
import { ariaSort, nextSort, type Sort } from "@/lib/tables/sort";

type Key = "door" | "date";
const door: Sort<Key> = { key: "door", direction: "ascending" };

describe("nextSort", () => {
  it("starts a new column the way it was told to, whichever way the last one ran", () => {
    expect(nextSort(door, "date", "descending")).toEqual({ key: "date", direction: "descending" });
    expect(nextSort({ key: "door", direction: "descending" }, "date", "ascending")).toEqual({
      key: "date",
      direction: "ascending",
    });
  });

  it("turns the column in order the other way, and back", () => {
    const reversed = nextSort(door, "door", "descending");
    expect(reversed).toEqual({ key: "door", direction: "descending" });
    expect(nextSort(reversed, "door", "descending")).toEqual(door);
  });
});

describe("ariaSort", () => {
  it("names the direction of the column in order and none for the others", () => {
    expect(ariaSort(door, "door")).toBe("ascending");
    expect(ariaSort({ key: "door", direction: "descending" }, "door")).toBe("descending");
    expect(ariaSort(door, "date")).toBe("none");
  });
});
