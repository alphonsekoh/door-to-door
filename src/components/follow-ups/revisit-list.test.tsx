import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LINE_HEIGHT, linesPushDown } from "@/components/ui/lines-push-down";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { RevisitList } from "@/components/follow-ups/revisit-list";
import type { ActiveSession, FollowUp, RevisitEntry } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { noteRevisits, writer } = vi.hoisted(() => {
  const note = vi.fn();
  return { noteRevisits: note, writer: { current: note } };
});
vi.mock("@/components/sync/local-copy-writer", () => ({
  useLocalCopyWriter: () => ({ noteRevisits: writer.current }),
}));

const { useThreadCache } = vi.hoisted(() => ({ useThreadCache: vi.fn() }));
vi.mock("@/components/sync/thread-cache", () => ({ useThreadCache }));

const STAMP = "2026-10-20T10:00:00.000Z";

const ACTIVE = {
  session: {
    id: "s1",
    title: "Follow-up",
    kind: "follow_up",
    status: "active",
    startedAt: STAMP,
    endedAt: null,
    createdBy: { id: "a1", name: "Admin", image: null },
    createdAt: STAMP,
  },
  blocks: [],
  picks: [],
} satisfies ActiveSession;

const block = (id: string, name: string) => ({
  id,
  name,
  street: "Ang Mo Kio Ave 3",
  postalCode: null,
  createdAt: STAMP,
});

function note(id: string, over: Partial<FollowUp> = {}): FollowUp {
  return {
    id,
    householdId: "h1",
    blockId: "b1",
    blockName: "123",
    unitNumber: "#05-123",
    visitId: null,
    status: "listed",
    author: { id: "a1", name: "Admin", image: null },
    note: `Note ${id}`,
    dueDate: null,
    doneAt: null,
    doneBy: null,
    listedAt: STAMP,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: STAMP,
    ...over,
  };
}

type EntryOptions = {
  blockId?: string;
  blockName?: string;
  notes?: FollowUp[];
  name?: string | null;
  visited?: boolean;
  interest?: "high" | null;
};

function entry(
  unitNumber: string,
  {
    blockId = "b1",
    blockName = "123",
    notes = [note(`n${unitNumber}`)],
    name = "Mr Tan",
    visited = false,
    interest = "high",
  }: EntryOptions = {},
): RevisitEntry {
  const householdId = `h${unitNumber}`;
  return {
    household: {
      id: householdId,
      blockId,
      unitNumber,
      name,
      contact: null,
      religion: null,
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    block: block(blockId, blockName),
    notes,
    latestVisit:
      interest === null
        ? null
        : {
            id: `v${unitNumber}`,
            householdId,
            sessionId: "s0",
            member: { id: "u2", name: "Ben", image: null },
            team: null,
            interestLevel: interest,
            description: "",
            clientCreatedAt: STAMP,
            createdAt: STAMP,
            updatedAt: STAMP,
          },
    visitedInSession: visited,
  };
}

const list = (data: RevisitEntry[]) => ({ data });

/* Every scroll from here on, and where focus was at each. */
function watchScrolls() {
  const focusAtScroll: (Element | null)[] = [];
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {
    focusAtScroll.push(document.activeElement);
  });
  onTestFinished(() => {
    scrolled.mockRestore();
  });
  return { scrolled, focusAtScroll };
}

beforeEach(() => {
  vi.clearAllMocks();
  useThreadCache.mockReturnValue({ threads: [], noteRead: vi.fn() });
  useOnline.mockReturnValue(true);
  useRole.mockReturnValue({ userId: "u1", isAdmin: false });
  writer.current = noteRevisits;
});

/* The session picked the household the day before it started, and its note
   was marked done an hour in: on the list, Done, and the member's to reopen. */
const PICKED = { ...ACTIVE, picks: [{ householdId: "h1", addedAt: "2026-10-19T10:00:00.000Z" }] };
const DONE_TONIGHT = "2026-10-20T11:00:00.000Z";

describe("RevisitList", () => {
  it("reads the session's list and keeps it on the phone for the offline shell", async () => {
    const data = [entry("#05-123")];
    apiFetch.mockResolvedValue(list(data));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/revisits");
    /* The copy is written from an effect after the list is drawn (D-313-1). */
    await waitFor(() => {
      expect(noteRevisits).toHaveBeenCalledWith(ACTIVE, data);
    });
  });

  it("fills the phone's threads from the list it read, and from nothing before it", async () => {
    const data = [entry("#05-123")];
    apiFetch.mockResolvedValue(list(data));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(useThreadCache).toHaveBeenCalledWith({
      outingId: "s1",
      revisits: null,
      preload: true,
    });
    await screen.findByText("#05-123");
    expect(useThreadCache).toHaveBeenLastCalledWith({
      outingId: "s1",
      revisits: data,
      preload: true,
    });
  });

  it("groups households by block, each with a way into its block", async () => {
    apiFetch.mockResolvedValue(
      list([
        entry("#05-123"),
        entry("#06-201"),
        entry("#01-01", { blockId: "b2", blockName: "125" }),
      ]),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    await screen.findByText("#05-123");
    const links = screen.getAllByRole("link", { name: "Open block" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/blocks/b1", "/blocks/b2"]);
    expect(screen.getByText("Blk 125")).toBeInTheDocument();
  });

  it("opens the block with the unit filled in from each household", async () => {
    apiFetch.mockResolvedValue(list([entry("#05-123")]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const row = (await screen.findByText("#05-123")).closest("a");
    expect(row).toHaveAttribute("href", "/blocks/b1?unit=%2305-123");
    expect(row).toHaveTextContent("Mr Tan");
    expect(row).toHaveTextContent("High");
    expect(row).toHaveTextContent("Note n#05-123");
  });

  it("says when nobody has given a name, and shows no interest for a door never visited", async () => {
    apiFetch.mockResolvedValue(list([entry("#05-123", { name: null, interest: null })]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const row = (await screen.findByText("#05-123")).closest("a");
    expect(row).toHaveTextContent("Name not known");
    expect(row).not.toHaveTextContent("High");
  });

  it("marks a due date, or Overdue in words", async () => {
    apiFetch.mockResolvedValue(
      list([
        entry("#05-123", { notes: [note("a", { dueDate: new Date(2099, 0, 5).toISOString() })] }),
        entry("#06-201", { notes: [note("b", { dueDate: "2020-01-01T00:00:00.000Z" })] }),
      ]),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByText("Due 5 Jan 2099")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });

  it("counts progress and marks visited and done households", async () => {
    apiFetch.mockResolvedValue(
      list([
        entry("#05-123"),
        entry("#06-201", { visited: true }),
        entry("#07-301", { notes: [note("c", { doneAt: STAMP })] }),
      ]),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByText("2 of 3 visited or done")).toBeInTheDocument();
    expect(screen.getByText("Visited")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    // Nothing left to mark on a household already done; each names its door.
    expect(screen.getAllByRole("button", { name: /^Mark done/ }).map((b) => b.textContent)).toEqual(
      ["Mark done, #05-123", "Mark done, #06-201"],
    );
  });

  it("marks every outstanding note done with one tap's worth of requests, then re-reads", async () => {
    const owed = entry("#05-123", { notes: [note("a"), note("b"), note("c", { doneAt: STAMP })] });
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      Promise.resolve(init?.method === "PATCH" ? {} : list([owed])),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => {
      expect(apiFetch.mock.calls.filter(([path]) => path === "/sessions/s1/revisits")).toHaveLength(
        2,
      );
    });
    const patches = apiFetch.mock.calls.filter(([, init]) => init !== undefined);
    expect(patches).toEqual([
      ["/follow-ups/a", { method: "PATCH", body: JSON.stringify({ done: true }) }],
      ["/follow-ups/b", { method: "PATCH", body: JSON.stringify({ done: true }) }],
    ]);
  });

  it("says why a Mark done failed, in its row", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      init?.method === "PATCH"
        ? Promise.reject(
            new ApiRequestError(409, { error: { code: "not_on_follow_up_list", message: "raw" } }),
          )
        : Promise.resolve(list([entry("#05-123")])),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You can mark this done during a follow-up session that includes this household.",
    );
  });

  /* Disabled while it saves, the row's button loses focus to the page
     (#221). Held until it has, as a real refusal is (D-208-6). */
  it("gives focus back to the row's Mark done after a refusal", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      init?.method === "PATCH"
        ? new Promise((_, reject) => {
            refuse = reject;
          })
        : Promise.resolve(list([entry("#05-123")])),
    );
    const user = userEvent.setup();
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Saving…" });
    await focusDropped();

    const { scrolled, focusAtScroll } = watchScrolls();
    refuse(new TypeError("Failed to fetch"));
    const alert = await screen.findByRole("alert");
    expect(button).toHaveFocus();
    expect(alert).not.toHaveFocus();
    // Back on Mark done before the two are brought into view (D-208-4).
    expect(scrolled.mock.contexts).toEqual([alert.parentElement]);
    expect(focusAtScroll).toEqual([button]);
  });

  /* The failure, drawn above Mark done, pushed it under the install banner
     floating on the nav, and nothing brought it back (#232). */
  it("brings a failure and the Mark done it pushed down into view together, clear of the nav", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      init?.method === "PATCH"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(list([entry("#05-123")])),
    );
    const { scrolled } = watchScrolls();
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    // Nothing moves as the list is read (D-213-3).
    expect(scrolled).not.toHaveBeenCalled();
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    const controls = alert.parentElement;
    expect(controls).toContainElement(button);
    // No Save docks on the session screen, so the nav's room alone (D-195-1).
    expect(controls).toHaveClass("scroll-clear-nav");
    expect(scrolled.mock.contexts).toEqual([controls]);
    expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
  });

  it("re-reads the list when one of a household's notes closes and the next is refused", async () => {
    // An admin removed the second note meanwhile: the first one is done all the same.
    const owed = entry("#05-123", { notes: [note("a"), note("b")] });
    const closed = entry("#05-123", { notes: [note("a", { doneAt: STAMP })] });
    let reads = 0;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return path === "/follow-ups/a"
          ? Promise.resolve({})
          : Promise.reject(new ApiRequestError(404, undefined));
      }
      reads += 1;
      return Promise.resolve(list([reads === 1 ? owed : closed]));
    });
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));

    expect(await screen.findByText("1 of 1 visited or done")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mark done/ })).toBeNull();
    expect(reads).toBe(2);
  });

  it("cannot mark anything done offline", async () => {
    useOnline.mockReturnValue(false);
    apiFetch.mockResolvedValue(list([entry("#05-123")]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByRole("button", { name: "Mark done, #05-123" })).toBeDisabled();
  });

  it("reopens a Done household's notes, then reads the list again", async () => {
    const done = entry("#05-123", {
      visited: true,
      notes: [note("a", { doneAt: DONE_TONIGHT }), note("b", { doneAt: DONE_TONIGHT })],
    });
    const reopened = entry("#05-123", { visited: true, notes: [note("a"), note("b")] });
    let reads = 0;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") return Promise.resolve({});
      reads += 1;
      return Promise.resolve(list([reads === 1 ? done : reopened]));
    });
    render(<RevisitList active={PICKED} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen, #05-123" }));

    // Visited now, not Done, and still counted.
    expect(await screen.findByRole("button", { name: "Mark done, #05-123" })).toBeInTheDocument();
    expect(screen.getByText("Visited")).toBeInTheDocument();
    expect(screen.getByText("1 of 1 visited or done")).toBeInTheDocument();
    expect(apiFetch.mock.calls.filter(([, init]) => init !== undefined)).toEqual([
      ["/follow-ups/a", { method: "PATCH", body: JSON.stringify({ done: false }) }],
      ["/follow-ups/b", { method: "PATCH", body: JSON.stringify({ done: false }) }],
    ]);
  });

  it("says a member's reopen waits on a suggestion at the door, instead of offering it", async () => {
    const waiting = { id: "u2", name: "Ann Lee", image: null };
    apiFetch.mockResolvedValue(
      list([
        entry("#05-123", {
          notes: [note("a", { doneAt: DONE_TONIGHT, waitingSuggestionBy: waiting })],
        }),
      ]),
    );
    render(<RevisitList active={PICKED} tick={1} isAdmin={false} />);
    expect(
      await screen.findByText(
        "Ann's suggestion for this door is waiting for an admin. Ask an admin to review it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reopen/ })).toBeNull();
  });

  it("lets an admin reopen there, and says the suggestion goes on the list too", async () => {
    useRole.mockReturnValue({ userId: "a1", isAdmin: true });
    const waiting = { id: "u2", name: "Ann Lee", image: null };
    apiFetch.mockResolvedValue(
      list([
        entry("#05-123", {
          notes: [note("a", { doneAt: DONE_TONIGHT, waitingSuggestionBy: waiting })],
        }),
      ]),
    );
    render(<RevisitList active={PICKED} tick={1} isAdmin />);
    expect(await screen.findByRole("button", { name: "Reopen, #05-123" })).toBeInTheDocument();
    expect(
      screen.getByText("Reopening also adds Ann's suggestion to the list."),
    ).toBeInTheDocument();
  });

  /* The same drop after a change that worked (#233, D-208-6). */
  it.each([
    ["Mark done", ACTIVE, entry("#05-123")],
    ["Reopen", PICKED, entry("#05-123", { notes: [note("a", { doneAt: DONE_TONIGHT })] })],
  ])("gives focus back to the row's %s after it worked", async (label, session, shown) => {
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      init?.method === "PATCH"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve(list([shown])),
    );
    const user = userEvent.setup();
    render(<RevisitList active={session} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: `${label}, #05-123` });
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Saving…" });
    await focusDropped();

    finish({});
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    expect(button).toHaveFocus();
  });

  it("says a refused reopen once, and reads the list again", async () => {
    const done = entry("#05-123", { notes: [note("a", { doneAt: DONE_TONIGHT })] });
    let reads = 0;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return Promise.reject(
          new ApiRequestError(409, { error: { code: "follow_up_exists", message: "raw" } }),
        );
      }
      reads += 1;
      return Promise.resolve(list([done]));
    });
    render(<RevisitList active={PICKED} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen, #05-123" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not reopened.");
    await waitFor(() => {
      expect(reads).toBe(2);
    });
  });

  it("offers no reopen for a Done household the viewer could not reopen", async () => {
    // Off the running session's list as this phone knows it: the server would refuse.
    apiFetch.mockResolvedValue(
      list([entry("#05-123", { notes: [note("a", { doneAt: DONE_TONIGHT })] })]),
    );
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByText("Done")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("tells a member who adds households, and how to check again", async () => {
    apiFetch.mockResolvedValue(list([]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(await screen.findByText("No households on the list yet.")).toBeInTheDocument();
    expect(
      screen.getByText("An admin adds households to this session. Tap Refresh to check again."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/of 0 visited/)).toBeNull();
  });

  it("takes an admin to the session's page to add households instead", async () => {
    apiFetch.mockResolvedValue(list([]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin />);
    expect(
      await screen.findByRole("link", { name: "Add households to this session" }),
    ).toHaveAttribute("href", "/admin/sessions/s1");
  });

  it("keeps a failed read to itself, with a way to try again", async () => {
    apiFetch.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(list([]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the follow-up list. Check your signal.");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No households on the list yet.")).toBeInTheDocument();
    await waitFor(() => {
      expect(noteRevisits).toHaveBeenCalledTimes(1);
    });
  });

  it("writes the list through the writer the member's load brings, with no second read", async () => {
    /* The writer writes nothing until the session has named the member, and
       it changes then, while the first read may still be out (#313). */
    let late: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    );
    const { rerender } = render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    const named = vi.fn();
    writer.current = named;
    rerender(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const data = [entry("#05-123")];
    late(list(data));
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    await waitFor(() => {
      expect(named).toHaveBeenCalledWith(ACTIVE, data);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);

    const later = vi.fn();
    writer.current = later;
    rerender(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    expect(later).toHaveBeenCalledWith(ACTIVE, data);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("re-reads with each tick, but not while a read is out", async () => {
    let late: (value: unknown) => void = () => undefined;
    apiFetch
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            late = resolve;
          }),
      )
      .mockResolvedValue(list([]));
    const { rerender } = render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    rerender(<RevisitList active={ACTIVE} tick={2} isAdmin={false} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    late(list([entry("#05-123")]));
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    rerender(<RevisitList active={ACTIVE} tick={3} isAdmin={false} />);
    expect(await screen.findByText("No households on the list yet.")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("says the failure of the read a tick came due behind, without a second read", async () => {
    let fail: (reason: unknown) => void = () => undefined;
    apiFetch
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      )
      .mockResolvedValue(list([]));
    const { rerender } = render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    rerender(<RevisitList active={ACTIVE} tick={2} isAdmin={false} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    fail(new TypeError("late"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});

describe("a read that fails after the list was shown (#301)", () => {
  it("keeps the rows and says nothing when a tick's read fails", async () => {
    apiFetch.mockResolvedValueOnce(list([entry("#05-123")])).mockRejectedValue(new TypeError("x"));
    const { rerender } = render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const unit = await screen.findByText("#05-123");

    rerender(<RevisitList active={ACTIVE} tick={2} isAdmin={false} />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByText("#05-123")).toBe(unit);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the row after a Mark done whose re-read fails, says so and gives focus back to Mark done", async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => undefined;
    let failRead = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return new Promise((resolve) => {
          finish = resolve;
        });
      }
      return failRead
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(list([entry("#05-123")]));
    });
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    await pressByKey(user, button);
    await focusDropped();

    failRead = true;
    await act(async () => {
      finish({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Could not load the follow-up list. Check your signal. What is shown may be out of date.",
    );
    expect(screen.getByText("#05-123")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark done, #05-123" })).toHaveFocus();

    let answer: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      answer(list([entry("#05-123")]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
  });
});

/* A change that saved, then a re-read that failed: the row says so (D-315-5). */
describe("a saved change whose re-read fails (#315)", () => {
  const SAID = "Marked done. What is shown may be out of date.";

  beforeEach(() => {
    // jsdom lays nothing out: every box is on screen.
    const boxes = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 100, 100, 40));
    onTestFinished(() => {
      boxes.mockRestore();
    });
  });

  /* The change saves when the test says; every read after it fails, until `heal`. */
  function serve(entries: RevisitEntry[], healed: RevisitEntry[] = entries) {
    const control = { saved: false, heal: false, release: (): void => undefined };
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return new Promise((resolve) => {
          control.release = () => {
            control.saved = true;
            resolve({});
          };
        });
      }
      return control.saved && !control.heal
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(list(control.heal ? healed : entries));
    });
    return control;
  }

  async function land(control: { release: () => void }) {
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("says it just above Mark done, a plain line, with the row and focus where they were", async () => {
    const user = userEvent.setup();
    const control = serve([entry("#05-123")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    await pressByKey(user, button);
    await focusDropped();
    await land(control);

    const line = await screen.findByText(SAID);
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
    expect(line.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("#05-123")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark done, #05-123" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("What is shown may be out of date.");
  });

  it("says a reopen the same way, on a Done household that offers nothing else", async () => {
    const user = userEvent.setup();
    const done = entry("#05-123", { notes: [note("n1", { doneAt: DONE_TONIGHT })] });
    const control = serve([done]);
    render(<RevisitList active={PICKED} tick={1} isAdmin={false} />);
    await pressByKey(user, await screen.findByRole("button", { name: "Reopen, #05-123" }));
    await focusDropped();
    await land(control);

    expect(await screen.findByText("Reopened. What is shown may be out of date.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Reopen, #05-123" })).toHaveFocus();
  });

  it("keeps the pressed control where it was, and the rows above shift up, while the member is at it", async () => {
    const scrollBy = linesPushDown();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const control = serve([entry("#05-123")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    const button = await screen.findByRole("button", { name: "Mark done, #05-123" });
    fireEvent.click(button);
    await land(control);

    await screen.findByText(SAID);
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("moves nothing once focus has moved on", async () => {
    const scrollBy = linesPushDown();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const control = serve([entry("#05-123")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    screen.getByRole("link", { name: "Open block" }).focus();
    await land(control);

    await screen.findByText(SAID);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the first row's line when another is marked done, and says both after the next failure", async () => {
    const control = serve([entry("#05-123"), entry("#05-124")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    await land(control);
    await screen.findByText(SAID);

    fireEvent.click(screen.getByRole("button", { name: "Mark done, #05-124" }));
    // The press takes nothing from the first row.
    expect(screen.getAllByText(SAID)).toHaveLength(1);
    await land(control);
    await waitFor(() => {
      expect(screen.getAllByText(SAID)).toHaveLength(2);
    });
  });

  it("is taken away by the next read of the whole list", async () => {
    const control = serve([entry("#05-123")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    await land(control);
    await screen.findByText(SAID);

    control.heal = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Loaded.");
    expect(screen.queryByText(SAID)).toBeNull();
  });

  it("is taken away by a tick's read that lands, which is as whole a read", async () => {
    const control = serve([entry("#05-123")]);
    const { rerender } = render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    await land(control);
    await screen.findByText(SAID);

    control.heal = true;
    rerender(<RevisitList active={ACTIVE} tick={2} isAdmin={false} />);
    await waitFor(() => {
      expect(screen.queryByText(SAID)).toBeNull();
    });
  });

  it("says nothing for a change that was refused", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return Promise.reject(
          new ApiRequestError(409, { error: { code: "conflict", message: "raw" } }),
        );
      }
      return Promise.reject(new TypeError("offline"));
    });
    apiFetch.mockResolvedValueOnce(list([entry("#05-123")]));
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));

    await screen.findByRole("status");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(screen.getAllByText(/What is shown may be out of date/)).toHaveLength(1);
  });

  it("does not say a saved row until its re-read has failed", async () => {
    const control = serve([entry("#05-123")]);
    render(<RevisitList active={ACTIVE} tick={1} isAdmin={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done, #05-123" }));
    // Saved, its re-read still out: the row is not said yet.
    expect(screen.queryByText(SAID)).toBeNull();
    await land(control);
    await screen.findByText(SAID);
  });
});
