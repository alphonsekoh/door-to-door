import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { LINE_HEIGHT, linesPushDown } from "../../../test/lines-push-down";
import { HouseholdScreen } from "@/components/households/household-screen";
import type { FollowUp, HouseholdHistory } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import { at } from "../../../test/at";
import type * as ApiClientModule from "@/lib/api-client";
import { historyPath } from "@/lib/households/history-pages";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

/* A follow-up session that picked the unit, so a member may resolve. */
const { useActiveSession } = vi.hoisted(() => ({ useActiveSession: vi.fn() }));
vi.mock("@/lib/hooks/use-active-session", () => ({ useActiveSession }));
const FOLLOW_UP = {
  session: {
    id: "s9",
    title: "Follow-up",
    kind: "follow_up",
    status: "active",
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: null,
    createdBy: { id: "admin", name: "Admin", image: null },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  blocks: [
    {
      block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: "" },
      visitCount: 0,
      householdCount: 0,
      activeMembers: [],
    },
  ],
  picks: [{ householdId: "h1", addedAt: "2025-12-31T00:00:00.000Z" }],
};

const AT = "2026-03-14T11:00:00.000Z";

const history: HouseholdHistory = {
  household: {
    id: "h1",
    blockId: "b1",
    unitNumber: "#05-123",
    name: "Mr Tan",
    contact: "91234567",
    religion: null,
    createdAt: AT,
    updatedAt: AT,
  },
  block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
  visits: [
    {
      id: "v1",
      householdId: "h1",
      sessionId: "s1",
      member: { id: "u2", name: "Ben Lim", image: null },
      team: null,
      interestLevel: "medium",
      description: "Asked us to come back",
      clientCreatedAt: AT,
      createdAt: AT,
      updatedAt: AT,
    },
  ],
  answered: true,
  pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
  followUps: [],
};

/* Nobody has knocked yet. */
const unvisited: HouseholdHistory = {
  ...history,
  visits: [],
  answered: false,
  pagination: { ...history.pagination, total: 0 },
};

const owed: FollowUp = {
  id: "f1",
  householdId: "h1",
  blockId: "b1",
  blockName: "123",
  unitNumber: "#05-123",
  visitId: null,
  status: "listed",
  author: { id: "u1", name: "Alice", image: null },
  note: "Bring the flyer.",
  dueDate: null,
  doneAt: null,
  doneBy: null,
  listedAt: null,
  listedBy: null,
  deletedAt: null,
  deletedBy: null,
  deleteReason: null,
  waitingSuggestionBy: null,
  createdAt: AT,
};

beforeEach(() => {
  vi.clearAllMocks();
  useRole.mockReturnValue({ userId: "u1", isAdmin: false });
  useOnline.mockReturnValue(true);
  useActiveSession.mockReturnValue(FOLLOW_UP);
});

/* Answers GETs with the unit and everything else with an empty success. */
const serve = (unit: (call: number) => HouseholdHistory | Promise<HouseholdHistory>) => {
  let reads = 0;
  apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
    init?.method === undefined ? Promise.resolve(unit(++reads)) : Promise.resolve({}),
  );
};

/* Where the screen says the door is on the list, with "follow-up" held
   whole in a span of its own: the innermost element holding all the words. */
const saysOnTheList = (_: string, element: Element | null): boolean =>
  element?.textContent === "On the follow-up list" &&
  [...element.children].every((child) => child.textContent !== element.textContent) &&
  element.querySelector(".whole-word")?.textContent === "follow-up";

describe("HouseholdScreen", () => {
  it("names the unit and its block", async () => {
    apiFetch.mockResolvedValue(history);
    render(<HouseholdScreen householdId="h1" />);

    // The unit is the page's heading, so the outline has somewhere to land.
    expect(await screen.findByRole("heading", { level: 1, name: "#05-123" })).toBeInTheDocument();
    expect(screen.getByText("Blk 123, Test Ave")).toBeInTheDocument();
  });

  it("offers a way back in every state, so a failed load is no trap", async () => {
    apiFetch.mockRejectedValue(new Error("Could not load this unit."));
    render(<HouseholdScreen householdId="h1" />);
    expect(screen.getByRole("link", { name: "Back" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/follow-ups");
  });

  it("shows what every member learned, not only the caller's own visit", async () => {
    // A door's history is shared; that is the point of the household split.
    apiFetch.mockResolvedValue(history);
    render(<HouseholdScreen householdId="h1" />);

    expect(await screen.findByText("Asked us to come back")).toBeInTheDocument();
    expect(screen.getAllByText(/Ben Lim/).length).toBeGreaterThan(0);
  });

  it("says in the header who made the latest visit, and with whom", async () => {
    const earlier = history.visits[0];
    if (earlier === undefined) throw new Error("fixture has a visit");
    // Newest first (#160): the first visit is the latest knock.
    apiFetch.mockResolvedValue({
      ...history,
      visits: [
        {
          ...earlier,
          id: "v2",
          member: { id: "u1", name: "Alice Tan", image: null },
          team: {
            id: "t1",
            name: "Alice & Ben",
            members: [{ id: "u2", name: "Ben Lim", image: null }],
          },
        },
        earlier,
      ],
      pagination: { ...history.pagination, total: 2 },
    });
    render(<HouseholdScreen householdId="h1" />);

    expect(await screen.findByText("Last visit by Alice Tan with Ben Lim")).toBeInTheDocument();
  });

  it("has no last-visit line for a unit nobody has visited", async () => {
    apiFetch.mockResolvedValue(unvisited);
    render(<HouseholdScreen householdId="h1" />);

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(screen.queryByText(/Last visit by/)).not.toBeInTheDocument();
  });

  it("asks for the newest page of the unit it was given", async () => {
    apiFetch.mockResolvedValue(history);
    render(<HouseholdScreen householdId="h1" />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/households/h1?limit=20&offset=0");
    });
  });

  it("reports a failure rather than an empty unit, in the server's words", async () => {
    apiFetch.mockRejectedValue(
      new ApiRequestError(404, { error: { code: "not_found", message: "No such unit." } }),
    );
    render(<HouseholdScreen householdId="h1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No such unit.");
  });

  /* #194: fetch's own text is the browser's ("Failed to fetch", "Load failed"). */
  it.each(["Failed to fetch", "Load failed"])(
    "says its own sentence when the unit gets no answer (%s)",
    async (browserWords) => {
      apiFetch.mockRejectedValue(new TypeError(browserWords));
      render(<HouseholdScreen householdId="h1" />);
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Could not load this unit.");
      expect(alert).not.toHaveTextContent(browserWords);
    },
  );

  it("copes with a non-Error failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<HouseholdScreen householdId="h1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this unit.");
  });

  it("lets a member suggest a return visit from the header, not tied to a visit", async () => {
    serve(() => history);
    render(<HouseholdScreen householdId="h1" />);
    const [header] = await screen.findAllByRole("button", { name: "Suggest a return visit" });
    if (header === undefined) throw new Error("expected the header action");
    fireEvent.click(header);
    const sheet = within(screen.getByRole("dialog", { name: "Suggest a return visit, #05-123" }));
    fireEvent.change(sheet.getByLabelText("Why should we go back?"), {
      target: { value: "Call back" },
    });
    fireEvent.click(sheet.getByRole("button", { name: "Send suggestion" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups", {
        method: "POST",
        body: JSON.stringify({
          householdId: "h1",
          visitId: null,
          note: "Call back",
          dueDate: null,
        }),
      });
    });
    await waitFor(() => {
      expect(
        apiFetch.mock.calls.filter(([path]) => path === "/households/h1?limit=20&offset=0"),
      ).toHaveLength(2);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Suggestion sent. An admin will review it.",
    );
  });

  it("lets an admin add the household straight to the list", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    serve(() => history);
    render(<HouseholdScreen householdId="h1" />);
    const [header] = await screen.findAllByRole("button", { name: "Add to follow-up list" });
    if (header === undefined) throw new Error("expected the header action");
    // "follow-" over "up" read as two words at large text (#196).
    expect(within(header).getByText("follow-up")).toHaveClass("whole-word");
    fireEvent.click(header);
    const sheet = within(
      screen.getByRole("dialog", { name: "Add to the follow-up list, #05-123" }),
    );
    fireEvent.change(sheet.getByLabelText("What should the next visit do?"), {
      target: { value: "Bring the flyer" },
    });
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);
    expect(await screen.findByText("Added to the follow-up list.")).toBeInTheDocument();
  });

  it("has an admin list a member's waiting suggestion from the header, not write a second note", async () => {
    // A second note would leave Ben's waiting on a listed door, and
    // dismissing it later would tell him it was declined.
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    const waiting: FollowUp = {
      ...owed,
      id: "s7",
      status: "suggested",
      author: { id: "u2", name: "Ben Lim", image: null },
    };
    serve((call) => ({
      ...history,
      followUps: [call === 1 ? waiting : { ...waiting, status: "listed" }],
    }));
    render(<HouseholdScreen householdId="h1" />);
    const add = await screen.findAllByRole("button", { name: "Add to follow-up list" });
    // The header alone: no visit row offers a note beside the suggestion.
    expect(add).toHaveLength(1);
    const [header] = add;
    if (header === undefined) throw new Error("expected the header action");
    expect(within(header).getByText("follow-up")).toHaveClass("whole-word");
    fireEvent.click(header);
    // The suggestion is read in a sheet before it goes on the list.
    const sheet = within(
      screen.getByRole("dialog", { name: "Add to the follow-up list, #05-123" }),
    );
    expect(sheet.getByText("Bring the flyer.")).toBeVisible();
    const confirm = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups/s7", {
        method: "PATCH",
        body: JSON.stringify({ status: "listed" }),
      });
    });
    expect(apiFetch).not.toHaveBeenCalledWith("/follow-ups", expect.anything());
    expect(await screen.findByRole("status")).toHaveTextContent("Added to the follow-up list.");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    // Re-read: the door is now on the list, and says so instead.
    expect(await screen.findAllByText(saysOnTheList)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Add to follow-up list" })).toBeNull();
  });

  it("tells an admin the household is already on the list rather than offering another note", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    serve(() => ({ ...history, followUps: [owed] }));
    render(<HouseholdScreen householdId="h1" />);
    expect(await screen.findAllByText(saysOnTheList)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Add to follow-up list" })).toBeNull();
  });

  it("says the household is on the list instead of offering a suggestion", async () => {
    serve(() => ({ ...history, followUps: [owed] }));
    render(<HouseholdScreen householdId="h1" />);
    // The header says it, and so does the section holding the note.
    expect(await screen.findAllByText(saysOnTheList)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Suggest a return visit" })).toBeNull();
  });

  it("says whose suggestion is waiting, so nobody suggests the door twice", async () => {
    serve(() => ({
      ...history,
      followUps: [
        { ...owed, status: "suggested", author: { id: "u2", name: "Ben Lim", image: null } },
      ],
    }));
    render(<HouseholdScreen householdId="h1" />);
    expect(await screen.findByText("Suggested by Ben Lim, waiting for review")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Suggest a return visit" })).toBeNull();
  });

  it("closes the add sheet on Cancel", async () => {
    serve(() => history);
    render(<HouseholdScreen householdId="h1" />);
    const [header] = await screen.findAllByRole("button", { name: "Suggest a return visit" });
    if (header === undefined) throw new Error("expected the header action");
    fireEvent.click(header);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("offers a suggestion on each visit row as well as the header", async () => {
    serve(() => history);
    render(<HouseholdScreen householdId="h1" />);
    expect(await screen.findAllByRole("button", { name: "Suggest a return visit" })).toHaveLength(
      2,
    );
  });

  it("re-reads the unit after a note is marked done", async () => {
    serve((call) =>
      call === 1
        ? { ...history, followUps: [owed] }
        : {
            ...history,
            followUps: [
              { ...owed, doneAt: AT, doneBy: { id: "u2", name: "Ben Lim", image: null } },
            ],
          },
    );
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    expect(await screen.findByText(/Done by Ben Lim/)).toBeInTheDocument();
  });

  it("keeps the unit on screen when a re-read fails, and says it may be out of date", async () => {
    serve((call) =>
      call === 1 ? { ...history, followUps: [owed] } : Promise.reject(new TypeError("offline")),
    );
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByText("#05-123")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Could not load this unit. What is shown may be out of date.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    const row = screen.getByText("Marked done. What is shown may be out of date.");
    expect(row.tagName).toBe("P");
    expect(row).toHaveClass("notice-info");
    expect(row).not.toHaveAttribute("role");
    expect(
      row.compareDocumentPosition(screen.getByRole("button", { name: "Mark done" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("lets only the newest of two re-reads land", async () => {
    let releaseFirst: (value: HouseholdHistory) => void = () => undefined;
    serve((call) => {
      if (call === 1) return { ...history, followUps: [owed] };
      if (call === 2) {
        return new Promise<HouseholdHistory>((resolve) => {
          releaseFirst = resolve;
        });
      }
      // Visits are never removed, so the newer read tells itself apart by a name learned since.
      return { ...history, household: { ...history.household, name: "Mrs Lee" }, followUps: [] };
    });
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(await screen.findByText("Mrs Lee")).toBeInTheDocument();
    releaseFirst({ ...history, followUps: [owed] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("Mrs Lee")).toBeInTheDocument();
    expect(screen.queryByText("Mr Tan")).not.toBeInTheDocument();
  });
});

/* What the page's actions said takes focus when the button that opened the
   sheet has gone (#300). A tap focuses no button, so only the sheet's own
   return can do it. */
describe("the page's notice takes focus as the sheet closes (#300)", () => {
  const sendFrom = async (name: string, field: string, send: string) => {
    const [header] = await screen.findAllByRole("button", { name });
    if (header === undefined) throw new Error("expected the header action");
    fireEvent.click(header);
    const sheet = within(screen.getByRole("dialog"));
    fireEvent.change(sheet.getByLabelText(field), { target: { value: "Call back" } });
    const submit = sheet.getByRole("button", { name: send });
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    fireEvent.click(submit);
  };

  it("takes a member's suggestion, once the button became the line that says it waits", async () => {
    const mine: FollowUp = { ...owed, id: "s1", status: "suggested" };
    serve((call) => (call === 1 ? history : { ...history, followUps: [mine] }));
    render(<HouseholdScreen householdId="h1" />);
    await sendFrom("Suggest a return visit", "Why should we go back?", "Send suggestion");

    const line = await screen.findByText("Suggestion sent. An admin will review it.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveAttribute("tabindex", "-1");
    expect(line).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "Suggest a return visit" })).toBeNull();
  });

  it("takes an admin's addition", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    serve((call) => (call === 1 ? history : { ...history, followUps: [owed] }));
    render(<HouseholdScreen householdId="h1" />);
    await sendFrom("Add to follow-up list", "What should the next visit do?", "Add to list");

    const line = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
  });

  it("takes an admin's listing of a waiting suggestion", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    const waiting: FollowUp = {
      ...owed,
      id: "s7",
      status: "suggested",
      author: { id: "u2", name: "Ben Lim", image: null },
    };
    serve((call) => ({
      ...history,
      followUps: [call === 1 ? waiting : { ...waiting, status: "listed" }],
    }));
    render(<HouseholdScreen householdId="h1" />);
    const [header] = await screen.findAllByRole("button", { name: "Add to follow-up list" });
    if (header === undefined) throw new Error("expected the header action");
    fireEvent.click(header);
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    fireEvent.click(confirm);

    const line = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
  });

  it("clears an earlier notice as the button opens, so Cancel returns to the button", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    serve(() => history);
    render(<HouseholdScreen householdId="h1" />);
    await sendFrom("Add to follow-up list", "What should the next visit do?", "Add to list");
    /* The notice taking focus is the last thing the sheet's close does, so the
       member's next move comes after it. */
    const notice = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(notice).toHaveFocus();
    });

    const [header] = screen.getAllByRole("button", { name: "Add to follow-up list" });
    if (header === undefined) throw new Error("expected the header action");
    header.focus();
    fireEvent.click(header);
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(header).toHaveFocus();
    });
  });
  it("clears an earlier notice as Add to follow-up list opens on a waiting suggestion, so Cancel returns to it", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    const waiting: FollowUp = {
      ...owed,
      id: "s7",
      status: "suggested",
      author: { id: "u2", name: "Ben Lim", image: null },
    };
    serve(() => ({ ...history, followUps: [waiting] }));
    render(<HouseholdScreen householdId="h1" />);
    const [header] = await screen.findAllByRole("button", { name: "Add to follow-up list" });
    if (header === undefined) throw new Error("expected the header action");
    fireEvent.click(header);
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    fireEvent.click(confirm);
    const notice = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(notice).toHaveFocus();
    });

    header.focus();
    fireEvent.click(header);
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(header).toHaveFocus();
    });
  });
});

/* A change saved, and every read of the unit after it failing until it heals (#324). */
describe("a saved change whose re-read fails (#324)", () => {
  const OUT = "What is shown may be out of date.";
  let scrollBy: MockInstance<Window["scrollBy"]>;

  beforeEach(() => {
    scrollBy = linesPushDown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function server(unit: HouseholdHistory, refuse = false) {
    const control = {
      saved: false,
      heal: false,
      healed: unit,
      release: (): void => undefined,
    };
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve, reject) => {
          control.release = () => {
            control.saved = true;
            if (refuse) {
              reject(new ApiRequestError(409, { error: { code: "conflict", message: "raw" } }));
            } else {
              resolve({});
            }
          };
        });
      }
      return control.saved && !control.heal
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(control.heal ? control.healed : unit);
    });
    return control;
  }

  async function land(control: { release: () => void }) {
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  /* The row's own line is the plain notice-info one, never the screen's status. */
  const rowLine = () =>
    screen.queryAllByText(new RegExp(`${OUT.replaceAll(".", "\\.")}$`), {
      selector: "p.notice-info",
    });
  const screenLine = () => screen.getByText(/^Could not load this unit\./);
  const withOwed = { ...history, followUps: [owed] };

  it("puts the line after the header's notice and before the panel, and no line on the row for a header action", async () => {
    const control = server({
      ...history,
      followUps: [{ ...owed, doneAt: AT, doneBy: { id: "u2", name: "Ben Lim", image: null } }],
    });
    useRole.mockReturnValue({ userId: "u1", isAdmin: true });
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(
      await screen
        .findAllByRole("button", { name: "Add to follow-up list" })
        .then((all) => at(all, 0)),
    );
    fireEvent.change(screen.getByLabelText("What should the next visit do?"), {
      target: { value: "Call back" },
    });
    const add = screen.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);
    await land(control);

    const sent = await screen.findByText(/added|on the list/i, { selector: "p.notice-success" });
    const line = await waitFor(screenLine);
    const panel = screen.getByRole("region", { name: "What we know about this unit" });
    expect(sent.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/Done by Ben Lim/)).toBeInTheDocument();
    expect(rowLine()).toHaveLength(0);
    expect(sent).toHaveFocus();
  });

  it("re-sends the same read on Try again, and gives focus back to it when the press dropped it", async () => {
    const user = userEvent.setup();
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await waitFor(screenLine);

    let fail: (reason: unknown) => void = () => undefined;
    apiFetch.mockClear();
    apiFetch.mockImplementation(
      () =>
        new Promise<HouseholdHistory>((_resolve, reject) => {
          fail = reject;
        }),
    );
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    expect(apiFetch).toHaveBeenCalledWith(historyPath("h1"));
    await act(async () => {
      fail(new TypeError("offline"));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    });
  });

  it("says the server's own words when the re-read is refused", async () => {
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) return Promise.resolve({});
      return control.saved
        ? Promise.reject(
            new ApiRequestError(404, { error: { code: "not_found", message: "No such unit." } }),
          )
        : Promise.resolve(withOwed);
    });
    await act(async () => {
      control.saved = true;
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await screen.findByText(`No such unit. ${OUT}`)).toBeInTheDocument();
  });

  it("says Loaded. and takes focus there once Try again reads, and the unit is redrawn", async () => {
    const user = userEvent.setup();
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await waitFor(screenLine);

    let answer: (value: HouseholdHistory) => void = () => undefined;
    apiFetch.mockImplementation(
      () =>
        new Promise<HouseholdHistory>((resolve) => {
          answer = resolve;
        }),
    );
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      answer({ ...history, household: { ...history.household, name: "Mrs Lee" }, followUps: [] });
      await Promise.resolve();
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.queryAllByText(new RegExp(OUT))).toHaveLength(0);
    expect(screen.getByText("Mrs Lee")).toBeInTheDocument();
  });

  it("takes the row's line away with a whole read that keeps the row", async () => {
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await waitFor(() => {
      expect(rowLine()).toHaveLength(1);
    });

    control.heal = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Loaded.");
    expect(rowLine()).toHaveLength(0);
    expect(screen.getByText("Bring the flyer.")).toBeInTheDocument();
  });

  it("says nothing on the row after an edit, though the page says it may be out of date", async () => {
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.change(screen.getByLabelText("What should the next visit do?"), {
      target: { value: "Bring two flyers" },
    });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    fireEvent.click(save);
    await land(control);

    await waitFor(screenLine);
    expect(rowLine()).toHaveLength(0);
  });

  it("says nothing on the row for a refusal", async () => {
    const control = server(withOwed, true);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);

    await waitFor(screenLine);
    expect(rowLine()).toHaveLength(0);
  });

  it("gives Mark done its focus back when the press dropped it and the re-read failed", async () => {
    const user = userEvent.setup();
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    const button = await screen.findByRole("button", { name: "Mark done" });
    await pressByKey(user, button);
    await focusDropped();
    await land(control);

    await waitFor(screenLine);
    expect(screen.getByRole("button", { name: "Mark done" })).toHaveFocus();
  });

  it("keeps the pressed button where it was on a tap, and the rows above shift up", async () => {
    const control = server(withOwed);
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }), { detail: 1 });
    await land(control);
    await waitFor(() => {
      expect(rowLine()).toHaveLength(1);
    });
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("shows nothing for a late failure of a read a newer one overtook", async () => {
    let failFirst: (reason: unknown) => void = () => undefined;
    let reads = 0;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) return Promise.resolve({});
      reads += 1;
      if (reads === 1) return Promise.resolve(withOwed);
      if (reads === 2) {
        return new Promise<HouseholdHistory>((_resolve, reject) => {
          failFirst = reject;
        });
      }
      return Promise.resolve({ ...history, followUps: [] });
    });
    render(<HouseholdScreen householdId="h1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Mark done" })).not.toBeInTheDocument();
    });
    await act(async () => {
      failFirst(new TypeError("offline"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryAllByText(new RegExp(OUT))).toHaveLength(0);
    expect(rowLine()).toHaveLength(0);
  });
});

/* A row that leaves above the pressed one in the same read does not move its sentence (#328). */
describe("the sentence of a note whose neighbour above left in the same read (#328)", () => {
  it("is drawn between the notes that stay, by key, after an earlier read failed", async () => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    const notes = [1, 2, 3, 4, 5, 6].map((n) => ({
      ...owed,
      id: `f${String(n)}`,
      note: `Note ${String(n)}`,
    }));
    serve((call) => {
      if (call === 1) return { ...history, followUps: notes };
      if (call === 2) return Promise.reject(new TypeError("offline"));
      return { ...history, followUps: notes.filter((one) => one.id !== "f3" && one.id !== "f4") };
    });
    const user = userEvent.setup();
    render(<HouseholdScreen householdId="h1" />);
    const first = await screen.findAllByRole("button", { name: "Mark done" });
    fireEvent.click(at(first, 2));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    const marks = screen.getAllByRole("button", { name: "Mark done" });
    expect(marks).toHaveLength(6);
    await pressByKey(user, at(marks, 3));

    const line = await screen.findByText("Marked done.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    const item = line.closest("li");
    expect(item?.previousElementSibling).toHaveTextContent("Note 2");
    expect(item?.nextElementSibling).toHaveTextContent("Note 5");
  });
});

/* A failed re-read answers the control that led to it, not one whose sheet was cancelled or whose save failed (#355). */
describe("whose press a failed re-read gives focus back to (#355)", () => {
  const suggestion: FollowUp = { ...owed, status: "suggested" };

  beforeEach(() => {
    useRole.mockReturnValue({ userId: "admin", isAdmin: true });
    useActiveSession.mockReturnValue(null);
  });

  /* The first `refused` changes fail to save; the re-read after one that saves fails when told to. */
  function server(followUps: FollowUp[], refused = 0) {
    const control = { reading: false, fail: (): void => undefined };
    let changes = 0;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        changes += 1;
        return changes > refused
          ? Promise.resolve({})
          : Promise.reject(new TypeError("Failed to fetch"));
      }
      if (changes <= refused) return Promise.resolve({ ...history, followUps });
      control.reading = true;
      return new Promise((_resolve, reject) => {
        control.fail = () => {
          reject(new TypeError("offline"));
        };
      });
    });
    return control;
  }

  const closed = () =>
    waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

  async function failsOnBlankPage(
    user: ReturnType<typeof userEvent.setup>,
    control: ReturnType<typeof server>,
  ) {
    await closed();
    await waitFor(() => {
      expect(control.reading).toBe(true);
    });
    await user.click(document.body);
    expect(document.body).toHaveFocus();
    await act(async () => {
      control.fail();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText(/^Could not load this unit\./)).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  }

  it("is not a cancelled Dismiss after the header's Add to follow-up list", async () => {
    const user = userEvent.setup();
    const control = server([suggestion]);
    render(<HouseholdScreen householdId="h1" />);
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));
    await user.click(await screen.findByRole("button", { name: "Keep it" }));
    await closed();

    await user.click(screen.getByRole("button", { name: "Add to follow-up list" }));
    const add = within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Add to list",
    });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    await failsOnBlankPage(user, control);
  });

  it("is not a Mark done that failed to save after an Edit that did", async () => {
    const user = userEvent.setup();
    const control = server([owed], 1);
    render(<HouseholdScreen householdId="h1" />);
    await user.click(await screen.findByRole("button", { name: "Mark done" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText("What should the next visit do?"), " twice");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await failsOnBlankPage(user, control);
  });

  /* Two notes pressed in turn, each change and re-read answered by the test. */
  async function pressBoth() {
    const saves = new Map<string, { land: () => void; refuse: () => void }>();
    const reads: { land: () => void; fail: () => void }[] = [];
    const unit = { ...history, followUps: [owed, { ...owed, id: "f2", note: "Second note." }] };
    let opened = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === undefined && !opened) {
        opened = true;
        return Promise.resolve(unit);
      }
      return new Promise((resolve, reject) => {
        if (init?.method === undefined) {
          reads.push({
            land: () => {
              resolve(unit);
            },
            fail: () => {
              reject(new TypeError("offline"));
            },
          });
          return;
        }
        saves.set(path, {
          land: () => {
            resolve({});
          },
          refuse: () => {
            reject(new ApiRequestError(409, { error: { code: "conflict", message: "Changed" } }));
          },
        });
      });
    });
    const user = userEvent.setup();
    render(<HouseholdScreen householdId="h1" />);
    const [first, second] = await screen.findAllByRole("button", { name: "Mark done" });
    if (first === undefined || second === undefined) throw new Error("two notes expected");
    await user.click(first);
    await focusDropped();
    await user.click(second);
    await focusDropped();
    const answer = async (step: (() => void) | undefined) => {
      if (step === undefined) throw new Error("nothing to answer");
      await act(async () => {
        step();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
    return {
      user,
      second,
      answer,
      reads,
      one: saves.get("/follow-ups/f1"),
      two: saves.get("/follow-ups/f2"),
    };
  }

  it.each(["the second note's", "the first note's"])(
    "is the second of two notes pressed, when %s change saves first",
    async (which) => {
      const { second, answer, reads, one, two } = await pressBoth();
      for (const save of which === "the second note's" ? [two, one] : [one, two]) {
        await answer(save?.land);
      }
      expect(document.body).toHaveFocus();
      await answer(reads.at(-1)?.fail);
      expect(second).toHaveFocus();
    },
  );

  it("is not a refused Mark done whose own re-read landed, after the first note's saves", async () => {
    const { user, answer, reads, one, two } = await pressBoth();
    await answer(two?.refuse);
    await answer(reads.at(-1)?.land);
    await user.click(document.body);
    expect(document.body).toHaveFocus();
    await answer(one?.land);
    await answer(reads.at(-1)?.fail);
    expect(document.body).toHaveFocus();
  });
});
