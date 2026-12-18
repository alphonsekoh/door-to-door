import { describe, expect, it } from "vitest";
import { wholeListEmpty } from "./whole-list-empty";

describe("wholeListEmpty", () => {
  it.each([
    { readFiltered: false, filteredNow: false, says: true },
    { readFiltered: false, filteredNow: true, says: false },
    { readFiltered: true, filteredNow: false, says: false },
    { readFiltered: true, filteredNow: true, says: false },
  ])(
    "read filtered $readFiltered, filtered now $filteredNow: whole-list line $says",
    ({ readFiltered, filteredNow, says }) => {
      expect(wholeListEmpty(readFiltered, filteredNow)).toBe(says);
    },
  );
});
