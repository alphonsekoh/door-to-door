import { describe, expect, it } from "vitest";
import { clearedNow } from "./cleared-line";

describe("clearedNow", () => {
  it("says nothing when nothing was said", () => {
    expect(clearedNow(null, false, "a")).toBeNull();
  });

  it("goes when a filter is set again", () => {
    expect(clearedNow({ view: "a" }, true, "a")).toBeNull();
    expect(clearedNow({ view: null }, true, "a")).toBeNull();
  });

  it("takes the view it moved to as the press lands", () => {
    expect(clearedNow({ view: null }, false, "a")).toEqual({ view: "a" });
  });

  it("returns the identical object for the same view", () => {
    const held = { view: "a" };
    expect(clearedNow(held, false, "a")).toBe(held);
  });

  it("goes for any other view, and does not return to the first", () => {
    const held = { view: "a" };
    const after = clearedNow(held, false, "b");
    expect(after).toBeNull();
    expect(clearedNow(after, false, "a")).toBeNull();
  });
});
