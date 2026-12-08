import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BusyLabel } from "@/components/ui/busy-label";

describe("BusyLabel", () => {
  it.each([
    { label: "Mark done", busyLabel: "Saving…" },
    { label: "Refresh", busyLabel: "Refreshing…" },
  ])("holds the other words of $label / $busyLabel", ({ label, busyLabel }) => {
    const { rerender } = render(
      <button type="button">
        <BusyLabel busy={false} label={label} busyLabel={busyLabel} />
      </button>,
    );
    const button = screen.getByRole("button", { name: label });
    const hold = button.firstElementChild;
    expect(hold).toHaveClass("hold-text", "items-center");
    expect(hold).toHaveAttribute("data-hold", busyLabel);
    expect(hold?.children).toHaveLength(1);
    expect(hold?.firstElementChild).toHaveTextContent(label);
    expect(screen.queryByText(busyLabel)).toBeNull();
    expect(button.textContent).toBe(label);

    rerender(
      <button type="button">
        <BusyLabel busy label={label} busyLabel={busyLabel} />
      </button>,
    );
    const busy = screen.getByRole("button", { name: busyLabel });
    expect(busy.firstElementChild).toHaveAttribute("data-hold", label);
    expect(busy.firstElementChild?.children).toHaveLength(1);
    expect(screen.queryByText(label)).toBeNull();
    expect(busy.textContent).toBe(busyLabel);
  });

  it("reads its children after the idle words, never held, gone while busy", () => {
    const words = (
      <>
        {" "}
        <span className="sr-only">marking the follow-up done</span>
      </>
    );
    const { rerender } = render(
      <button type="button">
        <BusyLabel busy={false} label="Undo" busyLabel="Undoing…">
          {words}
        </BusyLabel>
      </button>,
    );
    const idle = screen.getByRole("button", { name: "Undo marking the follow-up done" });
    expect(idle.firstElementChild).toHaveAttribute("data-hold", "Undoing…");

    rerender(
      <button type="button">
        <BusyLabel busy label="Undo" busyLabel="Undoing…">
          {words}
        </BusyLabel>
      </button>,
    );
    const busy = screen.getByRole("button", { name: "Undoing…" });
    expect(busy.firstElementChild).toHaveAttribute("data-hold", "Undo");
    expect(busy.textContent).toBe("Undoing…");
  });

  it("takes an alignment for the held cell, keeping the centring", () => {
    render(
      <button type="button">
        <BusyLabel busy={false} label="Undo" busyLabel="Undoing…" className="justify-items-start" />
      </button>,
    );
    expect(screen.getByRole("button").firstElementChild).toHaveClass(
      "hold-text",
      "items-center",
      "justify-items-start",
    );
  });

  it("keeps the same nodes, and focus, from idle to busy", () => {
    const { rerender } = render(
      <button type="button">
        <BusyLabel busy={false} label="Mark done" busyLabel="Saving…" />
      </button>,
    );
    const button = screen.getByRole("button");
    const hold = button.firstElementChild;
    const inner = hold?.firstElementChild;
    button.focus();

    rerender(
      <button type="button">
        <BusyLabel busy label="Mark done" busyLabel="Saving…" />
      </button>,
    );
    const after = screen.getByRole("button");
    expect(after).toBe(button);
    expect(after.firstElementChild).toBe(hold);
    expect(after.firstElementChild?.firstElementChild).toBe(inner);
    expect(after).toHaveFocus();
  });
});
