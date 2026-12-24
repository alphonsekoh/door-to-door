import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LINE_HEIGHT, linesPushDown } from "../../../test/lines-push-down";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { FollowUpsScreen, parseFollowUpView } from "@/components/follow-ups/follow-ups-screen";
import type { FollowUp, FollowUpList } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import userEvent from "@testing-library/user-event";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { at, methodOf } from "../../../test/at";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

/* A follow-up session that picked the notes' households, so a member may resolve. */
const { useActiveSession } = vi.hoisted(() => ({ useActiveSession: vi.fn() }));
vi.mock("@/lib/hooks/use-active-session", () => ({ useActiveSession }));
const FOLLOW_UP = {
  session: { kind: "follow_up", startedAt: "2026-01-01T00:00:00.000Z" },
  blocks: [{ block: { id: "b1" } }],
  picks: [
    { householdId: "h-1", addedAt: "2025-12-31T00:00:00.000Z" },
    { householdId: "h-2", addedAt: "2025-12-31T00:00:00.000Z" },
  ],
};

/* Tested on its own; here it would only add a request to every count. */
vi.mock("@/components/follow-ups/declined-notice", () => ({
  DeclinedNotice: ({ userId }: { userId: string }) => <p>{`declined notice for ${userId}`}</p>,
}));

/* The router's copy of the address, which a test moves only as Back or
   Forward would. No useRouter: a tab that went through it would throw here. */
const { search } = vi.hoisted(() => ({ search: { value: "" } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

function note(id: string, overrides: Partial<FollowUp> = {}): FollowUp {
  return {
    id,
    householdId: `h-${id}`,
    blockId: "b1",
    blockName: "123",
    unitNumber: `#05-${id}`,
    visitId: null,
    status: "listed",
    author: { id: "u1", name: "Alice", image: null },
    note: `Note ${id}`,
    dueDate: null,
    doneAt: null,
    doneBy: null,
    listedAt: null,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: "2026-03-14T10:00:00.000Z",
    ...overrides,
  };
}

type Settle = {
  resolve: (value: FollowUpList) => void;
  reject: (reason: unknown) => void;
};

const page = (data: FollowUp[], total = data.length, offset = 0): FollowUpList => ({
  data,
  pagination: { limit: 20, offset, total, hasMore: offset + data.length < total },
});

let replaceState: MockInstance<History["replaceState"]>;

beforeEach(() => {
  vi.clearAllMocks();
  search.value = "";
  useRole.mockReturnValue({ userId: "u1", isAdmin: false });
  useOnline.mockReturnValue(true);
  useActiveSession.mockReturnValue(FOLLOW_UP);
  localStorage.clear();
  window.history.replaceState(null, "", "/follow-ups");
  replaceState = vi.spyOn(window.history, "replaceState");
});

afterEach(() => {
  replaceState.mockRestore();
});

const LIST = "/follow-ups?status=listed&outstanding=true&limit=20&offset=0";

describe("parseFollowUpView", () => {
  it("reads only the known views, and the list otherwise", () => {
    expect(parseFollowUpView(new URLSearchParams("view=mine"))).toBe("mine");
    expect(parseFollowUpView(new URLSearchParams("view=review"))).toBe("review");
    expect(parseFollowUpView(new URLSearchParams("view=team"))).toBe("list");
    expect(parseFollowUpView(new URLSearchParams())).toBe("list");
  });
});

describe("FollowUpsScreen", () => {
  it("lists what is owed on the follow-up list by default, naming and linking each door", async () => {
    apiFetch.mockResolvedValue(page([note("1"), note("2")]));
    render(<FollowUpsScreen />);

    expect(await screen.findByRole("link", { name: "Blk 123 · #05-1" })).toHaveAttribute(
      "href",
      "/households/h-1",
    );
    expect(apiFetch).toHaveBeenCalledWith(LIST);
    expect(screen.getByRole("button", { name: "On the list" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows every suggestion waiting for review", async () => {
    search.value = "view=review";
    apiFetch.mockResolvedValue(
      page([note("1", { status: "suggested", author: { id: "u2", name: "Ben", image: null } })]),
    );
    render(<FollowUpsScreen />);
    expect(await screen.findByText(/^Suggested by Ben · .* · Waiting for review$/)).toBeVisible();
    expect(apiFetch).toHaveBeenCalledWith("/follow-ups?status=suggested&limit=20&offset=0");
  });

  it("says so when no suggestion waits", async () => {
    search.value = "view=review";
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    expect(await screen.findByText("No suggestions waiting.")).toBeInTheDocument();
  });

  it("asks for the viewer's own notes under Mine, and says how to start one", async () => {
    search.value = "view=mine";
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);

    expect(await screen.findByText("You have no follow-ups or suggestions.")).toBeInTheDocument();
    expect(
      screen.getByText("Open a household and tap Suggest a return visit."),
    ).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith(
      "/follow-ups?authorId=u1&outstanding=true&limit=20&offset=0",
    );
  });

  it("tells the member about suggestions that were not added", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    expect(await screen.findByText("declined notice for u1")).toBeInTheDocument();
  });

  it("explains follow-ups once, until dismissed on this phone", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    const hint = await screen.findByRole("region", { name: "What are follow-ups?" });
    expect(hint).toHaveTextContent("Admins choose which households go on the follow-up list.");
    // The one way to ask for a household, the same on every screen.
    expect(hint).toHaveTextContent("Tap Suggest a return visit on its page");
    expect(hint).not.toHaveTextContent(/ask an admin/i);
    fireEvent.click(within(hint).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "What are follow-ups?" })).toBeNull();
  });

  it("puts the views first and the explanation last, so a first visit still shows the list", async () => {
    apiFetch.mockResolvedValue(page([note("1")]));
    render(<FollowUpsScreen />);
    const views = screen.getByRole("group", { name: "Which follow-ups" });
    const declined = screen.getByText("declined notice for u1");
    const first = await screen.findByText("Note 1");
    const hint = screen.getByRole("region", { name: "What are follow-ups?" });
    const before = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(views, declined)).toBe(true);
    expect(before(declined, first)).toBe(true);
    expect(before(first, hint)).toBe(true);
  });

  it.each([
    ["their own", { id: "u1", name: "Alice", image: null }],
    ["another member's", { id: "u2", name: "Ben", image: null }],
  ])("never offers a member a way to take %s listed note off the list", async (_, author) => {
    apiFetch.mockResolvedValue(page([note("1", { author })]));
    render(<FollowUpsScreen />);
    // Mark done is there, so the session lets the member act on the note.
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeInTheDocument();
    for (const name of ["Withdraw", "Remove from list", "Dismiss"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("waits for the viewer before asking for Mine", async () => {
    search.value = "view=mine";
    useRole.mockReturnValue({ userId: undefined, isAdmin: false });
    render(<FollowUpsScreen />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
  });

  /* The list names nobody, so it need not wait for the session to ask (#252);
     its notes carry the viewer's controls, so they wait to be drawn. */
  it.each([
    ["the list", "", "listed", LIST, "Remove from list"],
    [
      "review",
      "view=review",
      "suggested",
      "/follow-ups?status=suggested&limit=20&offset=0",
      "Add to list",
    ],
  ] as const)(
    "asks for %s before the session names the viewer, once, and draws it only for a viewer",
    async (_, view, status, path, adminAction) => {
      search.value = view;
      useRole.mockReturnValue({ userId: undefined, isAdmin: false });
      apiFetch.mockResolvedValue(page([note("1", { status })]));
      const { rerender } = render(<FollowUpsScreen />);
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledExactlyOnceWith(path);
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(screen.getByText("Loading…")).toBeInTheDocument();
      expect(screen.queryByText("Note 1")).toBeNull();
      expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();

      useRole.mockReturnValue({ userId: "u1", isAdmin: true });
      rerender(<FollowUpsScreen />);
      expect(await screen.findByRole("button", { name: adminAction })).toBeInTheDocument();
      expect(screen.getByText("Note 1")).toBeInTheDocument();
      expect(screen.queryByText("Loading…")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(apiFetch).toHaveBeenCalledOnce();
    },
  );

  /* The list is asked for while Mine still waits for the viewer, so its answer
     can land after Mine is chosen. The tap and the address are guarded apart:
     the address follows a tap a moment later, and a link changes it alone. */
  it.each([
    ["tapped, and the list answers before the address follows", true],
    ["reached by the address, and the list answers after", false],
  ])(
    "never draws the list under Mine when Mine is %s and the session names the viewer late",
    async (_, tapped) => {
      useRole.mockReturnValue({ userId: undefined, isAdmin: false });
      const answers = new Map<string, (value: FollowUpList) => void>();
      apiFetch.mockImplementation(
        (path: string) =>
          new Promise<FollowUpList>((resolve) => {
            answers.set(path, resolve);
          }),
      );
      const MINE = "/follow-ups?authorId=u1&outstanding=true&limit=20&offset=0";
      const answer = (path: string, value: FollowUpList) => {
        const resolve = answers.get(path);
        expect(resolve).toBeDefined();
        resolve?.(value);
      };
      const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

      const { rerender } = render(<FollowUpsScreen />);
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledExactlyOnceWith(LIST);
      });
      const toMine = () => {
        search.value = "view=mine";
        rerender(<FollowUpsScreen />);
      };
      if (tapped) {
        fireEvent.click(screen.getByRole("button", { name: "Mine" }));
        answer(LIST, page([note("1")], 2));
        await settle();
        toMine();
      } else {
        toMine();
        await settle();
        answer(LIST, page([note("1")], 2));
      }
      await settle();

      useRole.mockReturnValue({ userId: "u1", isAdmin: false });
      rerender(<FollowUpsScreen />);
      await waitFor(() => {
        expect(apiFetch).toHaveBeenLastCalledWith(MINE);
      });
      expect(screen.getByRole("button", { name: "Mine" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Loading…")).toBeInTheDocument();
      expect(screen.queryByText("Note 1")).toBeNull();
      expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

      answer(MINE, page([note("2", { status: "suggested" })]));
      expect(await screen.findByText("Note 2")).toBeInTheDocument();
      expect(screen.queryByText("Note 1")).toBeNull();
    },
  );

  it("says so when nothing is on the list, and who adds to it", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    expect(await screen.findByText("Nothing is on the follow-up list.")).toBeInTheDocument();
    expect(
      screen.getByText("Admins add households here for follow-up sessions."),
    ).toBeInTheDocument();
  });

  /* Not router.replace: once Next's copy of the route is five minutes old,
     that asks the server again, and with no signal the screen became Offline. */
  it("switches views at once through the address, before the router reports it", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    await screen.findByText("Nothing is on the follow-up list.");

    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    expect(screen.getByRole("button", { name: "Mine" })).toHaveAttribute("aria-pressed", "true");
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/follow-ups?view=mine");
    expect(await screen.findByText("You have no follow-ups or suggestions.")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith(
      "/follow-ups?authorId=u1&outstanding=true&limit=20&offset=0",
    );

    fireEvent.click(screen.getByRole("button", { name: "Waiting for review" }));
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/follow-ups?view=review");
    expect(window.location.search).toBe("?view=review");
    expect(await screen.findByText("No suggestions waiting.")).toBeInTheDocument();

    // The view already shown writes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Waiting for review" }));
    expect(replaceState).toHaveBeenCalledTimes(2);
  });

  it("goes back to the list without a query", async () => {
    window.history.replaceState(null, "", "/follow-ups?view=mine");
    replaceState.mockClear();
    search.value = "view=mine";
    apiFetch.mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    await screen.findByText("You have no follow-ups or suggestions.");
    fireEvent.click(screen.getByRole("button", { name: "On the list" }));
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/follow-ups");
    expect(window.location.search).toBe("");
    expect(await screen.findByText("Nothing is on the follow-up list.")).toBeInTheDocument();
  });

  it("takes the view from an address that changes under it, as Back or Forward does", async () => {
    apiFetch.mockResolvedValue(page([]));
    const { rerender } = render(<FollowUpsScreen />);
    await screen.findByText("Nothing is on the follow-up list.");

    search.value = "view=review";
    rerender(<FollowUpsScreen />);

    expect(screen.getByRole("button", { name: "Waiting for review" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups?status=suggested&limit=20&offset=0");
    });
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("pages with Show more", async () => {
    apiFetch
      .mockResolvedValueOnce(page([note("1")], 2))
      .mockResolvedValueOnce(page([note("2")], 2, 1));
    render(<FollowUpsScreen />);

    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Note 2")).toBeInTheDocument();
    expect(screen.getByText("Note 1")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenLastCalledWith(
      "/follow-ups?status=listed&outstanding=true&limit=20&offset=1",
    );
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("gives focus back to Show more after a page that leaves more", async () => {
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockResolvedValueOnce(page([note("1")], 3)).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const button = await screen.findByRole("button", { name: "Show more" });
    await pressByKey(user, button);
    expect(button).toBeDisabled();
    await focusDropped();

    finish(page([note("2")], 3, 1));
    await screen.findByText("Note 2");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  it("marks an overdue note", async () => {
    apiFetch.mockResolvedValue(page([note("1", { dueDate: "2020-01-01T00:00:00.000Z" })]));
    render(<FollowUpsScreen />);
    expect(await screen.findByText("Overdue")).toBeInTheDocument();
  });

  it("re-reads from the top after a note is marked done", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      Promise.resolve(
        init?.method === "PATCH" ? {} : page(apiFetch.mock.calls.length > 1 ? [] : [note("1")]),
      ),
    );
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    expect(await screen.findByText("Nothing is on the follow-up list.")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/follow-ups/1", {
      method: "PATCH",
      body: JSON.stringify({ done: true }),
    });
  });

  it("edits a note in the sheet and re-reads", async () => {
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) =>
      Promise.resolve(init?.method === "PATCH" ? {} : page([note("1")])),
    );
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const sheet = within(screen.getByRole("dialog", { name: "Edit follow-up, #05-1" }));
    fireEvent.change(sheet.getByLabelText("What should the next visit do?"), {
      target: { value: "Changed" },
    });
    fireEvent.click(sheet.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(apiFetch).toHaveBeenLastCalledWith(LIST);
  });

  it("closes the sheet on Cancel", async () => {
    apiFetch.mockResolvedValue(page([note("1")]));
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("reports a failed read and retries", async () => {
    apiFetch.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(page([]));
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Nothing is on the follow-up list.")).toBeInTheDocument();
  });

  /* A promise settles once, so the late answer and the late failure each
     need their own first request. */
  it.each([
    [
      "answer",
      (first: Settle) => {
        first.resolve(page([note("1")]));
      },
    ],
    [
      "failure",
      (first: Settle) => {
        first.reject(new Error("late"));
      },
    ],
  ])("lets only the newest answer land, not a late %s", async (_, settle) => {
    const first: Settle = { resolve: () => undefined, reject: () => undefined };
    apiFetch
      .mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            first.resolve = resolve;
            first.reject = reject;
          }),
      )
      .mockResolvedValue(page([]));
    const { rerender } = render(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    search.value = "view=mine";
    rerender(<FollowUpsScreen />);
    expect(await screen.findByText("You have no follow-ups or suggestions.")).toBeInTheDocument();

    settle(first);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("You have no follow-ups or suggestions.")).toBeInTheDocument();
    expect(screen.queryByText("Note 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

/*
 * A note that leaves its list after a change made from it is replaced, where
 * it was, by a sentence that takes focus (#300, D-300-2).
 */
describe("a note that leaves the list (#300)", () => {
  const three = [note("1"), note("2"), note("3")];

  beforeEach(() => {
    useActiveSession.mockReturnValue({
      ...FOLLOW_UP,
      picks: ["h-1", "h-2", "h-3"].map((householdId) => ({
        householdId,
        addedAt: "2025-12-31T00:00:00.000Z",
      })),
    });
  });

  /* Answers the change by hand; the re-read after it has `after`, once the
     change is out of the way. Anything else a sheet asks for is empty. */
  function serve(before: FollowUp[], after: FollowUp[], holdReread = false) {
    const change = { release: (): void => undefined, reread: (): void => undefined };
    let changed = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions?")) return Promise.resolve(page([]));
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          change.release = () => {
            changed = true;
            resolve({});
          };
        });
      }
      if (changed && holdReread) {
        return new Promise((resolve) => {
          change.reread = () => {
            resolve(page(after));
          };
        });
      }
      return Promise.resolve(page(changed ? after : before));
    });
    return change;
  }

  const requests = () => apiFetch.mock.calls.filter((call) => methodOf(call) !== undefined).length;

  /* Where the sentence sits: between what was before and after it. */
  function between(line: HTMLElement, before: string, after: string | null) {
    const item = line.closest("li");
    expect(item?.previousElementSibling).toHaveTextContent(before);
    if (after === null) expect(item?.nextElementSibling).toBeNull();
    else expect(item?.nextElementSibling).toHaveTextContent(after);
  }

  it("Mark done by key ends on Marked done. in the note's place", async () => {
    const change = serve(three, [note("1"), note("3")]);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 1));
    await focusDropped();

    change.release();
    const line = await screen.findByText("Marked done.");
    expect(line).toHaveFocus();
    expect(line).toHaveAttribute("role", "status");
    between(line, "Note 1", "Note 3");
    expect(screen.queryByText("Note 2")).not.toBeInTheDocument();

    // Only a line: Enter does nothing, and Tab goes on to the next note.
    await user.keyboard("{Enter}");
    expect(requests()).toBe(1);
    await user.tab();
    expect(screen.getByRole("link", { name: "Blk 123 · #05-3" })).toHaveFocus();
  });

  it("puts the sentence last when the last note was marked done, and first for the first", async () => {
    const change = serve(three, [note("1"), note("2")]);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 2));
    await focusDropped();
    change.release();
    between(await screen.findByText("Marked done."), "Note 2", null);
  });

  it("puts the sentence above the empty line when the list is left empty", async () => {
    const change = serve([note("1")], []);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    await pressByKey(user, await screen.findByRole("button", { name: "Mark done" }));
    await focusDropped();
    change.release();
    const line = await screen.findByText("Marked done.");
    expect(line).toHaveFocus();
    expect(line.parentElement?.nextElementSibling).toHaveTextContent(
      "Nothing is on the follow-up list.",
    );
  });

  it("keeps Mark done's footprint while Saving…, on the same button (#341)", async () => {
    const change = serve([note("1")], []);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const pressed = await screen.findByRole("button", { name: "Mark done" });
    await pressByKey(user, pressed);

    const busy = screen.getByRole("button", { name: "Saving…" });
    expect(busy).toBe(pressed);
    expect(busy.querySelector(".hold-text")).toHaveAttribute("data-hold", "Mark done");

    change.release();
    await screen.findByText("Marked done.");
  });

  it("is drawn in place after a tap, which noted no control, and moves nothing", async () => {
    const change = serve(three, [note("1"), note("3")]);
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    fireEvent.click(at(marks, 1), { detail: 1 });
    change.release();
    const line = await screen.findByText("Marked done.");
    between(line, "Note 1", "Note 3");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("goes at the next change in the list", async () => {
    const change = serve(three, [note("1"), note("3")]);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 1));
    await focusDropped();
    change.release();
    await screen.findByText("Marked done.");

    fireEvent.click(at(screen.getAllByRole("button", { name: "Mark done" }), 0), { detail: 1 });
    expect(screen.queryByText("Marked done.")).not.toBeInTheDocument();
  });

  it("goes when the view changes", async () => {
    const change = serve(three, [note("1"), note("3")]);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 1));
    await focusDropped();
    change.release();
    await screen.findByText("Marked done.");

    fireEvent.click(screen.getByRole("button", { name: "Waiting for review" }));
    expect(screen.queryByText("Marked done.")).not.toBeInTheDocument();
  });

  it("is not brought back by Back and Forward to the view it was in", async () => {
    const change = serve(three, [note("1"), note("3")]);
    const user = userEvent.setup();
    const { rerender } = render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 1));
    await focusDropped();
    change.release();
    await screen.findByText("Marked done.");

    const reads = apiFetch.mock.calls.length;
    search.value = "view=review";
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch.mock.calls.length).toBeGreaterThan(reads);
    });
    search.value = "";
    rerender(<FollowUpsScreen />);
    await screen.findByText("Note 1");
    expect(screen.queryByText("Marked done.")).not.toBeInTheDocument();
  });

  it("says a refused change in the note's place when the re-read drops the note", async () => {
    let refused = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions?")) return Promise.resolve(page([]));
      if (init?.method !== undefined) {
        refused = true;
        return Promise.reject(
          new ApiRequestError(409, { error: { code: "conflict", message: "raw" } }),
        );
      }
      return Promise.resolve(page(refused ? [note("1"), note("3")] : three));
    });
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 1));

    const line = await screen.findByRole("status");
    expect(line).toHaveTextContent("Add it to the follow-up list before marking it done.");
    expect(line).not.toHaveTextContent("Marked done.");
    // A refusal is not a success.
    expect(line).toHaveClass("notice-info");
    expect(line).not.toHaveClass("notice-success");
    expect(line).toHaveFocus();
    between(line, "Note 1", "Note 3");
    expect(screen.queryByText("Note 2")).not.toBeInTheDocument();
  });

  describe("while the re-read after a refusal is out", () => {
    const anchoring = () => document.documentElement.style.getPropertyValue("overflow-anchor");

    /* A tap on Mark done is refused with a 409; the re-read waits for the test. */
    async function refusedByTap() {
      let reread: { resolve: (value: FollowUpList) => void; reject: (reason: unknown) => void } = {
        resolve: () => undefined,
        reject: () => undefined,
      };
      let refused = false;
      apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
        if (path.startsWith("/sessions?")) return Promise.resolve(page([]));
        if (init?.method !== undefined) {
          refused = true;
          return Promise.reject(
            new ApiRequestError(409, { error: { code: "conflict", message: "raw" } }),
          );
        }
        if (!refused) return Promise.resolve(page(three));
        return new Promise((resolve, reject) => {
          reread = { resolve, reject };
        });
      });
      render(<FollowUpsScreen />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      fireEvent.click(at(marks, 1), { detail: 1 });
      await waitFor(() => {
        expect(anchoring()).toBe("none");
      });
      return reread;
    }

    it("gives anchoring back, and draws no sentence, when the re-read kept the note", async () => {
      const reread = await refusedByTap();
      reread.resolve(page(three));
      await waitFor(() => {
        expect(anchoring()).toBe("");
      });
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.getByText("Note 2")).toBeInTheDocument();
    });

    it("gives anchoring back when the re-read fails", async () => {
      const reread = await refusedByTap();
      reread.reject(new TypeError("Failed to fetch"));
      await waitFor(() => {
        expect(anchoring()).toBe("");
      });
    });
  });

  it("is not stolen from by a Show more that an earlier press left out, as it lands", async () => {
    const full = Array.from({ length: 20 }, (_, index) => note(String(index + 1)));
    let more: (value: FollowUpList) => void = () => undefined;
    let changed = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions?")) return Promise.resolve(page([]));
      if (init?.method !== undefined) {
        changed = true;
        return Promise.resolve({});
      }
      if (path.includes("offset=20")) {
        return new Promise((resolve) => {
          more = resolve;
        });
      }
      return Promise.resolve(
        page(changed ? full.filter((one) => one.id !== "2") : full, changed ? 20 : 21),
      );
    });
    useActiveSession.mockReturnValue({
      ...FOLLOW_UP,
      picks: full.map((one) => ({
        householdId: one.householdId,
        addedAt: "2025-12-31T00:00:00.000Z",
      })),
    });
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const showMore = await screen.findByRole("button", { name: "Show more" });
    await pressByKey(user, showMore);
    await focusDropped();
    // A tap on another row's Mark done while that page is out.
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    fireEvent.click(at(marks, 1), { detail: 1 });
    await screen.findByRole("status");

    act(() => {
      more(page([note("21")], 21, 20));
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Show more" })).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: "Show more" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("Withdraw, after the sheet gives focus back to it, ends on Withdrawn. in the note's place", async () => {
    search.value = "view=mine";
    const mine = [
      note("1", { status: "suggested" }),
      note("2", { status: "suggested" }),
      note("3", { status: "suggested" }),
    ];
    const change = serve(mine, [at(mine, 0), at(mine, 2)], true);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const withdraws = await screen.findAllByRole("button", { name: "Withdraw" });
    const opener = at(withdraws, 1);
    await pressByKey(user, opener);
    await user.type(await screen.findByLabelText("Why withdraw it?"), "Wrong unit");
    await user.click(screen.getByRole("button", { name: "Withdraw suggestion" }));
    change.release();

    // The sheet closed with the row still there: D-90-9 gave focus to the opener.
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
    change.reread();
    const line = await screen.findByText("Withdrawn.");
    expect(line).toHaveFocus();
    between(line, "Note 1", "Note 3");
  });

  it("Withdraw by a tap, which focused nothing, ends on the sentence in the note's place (D-350-1)", async () => {
    search.value = "view=mine";
    const mine = [
      note("1", { status: "suggested" }),
      note("2", { status: "suggested" }),
      note("3", { status: "suggested" }),
    ];
    const change = serve(mine, [at(mine, 0), at(mine, 2)], true);
    const user = userEvent.setup();
    render(<FollowUpsScreen />);
    const withdraws = await screen.findAllByRole("button", { name: "Withdraw" });
    fireEvent.click(at(withdraws, 1));
    await user.type(await screen.findByLabelText("Why withdraw it?"), "Wrong unit");
    await user.click(screen.getByRole("button", { name: "Withdraw suggestion" }));
    change.release();
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(document.body).toHaveFocus();
    });

    change.reread();
    const line = await screen.findByText("Withdrawn.");
    expect(line).toHaveFocus();
    between(line, "Note 1", "Note 3");
  });

  describe("as an admin", () => {
    beforeEach(() => {
      useRole.mockReturnValue({ userId: "u9", isAdmin: true });
    });

    it.each([
      ["Dismiss", "review", "Dismiss suggestion", "Dismissed.", { status: "suggested" as const }],
      ["Remove from list", "list", "Remove from list", "Removed from the list.", {}],
    ])(
      "%s ends on its sentence in the note's place",
      async (opener, view, confirm, words, overrides) => {
        search.value = view === "list" ? "" : `view=${view}`;
        const notes = [note("1", overrides), note("2", overrides), note("3", overrides)];
        const change = serve(notes, [at(notes, 0), at(notes, 2)], true);
        const user = userEvent.setup();
        render(<FollowUpsScreen />);
        const buttons = await screen.findAllByRole("button", { name: opener });
        const pressed = at(buttons, 1);
        await pressByKey(user, pressed);
        await user.type(await screen.findByRole("textbox"), "Visited last week");
        await user.click(
          within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(confirm) }),
        );
        change.release();

        // The sheet's close gave focus to its opener while the row was still there.
        await waitFor(() => {
          expect(pressed).toHaveFocus();
        });
        change.reread();
        const line = await screen.findByText(words);
        expect(line).toHaveFocus();
        between(line, "Note 1", "Note 3");
      },
    );

    it.each([
      ["Dismiss", "review", "Dismiss suggestion", "Dismissed.", { status: "suggested" as const }],
      ["Remove from list", "list", "Remove from list", "Removed from the list.", {}],
    ])(
      "%s by a tap ends on its sentence in the note's place (D-350-1)",
      async (opener, view, confirm, words, overrides) => {
        search.value = view === "list" ? "" : `view=${view}`;
        const notes = [note("1", overrides), note("2", overrides), note("3", overrides)];
        const change = serve(notes, [at(notes, 0), at(notes, 2)], true);
        const user = userEvent.setup();
        render(<FollowUpsScreen />);
        const buttons = await screen.findAllByRole("button", { name: opener });
        fireEvent.click(at(buttons, 1));
        await user.type(await screen.findByRole("textbox"), "Visited last week");
        await user.click(
          within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(confirm) }),
        );
        change.release();
        await waitFor(() => {
          expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        await waitFor(() => {
          expect(document.body).toHaveFocus();
        });

        change.reread();
        const line = await screen.findByText(words);
        expect(line).toHaveFocus();
        between(line, "Note 1", "Note 3");
      },
    );

    it("Add to list by a tap says what the sheet said, in the note's place, and takes focus (D-350-1)", async () => {
      search.value = "view=review";
      const notes = [
        note("1", { status: "suggested" }),
        note("2", { status: "suggested" }),
        note("3", { status: "suggested" }),
      ];
      const change = serve(notes, [at(notes, 0), at(notes, 2)]);
      const user = userEvent.setup();
      render(<FollowUpsScreen />);
      const adds = await screen.findAllByRole("button", { name: "Add to list" });
      fireEvent.click(at(adds, 1));
      const confirm = await within(await screen.findByRole("dialog")).findByRole("button", {
        name: "Add to list",
      });
      await waitFor(() => {
        expect(confirm).toBeEnabled();
      });
      await user.click(confirm);
      change.release();

      const line = await screen.findByText("Added to the follow-up list.");
      expect(line).toHaveFocus();
      between(line, "Note 1", "Note 3");
    });

    it("Add to list says what the sheet said, in the note's place", async () => {
      search.value = "view=review";
      const notes = [
        note("1", { status: "suggested" }),
        note("2", { status: "suggested" }),
        note("3", { status: "suggested" }),
      ];
      const change = serve(notes, [at(notes, 0), at(notes, 2)]);
      const user = userEvent.setup();
      render(<FollowUpsScreen />);
      const adds = await screen.findAllByRole("button", { name: "Add to list" });
      await pressByKey(user, at(adds, 1));
      const confirm = await within(await screen.findByRole("dialog")).findByRole("button", {
        name: "Add to list",
      });
      await waitFor(() => {
        expect(confirm).toBeEnabled();
      });
      await user.click(confirm);
      change.release();

      const line = await screen.findByText("Added to the follow-up list.");
      expect(line).toHaveFocus();
      between(line, "Note 1", "Note 3");
    });
  });

  describe("Show more on its last page", () => {
    const pageOf = (count: number, from: number) =>
      Array.from({ length: count }, (_, index) => note(String(from + index)));

    it("is replaced by an end line, which takes focus and does not scroll", async () => {
      let finish: (value: unknown) => void = () => undefined;
      apiFetch.mockResolvedValueOnce(page(pageOf(20, 1), 21)).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const user = userEvent.setup();
      render(<FollowUpsScreen />);
      await pressByKey(user, await screen.findByRole("button", { name: "Show more" }));
      await focusDropped();

      finish(page(pageOf(1, 21), 21, 20));
      const end = await screen.findByText("All 21 are shown.");
      await waitFor(() => {
        expect(end).toHaveFocus();
      });
      expect(end).toHaveAttribute("tabindex", "-1");
      expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
      expect(scrolled).not.toHaveBeenCalled();
      scrolled.mockRestore();
    });

    it("says nothing for a list that fits one page", async () => {
      apiFetch.mockResolvedValue(page(pageOf(2, 1)));
      render(<FollowUpsScreen />);
      await screen.findByText("Note 1");
      expect(screen.queryByText(/are shown/)).not.toBeInTheDocument();
    });
  });
});

describe("a read that fails after the list was shown (#301)", () => {
  it("keeps the rows and Show more when a page fails, says so under it and Show more asks again", async () => {
    const user = userEvent.setup();
    let next: { resolve: (value: unknown) => void; reject: (reason: unknown) => void } = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    apiFetch.mockImplementation((path: string) =>
      path.endsWith("offset=0")
        ? Promise.resolve(page([note("1")], 3))
        : new Promise((resolve, reject) => {
            next = { resolve, reject };
          }),
    );
    render(<FollowUpsScreen />);
    const button = await screen.findByRole("button", { name: "Show more" });
    await pressByKey(user, button);
    await focusDropped();
    await act(async () => {
      next.reject(new TypeError("offline"));
      await Promise.resolve();
    });

    expect(await screen.findByText("Could not load more.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Note 1")).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();

    await pressByKey(user, button);
    await focusDropped();
    await act(async () => {
      next.resolve(page([note("2")], 3, 1));
      await Promise.resolve();
    });
    expect(await screen.findByText("Note 2")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenLastCalledWith(
      "/follow-ups?status=listed&outstanding=true&limit=20&offset=1",
    );
    expect(screen.queryByText("Could not load more.")).toBeNull();
  });

  it("keeps the row after a Mark done whose re-read fails, with the line, and focus back on Mark done", async () => {
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    let changed = false;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          release = (value) => {
            changed = true;
            resolve(value);
          };
        });
      }
      return changed
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(page([note("1")]));
    });
    render(<FollowUpsScreen />);
    const button = await screen.findByRole("button", { name: "Mark done" });
    await pressByKey(user, button);
    await focusDropped();
    await act(async () => {
      release({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "You seem to be offline, or the list could not be read. What is shown may be out of date.",
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Note 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark done" })).toHaveFocus();
  });

  it("gives Loaded. the focus when Try again by key drops the row, with Marked done. drawn and unfocused", async () => {
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    let phase: "before" | "failing" | "after" = "before";
    let answer: () => void = () => undefined;
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          release = (value) => {
            phase = "failing";
            resolve(value);
          };
        });
      }
      if (phase === "failing") return Promise.reject(new TypeError("offline"));
      if (phase === "after") {
        return new Promise((resolve) => {
          answer = () => {
            resolve(page([note("2")]));
          };
        });
      }
      return Promise.resolve(page([note("1"), note("2")]));
    });
    render(<FollowUpsScreen />);
    const markDone = (await screen.findAllByRole("button", { name: "Mark done" })).at(0);
    if (markDone === undefined) throw new Error("no Mark done");
    await pressByKey(user, markDone);
    await focusDropped();
    await act(async () => {
      release({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The list says it, and so does the row whose change saved (D-315-5).
    expect(await screen.findAllByText(/What is shown may be out of date/)).toHaveLength(2);

    phase = "after";
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const loaded = await screen.findByText("Loaded.");
    await waitFor(() => {
      expect(loaded).toHaveFocus();
    });
    const sentence = screen.getByText("Marked done.");
    expect(sentence).not.toHaveFocus();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("draws the sentence a Try again by tap brings without scrolling to it", async () => {
    const scroll = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    let release: (value: unknown) => void = () => undefined;
    let phase: "before" | "failing" | "after" = "before";
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          release = (value) => {
            phase = "failing";
            resolve(value);
          };
        });
      }
      if (phase === "failing") return Promise.reject(new TypeError("offline"));
      return Promise.resolve(page(phase === "after" ? [note("2")] : [note("1"), note("2")]));
    });
    render(<FollowUpsScreen />);
    const markDone = (await screen.findAllByRole("button", { name: "Mark done" })).at(0);
    if (markDone === undefined) throw new Error("no Mark done");
    // A tap on an iPhone focuses nothing.
    fireEvent.click(markDone);
    await act(async () => {
      release({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The list says it, and so does the row whose change saved (D-315-5).
    expect(await screen.findAllByText(/What is shown may be out of date/)).toHaveLength(2);

    phase = "after";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded.")).toBeInTheDocument();
    expect(screen.getByText("Marked done.")).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    expect(screen.queryByText("Note 1")).toBeNull();
    // Only "Loaded." is brought into view, where Try again was: never the sentence far below it.
    expect(scroll.mock.contexts).not.toContain(screen.getByText("Marked done."));
  });

  it("keeps the tabs and says the failure in the list's place when a view reached by Back fails", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([note("1")]));
    const { rerender } = render(<FollowUpsScreen />);
    await screen.findByText("Note 1");

    let next: { resolve: (value: unknown) => void; reject: (reason: unknown) => void } = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    apiFetch.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          next = { resolve, reject };
        }),
    );
    search.value = "view=review";
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      next.reject(new TypeError("offline"));
      await Promise.resolve();
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("You seem to be offline");
    expect(screen.getByRole("button", { name: "Waiting for review" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByText("Note 1")).toBeNull();

    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      next.resolve(page([note("2")]));
      await Promise.resolve();
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText("Note 2")).toBeInTheDocument();
  });
});

/*
 * A change that saved, then a re-read that failed: the row says so just above
 * its controls, and the list's own line stays the announcement (D-315-5).
 */
describe("a saved change whose re-read fails (#315)", () => {
  const OUT = "What is shown may be out of date.";
  let scrollBy: MockInstance<Window["scrollBy"]>;

  beforeEach(() => {
    scrollBy = linesPushDown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /* The change saves when the test says; every read after it fails, until `heal`. */
  function server(notes: FollowUp[], refuse = false) {
    const control = { saved: false, heal: false, keep: false, release: (): void => undefined };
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
        : Promise.resolve(page(control.heal && !control.keep ? notes.slice(1) : notes));
    });
    return control;
  }

  async function land(control: { release: () => void }) {
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  const savedLine = () =>
    screen.getAllByText(new RegExp(`^Marked done\\. ${OUT.replaceAll(".", "\\.")}$`));

  it("says it just above the row's controls, a plain line with no role, focus or control", async () => {
    const user = userEvent.setup();
    const control = server([note("1")]);
    render(<FollowUpsScreen />);
    const button = await screen.findByRole("button", { name: "Mark done" });
    await pressByKey(user, button);
    await focusDropped();
    await land(control);

    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });
    const [line] = savedLine();
    if (line === undefined) throw new Error("no line");
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
    expect(line).toHaveClass("notice-info");
    // Above the controls, which stay as read.
    expect(line.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(
      "You seem to be offline, or the list could not be read. What is shown may be out of date.",
    );
  });

  it("keeps the pressed control where it was, and the rows above shift up, while the member is at it", async () => {
    const control = server([note("1")]);
    render(<FollowUpsScreen />);
    const button = await screen.findByRole("button", { name: "Mark done" });
    fireEvent.click(button, { detail: 1 });
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("moves nothing once the member has moved on to something else", async () => {
    const control = server([note("1")]);
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    screen.getByRole("button", { name: "Mine" }).focus();
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the first row's line when another row is pressed, and says both after the next failure", async () => {
    const control = server([note("1"), note("2")]);
    render(<FollowUpsScreen />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    fireEvent.click(at(marks, 0), { detail: 1 });
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });

    fireEvent.click(at(screen.getAllByRole("button", { name: "Mark done" }), 1), { detail: 1 });
    // The press itself takes nothing from the first row.
    expect(savedLine()).toHaveLength(1);
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(2);
    });
  });

  it("is taken away by the next whole read, and the row leaves with its sentence", async () => {
    const control = server([note("1"), note("2")]);
    render(<FollowUpsScreen />);
    fireEvent.click(at(await screen.findAllByRole("button", { name: "Mark done" }), 0), {
      detail: 1,
    });
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });

    control.heal = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded.")).toBeInTheDocument();
    expect(screen.queryAllByText(new RegExp(OUT))).toHaveLength(0);
    expect(screen.getByText("Marked done.")).toBeInTheDocument();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("is taken away by a whole read that keeps the row, which is then as read", async () => {
    const control = server([note("1")]);
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await waitFor(() => {
      expect(savedLine()).toHaveLength(1);
    });

    control.heal = true;
    control.keep = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded.")).toBeInTheDocument();
    expect(screen.queryAllByText(new RegExp(OUT))).toHaveLength(0);
    expect(screen.getByText("Note 1")).toBeInTheDocument();
  });

  it("says nothing for a refusal, whose own sentence is the telling", async () => {
    const control = server([note("1")], true);
    render(<FollowUpsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);

    await screen.findByRole("status");
    expect(
      screen.queryAllByText(new RegExp(`Marked done\\. ${OUT.replaceAll(".", "\\.")}`)),
    ).toHaveLength(0);
    expect(screen.getAllByText(new RegExp(OUT))).toHaveLength(1);
  });
});

/* Back to another view keeps the rows of the one left until its read lands (D-301-15). They, and
   their empty line, are the left view's: out of sight and reach, with their room kept (#377, #380). */
describe("held rows while another view's read is out (#377, #380)", () => {
  const seen = (text: string) =>
    screen.queryAllByText(text).filter((element) => element.closest("[aria-hidden=true]") === null);

  async function backWhileReading(first: FollowUp[], from: string, to: string) {
    search.value = from;
    apiFetch.mockResolvedValue(page(first));
    const { rerender } = render(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await Promise.resolve();
    });

    let next: { resolve: (value: unknown) => void } = { resolve: () => undefined };
    apiFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          next = { resolve };
        }),
    );
    search.value = to;
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(2);
    });
    return async (rows: FollowUp[]) => {
      await act(async () => {
        next.resolve(page(rows));
        await Promise.resolve();
      });
    };
  }

  it("hides the rows of the view left, with their buttons, under the one reached", async () => {
    const land = await backWhileReading([note("1")], "view=mine", "");
    await screen.findByText("Note 1");

    expect(screen.getByText("Note 1").closest("[aria-hidden=true]")).toHaveClass("invisible");
    expect(seen("Note 1")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();

    await land([note("2")]);
    expect(seen("Note 2")).toHaveLength(1);
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("does not say the view reached is empty because the one left was", async () => {
    const land = await backWhileReading([], "view=review", "");
    const left = await screen.findByText("No suggestions waiting.");

    expect(left.closest("[aria-hidden=true]")).toHaveClass("invisible");
    expect(seen("No suggestions waiting.")).toEqual([]);
    expect(screen.queryByText("Nothing is on the follow-up list.")).toBeNull();

    await land([note("1")]);
    expect(await screen.findByText("Note 1")).toBeVisible();
    expect(screen.queryByText("No suggestions waiting.")).toBeNull();
  });

  it("says the reached view's own line once its empty read lands", async () => {
    const land = await backWhileReading([note("1")], "view=mine", "");
    await land([]);
    expect(await screen.findByText("Nothing is on the follow-up list.")).toBeVisible();
    expect(seen("Nothing is on the follow-up list.")).toHaveLength(1);
  });

  /* Waiting for review with 21 notes, all drawn if `whole`, left by Back for the list: what is
     drawn before the list's read is even sent. */
  async function leftPaged(whole: boolean) {
    search.value = "view=review";
    const notes = Array.from({ length: 21 }, (_, i) => note(String(i + 1)));
    apiFetch.mockResolvedValueOnce(page(notes.slice(0, 20), 21));
    const { rerender } = render(<FollowUpsScreen />);
    await screen.findByText("Note 1");
    if (whole) {
      apiFetch.mockResolvedValueOnce(page(notes.slice(20), 21, 20));
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      await screen.findByText("Note 21");
    }
    apiFetch.mockReturnValue(new Promise(() => undefined));
    search.value = "";
    rerender(<FollowUpsScreen />);
  }

  it("keeps Show more of the view left out of sight and reach", async () => {
    await leftPaged(false);

    const more = screen.getByText("Show more").closest("button");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(more).toHaveClass("invisible");
    expect(more).toBeDisabled();
  });

  it("does not say all are shown of the view left", async () => {
    await leftPaged(true);

    expect(screen.getByText("All 21 are shown.")).toHaveClass("invisible");
    expect(seen("All 21 are shown.")).toEqual([]);
  });
});

/* The save calls back into the view it began in; the read it asks for is for the view now shown. */
describe("a change still saving as the view changes (#377)", () => {
  const seen = (text: string) =>
    screen.queryAllByText(text).filter((element) => element.closest("[aria-hidden=true]") === null);

  function holdSave() {
    /* `back` holds the next read for good and fails the one after it. */
    const save: { land: () => void; back: "no" | "hold" | "fail" } = {
      land: () => undefined,
      back: "no",
    };
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          save.land = () => {
            resolve({});
          };
        });
      }
      if (save.back === "hold") {
        save.back = "fail";
        return new Promise(() => undefined);
      }
      if (save.back === "fail") return Promise.reject(new TypeError("offline"));
      return Promise.resolve(
        page(
          path.includes("status=suggested") ? [note("9", { status: "suggested" })] : [note("1")],
        ),
      );
    });
    return save;
  }

  async function landSave(save: { land: () => void }) {
    await act(async () => {
      save.land();
      await Promise.resolve();
    });
  }

  it("reads the view tapped, not the one left, once the save lands", async () => {
    const user = userEvent.setup();
    const save = holdSave();
    render(<FollowUpsScreen />);
    await user.click(await screen.findByRole("button", { name: "Mark done" }));
    await user.click(screen.getByRole("button", { name: "Waiting for review" }));
    await screen.findByText("Note 9");

    await landSave(save);

    expect(seen("Note 9")).toHaveLength(1);
    expect(screen.queryByText("Note 1")).toBeNull();
    expect(apiFetch).toHaveBeenLastCalledWith(expect.stringContaining("status=suggested"));
  });

  it("puts a failure in the list's place when that read follows Back and fails", async () => {
    const user = userEvent.setup();
    const save = holdSave();
    const { rerender } = render(<FollowUpsScreen />);
    await user.click(await screen.findByRole("button", { name: "Mark done" }));

    save.back = "hold";
    search.value = "view=review";
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(save.back).toBe("fail");
    });
    await landSave(save);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  /* Off while a sentence is awaited (D-300-20), and none is coming for a view left. */
  it("leaves the browser's scroll anchoring on in the view reached", async () => {
    const user = userEvent.setup();
    const save = holdSave();
    const { rerender } = render(<FollowUpsScreen />);
    await user.click(await screen.findByRole("button", { name: "Mark done" }));

    save.back = "hold";
    search.value = "view=review";
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(save.back).toBe("fail");
    });
    save.back = "no";
    await landSave(save);

    expect(await screen.findByText("Note 9")).toBeVisible();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("does not say in the view reached what a sheet left open over Back did", async () => {
    const user = userEvent.setup();
    search.value = "view=mine";
    let removed = false;
    let landList: () => void = () => undefined;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        removed = true;
        return Promise.resolve({});
      }
      if (path.includes("status=listed")) {
        return new Promise((resolve) => {
          landList = () => {
            resolve(page([note("2")]));
          };
        });
      }
      return Promise.resolve(page([note("1", { status: "suggested" })]));
    });
    const { rerender } = render(<FollowUpsScreen />);
    await user.click(await screen.findByRole("button", { name: "Withdraw" }));
    await user.type(await screen.findByRole("textbox"), "Moved");

    search.value = "";
    rerender(<FollowUpsScreen />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenLastCalledWith(LIST);
    });
    await user.click(screen.getByRole("button", { name: "Withdraw suggestion" }));
    await waitFor(() => {
      expect(removed).toBe(true);
    });
    await act(async () => {
      landList();
      await Promise.resolve();
    });

    expect(await screen.findByText("Note 2")).toBeVisible();
    expect(screen.queryByText("Withdrawn.")).toBeNull();
  });
});
