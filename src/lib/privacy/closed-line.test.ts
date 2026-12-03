import { describe, expect, it } from "vitest";
import type { ErasureRequest } from "@/generated/types.gen";
import { formatDay } from "@/lib/history/dates";
import { closedLine } from "./closed-line";

const AT = "2026-03-14T11:00:00.000Z";
const person = { id: "a1", name: "Admin", image: null };
const base = {
  erasedAt: null,
  erasedBy: null,
  withdrawnAt: null,
  withdrawnBy: null,
  withdrawReason: null,
} as unknown as ErasureRequest;

describe("closedLine", () => {
  it("is nothing for an open request", () => {
    expect(closedLine(base)).toBeNull();
  });

  it("says who erased it, or that the retention job did", () => {
    expect(closedLine({ ...base, erasedAt: AT, erasedBy: person })).toBe(
      `Erased ${formatDay(AT)} by Admin`,
    );
    expect(closedLine({ ...base, erasedAt: AT })).toBe(
      `Erased ${formatDay(AT)} by the retention job`,
    );
  });

  it("says who withdrew it, and why", () => {
    expect(
      closedLine({ ...base, withdrawnAt: AT, withdrawnBy: person, withdrawReason: "mistake" }),
    ).toBe(`Withdrawn ${formatDay(AT)} by Admin · Logged by mistake`);
  });
});
