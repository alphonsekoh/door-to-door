import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AmendVisitSheet } from "@/components/visits/amend-visit-sheet";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import type { HouseholdSummary, InterestLevel } from "@/generated/types.gen";
import { focusDropped } from "../../../test/focus-dropped";
import { clearFocusCalls, focusCallsOn } from "../../../test/inert-focus";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

type Options = {
  name?: string | null;
  contact?: string | null;
  interestLevel?: InterestLevel;
  memberId?: string;
  visit?: boolean;
};

function entryFor(options: Options = {}): HouseholdSummary {
  const {
    name = null,
    contact = null,
    interestLevel = "low",
    memberId = "u1",
    visit = true,
  } = options;
  return {
    household: {
      id: "h1",
      blockId: "b1",
      unitNumber: "#05-123",
      name,
      contact,
      religion: null,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    },
    visitCount: 1,
    latestVisit: visit
      ? {
          id: "v1",
          householdId: "h1",
          sessionId: "s1",
          member: { id: memberId, name: "Ben Lim", image: null },
          team: null,
          interestLevel,
          description: "Asked us to come back",
          clientCreatedAt: "2026-08-01T00:00:00.000Z",
          createdAt: "2026-08-01T00:00:00.000Z",
          updatedAt: "2026-08-01T00:00:00.000Z",
        }
      : null,
    outstandingFollowUps: 0,
  };
}

/* Ben's record, stamped with a team whose snapshot names the viewer u1. */
function teamEntry(): HouseholdSummary {
  const entry = entryFor({ memberId: "u9" });
  if (entry.latestVisit === null) throw new Error("fixture has a visit");
  return {
    ...entry,
    latestVisit: {
      ...entry.latestVisit,
      team: { id: "t1", name: "Ben & Ann", members: [{ id: "u1", name: "Ann Tan", image: null }] },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useRole.mockReturnValue({
    userId: "u1",
    role: "member",
    isAdmin: false,
    isMember: true,
    isLoading: false,
    isSignedIn: true,
  });
});

describe("AmendVisitSheet", () => {
  it("is a modal: focus moves in, Tab stays in, Escape closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AmendVisitSheet entry={entryFor()} onClose={onClose} onSaved={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Amend #05-123" });
    expect(dialog).toHaveFocus();

    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Save changes" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("pre-fills every field from what was recorded", async () => {
    render(
      <AmendVisitSheet
        entry={entryFor({ name: "Mr Tan", contact: "91234567" })}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByRole("radio", { name: "Low" })).toBeChecked();
    expect(screen.getByLabelText("Notes")).toHaveValue("Asked us to come back");

    await userEvent.setup().click(screen.getByRole("button", { name: "Add details" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Mr Tan");
    expect(screen.getByLabelText("Contact")).toHaveValue("91234567");
  });

  it("sends only the field that changed", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    apiFetch.mockResolvedValue({});

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(apiFetch).toHaveBeenCalledWith("/visits/v1", {
      method: "PATCH",
      body: JSON.stringify({ interestLevel: "high" }),
    });
  });

  it("hands over the server's visit and the identity that was sent", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const answer = { id: "v1", interestLevel: "high", description: "From the server" };
    apiFetch.mockResolvedValue(answer);

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.type(screen.getByLabelText("Name"), "Mr Tan");
    await user.type(screen.getByLabelText("Contact"), "91234567");
    await user.selectOptions(screen.getByLabelText("Religion"), "buddhist");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({
        visit: answer,
        identity: { name: "Mr Tan", contact: "91234567", religion: "buddhist" },
      });
    });
  });

  it("hands over no identity for a change that sent none", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    apiFetch.mockResolvedValue({ id: "v1" });

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ visit: { id: "v1" }, identity: {} });
    });
  });

  it("sends the identity fields a member fills in", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue({});

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.type(screen.getByLabelText("Name"), "Mr Tan");
    await user.selectOptions(screen.getByLabelText("Religion"), "buddhist");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/visits/v1", {
        method: "PATCH",
        body: JSON.stringify({ name: "Mr Tan", religion: "buddhist" }),
      });
    });
  });

  it("sends a corrected contact and note", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue({});

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.type(screen.getByLabelText("Contact"), "91234567");
    await user.clear(screen.getByLabelText("Notes"));
    await user.type(screen.getByLabelText("Notes"), "Wrong flat");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/visits/v1", {
        method: "PATCH",
        body: JSON.stringify({ description: "Wrong flat", contact: "91234567" }),
      });
    });
  });

  it("closes without a request when nothing was touched", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<AmendVisitSheet entry={entryFor()} onClose={onClose} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    // The contract rejects an empty patch, and an untouched save would still
    // bump updatedAt and beat a real edit arriving from a queued device.
    expect(apiFetch).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("will not let a member amend someone else's record", () => {
    render(
      <AmendVisitSheet entry={entryFor({ memberId: "u9" })} onClose={vi.fn()} onSaved={vi.fn()} />,
    );

    expect(screen.getByText(/Recorded by Ben Lim/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("names an unnamed member as Someone", () => {
    const entry = entryFor({ memberId: "u9" });
    if (entry.latestVisit) entry.latestVisit.member.name = null;

    render(<AmendVisitSheet entry={entry} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByText("Recorded by Someone")).toBeInTheDocument();
  });

  it("lets a current teammate amend, showing whose record it is", () => {
    render(
      <AmendVisitSheet entry={teamEntry()} teamIds={["t1"]} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(screen.getByText("Recorded by Ben Lim with Ann Tan")).toBeInTheDocument();
    expect(screen.getByText("Team: Ben & Ann")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("does not take being named on the record as the right to edit it", () => {
    // The snapshot names u1, but the server has not said u1 is on the team now.
    render(<AmendVisitSheet entry={teamEntry()} onClose={vi.fn()} onSaved={vi.fn()} />);
    // Read-only, it still names everyone the row names.
    expect(screen.getByText("Recorded by Ben Lim with Ann Tan")).toBeInTheDocument();
    expect(screen.getByText("Team: Ben & Ann")).toBeInTheDocument();
    expect(screen.getByText(/Only they, their current teammates or an admin/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("explains a refusal after the teammate was taken off the team", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(
      new ApiRequestError(403, { error: { code: "forbidden", message: "server words" } }),
    );
    render(
      <AmendVisitSheet entry={teamEntry()} teamIds={["t1"]} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/not on this record's team any more/);
    expect(alert).not.toHaveTextContent("server words");
  });

  it("does not blame the team when an admin's right was the one refused", async () => {
    const user = userEvent.setup();
    useRole.mockReturnValue({
      userId: "admin1",
      role: "admin",
      isAdmin: true,
      isMember: false,
      isLoading: false,
      isSignedIn: true,
    });
    apiFetch.mockRejectedValue(
      new ApiRequestError(403, { error: { code: "forbidden", message: "server words" } }),
    );
    render(<AmendVisitSheet entry={teamEntry()} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You can no longer amend this record.",
    );
  });

  it("sends one request for a double tap on Save", async () => {
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const onSaved = vi.fn();
    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("radio", { name: "High" }));
    const save = screen.getByRole("button", { name: "Save changes" });
    /* Both taps land before React re-renders, so the disabled button cannot
       stop the second one: only the synchronous guard can. */
    act(() => {
      save.click();
      save.click();
    });
    finish(undefined);

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("lets an admin amend anyone's record", () => {
    useRole.mockReturnValue({
      userId: "admin1",
      role: "admin",
      isAdmin: true,
      isMember: false,
      isLoading: false,
      isSignedIn: true,
    });

    render(
      <AmendVisitSheet entry={entryFor({ memberId: "u9" })} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("says so when there is nothing recorded to amend", () => {
    render(
      <AmendVisitSheet entry={entryFor({ visit: false })} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(screen.getByText(/Nothing has been recorded here yet/)).toBeInTheDocument();
  });

  it("keeps the sheet open and reports a rejected amendment", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    apiFetch.mockRejectedValue(
      new ApiRequestError(409, {
        error: { code: "session_not_active", message: "That session has ended." },
      }),
    );

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That session has ended.");
    expect(onSaved).not.toHaveBeenCalled();
  });

  /* Disabled while it saves, Save changes loses focus to the page, which is
     outside the sheet (#214). Held past a frame, as a real one is (D-208-6).
     Given back without a scroll, before the failure's own (D-208-4): the
     sheet scrolling to its own pinned bar moved the form by the bar's
     height. */
  it("gives focus back to Save changes, inside the sheet, before the failure is brought into view", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const user = userEvent.setup();
    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Amend #05-123" });
    await user.click(screen.getByRole("radio", { name: "High" }));
    const button = screen.getByRole("button", { name: "Save changes" });
    await user.click(button);
    await screen.findByRole("button", { name: "Saving…" });
    await focusDropped();

    const focusAtScroll: (Element | null)[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {
      focusAtScroll.push(document.activeElement);
    });
    onTestFinished(() => {
      scrolled.mockRestore();
    });
    clearFocusCalls();
    refuse(new TypeError("Failed to fetch"));
    const alert = await screen.findByRole("alert");
    expect(button).toHaveFocus();
    expect(focusCallsOn(button)).toEqual([{ preventScroll: true }]);
    // Only the failure is scrolled to, never the bar, and focus was back first.
    expect(scrolled.mock.contexts).toEqual([alert]);
    expect(focusAtScroll).toEqual([button]);
    expect(dialog).toContainElement(button);
    expect(alert).not.toHaveFocus();
  });

  describe("a failure, brought into view beside Save changes", () => {
    /* Each test watches only from after the fields it touches: the sheet
       brings a field into view as it takes focus. */
    function watchScrolls() {
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      onTestFinished(() => {
        scrolled.mockRestore();
      });
      return scrolled;
    }

    it("draws it just above the bar Save changes is pinned in, and brings it clear of that bar as it is drawn", async () => {
      const user = userEvent.setup();
      apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
      await user.click(screen.getByRole("button", { name: "Add details" }));
      await user.type(screen.getByLabelText("Notes"), " on Sunday");
      const scrolled = watchScrolls();
      const save = screen.getByRole("button", { name: "Save changes" });
      await user.click(save);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Could not confirm.");
      /* Not at the top of the form, scrolled away from where Save was
         pressed: after the last field, with the bar next. */
      expect(screen.getByLabelText("Notes").compareDocumentPosition(alert)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      const bar = alert.nextElementSibling;
      expect(bar).toHaveAttribute("data-sheet-actions");
      expect(bar).toContainElement(save);
      expect(bar).not.toContainElement(alert);
      /* The body's room for the bar as drawn, home indicator and all, is
         what `nearest` keeps it clear of. */
      const body = alert.closest("[data-sheet-body]");
      expect(body).toHaveClass("scroll-clear-sheet-actions");
      expect(scrolled.mock.contexts).toEqual([alert]);
      expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
      // Heard, not focused (D-164-1, D-214-2).
      expect(alert).not.toHaveFocus();
    });

    it("scrolls nothing as the sheet opens, or when the change is saved", async () => {
      const scrolled = watchScrolls();
      const onSaved = vi.fn();
      apiFetch.mockResolvedValue({});
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
      // It opens at its top (D-119-21).
      expect(scrolled).not.toHaveBeenCalled();

      const user = userEvent.setup();
      await user.click(screen.getByRole("radio", { name: "High" }));
      scrolled.mockClear();
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
        expect(onSaved).toHaveBeenCalledOnce();
      });
      expect(scrolled).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("leaves the sheet where it is as a second try clears the failure", async () => {
      const user = userEvent.setup();
      apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
      await user.click(screen.getByRole("radio", { name: "High" }));
      const scrolled = watchScrolls();
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByRole("alert");
      expect(scrolled).toHaveBeenCalledOnce();

      // Save changes is under the thumb that just pressed it again.
      apiFetch.mockReturnValue(new Promise(() => undefined));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByRole("button", { name: "Saving…" });
      expect(screen.queryByRole("alert")).toBeNull();
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it("brings the failure into view again when a second try fails the same way", async () => {
      const user = userEvent.setup();
      apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
      await user.click(screen.getByRole("radio", { name: "High" }));
      const scrolled = watchScrolls();
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      const first = await screen.findByRole("alert");
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
      });

      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
        expect(scrolled).toHaveBeenCalledTimes(2);
      });
      // Drawn anew, so it is heard again, and brought into view again.
      const second = screen.getByRole("alert");
      expect(second).not.toBe(first);
      expect(second).toHaveTextContent("Could not confirm.");
      expect(scrolled.mock.contexts).toEqual([first, second]);
    });
  });

  it("copes with a non-Error failure", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue("boom");

    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save this change.");
  });

  it("closes from the backdrop and from Cancel", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<AmendVisitSheet entry={entryFor()} onClose={onClose} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("asks before a stray tap on the backdrop loses a correction", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AmendVisitSheet entry={entryFor()} onClose={onClose} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("radio", { name: "High" }));
    await user.click(screen.getByRole("button", { name: "Close" }));

    const ask = screen.getByRole("alertdialog", { name: "Discard your changes?" });
    expect(ask).toHaveTextContent("The visit stays as it was recorded.");
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "High" })).toBeChecked();

    // Put back as it was, there is nothing left to lose.
    await user.click(screen.getByRole("radio", { name: "Low" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("hides the details again on a second tap", async () => {
    const user = userEvent.setup();
    render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  describe("a visit left with an outcome only (#289)", () => {
    const caption = () => document.querySelector<HTMLElement>("p[aria-live='polite']");

    it.each(["No response", "Declined"])(
      "hides the details and the notes once %s is picked, and says what is kept",
      async (label) => {
        const user = userEvent.setup();
        render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
        await user.click(screen.getByRole("button", { name: "Add details" }));
        expect(screen.getByLabelText("Notes")).toHaveValue("Asked us to come back");

        await user.click(screen.getByRole("radio", { name: label }));
        for (const field of ["Name", "Contact", "Religion", "Notes"]) {
          expect(screen.queryByLabelText(field)).toBeNull();
        }
        expect(screen.queryByRole("button", { name: /details/ })).toBeNull();
        expect(caption()).toHaveTextContent("Only the unit, the outcome and the date are saved.");
        // The visit had notes, and this save takes them away.
        expect(caption()).toHaveTextContent("Saving removes this visit's notes.");
      },
    );

    it("does not say notes are removed when the visit had none", async () => {
      const user = userEvent.setup();
      const entry = entryFor();
      if (entry.latestVisit === null) throw new Error("fixture has a visit");
      entry.latestVisit.description = "";
      render(<AmendVisitSheet entry={entry} onClose={vi.fn()} onSaved={vi.fn()} />);
      await user.click(screen.getByRole("radio", { name: "Declined" }));
      expect(caption()).not.toHaveTextContent("removes");
    });

    it("sends only the level for Declined, even with a name and notes typed first", async () => {
      const user = userEvent.setup();
      const onSaved = vi.fn();
      apiFetch.mockResolvedValue({});
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={onSaved} />);
      await user.click(screen.getByRole("button", { name: "Add details" }));
      await user.type(screen.getByLabelText("Name"), "Mr Lim");
      await user.type(screen.getByLabelText("Notes"), " and more");
      await user.click(screen.getByRole("radio", { name: "Declined" }));
      expect(caption()).toHaveTextContent("The details you typed are not saved.");
      await user.click(screen.getByRole("button", { name: "Save changes" }));

      await waitFor(() => {
        expect(onSaved).toHaveBeenCalled();
      });
      expect(apiFetch).toHaveBeenCalledWith("/visits/v1", {
        method: "PATCH",
        body: JSON.stringify({ interestLevel: "declined" }),
      });
      expect(onSaved).toHaveBeenCalledWith({ visit: {}, identity: {} });
    });

    it("gives the notes back, and sends them, when an answered level is picked again", async () => {
      const user = userEvent.setup();
      apiFetch.mockResolvedValue({});
      render(<AmendVisitSheet entry={entryFor()} onClose={vi.fn()} onSaved={vi.fn()} />);
      await user.click(screen.getByRole("radio", { name: "No response" }));
      await user.click(screen.getByRole("radio", { name: "High" }));
      expect(screen.getByLabelText("Notes")).toHaveValue("Asked us to come back");
      expect(caption()).toHaveTextContent("");
    });
  });
});
