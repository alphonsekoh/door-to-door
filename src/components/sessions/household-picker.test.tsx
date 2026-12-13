import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { HouseholdPicker } from "@/components/sessions/household-picker";
import type { FollowUp, FollowUpHousehold, InterestLevel } from "@/generated/types.gen";
import { type PlanRow, toPlanRows } from "@/lib/follow-ups/plan";
import { pressByKey } from "../../../test/focus-dropped";

const NOW = new Date("2026-10-15T12:00:00");

function note(householdId: string, text: string, dueDate: string | null): FollowUp {
  return {
    id: `${householdId}-${text}`,
    householdId,
    blockId: "b",
    blockName: "1",
    unitNumber: "#1",
    visitId: null,
    status: "listed",
    author: { id: "a", name: "Admin", image: null },
    note: text,
    dueDate,
    doneAt: null,
    doneBy: null,
    listedAt: null,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

function entry(
  id: string,
  block: string,
  unit: string,
  over: {
    interest?: InterestLevel;
    visited?: string;
    due?: string | null;
    notes?: string[];
    name?: string;
  } = {},
): FollowUpHousehold {
  const blockId = `b${block}`;
  return {
    household: {
      id,
      blockId,
      unitNumber: unit,
      name: over.name ?? null,
      contact: null,
      religion: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    block: {
      id: blockId,
      name: block,
      street: "Test Ave",
      postalCode: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    notes: (over.notes ?? [`Visit ${id}`]).map((text, index) =>
      note(id, text, index === 0 ? (over.due ?? null) : null),
    ),
    latestVisit:
      over.interest === undefined
        ? null
        : ({
            id: `v-${id}`,
            interestLevel: over.interest,
            createdAt: over.visited ?? "2026-09-01T00:00:00.000Z",
          } as FollowUpHousehold["latestVisit"]),
  };
}

const ROWS: PlanRow[] = toPlanRows(
  [
    entry("a", "123", "#01-01", {
      interest: "low",
      visited: "2026-09-10T00:00:00.000Z",
      due: "2026-12-01T00:00:00",
    }),
    entry("b", "123", "#02-02", {
      interest: "high",
      visited: "2026-08-01T00:00:00.000Z",
      due: "2026-10-01T00:00:00",
      notes: ["Bring the flyer", "Ask for the father"],
      name: "Mrs Tan",
    }),
    entry("c", "125", "#03-03", { interest: "medium", visited: "2026-09-20T00:00:00.000Z" }),
    entry("d", "125", "#04-04"),
  ],
  NOW,
);

/* Holds the ticks as the form does, every one ticked to begin with. */
function Planner({
  onHistory,
  rows = ROWS,
  start = rows.map((r) => r.householdId),
}: {
  onHistory?: (row: PlanRow) => void;
  rows?: PlanRow[];
  start?: string[];
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(start));
  return (
    <HouseholdPicker
      rows={rows}
      ticked={ticked}
      onChange={setTicked}
      {...(onHistory === undefined ? {} : { onHistory })}
    />
  );
}

const doors = () =>
  screen.getAllByRole("checkbox", { name: /^Blk / }).map((box) => box.getAttribute("aria-label"));
const header = (name: string) => screen.getByRole("columnheader", { name: new RegExp(name) });
function only<T>(list: readonly T[]): T {
  const [first] = list;
  if (first === undefined) throw new Error("expected one");
  return first;
}
const status = () => screen.getByRole("status");

describe("HouseholdPicker", () => {
  it("is a table with its roles said, and a checkbox named for its door", () => {
    render(<Planner />);
    expect(screen.getByRole("table", { name: "Households on the follow-up list" })).toBeVisible();
    expect(doors()).toEqual([
      "Blk 123 · #01-01",
      "Blk 123 · #02-02",
      "Blk 125 · #03-03",
      "Blk 125 · #04-04",
    ]);
    expect(status()).toHaveTextContent("4 of 4 households ticked");
  });

  it("groups by block, each headed by its block and street", () => {
    render(<Planner />);
    const groups = screen.getAllByRole("rowgroup").filter((group) => group.tagName === "TBODY");
    expect(groups.map((group) => within(group).getAllByRole("rowheader")[0]?.textContent)).toEqual([
      "Blk 123 · Test Ave",
      "Blk 125 · Test Ave",
    ]);
  });

  it("says what each visit is for, and counts the rest of its notes", () => {
    render(<Planner />);
    expect(screen.getByRole("checkbox", { name: "Blk 123 · #02-02" })).toHaveAccessibleDescription(
      "Bring the flyer",
    );
    expect(screen.getByText("+1 more")).toBeVisible();
  });

  it("shows its interest, last visit and due day, and marks one overdue", () => {
    render(<Planner />);
    const row = screen.getByRole("checkbox", { name: "Blk 123 · #02-02" }).closest("tr");
    if (row === null) throw new Error("no row");
    expect(within(row).getByText("High")).toBeVisible();
    expect(within(row).getByText("1 Aug 2026")).toBeVisible();
    expect(within(row).getByText("1 Oct 2026")).toBeVisible();
    expect(within(row).getByText("Overdue")).toBeVisible();

    const never = screen.getByRole("checkbox", { name: "Blk 125 · #04-04" }).closest("tr");
    if (never === null) throw new Error("no row");
    expect(within(never).getByText("No visits")).toBeVisible();
    expect(within(never).getByText("Not visited")).toBeVisible();
    expect(within(never).getByText("No date")).toBeVisible();
    expect(within(never).queryByText("Overdue")).toBeNull();
  });

  it("sorts by a header, and says which way with aria-sort", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    expect(header("Door")).toHaveAttribute("aria-sort", "ascending");
    expect(header("Interest")).toHaveAttribute("aria-sort", "none");

    await user.click(within(header("Interest")).getByRole("button"));
    expect(header("Interest")).toHaveAttribute("aria-sort", "descending");
    expect(header("Door")).toHaveAttribute("aria-sort", "none");
    expect(doors()).toEqual([
      "Blk 123 · #02-02",
      "Blk 125 · #03-03",
      "Blk 123 · #01-01",
      "Blk 125 · #04-04",
    ]);

    await user.click(within(header("Interest")).getByRole("button"));
    expect(header("Interest")).toHaveAttribute("aria-sort", "ascending");
    expect(doors()[0]).toBe("Blk 123 · #01-01");
  });

  it("sorts by last visit and by due day, oldest and soonest first", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(within(header("Last visit")).getByRole("button"));
    expect(doors()).toEqual([
      "Blk 123 · #02-02",
      "Blk 123 · #01-01",
      "Blk 125 · #03-03",
      "Blk 125 · #04-04",
    ]);
    await user.click(within(header("Due")).getByRole("button"));
    expect(doors()).toEqual([
      "Blk 123 · #02-02",
      "Blk 123 · #01-01",
      "Blk 125 · #03-03",
      "Blk 125 · #04-04",
    ]);
  });

  it("is one run of rows once sorted past blocks, each saying its block, and groups again by Door", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    expect(screen.queryByText("Blk 123", { selector: "span.block" })).toBeNull();
    await user.click(within(header("Interest")).getByRole("button"));
    const tbodies = screen.getAllByRole("rowgroup").filter((group) => group.tagName === "TBODY");
    expect(tbodies).toHaveLength(1);
    expect(within(only(tbodies)).getAllByText("Blk 125")).toHaveLength(2);

    await user.click(within(header("Door")).getByRole("button"));
    expect(
      screen.getAllByRole("rowgroup").filter((group) => group.tagName === "TBODY"),
    ).toHaveLength(2);
  });

  it("filters by search, block, interest and overdue, and every filter must hold", async () => {
    const user = userEvent.setup();
    render(<Planner />);

    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "tan");
    expect(doors()).toEqual(["Blk 123 · #02-02"]);
    await user.clear(screen.getByRole("searchbox", { name: "Search households" }));

    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b125");
    expect(doors()).toEqual(["Blk 125 · #03-03", "Blk 125 · #04-04"]);

    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "medium");
    expect(doors()).toEqual(["Blk 125 · #03-03"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "high");
    expect(screen.getByText("No household matches those filters.")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "any");

    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "");
    await user.click(screen.getByRole("checkbox", { name: "Overdue only" }));
    expect(doors()).toEqual(["Blk 123 · #02-02"]);
  });

  it("offers every block once, by number", () => {
    render(<Planner />);
    const options = within(screen.getByRole("combobox", { name: "Block" })).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Every block",
      "Blk 123 · Test Ave",
      "Blk 125 · Test Ave",
    ]);
  });

  it("counts the households a filter hides, and Show all clears every filter", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    expect(screen.queryByText(/hidden by filters/)).toBeNull();

    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b123");
    expect(screen.getByText(/2 ticked households are hidden by filters\./)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "high");
    expect(screen.getByText(/3 ticked households are hidden by filters\./)).toBeInTheDocument();
    // The count is of the whole list, never only what is shown.
    expect(status()).toHaveTextContent("4 of 4 households ticked");

    await user.click(screen.getByRole("button", { name: "Show all" }));
    expect(doors()).toHaveLength(4);
    expect(screen.queryByText(/hidden by filters/)).toBeNull();
  });

  it("says one when one ticked household is hidden", async () => {
    const user = userEvent.setup();
    render(<Planner rows={ROWS.slice(0, 2)} />);
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "0202");
    expect(screen.getByText(/1 ticked household is hidden by filters\./)).toBeInTheDocument();
  });

  it("counts the households hidden when none of them is ticked, and clears the sort with the filters", async () => {
    const user = userEvent.setup();
    render(<Planner start={[]} />);
    await user.click(within(header("Interest")).getByRole("button"));
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "tan");
    expect(screen.getByText(/3 households hidden by filters\./)).toBeInTheDocument();
    expect(screen.queryByText(/ticked households? (is|are) hidden/)).toBeNull();
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "zzz");
    expect(screen.getByText(/4 households hidden by filters\./)).toBeInTheDocument();

    await user.click(only(screen.getAllByRole("button", { name: "Show all" })));
    expect(header("Door")).toHaveAttribute("aria-sort", "ascending");
    expect(header("Interest")).toHaveAttribute("aria-sort", "none");
  });

  it("says nothing of hidden ticks while every tick is shown", async () => {
    const user = userEvent.setup();
    render(<Planner start={["b"]} />);
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "tan");
    expect(screen.queryByText(/ticked households? (is|are) hidden/)).toBeNull();
  });

  it("ticks and unticks one household", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByRole("checkbox", { name: "Blk 123 · #01-01" }));
    expect(screen.getByRole("checkbox", { name: "Blk 123 · #01-01" })).not.toBeChecked();
    expect(status()).toHaveTextContent("3 of 4 households ticked");
    await user.click(screen.getByRole("checkbox", { name: "Blk 123 · #01-01" }));
    expect(status()).toHaveTextContent("4 of 4 households ticked");
  });

  it("ticks a household from its note, as a tap on the row does", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(screen.getByText("Visit a"));
    expect(screen.getByRole("checkbox", { name: "Blk 123 · #01-01" })).not.toBeChecked();
  });

  it("acts on the rows shown, leaving what a filter hides as it was", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b125");
    expect(screen.getByRole("button", { name: "Untick shown" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Untick all" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Untick shown" }));
    expect(status()).toHaveTextContent("2 of 4 households ticked");
    expect(screen.getByRole("button", { name: "Tick shown" })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "");
    expect(doors().filter((_, index) => index < 2)).toHaveLength(2);
    expect(screen.getByRole("checkbox", { name: "Blk 123 · #01-01" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Blk 125 · #03-03" })).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Tick all" }));
    expect(status()).toHaveTextContent("4 of 4 households ticked");
  });

  it("offers Tick shown, not Untick shown, with nothing shown", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "high");
    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b125");
    expect(screen.getByRole("button", { name: "Tick shown" })).toBeInTheDocument();
  });

  it.each([
    ["the search box", () => screen.getByRole("searchbox", { name: "Search households" })],
    ["the Block select", () => screen.getByRole("combobox", { name: "Block" })],
    ["the Interest select", () => screen.getByRole("combobox", { name: "Interest" })],
    ["Overdue only", () => screen.getByRole("checkbox", { name: "Overdue only" })],
    ["a household's checkbox", () => screen.getByRole("checkbox", { name: "Blk 123 · #02-02" })],
  ])("is not submitted by Enter on %s", async (_name, field) => {
    const user = userEvent.setup();
    const submit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={submit}>
        <Planner />
        <button type="submit">Create</button>
      </form>,
    );
    field().focus();
    await user.keyboard("{Enter}");
    expect(submit).not.toHaveBeenCalled();
  });

  /* user-event does not submit a form from a select, so the key itself is read:
     a browser submits on an Enter that is not cancelled. */
  it.each(["Block", "Interest"])("cancels Enter on the %s select", (name) => {
    render(<Planner />);
    expect(fireEvent.keyDown(screen.getByRole("combobox", { name }), { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(screen.getByRole("combobox", { name }), { key: "ArrowDown" })).toBe(
      true,
    );
    expect(
      fireEvent.keyDown(screen.getByRole("button", { name: "Untick all" }), { key: "Enter" }),
    ).toBe(true);
  });

  it("lets Enter activate a button in the picker, and still submits from outside it", async () => {
    const user = userEvent.setup();
    const submit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={submit}>
        <input aria-label="Name" />
        <Planner />
        <button type="submit">Create</button>
      </form>,
    );
    screen.getByRole("button", { name: "Untick all" }).focus();
    await user.keyboard("{Enter}");
    expect(status()).toHaveTextContent("0 of 4 households ticked");
    expect(submit).not.toHaveBeenCalled();

    // Outside the picker the form's own implicit submission is untouched.
    screen.getByRole("textbox", { name: "Name" }).focus();
    await user.keyboard("{Enter}");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("stops filtering by a block once the list read again no longer has it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Planner />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b125");
    expect(doors()).toHaveLength(2);

    rerender(<Planner rows={ROWS.filter((row) => row.blockId === "b123")} />);
    expect(doors()).toHaveLength(2);
    expect(screen.getByRole("combobox", { name: "Block" })).toHaveValue("");
    expect(screen.queryByText(/hidden by filters/)).toBeNull();
  });

  it("offers one Show all, not two, at a width with a table when nothing matches and ticks are hidden", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "zzz");
    const [ticks] = screen.getAllByText(/ticked households are hidden by filters/);
    // jsdom cannot see which is drawn: the no-match line owns lg, this one the phone.
    expect(ticks).toHaveClass("lg:hidden");
    expect(screen.getByText(/No household matches those filters/)).toHaveClass(
      "hidden",
      "lg:block",
    );

    await user.clear(screen.getByRole("searchbox", { name: "Search households" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Block" }), "b123");
    expect(screen.getByText(/2 ticked households are hidden by filters/)).not.toHaveClass(
      "lg:hidden",
    );
  });

  it("has a History button for each household only when it can open one", async () => {
    const user = userEvent.setup();
    const onHistory = vi.fn();
    const { unmount } = render(<Planner onHistory={onHistory} />);
    expect(header("History")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #02-02" }));
    expect(onHistory).toHaveBeenCalledWith(expect.objectContaining({ householdId: "b" }));
    unmount();

    render(<Planner />);
    expect(screen.queryByRole("button", { name: /^History/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "History" })).toBeNull();
  });
});

/* A sort is the admin's own change of order: the new first row is brought into view (#351).
   Every row of a table body, a block's heading too, is 100 tall from `listTop`, in document
   order, less how far the page has scrolled. */
describe("a sort change (#351)", () => {
  function model(listTop: number) {
    const state = { scrolled: 0 };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.hasAttribute("data-sheet-body"))
        return { top: 100, bottom: 700, height: 600 } as DOMRect;
      const row = this.closest("tbody > tr");
      if (row === null) return { top: 0, bottom: 0, height: 0 } as DOMRect;
      const index = Array.from(document.querySelectorAll("tbody > tr")).indexOf(row);
      const top = listTop + index * 100 - state.scrolled;
      return { top, bottom: top + 100, height: 100 } as DOMRect;
    });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
      if (typeof options === "object" && options !== null && "top" in options) {
        if (typeof options.top === "number") state.scrolled += options.top;
      }
    });
    return { state, scroll };
  }
  const press = (name: string) => within(header(name)).getByRole("button");
  const tops = () =>
    Array.from(document.querySelectorAll("tbody > tr")).map(
      (row) => row.getBoundingClientRect().top,
    );

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty("overflow-anchor");
  });

  it("brings the first row into view for Interest, once, and leaves the anchoring as it was", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    const { scroll } = model(-150);

    await user.click(press("Interest"));
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
    expect(tops()[0]).toBe(0);
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("brings the first row into view for Due", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    const { scroll } = model(-150);

    await user.click(press("Due"));
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("brings the first block's heading into view, not its first household, in Door order", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(press("Interest"));
    const { scroll } = model(-150);

    await user.click(press("Door"));
    expect(doors()[0]).toBe("Blk 123 · #01-01");
    // The heading is the first row of the grouped body: -150 brings it, -50 would its household.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("brings the first heading into view when Door turns the blocks over", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    const { scroll } = model(-150);

    await user.click(press("Door"));
    expect(doors()[0]).toBe("Blk 125 · #04-04");
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("scrolls nothing when the list begins in view", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    const { scroll } = model(100);
    await user.click(press("Interest"));
    await user.click(press("Door"));
    expect(scroll).not.toHaveBeenCalled();
  });

  it("scrolls nothing for a tick, a filter or new rows with the same sort", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Planner />);
    await user.click(press("Interest"));
    const { scroll } = model(-150);

    await user.click(screen.getByRole("checkbox", { name: "Blk 123 · #02-02" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "high");
    await user.selectOptions(screen.getByRole("combobox", { name: "Interest" }), "any");
    rerender(<Planner rows={[...ROWS].reverse()} />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("brings the first row into view for Show all, which resets the sort", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(press("Interest"));
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "tan");
    const { scroll } = model(-150);

    await user.click(only(screen.getAllByRole("button", { name: "Show all" })));
    expect(header("Door")).toHaveAttribute("aria-sort", "ascending");
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("scrolls nothing for Show all from a list with no match", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    await user.click(press("Interest"));
    await user.type(screen.getByRole("searchbox", { name: "Search households" }), "zzz");
    const { scroll } = model(-150);

    await user.click(only(screen.getAllByRole("button", { name: "Show all" })));
    expect(doors()).toHaveLength(4);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("keeps a head's focus by key, through the switch between grouped and one run", async () => {
    const user = userEvent.setup();
    render(<Planner />);
    model(-150);

    await pressByKey(user, press("Door"));
    expect(press("Door")).toHaveFocus();
    await pressByKey(user, press("Interest"));
    expect(press("Interest")).toHaveFocus();
    await pressByKey(user, press("Door"));
    expect(press("Door")).toHaveFocus();
  });

  it("scrolls a sheet's body, clearing its top, its scroll padding and the row's margin", async () => {
    const user = userEvent.setup();
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (element.hasAttribute("data-sheet-body"))
        return { scrollPaddingTop: "8px", scrollPaddingBottom: "0px" } as CSSStyleDeclaration;
      if (element.closest("tbody > tr") === element)
        return { scrollMarginTop: "44px", scrollMarginBottom: "0px" } as CSSStyleDeclaration;
      return real(element, pseudo);
    });
    const { container } = render(
      <div data-sheet-body="">
        <Planner />
      </div>,
    );
    const body = container.querySelector<HTMLElement>("[data-sheet-body]");
    if (body === null) throw new Error("no body");
    const bodyScroll = vi.fn();
    body.scrollBy = bodyScroll;
    const { scroll } = model(0);

    await user.click(press("Interest"));
    // The row is at 0; it must end at 100 + 8 + 44.
    expect(bodyScroll).toHaveBeenCalledExactlyOnceWith({ top: -152, behavior: "instant" });
    expect(scroll).not.toHaveBeenCalled();
  });
});
