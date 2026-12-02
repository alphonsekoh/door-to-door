import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Sheet } from "@/components/ui/sheet";
import { WIDE_QUERY } from "@/lib/hooks/use-wide-screen";

/* A screen from 1024px: set before anything renders. */
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: query === WIDE_QUERY,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  addListener: vi.fn(),
  removeListener: vi.fn(),
}));

describe("Sheet from lg", () => {
  it("does not drag away: a pull on the header neither moves nor dismisses it", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", {
      configurable: true,
      value: vi.fn(),
    });
    const onClose = vi.fn<() => void>();
    render(
      <Sheet label="Edit" title="Edit" onClose={onClose}>
        <p>Body</p>
      </Sheet>,
    );
    const panel = screen.getByRole("dialog", { name: "Edit" });
    const header = screen.getByText("Edit", { selector: "p" }).closest(".touch-none");
    if (!(header instanceof HTMLElement)) throw new Error("no header");
    await waitFor(() => {
      expect(panel.style.transform).not.toContain("translateY(");
    });

    fireEvent.pointerDown(header, { pointerId: 1, isPrimary: true, clientY: 100 });
    for (const y of [150, 300, 500, 700])
      fireEvent.pointerMove(panel, { pointerId: 1, clientY: y });
    fireEvent.pointerUp(panel, { pointerId: 1, clientY: 700 });

    expect(onClose).not.toHaveBeenCalled();
    expect(panel.style.transform).not.toMatch(/translateY\([1-9]/);
  });

  it("scales in rather than rising from the foot", () => {
    render(
      <Sheet label="Edit" title="Edit" onClose={vi.fn()}>
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "Edit" }).style.transform).not.toContain("100%");
  });

  it("marks a panel, and still closes on Escape and on the backdrop", async () => {
    const onClose = vi.fn<() => void>();
    render(
      <Sheet label="History" title="History" presentation="panel" onClose={onClose}>
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "History" })).toHaveAttribute(
      "data-presentation",
      "panel",
    );
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
