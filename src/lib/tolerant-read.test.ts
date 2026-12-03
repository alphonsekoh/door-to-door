import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  zErrorCode,
  zFollowUpStatus,
  zHousehold,
  zInterestLevel,
  zReligion,
  zVisit,
} from "@/generated/zod.gen";
import { fitsContract } from "@/lib/tolerant-read";
import { history, visit } from "../../test/thread-fixtures";

describe("fitsContract", () => {
  it("accepts what the schema accepts", () => {
    expect(fitsContract(zVisit, visit("0190a000-0000-7000-8000-000000000091"))).toBe(true);
  });

  it("accepts a newer interest level, and a newer religion", () => {
    expect(fitsContract(zInterestLevel, "maybe")).toBe(true);
    expect(fitsContract(zReligion, "jedi")).toBe(true);
    const h = history(1, [
      visit("0190a000-0000-7000-8000-000000000091", { interestLevel: "x" as never }),
    ]);
    expect(fitsContract(zVisit, h.visits[0])).toBe(true);
    expect(fitsContract(zHousehold, { ...h.household, religion: "jedi" })).toBe(true);
  });

  it("accepts a newer level inside a union, where one branch is otherwise right", () => {
    const union = z.union([
      z.object({ a: z.string(), level: zInterestLevel }),
      z.object({ b: z.number() }),
    ]);
    expect(fitsContract(union, { a: "x", level: "maybe" })).toBe(true);
    expect(fitsContract(union, { a: 1, level: "maybe" })).toBe(false);
  });

  it("accepts an error code it does not know", () => {
    expect(fitsContract(zErrorCode, "newer_code")).toBe(true);
  });

  it("refuses a value that does not look like an enum token", () => {
    expect(fitsContract(zInterestLevel, "")).toBe(false);
    expect(fitsContract(zInterestLevel, "Some long prose, not a value")).toBe(false);
    expect(fitsContract(zInterestLevel, "a".repeat(33))).toBe(false);
  });

  it("matches an enum's whole set, so another enum is not tolerated", () => {
    expect(fitsContract(z.enum(["low", "high"]), "maybe")).toBe(false);
  });

  it("refuses a number where a level goes", () => {
    expect(fitsContract(zInterestLevel, 5)).toBe(false);
  });

  it("refuses a newer value of any other enum", () => {
    expect(fitsContract(zFollowUpStatus, "paused")).toBe(false);
  });

  it("refuses a literal that does not match", () => {
    expect(fitsContract(z.object({ v: z.literal(4) }), { v: 5 })).toBe(false);
  });

  it("refuses a newer level that arrives with a missing required field", () => {
    const { description: _description, ...bare } = visit("0190a000-0000-7000-8000-000000000091", {
      interestLevel: "maybe" as never,
    });
    expect(fitsContract(zVisit, bare)).toBe(false);
  });
});
