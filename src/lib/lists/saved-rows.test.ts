import { describe, expect, it } from "vitest";
import { NO_SAVED_ROWS, readFailed, readWhole, savedRow, sayAt } from "@/lib/lists/saved-rows";

describe("saved rows", () => {
  it("does not say a row until a re-read has failed", () => {
    const rows = savedRow(NO_SAVED_ROWS, "list:a", "Marked done.");
    expect(sayAt(rows, "list:a")).toBeNull();
    expect(sayAt(readFailed(rows), "list:a")).toBe("Marked done.");
  });

  it("says nothing of a row never saved", () => {
    expect(sayAt(readFailed(savedRow(NO_SAVED_ROWS, "list:a", "Done.")), "list:b")).toBeNull();
  });

  it("says every row saved before the failure, and one saved after it only at the next", () => {
    let rows = readFailed(savedRow(savedRow(NO_SAVED_ROWS, "list:a", "A."), "list:b", "B."));
    expect(sayAt(rows, "list:a")).toBe("A.");
    expect(sayAt(rows, "list:b")).toBe("B.");
    rows = savedRow(rows, "list:c", "C.");
    expect(sayAt(rows, "list:c")).toBeNull();
    expect(sayAt(rows, "list:a")).toBe("A.");
  });

  it("keeps a said row said, with the new words, when it is saved again", () => {
    const first = readFailed(savedRow(NO_SAVED_ROWS, "list:a", "Marked done."));
    expect(sayAt(savedRow(first, "list:a", "Reopened."), "list:a")).toBe("Reopened.");
  });

  it("is immutable", () => {
    const before = savedRow(NO_SAVED_ROWS, "list:a", "A.");
    savedRow(before, "list:b", "B.");
    readFailed(before);
    expect(sayAt(readFailed(before), "list:b")).toBeNull();
    expect(sayAt(before, "list:a")).toBeNull();
    expect(NO_SAVED_ROWS.size).toBe(0);
  });

  it("returns the same rows when a failure has nothing new to say", () => {
    const said = readFailed(savedRow(NO_SAVED_ROWS, "list:a", "A."));
    expect(readFailed(said)).toBe(said);
    expect(readFailed(NO_SAVED_ROWS)).toBe(NO_SAVED_ROWS);
  });

  it("forgets everything when the list is read whole", () => {
    const said = readFailed(savedRow(NO_SAVED_ROWS, "list:a", "A."));
    expect(readWhole(said)).toBe(NO_SAVED_ROWS);
    expect(readWhole(NO_SAVED_ROWS)).toBe(NO_SAVED_ROWS);
  });
});
