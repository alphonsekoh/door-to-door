import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { LINE_HEIGHT, linesPushDown } from "../../../test/lines-push-down";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  onTestFinished,
  vi,
} from "vitest";
import { AdminFollowUps } from "@/components/admin/admin-follow-ups";
import type { FollowUp, FollowUpList } from "@/generated/types.gen";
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

/* The router's copy of the address, which a test moves only as Back or
   Forward would. No useRouter: a tab that went through it would throw here. */
const { search } = vi.hoisted(() => ({ search: { value: "" } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

const ANN = { id: "u1", name: "Ann Tan", image: null };
const ADMIN = { id: "a1", name: "Admin", image: null };

function note(id: string, over: Partial<FollowUp> = {}): FollowUp {
  return {
    id,
    householdId: `h-${id}`,
    blockId: "b1",
    blockName: "123",
    unitNumber: `#05-${id}`,
    visitId: null,
    status: "suggested",
    author: ANN,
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
    createdAt: "2026-10-01T04:00:00.000Z",
    ...over,
  };
}

const page = (data: FollowUp[], total = data.length): FollowUpList => ({
  data,
  pagination: { limit: 20, offset: 0, total, hasMore: data.length < total },
});

/* Counts are asked with limit=1; each tab's own page with limit=20, and the
   list whole, 100 at a time. No follow-up session is found for "Also add to". */
type Pages = Partial<Record<"review" | "list" | "dismissed", FollowUp[]>>;

function serve(pages: Pages) {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (init?.method !== undefined) return Promise.resolve({});
    return read(path, pages);
  });
}

function read(path: string, pages: Pages) {
  if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
  const which = path.includes("deleted=true")
    ? "dismissed"
    : path.includes("status=suggested")
      ? "review"
      : "list";
  const rows = pages[which] ?? [];
  return Promise.resolve(
    path.includes("limit=1&") || path.endsWith("limit=1")
      ? page(rows.slice(0, 1), rows.length)
      : page(rows),
  );
}

/* A full first page, as the server sends it: a window read stops once it holds what it asked for. */
const full = (from = 1, count = 20) =>
  Array.from({ length: count }, (_, i) => note(String(from + i)));

let replaceState: MockInstance<History["replaceState"]>;

beforeEach(() => {
  vi.clearAllMocks();
  search.value = "";
  localStorage.clear();
  useRole.mockReturnValue({ userId: "a1", isAdmin: true });
  useOnline.mockReturnValue(true);
  window.history.replaceState(null, "", "/admin/follow-ups");
  replaceState = vi.spyOn(window.history, "replaceState");
});

afterEach(() => {
  replaceState.mockRestore();
});

describe("AdminFollowUps", () => {
  it("counts what waits in each tab, on a line under its name", async () => {
    serve({ review: [note("1"), note("2")], list: [note("3", { status: "listed" })] });
    render(<AdminFollowUps />);
    const review = await screen.findByRole("button", { name: "To review, 2" });
    expect(review).toHaveAttribute("aria-pressed", "true");
    // Two lines, so the label never wraps mid-phrase at phone width.
    expect([...review.children].map((line) => line.textContent)).toEqual(["To review", "2"]);
    expect(screen.getByRole("button", { name: "On the list, 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismissed" })).toBeInTheDocument();
  });

  it("reads the tabs without numbers when the counts fail", async () => {
    apiFetch.mockImplementation((path: string) =>
      path.endsWith("limit=1")
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(page([])),
    );
    render(<AdminFollowUps />);
    expect(await screen.findByText("No suggestions to review.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "To review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "On the list" })).toBeInTheDocument();
  });

  it("adds a suggestion to the list from a sheet, and both tabs re-read", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to list" }));
    const sheet = within(screen.getByRole("dialog", { name: "Add to the follow-up list, #05-1" }));
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups/1", {
        method: "PATCH",
        body: JSON.stringify({ status: "listed" }),
      });
    });
    await waitFor(() => {
      expect(
        apiFetch.mock.calls.filter(
          ([path]) => path === "/follow-ups?status=suggested&limit=20&offset=0",
        ),
      ).toHaveLength(2);
    });
  });

  it("dismisses a suggestion with a reason the author will see", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    const sheet = within(screen.getByRole("dialog", { name: "Dismiss this suggestion?" }));
    expect(sheet.getByText("Ann will be told it was not added, with your reason.")).toBeVisible();
    fireEvent.change(sheet.getByLabelText("Why not add it?"), { target: { value: "Moved" } });
    fireEvent.click(sheet.getByRole("button", { name: "Dismiss suggestion" }));
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups/1/remove", {
        method: "POST",
        body: JSON.stringify({ reason: "Moved" }),
      });
    });
  });

  it("keeps a suggestion on Keep it, with nothing sent", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    const sheet = within(screen.getByRole("dialog", { name: "Dismiss this suggestion?" }));
    fireEvent.click(sheet.getByRole("button", { name: "Keep it" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(apiFetch).not.toHaveBeenCalledWith("/follow-ups/1/remove", expect.anything());
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
  });

  it("edits a suggestion in the sheet", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const sheet = within(screen.getByRole("dialog", { name: "Edit suggestion, #05-1" }));
    fireEvent.change(sheet.getByLabelText("Why should we go back?"), {
      target: { value: "Changed" },
    });
    fireEvent.click(sheet.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(apiFetch).toHaveBeenCalledWith("/follow-ups/1", {
      method: "PATCH",
      body: JSON.stringify({ note: "Changed" }),
    });
  });

  it("closes the edit sheet on Cancel", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("offers Mark done, Edit and Remove on the list", async () => {
    search.value = "tab=list";
    serve({ list: [note("3", { status: "listed" })] });
    render(<AdminFollowUps />);
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from list" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to list" })).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith(
      "/follow-ups?status=listed&outstanding=true&limit=100&offset=0",
    );
  });

  /* Five listed notes on four doors: #05-a carries two. */
  const fiveOnFour = [
    note("1", {
      status: "listed",
      householdId: "ha",
      unitNumber: "#05-a",
      note: "Bring the flyer",
    }),
    note("2", { status: "listed", householdId: "hb", unitNumber: "#05-b" }),
    note("3", {
      status: "listed",
      householdId: "ha",
      unitNumber: "#05-a",
      note: "Ask for Mrs Lim",
    }),
    note("4", { status: "listed", householdId: "hc", unitNumber: "#05-c" }),
    note("5", { status: "listed", householdId: "hd", unitNumber: "#05-d" }),
  ];

  it("counts households on the list, as the New session picker does, one row each", async () => {
    search.value = "tab=list";
    serve({ list: fiveOnFour });
    render(<AdminFollowUps />);
    expect(await screen.findByRole("button", { name: "On the list, 4" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const doors = await screen.findAllByRole("link", { name: /^Blk 123 · #05-/ });
    expect(doors.map((door) => door.getAttribute("href"))).toEqual([
      "/households/ha",
      "/households/hb",
      "/households/hc",
      "/households/hd",
    ]);
    const row = doors[0]?.closest("li");
    if (!row) throw new Error("expected a row");
    expect(within(row).getAllByRole("link")).toHaveLength(1);
    expect(within(row).getByText("Bring the flyer")).toBeVisible();
    expect(within(row).getByText("Ask for Mrs Lim")).toBeVisible();
    expect(within(row).getAllByRole("button", { name: "Mark done" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("reads the list and its count again once a note on it is marked done", async () => {
    search.value = "tab=list";
    serve({ list: fiveOnFour });
    render(<AdminFollowUps />);
    const [first] = await screen.findAllByRole("button", { name: "Mark done" });
    if (first === undefined) throw new Error("expected a note");
    fireEvent.click(first);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups/1", {
        method: "PATCH",
        body: JSON.stringify({ done: true }),
      });
    });
    await waitFor(() => {
      expect(
        apiFetch.mock.calls.filter(
          ([path]) => path === "/follow-ups?status=listed&outstanding=true&limit=100&offset=0",
        ),
      ).toHaveLength(2);
    });
  });

  it("counts households on the list from another tab too", async () => {
    serve({ review: [note("9")], list: fiveOnFour });
    render(<AdminFollowUps />);
    expect(await screen.findByRole("button", { name: "On the list, 4" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "To review, 1" })).toBeInTheDocument();
  });

  it("lets only the newest count of the list land", async () => {
    let late: (value: FollowUpList) => void = () => undefined;
    let listReads = 0;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) return Promise.resolve({});
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      if (path.includes("status=suggested")) return Promise.resolve(page([note("9")]));
      listReads += 1;
      if (listReads > 1) return Promise.resolve(page(fiveOnFour.slice(0, 2)));
      return new Promise((resolve) => {
        late = resolve;
      });
    });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    const sheet = within(screen.getByRole("dialog", { name: "Dismiss this suggestion?" }));
    fireEvent.change(sheet.getByLabelText("Why not add it?"), { target: { value: "Moved" } });
    fireEvent.click(sheet.getByRole("button", { name: "Dismiss suggestion" }));
    expect(await screen.findByRole("button", { name: "On the list, 2" })).toBeInTheDocument();

    late(page(fiveOnFour));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("button", { name: "On the list, 2" })).toBeInTheDocument();
  });

  it("reads every page of the list before counting or showing it", async () => {
    search.value = "tab=list";
    apiFetch.mockImplementation((path: string) => {
      if (path.includes("status=suggested")) return Promise.resolve(page([]));
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      return Promise.resolve(
        path.endsWith("offset=0")
          ? {
              data: fiveOnFour.slice(0, 3),
              pagination: { limit: 100, offset: 0, total: 5, hasMore: true },
            }
          : {
              data: fiveOnFour.slice(3),
              pagination: { limit: 100, offset: 3, total: 5, hasMore: false },
            },
      );
    });
    render(<AdminFollowUps />);
    expect(await screen.findByRole("button", { name: "On the list, 4" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Blk 123 · #05-d" })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith(
      "/follow-ups?status=listed&outstanding=true&limit=100&offset=3",
    );
  });

  it("shows what was taken off, by whom and why, with nothing to change", async () => {
    search.value = "tab=dismissed";
    const deletedAt = new Date(2026, 9, 20, 12).toISOString();
    serve({
      dismissed: [
        note("1", { deletedAt, deletedBy: ADMIN, deleteReason: "Moved away" }),
        note("2", { deletedAt, deletedBy: ANN }),
        note("3", { status: "listed", author: ADMIN, deletedAt, deletedBy: ADMIN }),
      ],
    });
    render(<AdminFollowUps />);
    expect(await screen.findByText("Dismissed by Admin · 20 Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Reason: Moved away")).toBeInTheDocument();
    expect(screen.getByText("Withdrawn by Ann Tan · 20 Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Removed from the list by Admin · 20 Oct 2026")).toBeInTheDocument();
    expect(screen.getAllByText(/^Suggested by Ann Tan/)).toHaveLength(2);
    expect(screen.getByText(/^Added by Admin/)).toBeInTheDocument();
    for (const name of [
      "Mark done",
      "Reopen",
      "Edit",
      "Dismiss",
      "Remove from list",
      "Add to list",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it.each([
    [
      "review",
      "No suggestions to review.",
      "When a member suggests a return visit, it appears here.",
    ],
    [
      "list",
      "The follow-up list is empty.",
      "Add households from Needs a return visit, or from a household's page.",
    ],
    ["dismissed", "Nothing has been dismissed.", null],
  ])("says plainly when %s is empty", async (tab, title, detail) => {
    search.value = `tab=${tab}`;
    serve({});
    render(<AdminFollowUps />);
    expect(await screen.findByText(title)).toBeInTheDocument();
    if (detail !== null) expect(screen.getByText(detail)).toBeInTheDocument();
  });

  /* Not router.replace: the page checks the admin on the server, so that
     waited on a round trip, and with no signal the screen became Offline. */
  it("switches tabs at once through the address, before the router reports it", async () => {
    serve({ list: [note("1", { status: "listed" })] });
    render(<AdminFollowUps />);
    await screen.findByText("No suggestions to review.");

    fireEvent.click(screen.getByRole("button", { name: /^On the list/ }));
    expect(screen.getByRole("button", { name: /^On the list/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/admin/follow-ups?tab=list");
    expect(window.location.search).toBe("?tab=list");
    expect(await screen.findByText("Note 1")).toBeInTheDocument();

    // The tab already shown writes nothing.
    fireEvent.click(screen.getByRole("button", { name: /^On the list/ }));
    expect(replaceState).toHaveBeenCalledOnce();
  });

  /* Open the follow-up list, from New session and Add households, asks for
     the list (#137); a bare or mistyped URL still opens To review. */
  it.each([
    ["tab=list", /^On the list/, "The follow-up list is empty."],
    ["", /^To review/, "No suggestions to review."],
    ["tab=List", /^To review/, "No suggestions to review."],
  ])("opens on the tab the URL names (%j), and To review otherwise", async (query, tab, empty) => {
    search.value = query;
    serve({});
    render(<AdminFollowUps />);
    expect(await screen.findByText(empty)).toBeInTheDocument();
    const pressed = screen.getAllByRole("button", { pressed: true });
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName(tab);
  });

  it("gives focus back to Show more after a page that leaves more", async () => {
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions")) return Promise.resolve({ data: [] });
      if (path.endsWith("limit=1")) return Promise.resolve(page([note("1")], 22));
      if (path.endsWith("offset=0")) {
        return Promise.resolve({
          data: full(),
          pagination: { limit: 20, offset: 0, total: 22, hasMore: true },
        });
      }
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const user = userEvent.setup();
    render(<AdminFollowUps />);
    const button = await screen.findByRole("button", { name: "Show more" });
    await pressByKey(user, button);
    expect(button).toBeDisabled();
    await focusDropped();

    finish({
      data: [note("21")],
      pagination: { limit: 20, offset: 20, total: 22, hasMore: true },
    });
    await screen.findByText("Note 21");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  it("pages with Show more", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions")) return Promise.resolve({ data: [] });
      if (path.endsWith("limit=1")) return Promise.resolve(page([note("1")], 21));
      return Promise.resolve(
        path.endsWith("offset=0")
          ? { data: full(), pagination: { limit: 20, offset: 0, total: 21, hasMore: true } }
          : {
              data: [note("21")],
              pagination: { limit: 20, offset: 20, total: 21, hasMore: false },
            },
      );
    });
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Note 21")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("reports a failed read and tries again", async () => {
    apiFetch
      .mockImplementationOnce(() => Promise.reject(new TypeError("offline")))
      .mockImplementation(() => Promise.resolve(page([])));
    render(<AdminFollowUps />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the list.");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No suggestions to review.")).toBeInTheDocument();
  });

  it("lets only the newest tab's answer land", async () => {
    let late: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation((path: string) => {
      if (path === "/follow-ups?status=suggested&limit=20&offset=0") {
        return new Promise((resolve) => {
          late = resolve;
        });
      }
      return Promise.resolve(page([]));
    });
    const { rerender } = render(<AdminFollowUps />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/follow-ups?status=suggested&limit=20&offset=0");
    });
    search.value = "tab=list";
    rerender(<AdminFollowUps />);
    expect(await screen.findByText("The follow-up list is empty.")).toBeInTheDocument();
    late(page([note("9")]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("Note 9")).toBeNull();
  });

  it("explains how the list works under it, so the first door is in view", async () => {
    serve({ review: [note("1")] });
    render(<AdminFollowUps />);
    const hint = await screen.findByRole("region", { name: "How the follow-up list works" });
    expect(hint).toHaveTextContent(
      "Then create a Follow-up session and pick which of them to visit; members can record any unit in its blocks, and a visit at a household you pick marks its follow-up done.",
    );
    const first = await screen.findByRole("button", { name: "Add to list" });
    expect(first.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("explains how the list works, once", async () => {
    serve({});
    render(<AdminFollowUps />);
    const hint = await screen.findByRole("region", { name: "How the follow-up list works" });
    fireEvent.click(within(hint).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "How the follow-up list works" })).toBeNull();
  });
});

/* A note that leaves its tab after a change made from it is replaced, where it
   was, by a sentence that takes focus (#300). */
describe("a note that leaves its tab (#300)", () => {
  /* The change is answered by hand; the reads after it see `after`. */
  function serveChange(before: Pages, after: Pages, holdReread = false) {
    const change = { release: (): void => undefined, reread: (): void => undefined };
    let changed = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === undefined && changed && holdReread && !/limit=1(&|$)/.test(path)) {
        return new Promise((resolve) => {
          change.reread = () => {
            resolve(read(path, after));
          };
        });
      }
      if (init?.method === undefined) return read(path, changed ? after : before);
      return new Promise((resolve) => {
        change.release = () => {
          changed = true;
          resolve({});
        };
      });
    });
    return change;
  }

  const requests = () => apiFetch.mock.calls.filter((call) => methodOf(call) !== undefined).length;

  const suggestions = [note("1"), note("2"), note("3")];
  const without = (notes: FollowUp[], id: string) => notes.filter((one) => one.id !== id);

  function between(line: HTMLElement, before: string, after: string | null) {
    const item = line.closest("li");
    expect(item?.previousElementSibling).toHaveTextContent(before);
    if (after === null) expect(item?.nextElementSibling).toBeNull();
    else expect(item?.nextElementSibling).toHaveTextContent(after);
  }

  it("Add to list says what the sheet said in the note's place, not above the list", async () => {
    const change = serveChange(
      { review: suggestions },
      { review: without(suggestions, "2"), list: [note("2", { status: "listed" })] },
    );
    const user = userEvent.setup();
    render(<AdminFollowUps />);
    const adds = await screen.findAllByRole("button", { name: "Add to list" });
    await pressByKey(user, at(adds, 1));
    const add = within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Add to list",
    });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    change.release();

    const line = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    between(line, "Note 1", "Note 3");
    // In the list, not a notice standing above it, out of sight.
    expect(line.closest("ul")).not.toBeNull();
    await user.keyboard("{Enter}");
    expect(requests()).toBe(1);
  });

  it("Dismiss ends on Dismissed. in the note's place", async () => {
    const change = serveChange({ review: suggestions }, { review: without(suggestions, "3") });
    const user = userEvent.setup();
    render(<AdminFollowUps />);
    const dismisses = await screen.findAllByRole("button", { name: "Dismiss" });
    await pressByKey(user, at(dismisses, 2));
    await user.type(await screen.findByLabelText("Why not add it?"), "Moved");
    await user.click(screen.getByRole("button", { name: "Dismiss suggestion" }));
    change.release();

    const line = await screen.findByText("Dismissed.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    between(line, "Note 2", null);
  });

  describe("on the list", () => {
    const listed = (id: string, household: string) =>
      note(id, { status: "listed", householdId: household, unitNumber: `#05-${household}` });
    const notes = [listed("1", "ha"), listed("2", "hb"), listed("3", "hc")];

    beforeEach(() => {
      search.value = "tab=list";
    });

    it("Mark done on a door's only note puts the sentence among the doors", async () => {
      const change = serveChange({ list: notes }, { list: without(notes, "2") });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      await pressByKey(user, at(marks, 1));
      await focusDropped();
      change.release();

      const line = await screen.findByText("Marked done.");
      expect(line).toHaveFocus();
      between(line, "Note 1", "Note 3");
      await user.keyboard("{Enter}");
      expect(requests()).toBe(1);
      await user.tab();
      expect(screen.getByRole("link", { name: /#05-hc/ })).toHaveFocus();
    });

    it("Mark done on one of a door's notes puts the sentence among that door's notes", async () => {
      const two = [listed("1", "ha"), listed("2", "ha"), listed("3", "hc")];
      const change = serveChange({ list: two }, { list: without(two, "1") });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      await pressByKey(user, at(marks, 0));
      await focusDropped();
      change.release();

      const line = await screen.findByText("Marked done.");
      expect(line).toHaveFocus();
      // Inside the door's own notes, before the one that was after it.
      expect(line.parentElement?.nextElementSibling).toHaveTextContent("Note 2");
      expect(line.closest("li")?.querySelector("a")).toHaveTextContent("#05-ha");
    });

    it("Mark done on a door's second note, after the first's re-read failed, puts the sentence among the doors when the door goes (#328)", async () => {
      const grouped = [listed("0", "h0"), listed("1", "ha"), listed("2", "ha"), listed("3", "hc")];
      let changes = 0;
      let failed = false;
      apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
        if (init?.method !== undefined) {
          changes += 1;
          return Promise.resolve({});
        }
        if (changes === 1 && !failed && !/limit=1(&|$)/.test(path)) {
          failed = true;
          return Promise.reject(new TypeError("offline"));
        }
        return read(path, {
          list: changes === 2 ? grouped.filter((one) => one.id === "0" || one.id === "3") : grouped,
        });
      });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      await pressByKey(user, at(await screen.findAllByRole("button", { name: "Mark done" }), 1));
      await waitFor(() => {
        expect(failed).toBe(true);
      });
      await pressByKey(user, at(screen.getAllByRole("button", { name: "Mark done" }), 2));

      const line = await screen.findByText("Marked done.");
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      between(line, "Note 0", "Note 3");
    });

    it("Remove from list ends on its sentence after the last door", async () => {
      const change = serveChange({ list: notes }, { list: without(notes, "3") });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const removes = await screen.findAllByRole("button", { name: "Remove from list" });
      await pressByKey(user, at(removes, 2));
      await user.type(await screen.findByLabelText("Why take it off the list?"), "Moved away");
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from list" }),
      );
      change.release();

      const line = await screen.findByText("Removed from the list.");
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      between(line, "Note 2", null);
    });

    it("Remove from list ends on its sentence once the sheet has given focus back to its opener", async () => {
      const change = serveChange({ list: notes }, { list: without(notes, "2") }, true);
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const removes = await screen.findAllByRole("button", { name: "Remove from list" });
      const opener = at(removes, 1);
      await pressByKey(user, opener);
      await user.type(await screen.findByLabelText("Why take it off the list?"), "Moved away");
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from list" }),
      );
      change.release();

      // The sheet closed with the row still there: its close gave focus to the opener.
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(opener).toHaveFocus();
      });
      change.reread();
      const line = await screen.findByText("Removed from the list.");
      expect(line).toHaveFocus();
      between(line, "Note 1", "Note 3");
    });

    it("Remove from list by a tap, which focused nothing, takes focus on its sentence (D-350-1)", async () => {
      const change = serveChange({ list: notes }, { list: without(notes, "2") }, true);
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const removes = await screen.findAllByRole("button", { name: "Remove from list" });
      fireEvent.click(at(removes, 1));
      await user.type(await screen.findByLabelText("Why take it off the list?"), "Moved away");
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from list" }),
      );
      change.release();
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(document.body).toHaveFocus();
      });

      change.reread();
      const line = await screen.findByText("Removed from the list.");
      expect(line).toHaveFocus();
      between(line, "Note 1", "Note 3");
    });

    describe("after a tap, which focuses no button", () => {
      afterEach(() => {
        vi.restoreAllMocks();
      });

      /* The household's box is far taller than the note's: a row guessed from
         the markup would be it. */
      function boxes() {
        const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
          this: Element,
        ) {
          const row = this.getAttribute("data-left-row");
          const [top, bottom] =
            row === "list:ha:2"
              ? [-300, -100]
              : row?.startsWith("list:") === true
                ? [-900, 700]
                : this.textContent.startsWith("Marked done.")
                  ? [-300, -250]
                  : [100, 200];
          return { top, bottom, height: bottom - top } as DOMRect;
        });
        return scrollBy;
      }

      it("holds the page by the note's own height, not its household's", async () => {
        const two = [listed("1", "ha"), listed("2", "ha"), listed("3", "hc")];
        const change = serveChange({ list: two }, { list: without(two, "2") });
        const scrollBy = boxes();
        render(<AdminFollowUps />);
        const marks = await screen.findAllByRole("button", { name: "Mark done" });
        fireEvent.click(at(marks, 1), { detail: 1 });
        change.release();

        await screen.findByText("Marked done.");
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
      });

      it("puts the sentence's middle on the tap when the note began above the view and its button is far from the foot (#332)", async () => {
        const two = [listed("1", "ha"), listed("2", "ha"), listed("3", "hc")];
        const change = serveChange({ list: two }, { list: without(two, "2") });
        // The page at 1000; a note 788 tall begun above the view, its Mark done tapped at 330.
        Object.defineProperty(window, "scrollY", {
          value: 1000,
          configurable: true,
          writable: true,
        });
        onTestFinished(() => {
          Object.defineProperty(window, "scrollY", {
            value: 0,
            configurable: true,
            writable: true,
          });
        });
        const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
          element.getAttribute("role") === "status"
            ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
            : real(element, pseudo),
        );
        render(<AdminFollowUps />);
        const mark = at(await screen.findAllByRole("button", { name: "Mark done" }), 1);
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
          this: Element,
        ) {
          const [top, bottom] =
            this === mark
              ? [281, 379]
              : this.getAttribute("data-left-row") === "list:ha:2"
                ? [-168, 620]
                : this.textContent.startsWith("Marked done.")
                  ? [-168, -86]
                  : [100, 200];
          return { top, bottom, height: bottom - top } as DOMRect;
        });
        fireEvent.click(mark, { detail: 1, clientY: 330 });
        change.release();

        await screen.findByText("Marked done.");
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
      });

      it("does the same after a tap that focused its button, as Chromium's does, and the sentence has focus (#339)", async () => {
        const two = [listed("1", "ha"), listed("2", "ha"), listed("3", "hc")];
        const change = serveChange({ list: two }, { list: without(two, "2") });
        Object.defineProperty(window, "scrollY", {
          value: 1000,
          configurable: true,
          writable: true,
        });
        onTestFinished(() => {
          Object.defineProperty(window, "scrollY", {
            value: 0,
            configurable: true,
            writable: true,
          });
        });
        const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
          element.getAttribute("role") === "status"
            ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
            : real(element, pseudo),
        );
        render(<AdminFollowUps />);
        const mark = at(await screen.findAllByRole("button", { name: "Mark done" }), 1);
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
          this: Element,
        ) {
          const [top, bottom] =
            this === mark
              ? [281, 379]
              : this.getAttribute("data-left-row") === "list:ha:2"
                ? [-168, 620]
                : this.textContent.startsWith("Marked done.")
                  ? [-168, -86]
                  : [100, 200];
          return { top, bottom, height: bottom - top } as DOMRect;
        });
        mark.focus();
        fireEvent.click(mark, { detail: 1, clientY: 330 });
        await focusDropped();
        change.release();

        const line = await screen.findByText("Marked done.");
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
        expect(line).toHaveFocus();
      });
    });

    it("puts the sentence above the empty line when the last door goes", async () => {
      const change = serveChange({ list: [at(notes, 0)] }, { list: [] });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      await pressByKey(user, await screen.findByRole("button", { name: "Mark done" }));
      await focusDropped();
      change.release();

      const line = await screen.findByText("Marked done.");
      expect(line).toHaveFocus();
      expect(line.parentElement?.nextElementSibling).toHaveTextContent(
        "The follow-up list is empty.",
      );
    });

    it("goes when the tab changes", async () => {
      const change = serveChange({ list: notes }, { list: without(notes, "2") });
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      await pressByKey(user, at(marks, 1));
      await focusDropped();
      change.release();
      await screen.findByText("Marked done.");

      fireEvent.click(screen.getByRole("button", { name: /^To review/ }));
      expect(screen.queryByText("Marked done.")).not.toBeInTheDocument();
    });
  });

  describe("Show more on its last page", () => {
    it("is replaced by an end line, which takes focus and does not scroll", async () => {
      const first = Array.from({ length: 20 }, (_, index) => note(String(index + 1)));
      let finish: (value: unknown) => void = () => undefined;
      apiFetch.mockImplementation((path: string) => {
        if (path.endsWith("limit=1")) return Promise.resolve(page([note("1")], 21));
        if (path.endsWith("offset=0")) {
          return Promise.resolve({
            data: first,
            pagination: { limit: 20, offset: 0, total: 21, hasMore: true },
          });
        }
        return new Promise((resolve) => {
          finish = resolve;
        });
      });
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const user = userEvent.setup();
      render(<AdminFollowUps />);
      await pressByKey(user, await screen.findByRole("button", { name: "Show more" }));
      await focusDropped();

      finish({
        data: [note("21")],
        pagination: { limit: 20, offset: 20, total: 21, hasMore: false },
      });
      const end = await screen.findByText("All 21 are shown.");
      await waitFor(() => {
        expect(end).toHaveFocus();
      });
      expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
      expect(scrolled).not.toHaveBeenCalled();
      scrolled.mockRestore();
    });
  });
});

describe("a read that fails after the list was shown (#301)", () => {
  const listed = (id: string) =>
    note(id, { status: "listed", householdId: `h${id}`, unitNumber: `#05-${id}` });

  it("keeps the rows and Show more when a page fails, says so under it and Show more asks again", async () => {
    const user = userEvent.setup();
    let next: { resolve: (value: unknown) => void; reject: (reason: unknown) => void } = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions")) return Promise.resolve({ data: [] });
      if (path.endsWith("limit=1")) return Promise.resolve(page([note("1")], 22));
      if (path.endsWith("offset=0")) {
        return Promise.resolve({
          data: full(),
          pagination: { limit: 20, offset: 0, total: 22, hasMore: true },
        });
      }
      return new Promise((resolve, reject) => {
        next = { resolve, reject };
      });
    });
    render(<AdminFollowUps />);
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
      next.resolve({
        data: [note("21")],
        pagination: { limit: 20, offset: 20, total: 22, hasMore: true },
      });
      await Promise.resolve();
    });
    expect(await screen.findByText("Note 21")).toBeInTheDocument();
    expect(screen.queryByText("Could not load more.")).toBeNull();
  });

  it("keeps the row after a Mark done whose re-read fails, with the line, and focus back on Mark done", async () => {
    search.value = "tab=list";
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    let changed = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          release = (value) => {
            changed = true;
            resolve(value);
          };
        });
      }
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      return changed
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(page([listed("1")]));
    });
    render(<AdminFollowUps />);
    const button = await screen.findByRole("button", { name: "Mark done" });
    await pressByKey(user, button);
    await focusDropped();
    await act(async () => {
      release({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Could not load the list. Check your connection. What is shown may be out of date.",
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Note 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark done" })).toHaveFocus();

    // Try again reads from the top and says it did.
    changed = false;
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
      answer(page([listed("1")]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
  });

  it("re-reads the tabs' counts as well as the list when Try again is pressed", async () => {
    search.value = "tab=list";
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => undefined;
    let changed = false;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          release = (value) => {
            changed = true;
            resolve(value);
          };
        });
      }
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      if (changed && !path.endsWith("limit=1")) return Promise.reject(new TypeError("offline"));
      return Promise.resolve(path.endsWith("limit=1") ? page([], 4) : page([listed("1")]));
    });
    render(<AdminFollowUps />);
    await user.click(await screen.findByRole("button", { name: "Mark done" }));
    await act(async () => {
      release({});
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The list says it, and so does the row whose change saved (D-315-5).
    expect(await screen.findAllByText(/What is shown may be out of date/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "To review, 4" })).toBeInTheDocument();

    const counted = () =>
      apiFetch.mock.calls.filter(([path]) => String(path).endsWith("limit=1")).length;
    const before = counted();
    changed = false;
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith("limit=1") ? page([], 9) : page([listed("1")])),
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "To review, 9" })).toBeInTheDocument();
    expect(counted()).toBeGreaterThan(before);
  });

  it("keeps the tabs and says the failure in the list's place when a tab reached by Back fails", async () => {
    serve({ review: [note("1")] });
    const { rerender } = render(<AdminFollowUps />);
    await screen.findByText("Note 1");

    apiFetch.mockRejectedValue(new TypeError("offline"));
    search.value = "tab=dismissed";
    rerender(<AdminFollowUps />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the list.");
    expect(screen.getByRole("button", { name: "Dismissed" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByText("Note 1")).toBeNull();
  });
});

/* A change that saved, then a re-read that failed: the row says so (D-315-5). */
describe("a saved change whose re-read fails (#315)", () => {
  let scrollBy: MockInstance<Window["scrollBy"]>;

  const OUT = /^Marked done\. What is shown may be out of date\.$/;
  const listed = (id: string, household = `h${id}`) =>
    note(id, { status: "listed", householdId: household, unitNumber: `#05-${household}` });

  beforeEach(() => {
    scrollBy = linesPushDown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /* The change saves when the test says; every read of a list after it fails, until `heal`. */
  function server(notes: FollowUp[]) {
    const control = { saved: false, heal: false, keep: false, release: (): void => undefined };
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method !== undefined) {
        return new Promise((resolve) => {
          control.release = () => {
            control.saved = true;
            resolve({});
          };
        });
      }
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      if (path.endsWith("limit=1")) return Promise.resolve(page([], notes.length));
      return control.saved && !control.heal
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(page(control.heal && !control.keep ? [] : notes));
    });
    return control;
  }

  async function land(control: { release: () => void }) {
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("says it above the controls on To review, with focus back on the pressed one, and not in the list's place", async () => {
    const user = userEvent.setup();
    const control = server([listed("1"), listed("2")]);
    render(<AdminFollowUps />);
    const marks = await screen.findAllByRole("button", { name: "Mark done" });
    await pressByKey(user, at(marks, 0));
    await focusDropped();
    await land(control);

    const line = await screen.findByText(OUT);
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(
      line.compareDocumentPosition(at(marks, 0)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(line.closest("li")).toHaveTextContent("Note 1");
    expect(screen.getAllByText(/What is shown may be out of date/)).toHaveLength(2);
    expect(at(screen.getAllByRole("button", { name: "Mark done" }), 0)).toHaveFocus();
  });

  it("keeps the pressed control where it was while the member is at it", async () => {
    const control = server([listed("1")]);
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }), { detail: 1 });
    await land(control);
    await screen.findByText(OUT);
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("moves nothing once focus is elsewhere", async () => {
    const control = server([listed("1")]);
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    screen.getByRole("button", { name: "Dismissed" }).focus();
    await land(control);
    await screen.findByText(OUT);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("goes with the next whole read, whose row leaves with its sentence", async () => {
    const control = server([listed("1")]);
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await screen.findByText(OUT);

    control.heal = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded.")).toBeInTheDocument();
    expect(screen.queryByText(OUT)).toBeNull();
    expect(screen.getByText("Marked done.")).toBeInTheDocument();
  });

  it("goes with a whole read that keeps the row", async () => {
    const control = server([listed("1")]);
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await land(control);
    await screen.findByText(OUT);

    control.heal = true;
    control.keep = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Loaded.")).toBeInTheDocument();
    expect(screen.queryByText(OUT)).toBeNull();
    expect(screen.getByText("Note 1")).toBeInTheDocument();
  });

  describe("on the grouped list", () => {
    beforeEach(() => {
      search.value = "tab=list";
    });

    it("says it for a door's only note, which the sentence would have named by the door", async () => {
      const control = server([listed("1", "ha"), listed("2", "hb")]);
      render(<AdminFollowUps />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      fireEvent.click(at(marks, 1), { detail: 1 });
      await land(control);

      const line = await screen.findByText(OUT);
      expect(line.closest("li")).toHaveTextContent("Note 2");
      expect(line.closest("li")).not.toHaveTextContent("Note 1");
    });

    it("says it for one of a door's notes, in that note's own place", async () => {
      const control = server([listed("1", "ha"), listed("2", "ha"), listed("3", "hb")]);
      render(<AdminFollowUps />);
      const marks = await screen.findAllByRole("button", { name: "Mark done" });
      fireEvent.click(at(marks, 1), { detail: 1 });
      await land(control);

      const line = await screen.findByText(OUT);
      expect(screen.getAllByText(OUT)).toHaveLength(1);
      const own = line.parentElement?.parentElement;
      expect(own).toHaveTextContent("Note 2");
      expect(own).not.toHaveTextContent("Note 1");
    });
  });
});

/* A server that honours limit and offset, so a list can be read page by page and again as a window. */
type Server = {
  rows: FollowUp[];
  sessions: unknown[] | "fails";
  /* Reads of the list that fail, from the next. */
  failing: boolean;
  /* Holds the answer to a read of the list until it settles, or answers at once. */
  hold: ((query: Record<string, string>) => Promise<void> | undefined) | null;
};

const SESSION_A = "01960000-0000-7000-8000-0000000000a1";
const SESSION_B = "01960000-0000-7000-8000-0000000000b2";
const session = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  kind: "regular",
  status: "ended",
  startedAt: "2026-03-03T12:00:00.000Z",
  endedAt: "2026-03-03T14:00:00.000Z",
  createdBy: ADMIN,
  createdAt: "2026-03-01T00:00:00.000Z",
  blockCount: 1,
  visitCount: 1,
  ...over,
});

function serveRows(rows: FollowUp[]): Server {
  const server: Server = { rows, sessions: [], failing: false, hold: null };
  apiFetch.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    const [route = "", search = ""] = path.split("?");
    const query = Object.fromEntries(new URLSearchParams(search));
    if (init?.method !== undefined) {
      const id = route.split("/")[2];
      const body = init.body === undefined ? {} : (JSON.parse(init.body) as { status?: string });
      // Added or dismissed: the note leaves To review. An edit changes its words only.
      if (route.endsWith("/remove") || body.status === "listed") {
        server.rows = server.rows.filter((one) => one.id !== id);
      }
      return {};
    }
    if (route === "/sessions") {
      if (server.sessions === "fails") throw new TypeError("offline");
      return { data: server.sessions };
    }
    // What the list held when asked, whatever it holds when the answer is let go.
    const limit = Number(query["limit"]);
    const offset = Number(query["offset"] ?? 0);
    const data = server.rows.slice(offset, offset + limit);
    const total = server.rows.length;
    await server.hold?.(query);
    if (server.failing && query["limit"] !== "1") throw new TypeError("offline");
    return {
      data,
      pagination: {
        limit,
        offset,
        total,
        hasMore: offset + data.length < total,
      },
    };
  });
  return server;
}

/* What the list was asked, in order: the address of each read, parsed, so no test depends on a query's key order. */
const asked = () =>
  apiFetch.mock.calls
    .map(([path]) => String(path).split("?"))
    .filter(([route]) => route === "/follow-ups")
    .map(([, search = ""]) => Object.fromEntries(new URLSearchParams(search)));
/* The tab's own reads, not the list's whole read that the tab counts make. */
const pages = () =>
  asked().filter((query) => query["limit"] !== "1" && query["status"] !== "listed");
const listReads = () => asked().filter((query) => query["status"] === "listed");
const counted = () => asked().filter((query) => query["limit"] === "1");
const lastAddress = () => String(replaceState.mock.calls.at(-1)?.[2]);

/* What a person sees or a reader hears: not inside a hidden box. */
const seen = (text: string) =>
  screen.queryAllByText(text).filter((element) => element.closest("[aria-hidden=true]") === null);

/* Holds every read of the list until opened. */
function gate(server: Server) {
  const waiting: (() => void)[] = [];
  server.hold = () =>
    new Promise((resolve) => {
      waiting.push(resolve);
    });
  return () => {
    server.hold = null;
    for (const resolve of waiting) resolve();
  };
}

const sheetFor = async (button: HTMLElement) => {
  fireEvent.click(button);
  const sheet = within(await screen.findByRole("dialog"));
  return sheet;
};

describe("filters on the follow-up list (#363)", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => note(String(i + 1)));

  it("asks for what the address holds, and shows it in the controls", async () => {
    search.value = `tab=review&sessionId=${SESSION_A}&from=2026-03-05&to=2026-03-06`;
    const server = serveRows(rows(2));
    server.sessions = [session(SESSION_A, "March")];
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    expect(pages()[0]).toEqual({
      status: "suggested",
      sessionId: SESSION_A,
      createdSince: new Date(2026, 2, 5).toISOString(),
      createdBefore: new Date(2026, 2, 7).toISOString(),
      limit: "20",
      offset: "0",
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Filter by session")).toHaveValue(SESSION_A);
    });
    expect(screen.getByLabelText("Suggested or added from")).toHaveValue("2026-03-05");
    expect(screen.getByLabelText("Suggested or added to")).toHaveValue("2026-03-06");
  });

  it("reads junk in the address as no filter", async () => {
    search.value = "tab=review&sessionId=nope&from=2026-02-30&to=soon";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    expect(pages()[0]).toEqual({ status: "suggested", limit: "20", offset: "0" });
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("shows the filters on every tab", async () => {
    serveRows(rows(1));
    render(<AdminFollowUps />);
    for (const name of [/^To review/, /^On the list/, /^Dismissed/]) {
      fireEvent.click(await screen.findByRole("button", { name }));
      expect(await screen.findByLabelText("Filter by session")).toBeInTheDocument();
      expect(screen.getByLabelText("Suggested or added from")).toBeInTheDocument();
      expect(screen.getByLabelText("Suggested or added to")).toBeInTheDocument();
    }
  });

  it("lists the sessions after the two fixed options, newest first, with no draft", async () => {
    const server = serveRows(rows(1));
    server.sessions = [
      session(SESSION_A, "March", { startedAt: "2026-03-03T12:00:00.000Z" }),
      session("d", "Not yet", { status: "draft", startedAt: null }),
      session(SESSION_B, "Return", { kind: "follow_up", startedAt: "2026-04-09T12:00:00.000Z" }),
    ];
    render(<AdminFollowUps />);
    const select = await screen.findByLabelText("Filter by session");
    await waitFor(() => {
      expect(within(select).getAllByRole("option")).toHaveLength(4);
    });
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Any session",
      "Not from a session",
      "Return · 9 Apr 2026 · Follow-up",
      "March · 3 Mar 2026 · Door-to-door",
    ]);
  });

  it("writes a picked session to the address with the tab, and asks for it", async () => {
    const server = serveRows(rows(1));
    server.sessions = [session(SESSION_A, "March")];
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    await waitFor(() => {
      expect(
        within(screen.getByLabelText("Filter by session")).getAllByRole("option"),
      ).toHaveLength(3);
    });
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: SESSION_A } });
    expect(replaceState).toHaveBeenLastCalledWith(
      null,
      "",
      `/admin/follow-ups?tab=review&sessionId=${SESSION_A}`,
    );
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({ status: "suggested", sessionId: SESSION_A });
    });
    expect(counted().at(-1)).toMatchObject({ status: "suggested", sessionId: SESSION_A });
  });

  it("asks for notes from no session as fromSession=false, with no session id", async () => {
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({ fromSession: "false" });
    });
    expect(pages().at(-1)).not.toHaveProperty("sessionId");
  });

  it("asks for the device's day: From's midnight, and the one after To's", async () => {
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    fireEvent.change(screen.getByLabelText("Suggested or added from"), {
      target: { value: "2026-12-30" },
    });
    fireEvent.change(screen.getByLabelText("Suggested or added to"), {
      target: { value: "2026-12-31" },
    });
    expect(lastAddress()).toBe("/admin/follow-ups?tab=review&from=2026-12-30&to=2026-12-31");
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({
        createdSince: new Date(2026, 11, 30).toISOString(),
        createdBefore: new Date(2027, 0, 1).toISOString(),
      });
    });
  });

  it("keeps the rows while the filter reads, and makes no page request of its own", async () => {
    const server = serveRows(rows(2));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    const open = gate(server);
    server.rows = [note("9")];
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({ fromSession: "false" });
    });
    expect(screen.getByText("Note 1")).toBeInTheDocument();
    open();
    expect(await screen.findByText("Note 9")).toBeInTheDocument();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("keeps the filters when a tab is pressed, for every tab", async () => {
    search.value = "tab=review&sessionId=none";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    fireEvent.click(screen.getByRole("button", { name: /^On the list/ }));
    expect(lastAddress()).toBe("/admin/follow-ups?tab=list&sessionId=none");
    await waitFor(() => {
      expect(listReads().at(-1)).toMatchObject({
        status: "listed",
        outstanding: "true",
        fromSession: "false",
      });
    });
    fireEvent.click(screen.getByRole("button", { name: /^Dismissed/ }));
    await waitFor(() => {
      expect(
        asked()
          .filter((query) => query["deleted"] === "true")
          .at(-1),
      ).toMatchObject({
        fromSession: "false",
      });
    });
  });

  it("counts the tabs under the filters", async () => {
    search.value = `tab=review&sessionId=${SESSION_A}`;
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    await waitFor(() => {
      expect(
        asked().filter((query) => query["status"] === "listed" && query["sessionId"] === SESSION_A),
      ).not.toHaveLength(0);
    });
    expect(counted().every((query) => query["sessionId"] === SESSION_A)).toBe(true);
    expect(counted().length).toBeGreaterThan(0);
  });

  it("shows Clear filters only while a filter is set, and clears them keeping the tab", async () => {
    search.value = "tab=list&sessionId=none&from=2026-03-05";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Clear filters" }));
    expect(lastAddress()).toBe("/admin/follow-ups?tab=list");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(screen.getByLabelText("Filter by session")).toHaveValue("");
    expect(screen.getByLabelText("Suggested or added from")).toHaveValue("");
    await waitFor(() => {
      expect(listReads().at(-1)).toEqual({
        status: "listed",
        outstanding: "true",
        limit: "100",
        offset: "0",
      });
    });
  });

  it("says nothing matches when a filter is set, and each tab's own words when none is", async () => {
    search.value = "tab=review&sessionId=none";
    serveRows([]);
    render(<AdminFollowUps />);
    expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
    expect(screen.queryByText("No suggestions to review.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("No suggestions to review.")).toBeInTheDocument();
    for (const [tab, words] of [
      [/^On the list/, "The follow-up list is empty."],
      [/^Dismissed/, "Nothing has been dismissed."],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: tab }));
      expect(await screen.findByText(words)).toBeInTheDocument();
    }
    fireEvent.change(screen.getByLabelText("Suggested or added to"), {
      target: { value: "2026-03-05" },
    });
    expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
  });

  it("leaves the two fixed options when the sessions cannot be read, and asks again at the next filter", async () => {
    const server = serveRows(rows(1));
    server.sessions = "fails";
    render(<AdminFollowUps />);
    expect(await screen.findByText("Note 1")).toBeInTheDocument();
    const select = screen.getByLabelText("Filter by session");
    expect(within(select).getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
    const sessionReads = () =>
      apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/sessions")).length;
    expect(sessionReads()).toBe(1);

    server.sessions = [session(SESSION_A, "March")];
    fireEvent.change(select, { target: { value: "none" } });
    await waitFor(() => {
      expect(within(select).getAllByRole("option")).toHaveLength(3);
    });
    expect(sessionReads()).toBe(2);
    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() => {
      expect(pages().length).toBeGreaterThan(2);
    });
    expect(sessionReads()).toBe(2);
  });

  it("draws only the newest pick when an older one answers last", async () => {
    const server = serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    const answers: (() => void)[] = [];
    server.hold = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });
    const select = screen.getByLabelText("Filter by session");
    server.rows = [note("7")];
    fireEvent.change(select, { target: { value: "none" } });
    await waitFor(() => {
      expect(answers.length).toBeGreaterThan(0);
    });
    const first = answers.length;
    server.rows = [note("8")];
    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() => {
      expect(answers.length).toBeGreaterThan(first);
    });
    // The newer pick's reads answer first, then the older.
    for (const answer of answers.slice(first)) answer();
    expect(await screen.findByText("Note 8")).toBeInTheDocument();
    for (const answer of answers.slice(0, first)) answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("Note 7")).toBeNull();
    expect(screen.getByText("Note 8")).toBeInTheDocument();
  });

  it("draws nothing from a read for filters just left, settled before the next read starts", async () => {
    // Only the timeout is faked, so a real macrotask below lets every pending promise run.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const server = serveRows(rows(1));
    const settle = gate(server);
    server.rows = [note("9")];
    const { rerender } = render(<AdminFollowUps />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // The first read is out. Change the filter, and settle it before the new read's timer fires.
    search.value = "tab=review&sessionId=none";
    rerender(<AdminFollowUps />);
    await act(async () => {
      settle();
      await new Promise((resolve) => setImmediate(resolve));
    });
    expect(screen.queryByText("Note 9")).toBeNull();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Note 9")).toBeInTheDocument();
  });

  it("keeps what is typed into a date while the year is partial, and ends at the year typed", async () => {
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    const from = screen.getByLabelText("Suggested or added from");
    for (const typed of ["0002-12-16", "0020-12-16", "0202-12-16", "2026-12-16"]) {
      fireEvent.change(from, { target: { value: typed } });
      expect(from).toHaveValue(typed);
      expect(lastAddress()).toBe(`/admin/follow-ups?tab=review&from=${typed}`);
    }
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({ createdSince: new Date(2026, 11, 16).toISOString() });
    });
    // A year typed so far is never sent as a 19xx one.
    expect(pages().some((query) => query["createdSince"]?.startsWith("19") === true)).toBe(false);
  });

  it("shows no count under a filter it was not read for when the count fails", async () => {
    const server = serveRows(rows(2));
    render(<AdminFollowUps />);
    await screen.findByRole("button", { name: "To review, 2" });
    server.rows = [note("5")];
    apiFetch.mockImplementation((path: string) =>
      path.includes("limit=1&") || path.endsWith("limit=1")
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(page([note("5")])),
    );
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    expect(await screen.findByText("Note 5")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "To review" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^To review, / })).toBeNull();
  });

  it("keeps Show more waiting while a read of the list is out", async () => {
    const server = serveRows(rows(30));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    const more = screen.getByRole("button", { name: "Show more" });
    const open = gate(server);
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    await waitFor(() => {
      expect(more).toBeDisabled();
    });
    expect(more).toHaveTextContent("Loading…");
    open();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Show more" })).toBeEnabled();
    });
  });
});

describe("keeping the rows drawn after a change (#363)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => note(String(i + 1)));

  /* To review with `shown` rows drawn, by pressing Show more as many times as it takes. */
  async function drawn(shown: number) {
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    while (screen.queryAllByRole("listitem").length < shown) {
      const before = screen.queryAllByRole("listitem").length;
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      await waitFor(() => {
        expect(screen.queryAllByRole("listitem").length).toBeGreaterThan(before);
      });
    }
  }

  async function addToList(index: number) {
    const sheet = await sheetFor(at(screen.getAllByRole("button", { name: "Add to list" }), index));
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);
  }

  const items = () => screen.getAllByRole("listitem").map((item) => item.textContent);

  it("reads again as many rows as were drawn, and puts the sentence where the row was", async () => {
    search.value = "tab=review&sessionId=none";
    serveRows(many(100));
    await drawn(60);
    const before = pages().length;
    await addToList(29);

    const line = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    const reload = pages().slice(before);
    expect(reload).toEqual([
      { status: "suggested", fromSession: "false", limit: "60", offset: "0" },
    ]);
    const shown = screen.getAllByRole("listitem");
    // 60 notes drawn: the promoted one is gone, the sentence stands in its place, the next came in.
    expect(shown).toHaveLength(61);
    const place = shown.indexOf(line.closest("li") as HTMLElement);
    expect(shown[place - 1]).toHaveTextContent("Note 29");
    expect(shown[place + 1]).toHaveTextContent("Note 31");
    expect(screen.queryByText("Note 30")).toBeNull();
    expect(screen.getByText("Note 61")).toBeInTheDocument();

    // The next Show more continues from there.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => {
      expect(pages().at(-1)).toMatchObject({ offset: "60", limit: "20" });
    });
  });

  it("does the same for Dismiss", async () => {
    serveRows(many(100));
    await drawn(40);
    const before = pages().length;
    fireEvent.click(at(screen.getAllByRole("button", { name: "Dismiss" }), 9));
    fireEvent.change(await screen.findByLabelText("Why not add it?"), {
      target: { value: "Moved" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss suggestion" }));
    const line = await screen.findByText("Dismissed.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(pages().slice(before)).toEqual([{ status: "suggested", limit: "40", offset: "0" }]);
    const shown = screen.getAllByRole("listitem");
    expect(shown).toHaveLength(41);
    const place = shown.indexOf(line.closest("li") as HTMLElement);
    expect(shown[place - 1]).toHaveTextContent("Note 9");
    expect(shown[place + 1]).toHaveTextContent("Note 11");
  });

  it("keeps the count after an Edit save, and draws no sentence", async () => {
    serveRows(many(100));
    await drawn(40);
    const before = pages().length;
    const sheet = await sheetFor(at(screen.getAllByRole("button", { name: "Edit" }), 3));
    fireEvent.change(sheet.getByLabelText("Why should we go back?"), { target: { value: "New" } });
    fireEvent.click(sheet.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(pages().slice(before)).toEqual([{ status: "suggested", limit: "40", offset: "0" }]);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(40);
    expect(screen.queryByText("Added to the follow-up list.")).toBeNull();
  });

  it("reads a window of 140 as 100 and 40, and draws it once", async () => {
    const server = serveRows(many(200));
    await drawn(140);
    let release: () => void = () => undefined;
    server.hold = (query) =>
      query["offset"] === "100"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : undefined;
    const before = pages().length;
    await addToList(0);
    await waitFor(() => {
      expect(pages().slice(before)).toHaveLength(2);
    });
    expect(pages().slice(before)).toEqual([
      { status: "suggested", limit: "100", offset: "0" },
      { status: "suggested", limit: "40", offset: "100" },
    ]);
    // Nothing is drawn from the first page alone: the row is still there, no sentence.
    expect(screen.queryByText("Added to the follow-up list.")).toBeNull();
    // The sheet that made the change may still be closing, with the note's words in it.
    expect(
      screen.getAllByText("Note 1").filter((words) => words.closest("li") !== null),
    ).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();
    server.hold = null;
    release();
    expect(await screen.findAllByText("Added to the follow-up list.")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(141);
    expect(items()[0]).toContain("Added to the follow-up list.");
  });

  it("keeps the rows after a reload fails, and Try again asks the same count", async () => {
    const server = serveRows(many(100));
    await drawn(60);
    server.failing = true;
    await addToList(2);
    expect(await screen.findByText(/Could not load the list/)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(60);
    server.failing = false;
    const before = pages().length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.queryByText(/Could not load the list/)).toBeNull();
    });
    expect(pages().slice(before)).toEqual([{ status: "suggested", limit: "60", offset: "0" }]);
  });

  it("reads one page on Try again after a filter's read failed, not the rows of other filters", async () => {
    const server = serveRows(many(100));
    await drawn(60);
    server.failing = true;
    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the list.");
    server.failing = false;
    const before = pages().length;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(20);
    });
    expect(pages().slice(before)).toEqual([
      { status: "suggested", fromSession: "false", limit: "20", offset: "0" },
    ]);
  });
});

describe("Filters cleared (#365)", () => {
  const CLEARED = "Filters cleared.";
  const clearedWords = () => screen.getByText(CLEARED).closest("[data-hold]");
  const clearButton = () => screen.getByRole("button", { name: "Clear filters" });
  const rows = (n: number) => Array.from({ length: n }, (_, i) => note(String(i + 1)));

  it("by key, takes the button's focus and keeps the tab", async () => {
    const user = userEvent.setup();
    search.value = "tab=list&sessionId=none";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");

    await pressByKey(user, clearButton());

    expect(lastAddress()).toBe("/admin/follow-ups?tab=list");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(clearedWords()).toHaveFocus();
    expect(screen.getByRole("button", { name: /^On the list/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    search.value = "tab=review&sessionId=none";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");

    fireEvent.click(clearButton());

    expect(clearedWords()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("goes with a tab, and with the next filter", async () => {
    search.value = "tab=review&sessionId=none";
    serveRows(rows(1));
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    fireEvent.click(clearButton());
    await screen.findByText(CLEARED);

    fireEvent.click(screen.getByRole("button", { name: /^On the list/ }));
    expect(screen.queryByText(CLEARED)).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "none" } });
    expect(screen.queryByText(CLEARED)).toBeNull();
    fireEvent.click(clearButton());
    await screen.findByText(CLEARED);
    fireEvent.change(screen.getByLabelText("Suggested or added to"), {
      target: { value: "2026-03-05" },
    });
    expect(screen.queryByText(CLEARED)).toBeNull();
  });

  it("forgets a Show more press, so its overtaken page does not take focus", async () => {
    const user = userEvent.setup();
    search.value = "tab=review&sessionId=none";
    const server = serveRows(rows(30));
    let release: () => void = () => undefined;
    let releasePick: () => void = () => undefined;
    let picking = false;
    server.hold = (query) => {
      if (query["offset"] === "20") {
        return new Promise((resolve) => {
          release = () => {
            resolve(undefined);
          };
        });
      }
      /* The pick: the list's first page, once Clear filters is pressed. */
      if (picking && query["limit"] === "20") {
        return new Promise((resolve) => {
          releasePick = () => {
            resolve(undefined);
          };
        });
      }
      return Promise.resolve();
    };
    render(<AdminFollowUps />);
    await screen.findByText("Note 1");

    await pressByKey(user, screen.getByRole("button", { name: "Show more" }));
    await focusDropped();
    const before = pages().length;
    picking = true;
    fireEvent.click(clearButton());
    await screen.findByText(CLEARED);
    await waitFor(() => {
      expect(pages().length).toBeGreaterThan(before);
    });
    await act(async () => {
      releasePick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole("button", { name: "Show more" })).toBeEnabled();
    expect(document.body).toHaveFocus();
  });
});

describe("The empty line while a read is out (#371)", () => {
  const MATCHES = "Nothing here matches those filters.";
  const WHOLE = "No suggestions to review.";

  /* A read with the "no session" filter answers at once; one without waits for the test. */
  function holdUnfiltered(server: Server) {
    const waiting: (() => void)[] = [];
    server.hold = (query) =>
      query["fromSession"] === undefined
        ? new Promise((resolve) => {
            waiting.push(resolve);
          })
        : Promise.resolve();
    return async () => {
      await act(async () => {
        for (const resolve of waiting) resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
  }

  async function filteredEmpty() {
    search.value = "tab=review&sessionId=none";
    const server = serveRows([]);
    const release = holdUnfiltered(server);
    render(<AdminFollowUps />);
    expect(await screen.findByText(MATCHES)).toBeInTheDocument();
    return { server, release };
  }

  it("keeps the matches line after Clear filters until the new rows land", async () => {
    const { server, release } = await filteredEmpty();
    server.rows = [note("1")];

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      expect(pages()).toHaveLength(2);
    });
    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();

    await release();
    expect(await screen.findByText("Note 1")).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("keeps the matches line on picking Any session, then says To review's words once an unfiltered read lands empty", async () => {
    const { release } = await filteredEmpty();

    fireEvent.change(screen.getByLabelText("Filter by session"), { target: { value: "" } });
    await waitFor(() => {
      expect(pages()).toHaveLength(2);
    });
    expect(screen.queryByText(WHOLE)).toBeNull();
    expect(screen.getByText(MATCHES)).toBeInTheDocument();

    await release();
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("keeps the matches line on the list tab too, whose read is the whole list", async () => {
    search.value = "tab=list&sessionId=none";
    const server = serveRows([]);
    const release = holdUnfiltered(server);
    render(<AdminFollowUps />);
    expect(await screen.findByText(MATCHES)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      expect(listReads()).toHaveLength(2);
    });
    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText("The follow-up list is empty.")).toBeNull();

    await release();
    expect(await screen.findByText("The follow-up list is empty.")).toBeInTheDocument();
  });

  it("says nothing matches at once when an unfiltered read came back empty", async () => {
    search.value = "tab=review";
    serveRows([]);
    render(<AdminFollowUps />);
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Suggested or added to"), {
      target: { value: "2026-03-05" },
    });

    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();
  });

  /* Back to another tab keeps the rows of the one left until its read lands (D-301-15); they say nothing for it. */
  async function backTo(from: string, to: string, left: string, reached: string, words: string) {
    search.value = `tab=${from}`;
    const server = serveRows([]);
    const { rerender } = render(<AdminFollowUps />);
    await screen.findByText(left);

    const before = pages().length + listReads().filter((q) => q["limit"] === "100").length;
    const open = gate(server);
    search.value = `tab=${to}`;
    rerender(<AdminFollowUps />);
    await waitFor(() => {
      expect(
        pages().length + listReads().filter((q) => q["limit"] === "100").length,
      ).toBeGreaterThan(before);
    });

    /* Not in the page at all, so no blank box is left either (D-377-2). */
    expect(screen.queryByText(left)).toBeNull();
    expect(screen.queryByText(reached)).toBeNull();
    expect(screen.queryByText(MATCHES)).toBeNull();

    await act(async () => {
      open();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByText(words)).toBeInTheDocument();
  }

  it("shows no line under the tab reached by Back until its read lands", async () => {
    await backTo(
      "review",
      "list",
      WHOLE,
      "The follow-up list is empty.",
      "The follow-up list is empty.",
    );
  });

  it("shows no line between two empty tabs reached by Back until the read lands", async () => {
    await backTo("dismissed", "review", "Nothing has been dismissed.", WHOLE, WHOLE);
  });
});

/* Back to another tab keeps the rows of the one left until its read lands (D-301-15, #377). They
   are not drawn as the reached tab's: out of sight and reach, with their room kept. */
describe("held rows while another tab's read is out (#377)", () => {
  async function backWhileReading(from: string, to: string, rows: FollowUp[]) {
    search.value = `tab=${from}`;
    const server = serveRows(rows);
    const { rerender } = render(<AdminFollowUps />);
    await screen.findByText("Note 1");

    const before = asked().length;
    const open = gate(server);
    server.rows = [];
    search.value = `tab=${to}`;
    rerender(<AdminFollowUps />);
    await waitFor(() => {
      expect(asked().length).toBeGreaterThan(before);
    });
    return open;
  }

  it("keeps the notes of To review out of sight and reach under Dismissed", async () => {
    const open = await backWhileReading("review", "dismissed", [note("1"), note("2")]);

    const held = screen.getByText("Note 1").closest("[aria-hidden=true]");
    expect(held).toHaveClass("invisible");
    expect(seen("Note 1")).toEqual([]);
    expect(screen.queryByRole("button", { name: /Add to list/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Dismiss$/ })).toBeNull();

    await act(async () => {
      open();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByText("Nothing has been dismissed.")).toBeVisible();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("keeps the households of On the list out of sight under To review", async () => {
    const open = await backWhileReading("list", "review", [
      note("1", { status: "listed" }),
      note("2", { status: "listed" }),
    ]);

    expect(screen.getByText("Note 1").closest("[aria-hidden=true]")).toHaveClass("invisible");
    expect(seen("Note 1")).toEqual([]);
    expect(screen.queryByRole("link", { name: /#05-1/ })).toBeNull();

    await act(async () => {
      open();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByText("No suggestions to review.")).toBeVisible();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  /* To review with `count` notes, all drawn if `whole`, left by Back for Dismissed: what is drawn
     before Dismissed's read is even sent. */
  async function leftPaged(count: number, whole: boolean) {
    search.value = "tab=review";
    const server = serveRows(Array.from({ length: count }, (_, i) => note(String(i + 1))));
    const { rerender } = render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    if (whole) {
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      await screen.findByText(`Note ${String(count)}`);
    }
    gate(server);
    search.value = "tab=dismissed";
    rerender(<AdminFollowUps />);
  }

  it("keeps Show more of the tab left out of sight and reach", async () => {
    await leftPaged(21, false);

    const more = screen.getByText("Show more").closest("button");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(more).toHaveClass("invisible");
    expect(more).toBeDisabled();
  });

  it("does not say all are shown of the tab left", async () => {
    await leftPaged(21, true);

    expect(screen.getByText("All 21 are shown.")).toHaveClass("invisible");
    expect(seen("All 21 are shown.")).toEqual([]);
  });

  /* jsdom has no layout: the same content is what keeps the same room (D-377-1). */
  const heldContent = () =>
    screen.getByText("Note 1").closest("[aria-hidden=true]")?.textContent ?? "";

  it.each([
    ["review", "dismissed"],
    ["review", "list"],
    ["list", "review"],
    ["dismissed", "review"],
  ])("draws the rows of %s as they were under %s, so they keep their room", async (from, to) => {
    search.value = `tab=${from}`;
    const status = from === "list" ? "listed" : "suggested";
    const server = serveRows([note("1", { status }), note("2", { status })]);
    const { rerender } = render(<AdminFollowUps />);
    const drawn = (await screen.findByText("Note 1")).closest("ul")?.textContent;

    gate(server);
    search.value = `tab=${to}`;
    rerender(<AdminFollowUps />);

    expect(heldContent()).toBe(drawn);
  });

  it("keeps what a saved change says on its row of the tab left, whose re-read failed", async () => {
    search.value = "tab=review";
    const server = serveRows([note("1"), note("2")]);
    const { rerender } = render(<AdminFollowUps />);
    await screen.findByText("Note 1");
    server.failing = true;
    const sheet = await sheetFor(
      at(await screen.findAllByRole("button", { name: "Add to list" }), 0),
    );
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    fireEvent.click(add);
    const said = /^Added to the follow-up list\. What is shown may be out of date\.$/;
    expect((await screen.findByText(said)).closest("li")).toHaveTextContent("Note 1");
    const drawn = screen.getByText("Note 1").closest("ul")?.textContent;

    gate(server);
    search.value = "tab=dismissed";
    rerender(<AdminFollowUps />);

    expect(heldContent()).toBe(drawn);
  });
});

/* The save calls back into the tab it began in; the read it asks for is for the tab now shown. */
describe("a change still saving as the tab changes (#377)", () => {
  function holdSave(server: Server) {
    const serve = apiFetch.getMockImplementation() as (...args: unknown[]) => Promise<unknown>;
    const save: { land: () => void } = { land: () => undefined };
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      init?.method === undefined
        ? serve(path, init)
        : new Promise((resolve) => {
            save.land = () => {
              server.rows = [note("9")];
              resolve({});
            };
          }),
    );
    return save;
  }

  async function markDone() {
    search.value = "tab=list";
    const server = serveRows([note("1", { status: "listed" })]);
    const save = holdSave(server);
    const view = render(<AdminFollowUps />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    return { server, save, ...view };
  }

  async function landSave(save: { land: () => void }) {
    await act(async () => {
      save.land();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("reads the tab tapped, not the one left, once the save lands", async () => {
    const { server, save } = await markDone();
    server.rows = [note("9")];
    fireEvent.click(screen.getByRole("button", { name: /^To review/ }));
    await screen.findByText("Note 9");

    await landSave(save);

    expect(seen("Note 9")).toHaveLength(1);
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("puts a failure in the list's place when that read follows Back and fails", async () => {
    const { server, save, rerender } = await markDone();
    /* The read for Back never lands; the one the save asks for fails. */
    const open = gate(server);
    const before = pages().length;
    search.value = "tab=review";
    rerender(<AdminFollowUps />);
    await waitFor(() => {
      expect(pages().length).toBeGreaterThan(before);
    });
    server.hold = null;
    server.failing = true;
    await landSave(save);
    await act(async () => {
      open();
      await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  /* Back or Forward to `tab`, its read left out until opened. */
  async function traverse(server: Server, rerender: (ui: ReactNode) => void, tab: string) {
    const before = asked().length;
    const open = gate(server);
    search.value = `tab=${tab}`;
    rerender(<AdminFollowUps />);
    await waitFor(() => {
      expect(asked().length).toBeGreaterThan(before);
    });
    return async () => {
      await act(async () => {
        open();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
  }

  it("says nothing among the hidden rows of the tab left, nor in the tab reached", async () => {
    const { server, save, rerender } = await markDone();
    const open = await traverse(server, rerender, "review");

    await landSave(save);
    expect(screen.queryByText("Marked done.")).toBeNull();

    await open();
    expect(await screen.findByText("Note 9")).toBeVisible();
    expect(screen.queryByText("Marked done.")).toBeNull();
  });

  /* Off while a sentence is awaited (D-300-20), and none is coming for a tab left. */
  it("leaves the browser's scroll anchoring on in the tab reached", async () => {
    const { server, save, rerender } = await markDone();
    const open = await traverse(server, rerender, "review");

    await landSave(save);
    await open();
    expect(await screen.findByText("Note 9")).toBeVisible();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("says it only with the tab's own rows, once back on the tab it was made in", async () => {
    const { server, save, rerender } = await markDone();
    server.rows = [note("9")];
    await (
      await traverse(server, rerender, "review")
    )();
    await screen.findByText("Note 9");
    server.rows = [note("1", { status: "listed" })];
    const open = await traverse(server, rerender, "list");

    await landSave(save);
    expect(screen.queryByText("Marked done.")).toBeNull();

    await open();
    expect(await screen.findByText("Marked done.")).toBeVisible();
    expect(screen.queryByText("Note 1")).toBeNull();
  });

  it("reads one page of the tab reached, not as many rows as the list left drew", async () => {
    search.value = "tab=list";
    const server = serveRows(
      Array.from({ length: 30 }, (_, i) => note(String(i + 1), { status: "listed" })),
    );
    const save = holdSave(server);
    const { rerender } = render(<AdminFollowUps />);
    fireEvent.click(at(await screen.findAllByRole("button", { name: "Mark done" }), 0));
    await traverse(server, rerender, "review");
    const before = pages().length;

    await landSave(save);

    expect(pages().slice(before)).toEqual([{ status: "suggested", limit: "20", offset: "0" }]);
  });

  it("does not say in the tab reached what a sheet left open over Back did", async () => {
    search.value = "tab=review";
    const server = serveRows([note("1"), note("2")]);
    const { rerender } = render(<AdminFollowUps />);
    const sheet = await sheetFor(
      at(await screen.findAllByRole("button", { name: "Add to list" }), 0),
    );
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    const open = await traverse(server, rerender, "dismissed");

    fireEvent.click(add);
    await waitFor(() => {
      expect(server.rows).toHaveLength(1);
    });
    await open();

    await waitFor(() => {
      expect(seen("Note 2")).toHaveLength(1);
    });
    expect(screen.queryByText("Added to the follow-up list.")).toBeNull();
  });
});
