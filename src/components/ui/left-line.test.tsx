import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmptyUnderLine, LeftLine } from "@/components/ui/left-line";
import type { LeftRows } from "@/lib/hooks/use-left-row";
import type { LeftRow } from "@/lib/lists/left-row";

const left: LeftRow = {
  list: "x",
  id: "a",
  at: 0,
  drawn: [],
  group: null,
  words: "Marked done.",
  n: 1,
};

function rows(arrived = vi.fn()): LeftRows {
  return {
    notePress: vi.fn(),
    forget: vi.fn(),
    giveBack: vi.fn(),
    line: { current: null },
    leave: vi.fn(),
    placed: vi.fn(),
    clear: vi.fn(),
    landed: vi.fn(),
    failed: vi.fn(),
    fresh: vi.fn(),
    said: vi.fn(),
    arrived,
  };
}

describe("LeftLine", () => {
  it("is a polite status line that can take focus but is no control", () => {
    render(
      <ul>
        <LeftLine rows={rows()} left={left} />
      </ul>,
    );
    const line = screen.getByRole("status");
    expect(line.tagName).toBe("P");
    expect(line).toHaveTextContent("Marked done.");
    expect(line).toHaveAttribute("tabindex", "-1");
    expect(line.closest("li")).not.toBeNull();
    expect(line).toHaveClass("scroll-clear-sentence", "notice-success");
  });

  it("asks for focus as it is first drawn, and again for a new sentence", () => {
    const arrived = vi.fn();
    const { rerender } = render(<LeftLine rows={rows(arrived)} left={left} as="div" />);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(arrived).toHaveBeenLastCalledWith(1, screen.getByRole("status").parentElement);
    rerender(<LeftLine rows={rows(arrived)} left={{ ...left, n: 2 }} as="div" />);
    expect(arrived).toHaveBeenCalledTimes(2);
    expect(arrived).toHaveBeenLastCalledWith(2, screen.getByRole("status").parentElement);
  });

  it("clears the docked Save at the door, and takes the info tone", () => {
    render(<LeftLine rows={rows()} left={left} as="div" tone="info" clear="chrome" />);
    expect(screen.getByRole("status")).toHaveClass("scroll-clear-chrome", "notice-info");
  });

  it("holds the sentence and the empty line under it in one scroll target", () => {
    render(
      <EmptyUnderLine>
        <LeftLine rows={rows()} left={left} as="div" />
        <p>Nothing here.</p>
      </EmptyUnderLine>,
    );
    const target = screen.getByRole("status").closest("[data-scroll-together]");
    expect(target).toHaveClass("scroll-clear-nav");
    expect(target).toContainElement(screen.getByText("Nothing here."));
  });

  it("is one cell across a table's columns as a tr", () => {
    render(
      <table>
        <tbody>
          <LeftLine rows={rows()} left={left} as="tr" colSpan={6} />
        </tbody>
      </table>,
    );
    expect(screen.getByRole("cell")).toHaveAttribute("colspan", "6");
    // Padded as the table's cells are, bordered as its cards are, and clear of the sticky head.
    expect(screen.getByRole("cell")).toHaveClass("list-table:px-3", "list-table:py-2");
    expect(screen.getByRole("row")).toHaveClass("border-b");
    expect(screen.getByRole("status")).toHaveClass(
      "scroll-clear-list-head",
      "scroll-clear-sentence-bottom",
    );
    expect(screen.getByRole("row")).toContainElement(screen.getByRole("status"));
  });

  it("is a row of the Sessions table, which is one from 46rem, as a wide tr", () => {
    render(
      <table>
        <tbody>
          <LeftLine rows={rows()} left={left} as="tr" colSpan={7} table="wide" />
        </tbody>
      </table>,
    );
    expect(screen.getByRole("cell")).toHaveAttribute("colspan", "7");
    expect(screen.getByRole("cell")).toHaveClass("wide-table:table-cell", "wide-table:px-3");
    expect(screen.getByRole("cell")).not.toHaveClass("list-table:table-cell");
    expect(screen.getByRole("row")).toHaveClass("wide-table:table-row", "wide-table:border-b");
    expect(screen.getByRole("row")).not.toHaveClass("list-table:table-row");
    // No sticky head to clear in that table.
    expect(screen.getByRole("status")).toHaveClass("scroll-clear-sentence");
    expect(screen.getByRole("status")).not.toHaveClass("scroll-clear-list-head");
  });
});
