import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { PanelNote } from "@/components/ui/list-note";
import { SheetPresence } from "@/components/ui/sheet";
import type { FollowUp, HouseholdHistory } from "@/generated/types.gen";
import type * as ApiClientModule from "@/lib/api-client";
import { ApiRequestError } from "@/lib/api-client";
import { historyPath } from "@/lib/households/history-pages";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

const { useActiveSession } = vi.hoisted(() => ({ useActiveSession: vi.fn() }));
vi.mock("@/lib/hooks/use-active-session", () => ({ useActiveSession }));

const AT = "2026-03-14T11:00:00.000Z";

const history: HouseholdHistory = {
  household: {
    id: "h1",
    blockId: "b1",
    unitNumber: "#05-123",
    name: "Mr Tan",
    contact: null,
    religion: null,
    createdAt: AT,
    updatedAt: AT,
  },
  block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
  visits: [],
  answered: true,
  pagination: { limit: 20, offset: 0, total: 0, hasMore: false },
  followUps: [],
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

/* Answers a read of the unit from `read`, and any write with an empty success. */
const serve = (read: (call: number) => HouseholdHistory | Promise<HouseholdHistory>) => {
  let reads = 0;
  apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
    init?.method === undefined ? Promise.resolve(read(++reads)) : Promise.resolve({}),
  );
};

function Opener({ onChanged = vi.fn(), above }: { onChanged?: () => void; above?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        History
      </button>
      <SheetPresence>
        {open ? (
          <HouseholdHistorySheet
            householdId="h1"
            door="Blk 123 · #05-123"
            onClose={() => {
              setOpen(false);
            }}
            onChanged={onChanged}
            above={above}
          />
        ) : null}
      </SheetPresence>
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useRole.mockReturnValue({ userId: "u9", isAdmin: true });
  useOnline.mockReturnValue(true);
  useActiveSession.mockReturnValue(null);
});

describe("HouseholdHistorySheet", () => {
  it("opens as a panel named for the door, and reads that unit's history", async () => {
    let release: (value: HouseholdHistory) => void = () => undefined;
    serve(
      () =>
        new Promise<HouseholdHistory>((resolve) => {
          release = resolve;
        }),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));

    const panel = await screen.findByRole("dialog", { name: "History of Blk 123 · #05-123" });
    expect(panel).toHaveAttribute("data-presentation", "panel");
    expect(within(panel).getByText("Loading…")).toBeInTheDocument();
    release({ ...history, followUps: [owed] });
    expect(await within(panel).findByText("Mr Tan")).toBeInTheDocument();
    expect(within(panel).getByText("Bring the flyer.")).toBeInTheDocument();
    expect(String(apiFetch.mock.calls[0]?.[0])).toContain("/households/h1");
  });

  it("says when the unit could not be read, and reads it again on request", async () => {
    let fail = true;
    serve(() => {
      if (fail) throw new TypeError("offline");
      return history;
    });
    apiFetch.mockImplementationOnce(() => Promise.reject(new TypeError("offline")));
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this unit.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Mr Tan")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says the server's own words when the first read is refused, and offers Try again", async () => {
    apiFetch.mockImplementation(() =>
      Promise.reject(
        new ApiRequestError(404, { error: { code: "not_found", message: "No such unit." } }),
      ),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No such unit.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("says the server's own words when a read after a change is refused", async () => {
    serve((call) =>
      call === 1
        ? { ...history, followUps: [owed] }
        : Promise.reject(
            new ApiRequestError(404, { error: { code: "not_found", message: "No such unit." } }),
          ),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));

    expect(await within(screen.getByRole("dialog")).findByRole("status")).toHaveTextContent(
      "No such unit. What is shown may be out of date.",
    );
  });

  it("reads again after a change, and tells the screen under it", async () => {
    const onChanged = vi.fn();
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
    render(<Opener onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));

    expect(await screen.findByText(/Done by Ben Lim/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("keeps the history on screen when a read after a change fails, and says so in the panel", async () => {
    serve((call) =>
      call === 1 ? { ...history, followUps: [owed] } : Promise.reject(new TypeError("offline")),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    const panel = screen.getByRole("dialog");
    expect(screen.getByText("Mr Tan")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await within(panel).findByRole("status")).toHaveTextContent(
      "Could not load this unit. What is shown may be out of date.",
    );
    expect(within(panel).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    const row = within(panel).getByText("Marked done. What is shown may be out of date.");
    expect(row).toHaveClass("notice-info");
    expect(row).not.toHaveAttribute("role");
  });

  it("lets only the newest of two reads land, though the older one answers late", async () => {
    let late: (value: HouseholdHistory) => void = () => undefined;
    serve((call) => {
      if (call === 1) return { ...history, followUps: [owed] };
      if (call === 2) {
        return new Promise<HouseholdHistory>((resolve) => {
          late = resolve;
        });
      }
      return { ...history, household: { ...history.household, name: "Mrs Lee" }, followUps: [] };
    });
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(await screen.findByText("Mrs Lee")).toBeInTheDocument();

    late({ ...history, followUps: [owed] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("Mrs Lee")).toBeInTheDocument();
  });

  it("shows the unit's own line after the list's, before the unit, each Try again on its own read", async () => {
    const retryList = vi.fn(() => Promise.resolve());
    serve((call) =>
      call === 1 ? { ...history, followUps: [owed] } : Promise.reject(new TypeError("offline")),
    );
    render(
      <Opener
        above={
          <PanelNote
            note={{ kind: "failed", read: "reload", message: "raw", n: 1 }}
            onRetry={retryList}
          />
        }
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    const panel = screen.getByRole("dialog");
    const own = await within(panel).findByText(
      "Could not load this unit. What is shown may be out of date.",
    );
    const list = within(panel).getByText("The list behind this panel could not be read again.");
    const section = within(panel).getByRole("region", { name: "What we know about this unit" });
    expect(list.compareDocumentPosition(own) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(own.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const [listRetry, ownRetry] = within(panel).getAllByRole("button", { name: "Try again" });
    if (listRetry === undefined || ownRetry === undefined) throw new Error("two retries");
    apiFetch.mockClear();
    fireEvent.click(listRetry);
    expect(retryList).toHaveBeenCalledTimes(1);
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(ownRetry);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(historyPath("h1"));
    });
  });

  it("gives focus back to Try again when a failed read leaves the press's focus dropped, and to Loaded. when it reads", async () => {
    const user = userEvent.setup();
    let reads = 0;
    let fail: (reason: unknown) => void = () => undefined;
    let answer: (value: HouseholdHistory) => void = () => undefined;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) return Promise.resolve({});
      reads += 1;
      if (reads === 1) return Promise.resolve({ ...history, followUps: [owed] });
      if (reads === 2) return Promise.reject(new TypeError("offline"));
      return new Promise<HouseholdHistory>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    });
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    const panel = screen.getByRole("dialog");
    await within(panel).findByText(/^Could not load this unit\./);

    await pressByKey(user, within(panel).getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      fail(new TypeError("offline"));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(within(panel).getByRole("button", { name: "Try again" })).toHaveFocus();
    });

    await pressByKey(user, within(panel).getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      answer({ ...history, household: { ...history.household, name: "Mrs Lee" }, followUps: [] });
      await Promise.resolve();
    });
    expect(within(panel).getByText("Loaded.")).toHaveFocus();
    expect(within(panel).getByText("Mrs Lee")).toBeInTheDocument();
    expect(within(panel).queryByText(/may be out of date/)).toBeNull();
  });

  it("says nothing for a late failure of a read a newer one overtook", async () => {
    let failLate: (reason: unknown) => void = () => undefined;
    serve((call) => {
      if (call === 1) return { ...history, followUps: [owed] };
      if (call === 2) {
        return new Promise<HouseholdHistory>((_resolve, reject) => {
          failLate = reject;
        });
      }
      return { ...history, household: { ...history.household, name: "Mrs Lee" }, followUps: [] };
    });
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(await screen.findByText("Mrs Lee")).toBeInTheDocument();

    await act(async () => {
      failLate(new TypeError("offline"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText(/may be out of date/)).toBeNull();
  });

  it("closes on Escape and gives focus back to the button that opened it", async () => {
    const user = userEvent.setup();
    serve(() => history);
    render(<Opener />);
    const opener = screen.getByRole("button", { name: "History" });
    await user.click(opener);
    await screen.findByText("Mr Tan");

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(opener).toHaveFocus();
  });

  it("closes from its Close button", async () => {
    const user = userEvent.setup();
    serve(() => history);
    render(<Opener />);
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByText("Mr Tan");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
});

/* Inside the panel, what was erased or added from it ends on its own notice
   (#300): the sheet that took it there closes as the button it opened from
   goes. A tap focuses nothing, so only the return can do it. */
describe("a notice inside the panel takes focus (#300)", () => {
  const visited: HouseholdHistory = {
    ...history,
    visits: [
      {
        id: "v1",
        householdId: "h1",
        sessionId: "s1",
        member: { id: "u2", name: "Ben Lim", image: null },
        team: null,
        interestLevel: "high",
        description: "Keen",
        clientCreatedAt: AT,
        createdAt: AT,
        updatedAt: AT,
      },
    ],
    pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
  };

  it("lands on Erased. after the unit's data is erased", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      Promise.resolve(init?.method === undefined ? visited : { id: "r1" }),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("dialog", { name: "History of Blk 123 · #05-123" });
    fireEvent.click(await within(panel).findByRole("button", { name: "Erase this unit's data…" }));
    fireEvent.click(screen.getByRole("button", { name: "Erase" }));

    const notice = await within(panel).findByText("Erased.");
    await waitFor(() => {
      expect(notice).toHaveFocus();
    });
  });

  it("lands on the notice after an addition made from a visit's row", async () => {
    let added = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      if (init?.method !== undefined) {
        added = true;
        return Promise.resolve({});
      }
      return Promise.resolve(added ? { ...visited, followUps: [owed] } : visited);
    });
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("dialog", { name: "History of Blk 123 · #05-123" });
    fireEvent.click(await within(panel).findByRole("button", { name: "Add to follow-up list" }));
    const sheet = within(screen.getByRole("dialog", { name: /Add to the follow-up list/ }));
    fireEvent.change(sheet.getByLabelText("What should the next visit do?"), {
      target: { value: "Bring the flyer" },
    });
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);

    const notice = await within(panel).findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(notice).toHaveFocus();
    });
    expect(within(panel).queryByRole("button", { name: "Add to follow-up list" })).toBeNull();
  });
});

/* WebKit's tap on a button focuses nothing in it, and goes to its nearest focusable ancestor: the
   panel. The sheet that closes gives focus back to the panel, and the sentence still takes it (D-350-3). */
describe("a row removed inside the panel by a tap (#350)", () => {
  it("moves focus from the panel to the sentence that replaces the row", async () => {
    serve((call) => ({ ...history, followUps: call === 1 ? [owed] : [] }));
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("dialog", { name: "History of Blk 123 · #05-123" });
    const remove = await within(panel).findByRole("button", { name: "Remove from list" });
    panel.focus();
    fireEvent.click(remove);
    fireEvent.change(await screen.findByLabelText("Why take it off the list?"), {
      target: { value: "Moved away" },
    });
    const confirm = within(screen.getByRole("dialog", { name: /Remove/ })).getByRole("button", {
      name: "Remove from list",
    });
    fireEvent.click(confirm);

    const line = await within(panel).findByText("Removed from the list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
  });

  /* The sentence is focused without a scroll; the sheet body's focus scroll clears the sentence by
     the nav and would pull a tap near the panel's top, or a member who has scrolled, back to it. */
  it.each([
    ["with no wheel", false],
    ["after a wheel on the panel during the re-read", true],
  ])("brings no sentence into view by the sheet body's own scroll, %s", async (_name, wheel) => {
    serve((call) => ({ ...history, followUps: call === 1 ? [owed] : [] }));
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("dialog", { name: "History of Blk 123 · #05-123" });
    const remove = await within(panel).findByRole("button", { name: "Remove from list" });
    panel.focus();
    fireEvent.click(remove);
    fireEvent.change(await screen.findByLabelText("Why take it off the list?"), {
      target: { value: "Moved away" },
    });
    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    fireEvent.click(
      within(screen.getByRole("dialog", { name: /Remove/ })).getByRole("button", {
        name: "Remove from list",
      }),
    );
    if (wheel) fireEvent.wheel(panel);

    const line = await within(panel).findByText("Removed from the list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(scrolled.mock.contexts).not.toContain(line);
    scrolled.mockRestore();
  });
});
