import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UndoMarkedButton } from "@/components/follow-ups/undo-marked-button";

describe("UndoMarkedButton", () => {
  it.each([false, true])("start-aligns its held words (undoing %s)", (undoing) => {
    render(<UndoMarkedButton count={1} undoing={undoing} onUndo={vi.fn()} />);
    expect(screen.getByRole("button").firstElementChild).toHaveClass(
      "justify-items-start",
      "text-start",
    );
  });
});
