import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { pressByKey } from "../../../test/focus-dropped";
import { ClearFilters } from "./clear-filters";

const WORDS = "Filters cleared.";
const noop = vi.fn();

/* A filter select, a tab inside the view, and a sort outside it. */
function Harness({ onClear }: { onClear: () => void }) {
  const [filter, setFilter] = useState("a");
  const [tab, setTab] = useState("one");
  const [sort, setSort] = useState("name");
  return (
    <div>
      <select
        aria-label="Block"
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
        }}
      >
        <option value="">Any</option>
        <option value="a">A</option>
      </select>
      <button
        type="button"
        onClick={() => {
          setTab(tab === "one" ? "two" : "one");
        }}
      >
        Tab
      </button>
      <ClearFilters
        filtered={filter !== ""}
        view={`${filter}|${tab}`}
        onClear={() => {
          onClear();
          setFilter("");
        }}
      />
      <button
        type="button"
        onClick={() => {
          setSort(sort === "name" ? "date" : "name");
        }}
      >
        Sort
      </button>
    </div>
  );
}

/* The span that takes focus holds the words in a child, as the hold needs. */
const words = () => screen.getByText(WORDS).closest("[data-hold]");
const clearButton = () => screen.getByRole("button", { name: "Clear filters" });

describe("ClearFilters", () => {
  it("shows the button while a filter is set, and nothing before a press otherwise", async () => {
    const user = userEvent.setup();
    render(<Harness onClear={noop} />);
    expect(clearButton()).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Block"), "");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("by key, clears once and gives the words the button's focus", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(<Harness onClear={onClear} />);

    await pressByKey(user, clearButton());

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(words()).toHaveFocus();
  });

  it("leaves focus on the page after a tap that focused nothing", () => {
    render(<Harness onClear={noop} />);
    expect(document.body).toHaveFocus();

    fireEvent.click(clearButton());

    expect(screen.getByText(WORDS)).toBeInTheDocument();
    expect(words()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("draws the words as a line, not a control", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(<Harness onClear={onClear} />);
    await pressByKey(user, clearButton());

    const line = words();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: WORDS })).toBeNull();
    expect(line).toHaveAttribute("tabindex", "-1");
    expect(line?.parentElement).not.toHaveAttribute("tabindex");
    await user.keyboard("{Enter}");
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("keeps the words through a re-render of the same view and a sort", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness onClear={noop} />);
    await pressByKey(user, clearButton());

    rerender(<Harness onClear={noop} />);
    expect(screen.getByText(WORDS)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sort" }));
    expect(screen.getByText(WORDS)).toBeInTheDocument();
  });

  it("goes with a change of view, and does not return when it is undone", async () => {
    const user = userEvent.setup();
    render(<Harness onClear={noop} />);
    await pressByKey(user, clearButton());

    await user.click(screen.getByRole("button", { name: "Tab" }));
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tab" }));
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("gives way to the button when a filter is set again", async () => {
    const user = userEvent.setup();
    render(<Harness onClear={noop} />);
    await pressByKey(user, clearButton());

    await user.selectOptions(screen.getByLabelText("Block"), "a");

    expect(screen.queryByText(WORDS)).toBeNull();
    expect(clearButton()).toBeInTheDocument();
  });

  it("holds each other's words so the slot keeps one footprint", async () => {
    const user = userEvent.setup();
    render(<Harness onClear={noop} />);
    expect(clearButton().firstElementChild).toHaveAttribute("data-hold", WORDS);
    await pressByKey(user, clearButton());
    expect(words()).toHaveAttribute("data-hold", "Clear filters");
  });
});
