import { describe, expect, it } from "vitest";
import { zErasureWithdrawReason } from "@/generated/zod.gen";
import { WITHDRAW_REASONS, withdrawReasonLabel } from "./withdraw-reasons";

describe("withdraw reasons", () => {
  it("name every reason the contract allows, and no other", () => {
    expect(WITHDRAW_REASONS.map((option) => option.value).sort()).toEqual(
      [...zErasureWithdrawReason.options].sort(),
    );
  });

  it("label each reason in words", () => {
    expect(withdrawReasonLabel("mistake")).toBe("Logged by mistake");
    expect(withdrawReasonLabel("changed_mind")).toBe("They changed their mind");
  });

  it("gives a reason this build does not know as it was sent, never a throw (#297)", () => {
    expect(withdrawReasonLabel("duplicate")).toBe("duplicate");
  });
});
