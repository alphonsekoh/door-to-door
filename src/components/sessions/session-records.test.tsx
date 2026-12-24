import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { TEAM_VIEW_NOTE } from "@/components/history/own-records";
import { SessionRecords } from "@/components/sessions/session-records";
import type { HistoryEntry, InterestLevel } from "@/generated/types.gen";
import type * as ApiClientModule from "@/lib/api-client";
import { methodOf } from "../../../test/at";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

/* The router's copy of the address, which a test moves only as Back or
   Forward would. No useRouter: a choice that went through it would throw. */
const { searchParams } = vi.hoisted(() => ({
  searchParams: { value: new URLSearchParams() },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams.value,
}));

vi.mock("@/lib/hooks/use-role", () => ({
  useRole: () => ({
    userId: "u1",
    role: "member",
    isAdmin: false,
    isMember: true,
    isLoading: false,
    isSignedIn: true,
  }),
}));

const AT = "2026-03-14T11:00:00.000Z";

function entry(
  unitNumber: string,
  options: {
    blockId?: string;
    blockName?: string;
    interestLevel?: InterestLevel;
    name?: string | null;
    description?: string;
    author?: { id: string; name: string | null };
    team?: HistoryEntry["visit"]["team"];
    status?: "active" | "ended";
  } = {},
): HistoryEntry {
  const {
    blockId = "b1",
    blockName = "123",
    interestLevel = "low",
    name = null,
    description = "",
    author = { id: "u1", name: "Alice" },
    team = null,
    status = "ended",
  } = options;
  return {
    visit: {
      id: `v-${unitNumber}`,
      householdId: `h-${unitNumber}`,
      sessionId: "s1",
      member: { ...author, image: null },
      team,
      interestLevel,
      description,
      clientCreatedAt: AT,
      createdAt: AT,
      updatedAt: AT,
    },
    household: {
      id: `h-${unitNumber}`,
      blockId,
      unitNumber,
      name,
      contact: null,
      religion: null,
      createdAt: AT,
      updatedAt: AT,
    },
    block: { id: blockId, name: blockName, street: "Test Ave", postalCode: null, createdAt: AT },
    session: {
      id: "s1",
      title: "March outing",
      kind: "regular",
      status,
      startedAt: null,
      endedAt: null,
      createdBy: { id: "admin", name: "Admin", image: null },
      createdAt: AT,
    },
  };
}

const page = (rows: HistoryEntry[], total = rows.length) => ({
  data: rows,
  pagination: { limit: 50, offset: 0, total, hasMore: rows.length < total },
});

let replaceState: MockInstance<History["replaceState"]>;

beforeEach(() => {
  vi.clearAllMocks();
  searchParams.value = new URLSearchParams();
  window.history.replaceState(null, "", "/history/s1");
  replaceState = vi.spyOn(window.history, "replaceState");
});

afterEach(() => {
  replaceState.mockRestore();
});

const address = () => `${window.location.pathname}${window.location.search}`;

describe("SessionRecords", () => {
  it("lists the member's records for the outing", async () => {
    apiFetch.mockResolvedValue(page([entry("#05-123"), entry("#05-124")]));
    render(<SessionRecords sessionId="s1" />);

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(screen.getByText("#05-124")).toBeInTheDocument();
  });

  it("asks the own-records endpoint, scoped to the outing", async () => {
    // Never /history: that one is admin-only and would widen the view.
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history/mine?limit=50&offset=0&sessionId=s1");
    });
  });

  it("links each record to the unit's full timeline", async () => {
    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);

    expect(await screen.findByRole("link", { name: /#05-123/ })).toHaveAttribute(
      "href",
      "/households/h-#05-123",
    );
  });

  it("shows the block, the name and the note when there are any", async () => {
    apiFetch.mockResolvedValue(
      page([entry("#05-123", { name: "Mr Tan", description: "Come back Sunday" })]),
    );
    render(<SessionRecords sessionId="s1" />);

    expect(await screen.findByText("Blk 123 · Mr Tan")).toBeInTheDocument();
    expect(screen.getByText("Come back Sunday")).toBeInTheDocument();
  });

  it("shows the interest level in words on the row", async () => {
    apiFetch.mockResolvedValue(page([entry("#05-123", { interestLevel: "high" })]));
    render(<SessionRecords sessionId="s1" />);
    // Scoped to the row: "High" is also an option in the interest filter.
    const row = await screen.findByRole("link", { name: /#05-123/ });
    expect(row).toHaveTextContent("High");
  });

  it("offers only the blocks the member actually worked", async () => {
    apiFetch.mockResolvedValue(
      page([
        entry("#05-123", { blockId: "b2", blockName: "125" }),
        entry("#03-01", { blockId: "b1", blockName: "123" }),
      ]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    const options = [...screen.getByLabelText("Filter by block").querySelectorAll("option")];
    expect(options.map((option) => option.textContent)).toEqual([
      "All blocks",
      "Blk 123",
      "Blk 125",
    ]);
  });

  it("refetches when a block filter is chosen", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history/mine?limit=50&offset=0&sessionId=s1&blockId=b1",
      );
    });
  });

  it("refetches when an interest level is chosen", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history/mine?limit=50&offset=0&sessionId=s1&interestLevel=high",
      );
    });
  });

  it("keeps the block picker whole while a filter is applied", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(
      page([
        entry("#05-123", { blockId: "b2", blockName: "125" }),
        entry("#03-01", { blockId: "b1", blockName: "123" }),
      ]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    // A filtered response must not narrow the picker to its own results.
    apiFetch.mockResolvedValue(page([entry("#03-01", { blockId: "b1", blockName: "123" })]));
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");

    await waitFor(() => {
      expect([...screen.getByLabelText("Filter by block").querySelectorAll("option")]).toHaveLength(
        3,
      );
    });
  });

  it("says there is nothing of the member's in this session when nothing is filtered", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);
    expect(await screen.findByText("You recorded nothing in this session.")).toBeInTheDocument();
    expect(screen.queryByText(/matches those filters/)).not.toBeInTheDocument();
  });

  it("says nothing of the team's either in the team view", async () => {
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);
    expect(
      await screen.findByText("Neither you nor your team recorded anything in this session."),
    ).toBeInTheDocument();
  });

  it("says when the filters match nothing", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    apiFetch.mockResolvedValue(page([]));
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
  });

  it("says how much of a long outing is shown", async () => {
    apiFetch.mockResolvedValue(page([entry("#05-123")], 120));
    render(<SessionRecords sessionId="s1" />);
    expect(await screen.findByText("Showing the first 1 of 120 records.")).toBeInTheDocument();
  });

  it("reports a failure instead of an empty outing", async () => {
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<SessionRecords sessionId="s1" />);
    // The screen's sentence, never the browser's (#194).
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load these records.");
  });

  it("copes with a non-Error failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<SessionRecords sessionId="s1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load these records.");
  });
});

const BEN = { id: "u2", name: "Ben Lim" };
const PAIR = { id: "t1", name: "Alice & Ben", members: [{ id: "u1", name: "Alice", image: null }] };

type Held = { resolve: (value: unknown) => void; reject: (reason: unknown) => void };

async function land(held: Held | undefined, value: unknown) {
  await act(async () => {
    held?.resolve(value);
    await Promise.resolve();
  });
}

/* The next read waits until a test lands it. */
function holdRead(): Held {
  const read: Held = { resolve: () => undefined, reject: () => undefined };
  apiFetch.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        read.resolve = resolve;
        read.reject = reject;
      }),
  );
  return read;
}

describe("the empty line while a read is out (#376)", () => {
  const NONE = "You recorded nothing in this session.";
  const TEAM_NONE = "Neither you nor your team recorded anything in this session.";
  const MATCH = "Nothing here matches those filters.";
  const interest = () => screen.getByLabelText("Filter by interest level");
  const blockPick = () => screen.getByLabelText("Filter by block");

  it("keeps the matches line under Any interest until the read lands", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([entry("#05-123")]));
    const empty = holdRead();
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    await user.selectOptions(interest(), "high");
    await land(empty, page([]));
    expect(await screen.findByText(MATCH)).toBeInTheDocument();

    const again = holdRead();
    await user.selectOptions(interest(), "");
    expect(screen.getByText(MATCH)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();

    await land(again, page([entry("#05-9")]));
    expect(screen.getByText("#05-9")).toBeInTheDocument();
    expect(screen.queryByText(MATCH)).not.toBeInTheDocument();
  });

  it("keeps the matches line under All blocks, and says the whole-list line once an unfiltered read lands empty", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([entry("#05-123")]));
    const empty = holdRead();
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    await user.selectOptions(blockPick(), "b1");
    await land(empty, page([]));
    expect(await screen.findByText(MATCH)).toBeInTheDocument();

    const again = holdRead();
    await user.selectOptions(blockPick(), "");
    expect(screen.getByText(MATCH)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();

    await land(again, page([]));
    expect(screen.getByText(NONE)).toBeInTheDocument();
    expect(screen.queryByText(MATCH)).not.toBeInTheDocument();
  });

  it("says the matches line at once when a filter is set on an unfiltered empty list", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText(NONE);

    holdRead();
    await user.selectOptions(interest(), "high");
    expect(screen.getByText(MATCH)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
  });

  /* The box keeps its room, so the page does not shrink under the toggle just tapped, but
     nothing in it is seen or read. */
  function unseen(words: string) {
    const box = screen.getByText(words);
    expect(box).toHaveAttribute("aria-hidden", "true");
    expect(box).toHaveClass("invisible");
    expect(screen.queryByText(words, { ignore: "[aria-hidden=true]" })).not.toBeInTheDocument();
    expect(screen.queryByText(MATCH)).not.toBeInTheDocument();
  }

  it("hides the line when the toggle moves an empty own list to the team until that read lands", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText(NONE);

    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));
    unseen(NONE);
    expect(screen.queryByText(TEAM_NONE)).not.toBeInTheDocument();

    await land(team, page([]));
    expect(screen.getByText(TEAM_NONE)).toBeVisible();
    expect(screen.getByText(TEAM_NONE)).not.toHaveAttribute("aria-hidden");
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
  });

  it("hides the line when the toggle moves an empty team list to own until that read lands", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(page([]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText(TEAM_NONE);

    const own = holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));
    unseen(TEAM_NONE);
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();

    await land(own, page([]));
    expect(screen.getByText(NONE)).toBeVisible();
    expect(screen.queryByText(TEAM_NONE)).not.toBeInTheDocument();
  });

  it("keeps what the rows were read for when an amendment changes them", async () => {
    const user = userEvent.setup();
    const row = entry("#05-1", { status: "active", interestLevel: "high" });
    apiFetch.mockImplementation((_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        return Promise.resolve({ ...row.visit, interestLevel: "medium" });
      }
      return Promise.resolve(page([row]));
    });
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    await user.selectOptions(interest(), "high");
    await screen.findByText("#05-1");

    const opener = await screen.findByRole("button", { name: "Amend #05-1" });
    await pressByKey(user, opener);
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getByText(MATCH)).toBeInTheDocument();

    holdRead();
    await user.selectOptions(interest(), "");
    expect(screen.getByText(MATCH)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
  });
});

describe("Me or My team", () => {
  it("starts on Me and asks for own records only", async () => {
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);
    expect(await screen.findByRole("button", { name: "Me" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("includeTeam"));
  });

  it("asks for team records when the URL says so, and says what that adds", async () => {
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history/mine?limit=50&offset=0&includeTeam=true&sessionId=s1",
      );
    });
    expect(screen.getByRole("button", { name: "My team" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText(/teams you are on now/)).toBeInTheDocument();
    expect(screen.getByText(/waiting on a teammate's phone/)).toBeInTheDocument();
  });

  it("reads anything but the known value as Me", async () => {
    searchParams.value = new URLSearchParams("view=everyone");
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("You recorded nothing in this session.");
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("includeTeam"));
  });

  /* Not router.replace: this page is dynamic, so that waited on the server,
     and with no signal the screen became Offline. */
  it("writes the choice to the URL at once, so it survives navigation", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("You recorded nothing in this session.");

    await user.click(screen.getByRole("button", { name: "My team" }));
    expect(screen.getByRole("button", { name: "My team" })).toHaveAttribute("aria-pressed", "true");
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/history/s1?view=team");
    expect(address()).toBe("/history/s1?view=team");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history/mine?limit=50&offset=0&includeTeam=true&sessionId=s1",
      );
    });

    // The view already shown writes nothing.
    await user.click(screen.getByRole("button", { name: "My team" }));
    expect(replaceState).toHaveBeenCalledOnce();
  });

  it("goes back to Me from the team view", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/history/s1?view=team");
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValue(page([]));
    render(<SessionRecords sessionId="s1" />);

    await user.click(await screen.findByRole("button", { name: "Me" }));
    expect(address()).toBe("/history/s1");
    expect(screen.getByRole("button", { name: "Me" })).toHaveAttribute("aria-pressed", "true");
  });

  it("takes the view from an address that changes under it, as Back or Forward does", async () => {
    apiFetch.mockResolvedValue(page([]));
    const { rerender } = render(<SessionRecords sessionId="s1" />);
    await screen.findByText("You recorded nothing in this session.");

    searchParams.value = new URLSearchParams("view=team");
    rerender(<SessionRecords sessionId="s1" />);

    expect(screen.getByRole("button", { name: "My team" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history/mine?limit=50&offset=0&includeTeam=true&sessionId=s1",
      );
    });
  });

  it("names the author and teammates on a teammate's row and lets it be amended", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValue(
      page([entry("#05-123", { author: BEN, team: PAIR, status: "active" })]),
    );
    render(<SessionRecords sessionId="s1" />);

    expect(await screen.findByText("By Ben Lim with Alice")).toBeInTheDocument();
    expect(screen.getByText("Team: Alice & Ben")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Amend #05-123" }));
    const sheet = screen.getByRole("dialog", { name: "Amend #05-123" });
    expect(within(sheet).getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("does not offer Amend on an outing that has ended", async () => {
    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");
    expect(screen.queryByRole("button", { name: /Amend/ })).not.toBeInTheDocument();
  });

  it("closes the amend sheet without reloading when cancelled", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([entry("#05-123", { status: "active" })]));
    render(<SessionRecords sessionId="s1" />);

    await user.click(await screen.findByRole("button", { name: "Amend #05-123" }));
    const calls = apiFetch.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(apiFetch.mock.calls.length).toBe(calls);
  });

  it("drops an answer that arrives after a newer request", async () => {
    const user = userEvent.setup();
    const slow: { resolve: (value: unknown) => void } = { resolve: () => undefined };
    apiFetch.mockResolvedValueOnce(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    apiFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          slow.resolve = resolve;
        }),
    );
    apiFetch.mockResolvedValueOnce(page([entry("#09-999")]));
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
    expect(await screen.findByText("#09-999")).toBeInTheDocument();

    await act(async () => {
      slow.resolve(page([entry("#01-001")]));
      await Promise.resolve();
    });
    expect(screen.queryByText("#01-001")).not.toBeInTheDocument();
    expect(screen.getByText("#09-999")).toBeInTheDocument();
  });

  it("drops a failure that arrives after a newer request", async () => {
    const user = userEvent.setup();
    const slow: { reject: (error: unknown) => void } = { reject: () => undefined };
    apiFetch.mockResolvedValueOnce(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    apiFetch.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          slow.reject = reject;
        }),
    );
    apiFetch.mockResolvedValueOnce(page([entry("#09-999")]));
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
    expect(await screen.findByText("#09-999")).toBeInTheDocument();

    await act(async () => {
      slow.reject(new Error("late"));
      await Promise.resolve();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a read that fails after the records were shown (#301)", () => {
  /* The next read of the list, held for the test to answer or refuse. */
  function hold() {
    const next: { answer: (value: unknown) => void; refuse: (reason: unknown) => void } = {
      answer: () => undefined,
      refuse: () => undefined,
    };
    apiFetch.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          next.answer = resolve;
          next.refuse = reject;
        }),
    );
    return next;
  }

  it("offers Try again on the first failure, with the toggle kept", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<SessionRecords sessionId="s1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load these records.");
    expect(screen.getByRole("button", { name: "Me" })).toBeInTheDocument();

    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
  });

  it("keeps the filters and says the failure in the rows' place when a pick fails", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValue(page([entry("#05-123")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-123");

    const next = hold();
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      next.refuse(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load these records.");
    expect(screen.getByLabelText("Filter by interest level")).toHaveValue("high");
    expect(screen.getByRole("button", { name: "Me" })).toBeInTheDocument();
    expect(screen.queryByText("#05-123")).toBeNull();

    const again = hold();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      again.answer(page([entry("#05-130")]));
      await Promise.resolve();
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText("#05-130")).toBeInTheDocument();
  });
});

/* An amendment patches the list where it stands, and one the interest filter
   no longer takes is replaced by a sentence (#304). */
describe("an amendment (#304)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const mine = (unit: string) => entry(unit, { status: "active", interestLevel: "high" });

  function serveAmend(entries: HistoryEntry[], total = entries.length, answer = {}) {
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      return Promise.resolve(page(entries, total));
    });
  }
  const afterPatch = () => {
    const paths = apiFetch.mock.calls.map(([path]) => String(path));
    return paths.slice(paths.findIndex((path) => path.startsWith("/visits/")) + 1);
  };

  async function amendTo(
    user: ReturnType<typeof userEvent.setup>,
    unit: string,
    level: string,
    byKey = true,
  ) {
    const opener = await screen.findByRole("button", { name: `Amend ${unit}` });
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener);
    await user.click(screen.getByRole("radio", { name: level }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    return opener;
  }

  it("shows the server's answer in the row and reads nothing again", async () => {
    const user = userEvent.setup();
    serveAmend([mine("#05-1"), mine("#05-2")], 2, { interestLevel: "low", description: "Fixed" });
    render(<SessionRecords sessionId="s1" />);

    const opener = await amendTo(user, "#05-1", "Low");

    expect(screen.getByText("Fixed")).toBeInTheDocument();
    expect(afterPatch()).toEqual([]);
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it("sends a pick's read again after the amend, so the new filter's rows come from after it", async () => {
    const user = userEvent.setup();
    const picks: { resolve: (value: unknown) => void }[] = [];
    serveAmend([mine("#05-1"), mine("#05-2")], 2, { interestLevel: "medium" });
    const served: ((path: string, init?: { method?: string }) => Promise<unknown>) | undefined =
      apiFetch.getMockImplementation();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      path.includes("interestLevel=high")
        ? new Promise((resolve) => {
            picks.push({ resolve });
          })
        : served?.(path, init),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-2");

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
    await amendTo(user, "#05-1", "Medium");

    expect(screen.queryByText(GONE)).toBeNull();
    expect(picks).toHaveLength(2);
    expect(afterPatch().filter((path) => path.includes("interestLevel=high"))).toHaveLength(1);

    await act(async () => {
      picks[0]?.resolve(page([mine("#09-1")], 1));
      await Promise.resolve();
    });
    expect(screen.queryByText("#09-1")).toBeNull();

    await act(async () => {
      picks[1]?.resolve(page([mine("#09-2")], 1));
      await Promise.resolve();
    });
    expect(screen.getByText("#09-2")).toBeInTheDocument();
    expect(screen.queryByText("#05-2")).toBeNull();
  });

  describe("under an interest filter", () => {
    async function filtered(user: ReturnType<typeof userEvent.setup>, total = 3) {
      serveAmend([mine("#05-1"), mine("#05-2"), mine("#05-3")], total, {
        interestLevel: "medium",
      });
      render(<SessionRecords sessionId="s1" />);
      await screen.findByText("#05-2");
      await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining("interestLevel=high"));
      });
    }

    it("replaces a record that is no longer High by the sentence, in its place, with focus, by key", async () => {
      const user = userEvent.setup();
      await filtered(user, 5);

      await amendTo(user, "#05-2", "Medium");

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(line).toHaveAttribute("role", "status");
      expect(line.closest("li")?.previousElementSibling).toHaveTextContent("#05-1");
      expect(line.closest("li")?.nextElementSibling).toHaveTextContent("#05-3");
      expect(screen.queryByText("#05-2")).toBeNull();
      expect(screen.getByText("Showing the first 2 of 4 records.")).toBeInTheDocument();
      expect(afterPatch()).toEqual([]);

      await user.keyboard("{Enter}");
      expect(apiFetch.mock.calls.filter((call) => methodOf(call) === "PATCH")).toHaveLength(1);
    });

    it("gives the sentence focus after a tap too", async () => {
      const user = userEvent.setup();
      await filtered(user);

      await amendTo(user, "#05-2", "Medium", false);

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
    });

    it("is drawn above the empty line when the last record goes", async () => {
      const user = userEvent.setup();
      serveAmend([mine("#05-1")], 1, { interestLevel: "medium" });
      render(<SessionRecords sessionId="s1" />);
      await screen.findByText("#05-1");
      await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining("interestLevel=high"));
      });

      await amendTo(user, "#05-1", "Medium");

      const line = await screen.findByText(GONE);
      expect(line.parentElement?.nextElementSibling).toHaveTextContent(
        "Nothing here matches those filters.",
      );
      await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
      await waitFor(() => {
        expect(screen.queryByText(GONE)).toBeNull();
      });
    });
  });
});

/* An amendment saved while a pick's read is out sends that read again; if its
   answer does not draw the record, a sentence takes its place and focus
   (#317). */
describe("a filter change caught by an amendment (#317)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const NOT_AMONG = "Amended. It is not among these records.";
  const mine = (unit: string) => entry(unit, { status: "active", interestLevel: "high" });
  const three = () => [mine("#05-1"), mine("#05-2"), mine("#05-3")];
  const patches = () => apiFetch.mock.calls.filter((call) => methodOf(call) === "PATCH");

  /* The amend is answered with the visit as stored; reads of the high filter wait for the test. */
  function serveHeld(
    entries: HistoryEntry[],
    rest: { current: HistoryEntry[] } = { current: entries },
    filter = "interestLevel=high",
  ): Held[] {
    const held: Held[] = [];
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, interestLevel: "medium" });
      }
      if (path.includes(filter)) {
        return new Promise((resolve, reject) => {
          held.push({ resolve, reject });
        });
      }
      return Promise.resolve(page(rest.current));
    });
    return held;
  }

  async function pickHigh(user: ReturnType<typeof userEvent.setup>, picks: Held[]) {
    await screen.findByText("#05-2");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
  }

  /* The sheet saves and closes with the read sent again still out (D-90-9). */
  async function amendWhileOut(
    user: ReturnType<typeof userEvent.setup>,
    unit: string,
    byKey = true,
  ) {
    const opener = await screen.findByRole("button", { name: `Amend ${unit}` });
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener);
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    return opener;
  }

  it("puts the sentence at the row's place among the rows the answer draws, with focus, and a second Enter does nothing", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);

    const opener = await amendWhileOut(user, "#05-2");
    expect(picks).toHaveLength(2);
    expect(opener).toHaveFocus();

    await land(picks[1], page([mine("#05-1"), mine("#05-3"), mine("#05-4")]));

    const line = await screen.findByText(NOT_AMONG);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveAttribute("role", "status");
    expect(line).toHaveAttribute("tabindex", "-1");
    expect(line.closest("li")?.previousElementSibling).toHaveTextContent("#05-1");
    expect(line.closest("li")?.nextElementSibling).toHaveTextContent("#05-3");

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("goes at the end when fewer rows remain", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);
    await amendWhileOut(user, "#05-3");
    await land(picks[1], page([mine("#05-1")]));

    const end = await screen.findByText(NOT_AMONG);
    expect(end.closest("li")?.previousElementSibling).toHaveTextContent("#05-1");
    expect(end.closest("li")?.nextElementSibling).toBeNull();
  });

  it("is drawn above the empty line when the answer is empty", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);
    await amendWhileOut(user, "#05-2");
    await land(picks[1], page([]));

    const line = await screen.findByText(NOT_AMONG);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line.parentElement?.nextElementSibling).toHaveTextContent(
      "Nothing here matches those filters.",
    );
  });

  it("keeps a record the answer draws: its Amend has focus and no sentence is said", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);

    await amendWhileOut(user, "#05-2");
    await land(picks[1], page(three()));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Amend #05-2" })).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("gives the alert's message focus when the pick sent again fails", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);

    await amendWhileOut(user, "#05-2");
    await act(async () => {
      picks[1]?.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    const message = await screen.findByText("Could not load these records.");
    await waitFor(() => {
      expect(message).toHaveFocus();
    });
    expect(screen.getByRole("alert")).toContainElement(message);

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("leaves another record's sheet its Amend to return to when the first record's read lands under it", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), undefined, "interestLevel=medium");
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-2");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "medium");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });

    await amendWhileOut(user, "#05-1");
    await pressByKey(user, screen.getByRole("button", { name: "Amend #05-3" }));
    await screen.findByRole("dialog");

    // The read the amendment superseded neither draws nor consumes the one sent again.
    await land(picks[0], page([mine("#05-9")]));
    expect(screen.queryByText("#05-9")).toBeNull();
    await land(picks[1], page([mine("#05-2"), mine("#05-3")]));
    expect(screen.queryByText(NOT_AMONG)).toBeNull();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Amend #05-3" })).toHaveFocus();
    });

    await pressByKey(user, screen.getByRole("button", { name: "Amend #05-3" }));
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Amend #05-3" })).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when another filter is chosen while the read is out", async () => {
    const user = userEvent.setup();
    const rest = { current: three() };
    const picks = serveHeld(three(), rest);
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);

    await amendWhileOut(user, "#05-2");
    rest.current = [mine("#05-1"), mine("#05-3")];
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
    await screen.findByText("#05-3");

    await land(picks[1], page([mine("#05-1")]));
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.getByText("#05-3")).toBeInTheDocument();
  });

  it("draws the sentence, focuses it and brings it into view after a tap, which focused nothing", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three());
    render(<SessionRecords sessionId="s1" />);
    await pickHigh(user, picks);
    // An iPhone tap focuses nothing: the pick's select does not keep it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await amendWhileOut(user, "#05-2", false);
    expect(document.body).toHaveFocus();

    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    await land(picks[1], page([mine("#05-1"), mine("#05-3")]));

    const line = await screen.findByText(NOT_AMONG);
    // D-350-1: the amend sheet took focus from the page and owes it back to the sentence, tap or key.
    expect(line).toHaveFocus();
    expect(scrolled).toContain(line);
    vi.restoreAllMocks();
  });
});

describe("held rows while the other scope's read is out (#377)", () => {
  const seen = (text: string) =>
    screen.queryAllByText(text).filter((element) => element.closest("[aria-hidden=true]") === null);
  const blockOptions = () =>
    within(screen.getByLabelText("Filter by block"))
      .getAllByRole("option")
      .map((option) => option.textContent);

  it("hides the team's rows, and the team note, under Me until that read lands", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(page([entry("#05-1", { author: BEN })]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    expect(screen.getByText(TEAM_VIEW_NOTE)).toBeInTheDocument();

    const own = holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));

    expect(screen.getByText("#05-1").closest("[aria-hidden=true]")).toHaveClass("invisible");
    expect(seen("#05-1")).toEqual([]);
    expect(screen.queryByRole("link", { name: /#05-1/ })).toBeNull();
    /* The note goes with the rows held: it is the team's, not Me's, and keeps its room. */
    expect(seen(TEAM_VIEW_NOTE)).toEqual([]);
    expect(screen.getByText(TEAM_VIEW_NOTE)).toHaveClass("invisible");

    await land(own, page([entry("#05-2")]));
    expect(seen("#05-2")).toHaveLength(1);
    expect(screen.queryByText("#05-1")).not.toBeInTheDocument();
    expect(screen.queryByText(TEAM_VIEW_NOTE)).not.toBeInTheDocument();
  });

  it("keeps the own rows hidden, and no team note, above the team until that read lands", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([entry("#05-1")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");

    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));

    expect(seen("#05-1")).toEqual([]);
    expect(screen.queryByText(TEAM_VIEW_NOTE)).not.toBeInTheDocument();

    await land(team, page([entry("#05-1"), entry("#05-3", { author: BEN })]));
    expect(seen("#05-3")).toHaveLength(1);
    expect(screen.getByText(TEAM_VIEW_NOTE)).toBeInTheDocument();
  });

  it("puts the failure in the list's place, not the held rows, when the other scope's read fails", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(page([entry("#05-1", { author: BEN })]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");

    const own = holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));
    await act(async () => {
      own.reject(new TypeError("offline"));
      await Promise.resolve();
    });

    /* The failure takes the list's place (D-301-2); the held rows are not shown as Me's. */
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(seen("#05-1")).toEqual([]);
  });

  it("keeps the member's blocks on the picker when the team is read filtered", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(
      page([
        entry("#05-1", { blockId: "b1", blockName: "123" }),
        entry("#05-2", { blockId: "b2", blockName: "456" }),
      ]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    expect(blockOptions()).toEqual(["All blocks", "Blk 123", "Blk 456"]);

    const filtered = holdRead();
    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    await land(filtered, page([entry("#05-1", { blockId: "b1", blockName: "123" })]));

    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));
    await land(team, page([entry("#05-9", { blockId: "b1", blockName: "123", author: BEN })]));

    expect(blockOptions()).toEqual(["All blocks", "Blk 123", "Blk 456"]);
  });

  it("keeps what Me read on its picker whatever author the record names", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(
      page([entry("#05-1", { blockId: "b1", blockName: "123", author: BEN })]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");

    expect(blockOptions()).toEqual(["All blocks", "Blk 123"]);
    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));
    expect(blockOptions()).toEqual(["All blocks", "Blk 123"]);

    /* The team's read of the same record does not take it off Me's picker. */
    await land(team, page([entry("#05-1", { blockId: "b1", blockName: "123", author: BEN })]));
    holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));
    expect(blockOptions()).toEqual(["All blocks", "Blk 123"]);
  });

  it("offers a block first met by a filtered read", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(
      page([entry("#05-1", { blockId: "b1", blockName: "123", interestLevel: "high" })]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    const high = holdRead();
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await land(
      high,
      page([entry("#05-1", { blockId: "b1", blockName: "123", interestLevel: "high" })]),
    );

    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));
    await land(
      team,
      page([
        entry("#05-3", { blockId: "b3", blockName: "789", interestLevel: "high", author: BEN }),
      ]),
    );

    expect(blockOptions()).toEqual(["All blocks", "Blk 123", "Blk 789"]);
  });

  it("does not count the other scope's records as this one's", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(page([entry("#05-1", { author: BEN })], 60));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    const count = "Showing the first 1 of 60 records.";
    expect(seen(count)).toHaveLength(1);

    const own = holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));
    expect(seen(count)).toEqual([]);
    expect(screen.getByText(count)).toHaveClass("invisible");

    await land(own, page([entry("#05-2")]));
    expect(screen.queryByText(count)).toBeNull();
  });

  it("offers no block only the team worked under Me, while its read is out", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(
      page([
        entry("#05-1", { blockId: "b1", blockName: "123", author: { id: "u1", name: "Alice" } }),
        entry("#05-3", { blockId: "b3", blockName: "789", author: BEN }),
      ]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");
    expect(blockOptions()).toEqual(["All blocks", "Blk 123", "Blk 789"]);

    holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));

    expect(blockOptions()).toEqual(["All blocks", "Blk 123"]);
  });

  it("keeps the selected block on the picker under a scope that has not shown it", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("view=team");
    apiFetch.mockResolvedValueOnce(
      page([entry("#05-3", { blockId: "b3", blockName: "789", author: BEN })]),
    );
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-3");
    const filtered = holdRead();
    await user.selectOptions(screen.getByLabelText("Filter by block"), "b3");
    await land(filtered, page([entry("#05-3", { blockId: "b3", blockName: "789", author: BEN })]));

    const own = holdRead();
    await user.click(screen.getByRole("button", { name: "Me" }));
    await land(own, page([]));

    expect(blockOptions()).toEqual(["All blocks", "Blk 789"]);
  });

  it("keeps the team note when the team's read fails", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(page([entry("#05-1")]));
    render(<SessionRecords sessionId="s1" />);
    await screen.findByText("#05-1");

    const team = holdRead();
    await user.click(screen.getByRole("button", { name: "My team" }));
    await act(async () => {
      team.reject(new TypeError("offline"));
      await Promise.resolve();
    });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(TEAM_VIEW_NOTE)).not.toHaveClass("invisible");
  });
});
