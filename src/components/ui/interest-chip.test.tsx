import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InterestChip } from "@/components/ui/interest-chip";
import type { InterestLevel } from "@/generated/types.gen";

describe("InterestChip", () => {
  it.each<[InterestLevel, string]>([
    ["high", "High"],
    ["medium", "Medium"],
    ["low", "Low"],
    ["no_response", "No answer"],
    ["declined", "Declined"],
  ])("labels %s in words, not only in colour", (level, label) => {
    // The greyscale requirement: a stairwell, bright sun or colour blindness
    // must not be able to turn "High" into "Low".
    render(<InterestChip level={level} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows the raw value of a level it does not know, rather than throwing", () => {
    render(<InterestChip level={"maybe" as InterestLevel} />);
    const chip = screen.getByText("maybe");
    expect(chip).toHaveClass("border-interest-none");
  });
});
