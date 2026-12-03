import { describe, expect, it } from "vitest";
import type { InterestBreakdown } from "@/generated/types.gen";
import { zInterestLevel } from "@/generated/zod.gen";
import { INTEREST_OUTCOMES, isOutcomeOnly, keepOutcomeOnly } from "@/lib/visits/outcome-only";

describe("isOutcomeOnly", () => {
  it.each([
    ["no_response", true],
    ["declined", true],
    ["low", false],
    ["medium", false],
    ["high", false],
  ] as const)("%s is %s", (level, expected) => {
    expect(isOutcomeOnly(level)).toBe(expected);
  });
});

describe("keepOutcomeOnly", () => {
  const typed = { description: "notes", name: "Ann", contact: "9", religion: "hindu" as const };

  it.each(["no_response", "declined"] as const)("empties what %s must not keep", (level) => {
    expect(keepOutcomeOnly({ interestLevel: level, unitNumber: "#01-01", ...typed })).toEqual({
      interestLevel: level,
      unitNumber: "#01-01",
      description: "",
      name: null,
      contact: null,
      religion: null,
    });
  });

  it.each(["low", "medium", "high"] as const)("leaves a %s record as it is", (level) => {
    const record = { interestLevel: level, ...typed };
    expect(keepOutcomeOnly(record)).toBe(record);
  });
});

describe("INTEREST_OUTCOMES", () => {
  it("lists the best outcome first and every level once", () => {
    expect(INTEREST_OUTCOMES.map((outcome) => outcome.value)).toEqual([
      "high",
      "medium",
      "low",
      "declined",
      "no_response",
    ]);
  });

  it("matches the contract's levels and breakdown keys", () => {
    expect(INTEREST_OUTCOMES.map((outcome) => outcome.value).sort()).toEqual(
      [...zInterestLevel.options].sort(),
    );
    const breakdown: InterestBreakdown = { low: 0, medium: 0, high: 0, noResponse: 0, declined: 0 };
    expect(INTEREST_OUTCOMES.map((outcome) => outcome.key).sort()).toEqual(
      Object.keys(breakdown).sort(),
    );
  });
});
