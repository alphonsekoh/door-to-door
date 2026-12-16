import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef } from "react";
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
import { AdminRecords } from "@/components/admin/admin-records";
import type { HistoryEntry, InterestLevel } from "@/generated/types.gen";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { methodOf } from "../../../test/at";
import { nextFrame } from "../../../test/next-frame";

const { apiFetch, ApiRequestError } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  ApiRequestError: class extends Error {
    status: number;
    code: string;
    constructor(status: number) {
      super("not found");
      this.status = status;
      this.code = "not_found";
    }
  },
}));
vi.mock("@/lib/api-client", () => ({ apiFetch, ApiRequestError }));

/* The router's copy of the address. A test moves it only where the router
   would: on a link, Back or Forward. Next reports the screen's own writes
   back a render later, and router.replace did not until the server answered,
   so here it never does, and the screen must not need it. No useRouter: a
   pick that went through it would throw here. */
const { searchParams } = vi.hoisted(() => ({
  searchParams: { value: new URLSearchParams() },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams.value,
}));

/* The panel is tested on its own (household-history-sheet.test.tsx); here it is
   what the table's door opens, and what it tells the list. */
vi.mock("@/components/households/household-history-sheet", () => ({
  HouseholdHistorySheet: ({
    householdId,
    door,
    returnFocus,
    onClose,
    onChanged,
    above,
  }: {
    householdId: string;
    door: string;
    returnFocus?: { current: HTMLElement | null };
    onClose: () => void;
    onChanged: () => void;
    above?: ReactNode;
  }) => {
    /* As the real panel gives focus back: to what opened it, or to the element
       named when that has gone. */
    const opener = useRef(document.activeElement);
    return (
      <div role="dialog" aria-label={`History of ${door}`} data-household={householdId}>
        {above}
        <button type="button" onClick={onChanged}>
          Change something
        </button>
        <input aria-label="Typed in the panel" />
        <button
          type="button"
          onClick={() => {
            const target = opener.current?.isConnected ? opener.current : returnFocus?.current;
            if (target instanceof HTMLElement) target.focus();
            onClose();
          }}
        >
          Close the panel
        </button>
      </div>
    );
  },
}));

vi.mock("@/lib/hooks/use-role", () => ({
  useRole: () => ({
    userId: "admin",
    role: "admin",
    isAdmin: true,
    isMember: false,
    isLoading: false,
    isSignedIn: true,
  }),
}));

const AT = "2026-03-14T11:00:00.000Z";

function entry(
  unitNumber: string,
  options: {
    member?: string;
    interestLevel?: InterestLevel;
    name?: string | null;
    team?: HistoryEntry["visit"]["team"];
  } = {},
): HistoryEntry {
  const { member = "Alice", interestLevel = "low", name = null, team = null } = options;
  return {
    visit: {
      id: `v-${unitNumber}`,
      householdId: `h-${unitNumber}`,
      sessionId: "s1",
      member: { id: "u1", name: member, image: null },
      team,
      interestLevel,
      description: "",
      clientCreatedAt: AT,
      createdAt: AT,
      updatedAt: AT,
    },
    household: {
      id: `h-${unitNumber}`,
      blockId: "b1",
      unitNumber,
      name,
      contact: null,
      religion: null,
      createdAt: AT,
      updatedAt: AT,
    },
    block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
    session: {
      id: "s1",
      title: "June outing",
      kind: "regular",
      status: "active",
      startedAt: null,
      endedAt: null,
      createdBy: { id: "admin", name: "Admin", image: null },
      createdAt: AT,
    },
  };
}

/* The answer to recording on a member's behalf. */
function recorded(id: string, marked: string[], name: string | null = "Alice") {
  return {
    ...entry("#05-123").visit,
    id,
    member: { id: "u1", name, image: null },
    followUpsMarkedDone: marked,
  };
}

const activeSession = {
  session: {
    id: "s1",
    title: "June outing",
    status: "active",
    startedAt: null,
    endedAt: null,
    createdBy: { id: "admin", name: "Admin", image: null },
    createdAt: AT,
  },
  blocks: [
    {
      block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
      visitCount: 1,
      householdCount: 1,
      activeMembers: [],
    },
  ],
};

const userPage = {
  data: [
    {
      id: "u1",
      email: "alice@t.local",
      name: "Alice",
      image: null,
      role: "member",
      deactivatedAt: null,
      createdAt: AT,
    },
  ],
  pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
};

const TEAM_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const teamList = {
  data: [
    {
      id: TEAM_ID,
      sessionId: "s1",
      name: "Alice & Ben",
      members: [
        { id: "u1", name: "Alice", image: null },
        { id: "u2", name: "Ben", image: null },
      ],
      createdAt: AT,
    },
  ],
};

function serve(entries: HistoryEntry[], total = entries.length) {
  apiFetch.mockImplementation((path: string) => {
    if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
    if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
    if (path.startsWith("/users")) return Promise.resolve(userPage);
    return Promise.resolve({
      data: entries,
      pagination: { limit: 100, offset: 0, total, hasMore: entries.length < total },
    });
  });
}

const page = (entries: HistoryEntry[], total = entries.length) => ({
  data: entries,
  pagination: { limit: 100, offset: 0, total, hasMore: entries.length < total },
});

type Held = { resolve: (value: unknown) => void; reject: (reason: unknown) => void };

/* Everything but the records answers at once; each records request waits,
   keyed by its interest level ("any" for none), for the test to settle it in
   whatever order it likes. */
function holdRecords() {
  const held = new Map<string, Held>();
  apiFetch.mockImplementation((path: string) => {
    if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
    if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
    if (path.startsWith("/users")) return Promise.resolve(userPage);
    return new Promise((resolve, reject) => {
      held.set(new URLSearchParams(path.split("?")[1]).get("interestLevel") ?? "any", {
        resolve,
        reject,
      });
    });
  });
  async function waiting(name: string): Promise<Held> {
    let found: Held | undefined;
    await waitFor(() => {
      found = held.get(name);
      expect(found, `a request for ${name}`).toBeDefined();
    });
    if (found === undefined) throw new Error(`no request for ${name}`);
    return found;
  }
  return {
    waiting,
    async answer(name: string, value: unknown) {
      const request = await waiting(name);
      await act(async () => {
        request.resolve(value);
        await Promise.resolve();
      });
    },
  };
}

let replaceState: MockInstance<History["replaceState"]>;

beforeEach(() => {
  vi.clearAllMocks();
  searchParams.value = new URLSearchParams();
  window.history.replaceState(null, "", "/admin/records");
  replaceState = vi.spyOn(window.history, "replaceState");
});

afterEach(() => {
  replaceState.mockRestore();
});

/* An old link, in the address and so in what useSearchParams reads. */
function openAt(url: string) {
  window.history.replaceState(null, "", url);
  searchParams.value = new URL(url, window.location.href).searchParams;
}

/* The row's button that amends it: the whole card on a phone, the Amend column
   in a table. The door's own button opens its history. */
const amendRow = (unit = "#05-123") => ({ name: `Amend the record at Blk 123 · ${unit}` });

const address = () => `${window.location.pathname}${window.location.search}`;

describe("AdminRecords", () => {
  it("lists every member's records for the running outing", async () => {
    serve([entry("#05-123"), entry("#05-124", { member: "Ben" })]);
    render(<AdminRecords />);

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(screen.getByText("By Ben")).toBeInTheDocument();
  });

  it("asks the consolidated endpoint, scoped to the running outing", async () => {
    // /history, not /history/mine: an admin sees everyone.
    serve([]);
    render(<AdminRecords />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history?sessionId=s1&limit=100");
    });
  });

  it("reads its filters from the URL", async () => {
    searchParams.value = new URLSearchParams("blockId=b1&interestLevel=high");
    serve([]);
    render(<AdminRecords />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history?sessionId=s1&limit=100&blockId=b1&interestLevel=high",
      );
    });
  });

  it("writes a chosen filter back to the URL so the view can be sent on", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    expect(address()).toBe("/admin/records?interestLevel=high");
  });

  /* router.replace waited on a server round trip: until it answered the
     field read its old value, a second pick, built on stale filters, dropped
     the first, and with no signal the screen became Offline (#257). */
  it("shows each pick at once and keeps it through the next, before the router reports either", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    const block = screen.getByLabelText("Filter by block");
    const interest = screen.getByLabelText("Filter by interest level");

    await user.selectOptions(block, "b1");
    expect(block).toHaveValue("b1");

    await user.selectOptions(interest, "high");
    expect(block).toHaveValue("b1");
    expect(interest).toHaveValue("high");
    expect(address()).toBe("/admin/records?blockId=b1&interestLevel=high");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        "/history?sessionId=s1&limit=100&blockId=b1&interestLevel=high",
      );
    });
  });

  it("moves the address through Next's replaceState with no state, never the router", async () => {
    // Given Next's own state, its patch would not tell useSearchParams.
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    replaceState.mockClear();

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");

    expect(replaceState).toHaveBeenCalledExactlyOnceWith(
      null,
      "",
      "/admin/records?interestLevel=high",
    );
  });

  it("takes an address that changes under it, as Back or Forward does", async () => {
    serve([entry("#05-123")]);
    const { rerender } = render(<AdminRecords />);
    await screen.findByText("#05-123");

    searchParams.value = new URLSearchParams("interestLevel=high");
    rerender(<AdminRecords />);

    expect(screen.getByLabelText("Filter by interest level")).toHaveValue("high");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history?sessionId=s1&limit=100&interestLevel=high");
    });
  });

  it.each([
    [
      "answers",
      (late: Held) => {
        late.resolve(page([entry("#05-125")]));
      },
    ],
    [
      "fails",
      (late: Held) => {
        late.reject(new TypeError("Load failed"));
      },
    ],
    [
      "finds no session",
      (late: Held) => {
        late.reject(new ApiRequestError(404));
      },
    ],
  ])("keeps the newest pick's records when an older pick %s last", async (_, settle) => {
    const user = userEvent.setup();
    const held = holdRecords();
    render(<AdminRecords />);
    await held.answer("any", page([entry("#05-123")]));
    await screen.findByText("#05-123");

    const interest = screen.getByLabelText("Filter by interest level");
    await user.selectOptions(interest, "high");
    const late = await held.waiting("high");
    await user.selectOptions(interest, "low");
    await held.answer("low", page([entry("#05-124")]));
    await screen.findByText("#05-124");

    await act(async () => {
      settle(late);
      await Promise.resolve();
    });

    expect(screen.getByText("#05-124")).toBeInTheDocument();
    expect(screen.queryByText("#05-125")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("No session is running.")).not.toBeInTheDocument();
  });

  it("never draws a read for the filters just left that lands before the next pick's load starts", async () => {
    // The pick's load waits a tick; the screen already shows the new filter.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const held = new Map<string, Held>();
      apiFetch.mockImplementation((path: string) => {
        if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
        if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
        if (path.startsWith("/users")) return Promise.resolve(userPage);
        if (!path.includes("interestLevel=")) return Promise.resolve(page([entry("#05-123")]));
        return new Promise((resolve, reject) => {
          held.set(new URLSearchParams(path.split("?")[1]).get("interestLevel") ?? "", {
            resolve,
            reject,
          });
        });
      });
      render(<AdminRecords />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText("#05-123")).toBeInTheDocument();

      const interest = screen.getByLabelText("Filter by interest level");
      fireEvent.change(interest, { target: { value: "high" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const high = held.get("high");
      expect(high).toBeDefined();

      fireEvent.change(interest, { target: { value: "low" } });
      await act(async () => {
        high?.resolve(page([entry("#05-125")]));
        for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
      });

      expect(held.has("low")).toBe(false);
      expect(screen.queryByText("#05-125")).not.toBeInTheDocument();
      expect(interest).toHaveValue("low");
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears back to a bare URL", async () => {
    const user = userEvent.setup();
    openAt("/admin/records?interestLevel=high");
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(address()).toBe("/admin/records");
    expect(screen.getByLabelText("Filter by interest level")).toHaveValue("");
  });

  it("goes back to a bare URL when the only filter is set back to Any", async () => {
    const user = userEvent.setup();
    openAt("/admin/records?blockId=b1");
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "");
    expect(address()).toBe("/admin/records");
  });

  it("offers no clear button when nothing is filtered", async () => {
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("searches within the page it already has, with nothing in the URL and nothing asked of the server", async () => {
    // The term is a name or a phone number: a query string would carry it to
    // the server's logs, the phone's history and a sign-in's callbackUrl (#130).
    const user = userEvent.setup();
    serve([entry("#05-123"), entry("#05-124")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    apiFetch.mockClear();

    await user.type(screen.getByLabelText("Search by unit, name or contact"), "124");

    expect(screen.getByText("#05-124")).toBeInTheDocument();
    expect(screen.queryByText("#05-123")).not.toBeInTheDocument();
    expect(replaceState).not.toHaveBeenCalled();
    // Let any deferred load run: typing must not start one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("moves an old link's search term from the address into the search (#163)", async () => {
    // Left in the address, it would ride into a sign-in's callbackUrl.
    openAt("/admin/records?q=124&interestLevel=low");
    serve([entry("#05-123"), entry("#05-124")]);
    render(<AdminRecords />);

    expect(await screen.findByText("#05-124")).toBeInTheDocument();
    expect(screen.queryByText("#05-123")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search by unit, name or contact")).toHaveValue("124");
    expect(address()).toBe("/admin/records?interestLevel=low");
    const asked = apiFetch.mock.calls.map(([path]) => String(path));
    expect(asked.filter((path) => /q=|124/.test(path))).toEqual([]);
  });

  it("goes back to the bare screen when the search term was all the link held", async () => {
    openAt("/admin/records?q=124");
    serve([entry("#05-123"), entry("#05-124")]);
    render(<AdminRecords />);

    expect(await screen.findByText("#05-124")).toBeInTheDocument();
    expect(address()).toBe("/admin/records");
  });

  it("clears the search along with the filters", async () => {
    const user = userEvent.setup();
    openAt("/admin/records?interestLevel=low");
    serve([entry("#05-123"), entry("#05-124")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    const search = screen.getByLabelText("Search by unit, name or contact");
    await user.type(search, "124");
    expect(screen.queryByText("#05-123")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(address()).toBe("/admin/records");
    expect(search).toHaveValue("");
    expect(screen.getByText("#05-123")).toBeInTheDocument();
  });

  it("distinguishes an empty outing from an over-narrow filter", async () => {
    const user = userEvent.setup();
    serve([]);
    const { unmount } = render(<AdminRecords />);
    expect(
      await screen.findByText(/Nothing has been recorded in this session yet/),
    ).toBeInTheDocument();
    unmount();

    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "zzz");
    expect(screen.getByText("Nothing here matches those filters.")).toBeInTheDocument();
    // A search alone can be cleared.
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("#05-123")).toBeInTheDocument();
  });

  it("opens the amend sheet on any record, including another member's", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123", { member: "Ben" })]);
    render(<AdminRecords />);

    await user.click(await screen.findByRole("button", amendRow()));
    expect(screen.getByRole("dialog", { name: "Amend #05-123" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("treats no running outing as an ordinary state", async () => {
    apiFetch.mockImplementation((path: string) =>
      path.startsWith("/sessions/active")
        ? Promise.reject(new ApiRequestError(404))
        : Promise.resolve(userPage),
    );
    render(<AdminRecords />);

    expect(await screen.findByText("No session is running.")).toBeInTheDocument();
  });

  it("still lists records when the member picker cannot be loaded", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path.startsWith("/users")) return Promise.reject(new Error("nope"));
      return Promise.resolve({
        data: [entry("#05-123")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<AdminRecords />);

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
  });

  it("says how much of a long outing is shown", async () => {
    serve([entry("#05-123")], 250);
    render(<AdminRecords />);
    expect(await screen.findByText("Showing the first 1 of 250 records.")).toBeInTheDocument();
  });

  it("offers a retry when the records fail to load", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AdminRecords />);

    // The screen's sentence, never the browser's (#194).
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");

    serve([entry("#05-123")]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
  });

  it("copes with a non-Error failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<AdminRecords />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");
  });

  it("reloads after recording on someone's behalf", async () => {
    const user = userEvent.setup();
    serve([]);
    render(<AdminRecords />);
    await screen.findByText(/Nothing has been recorded/);

    await user.click(screen.getByRole("button", { name: "Record for a member" }));
    await user.selectOptions(screen.getByLabelText("Recorded by"), "u1");
    await user.type(screen.getByLabelText("Unit number"), "#05-123");
    await user.click(screen.getByRole("radio", { name: "High" }));

    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      if (path === "/visits") return Promise.resolve(recorded("v1", []));
      return Promise.resolve({
        data: [entry("#05-123")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    await user.click(screen.getByRole("button", { name: "Save the record" }));

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    // A record that marked nothing says nothing more: door-to-door as before.
    expect(screen.queryByRole("status")).toBeNull();
  });

  describe("a record that marked follow-ups done (follow-up session)", () => {
    const UNDO = "Undo marking the follow-up done";

    /* The server answers each record in turn; a reopen answers as `reopen` says. */
    function serveRecords(
      answers: ReturnType<typeof recorded>[],
      reopen: () => Promise<unknown> = () => Promise.resolve({}),
    ) {
      const queue = [...answers];
      apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
        if (path === "/visits") return Promise.resolve(queue.shift());
        if (init?.method === "PATCH") return reopen();
        if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
        if (path.startsWith("/users")) return Promise.resolve(userPage);
        return Promise.resolve({
          data: [],
          pagination: { limit: 100, offset: 0, total: 0, hasMore: false },
        });
      });
    }

    async function recordFor(user: ReturnType<typeof userEvent.setup>, unit: string) {
      await user.click(screen.getByRole("button", { name: "Record for a member" }));
      await user.selectOptions(screen.getByLabelText("Recorded by"), "u1");
      await user.type(screen.getByLabelText("Unit number"), unit);
      await user.click(screen.getByRole("radio", { name: "High" }));
      await user.click(screen.getByRole("button", { name: "Save the record" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
    }

    const patches = () =>
      apiFetch.mock.calls.filter(
        ([, init]) => (init as { method?: string } | undefined)?.method === "PATCH",
      );

    it("says so, naming the member credited, and Undo reopens exactly that", async () => {
      const user = userEvent.setup();
      serveRecords([recorded("v1", ["n1"])]);
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);

      await recordFor(user, "#05-123");
      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent("Saved #05-123 for Alice. Follow-up marked done.");

      await user.click(within(status).getByRole("button", { name: UNDO }));
      expect(status).toHaveTextContent("Saved #05-123 for Alice. Undone. Follow-up reopened.");
      expect(within(status).queryByRole("button", { name: /^Undo/ })).toBeNull();
      expect(patches()).toEqual([
        [
          "/follow-ups/n1",
          { method: "PATCH", body: JSON.stringify({ done: false, markedByVisit: "v1" }) },
        ],
      ]);
      // The record itself is never touched again.
      expect(apiFetch.mock.calls.filter(([path]) => path === "/visits")).toHaveLength(1);
    });

    /* At large text the line landed under the nav once the sheet had gone
       (#196). */
    it("brings the line into view once for each record that marks something, not on Undo", async () => {
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      try {
        const user = userEvent.setup();
        serveRecords([recorded("v1", ["n1"]), recorded("v2", ["n2"])]);
        render(<AdminRecords />);
        await screen.findByText(/Nothing has been recorded/);
        const linesScrolled = () =>
          scrolled.mock.contexts.filter(
            (element) => element instanceof Element && element.getAttribute("role") === "status",
          );

        await recordFor(user, "#05-123");
        const status = await screen.findByRole("status");
        expect(linesScrolled()).toEqual([status]);
        expect(scrolled).toHaveBeenLastCalledWith({ block: "nearest" });
        // Clear of the nav and any floating banner, which the line scrolls to.
        expect(status).toHaveClass("scroll-clear-nav");

        await user.click(within(status).getByRole("button", { name: UNDO }));
        expect(status).toHaveTextContent("Undone. Follow-up reopened.");
        expect(linesScrolled()).toHaveLength(1);

        await recordFor(user, "#05-124");
        expect(screen.getByRole("status")).toHaveTextContent(/^Saved #05-124 for Alice\./);
        expect(linesScrolled()).toHaveLength(2);
      } finally {
        scrolled.mockRestore();
      }
    });

    it("cannot undo without signal", async () => {
      /* The browser losing and finding its signal, as useOnline hears it. */
      const onLine = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
      const setOnLine = (value: boolean) => {
        onLine.mockReturnValue(value);
        window.dispatchEvent(new Event(value ? "online" : "offline"));
      };
      const user = userEvent.setup();
      serveRecords([recorded("v1", ["n1"])]);
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);
      await recordFor(user, "#05-123");
      const undo = within(await screen.findByRole("status")).getByRole("button", { name: UNDO });
      expect(undo).toBeEnabled();

      act(() => {
        setOnLine(false);
      });
      expect(undo).toBeDisabled();
      act(() => {
        setOnLine(true);
      });
      expect(undo).toBeEnabled();
      onLine.mockRestore();
    });

    it("keeps Undo after no answer, and a second try finishes it", async () => {
      const user = userEvent.setup();
      let attempts = 0;
      serveRecords([recorded("v1", ["n1", "n2"])], () => {
        attempts += 1;
        return attempts === 2
          ? Promise.reject(new TypeError("Failed to fetch"))
          : Promise.resolve({});
      });
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);

      await recordFor(user, "#05-123");
      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent("2 follow-ups marked done.");
      await user.click(
        within(status).getByRole("button", { name: "Undo marking the follow-ups done" }),
      );
      expect(status).toHaveTextContent("Not undone. Check your signal and try again.");

      // Only what is left is sent again, and both count as reopened.
      await user.click(within(status).getByRole("button", { name: UNDO }));
      expect(status).toHaveTextContent("Undone. 2 follow-ups reopened.");
      expect(patches().map(([path]) => String(path))).toEqual([
        "/follow-ups/n1",
        "/follow-ups/n2",
        "/follow-ups/n2",
      ]);
    });

    /* Disabled while it reopens, Undo loses focus to the page (#221). Each
       holds the failure until it has, as a real one is (D-208-6). */
    it("gives focus back to Undo when it gets no answer", async () => {
      const user = userEvent.setup();
      const fails: ((reason: unknown) => void)[] = [];
      serveRecords([recorded("v1", ["n1"])], () => new Promise((_, reject) => fails.push(reject)));
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);
      await recordFor(user, "#05-123");
      const status = await screen.findByRole("status");
      const undo = within(status).getByRole("button", { name: UNDO });
      await pressByKey(user, undo);
      await within(status).findByRole("button", { name: "Undoing…" });
      await focusDropped();

      fails[0]?.(new TypeError("Failed to fetch"));
      await waitFor(() => {
        expect(status).toHaveTextContent("Not undone. Check your signal and try again.");
      });
      expect(undo).toHaveFocus();
    });

    /* Undo goes with the answer that settles it, so the words that say what
       happened take focus: that span, never the line around it (#233). */
    it.each([
      ["worked", {}, "Undone. Follow-up reopened."],
      ["was refused", new ApiRequestError(409), "Not undone. not found"],
    ])("gives focus to what Undo says once it %s", async (_how, outcome, words) => {
      const user = userEvent.setup();
      const settle: (() => void)[] = [];
      serveRecords(
        [recorded("v1", ["n1"])],
        () =>
          new Promise((resolve, reject) => {
            settle.push(() => {
              if (outcome instanceof Error) reject(outcome);
              else resolve(outcome);
            });
          }),
      );
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);
      await recordFor(user, "#05-123");
      const status = await screen.findByRole("status");
      await pressByKey(user, within(status).getByRole("button", { name: UNDO }));
      await within(status).findByRole("button", { name: "Undoing…" });
      await focusDropped();

      settle[0]?.();
      await waitFor(() => {
        expect(status).toHaveTextContent(words);
      });
      const focused = document.activeElement;
      expect(focused?.tagName).toBe("SPAN");
      expect(focused).toHaveTextContent(`Saved #05-123 for Alice. ${words}`);
      expect(status).toContainElement(focused as HTMLElement);
      expect(focused).not.toBe(status);
    });

    it("gives focus back to the newest Undo, which an older one's late failure does not spend", async () => {
      const user = userEvent.setup();
      const fails: ((reason: unknown) => void)[] = [];
      serveRecords(
        [recorded("v1", ["n1"]), recorded("v2", ["n2"])],
        () => new Promise((_, reject) => fails.push(reject)),
      );
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);
      await recordFor(user, "#05-123");
      await user.click(
        within(await screen.findByRole("status")).getByRole("button", { name: UNDO }),
      );
      await recordFor(user, "#05-124");
      const status = screen.getByRole("status");
      const undo = within(status).getByRole("button", { name: UNDO });
      await pressByKey(user, undo);
      await within(status).findByRole("button", { name: "Undoing…" });
      await focusDropped();

      await act(async () => {
        fails[0]?.(new TypeError("Failed to fetch"));
        await nextFrame();
      });
      expect(document.body).toHaveFocus();
      fails[1]?.(new TypeError("Failed to fetch"));
      await waitFor(() => {
        expect(status).toHaveTextContent("Not undone. Check your signal and try again.");
      });
      expect(undo).toHaveFocus();
    });

    it("moves on to the next record, and drops a late answer for the last", async () => {
      const user = userEvent.setup();
      const answers: ((value: unknown) => void)[] = [];
      serveRecords(
        [recorded("v1", ["n1"]), recorded("v2", ["n2"], null), recorded("v3", [])],
        () => new Promise((resolve) => answers.push(resolve)),
      );
      render(<AdminRecords />);
      await screen.findByText(/Nothing has been recorded/);

      await recordFor(user, "#05-123");
      await user.click(
        within(await screen.findByRole("status")).getByRole("button", { name: UNDO }),
      );
      expect(screen.getByRole("button", { name: "Undoing…" })).toBeDisabled();

      // A member with no name is not named.
      await recordFor(user, "#05-124");
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent(/^Saved #05-124\. Follow-up marked done\./);
      // Its Undo is not held up by the first, still on its way.
      await user.click(within(status).getByRole("button", { name: UNDO }));
      expect(patches().map(([path]) => String(path))).toEqual(["/follow-ups/n1", "/follow-ups/n2"]);
      expect(within(status).getByRole("button", { name: "Undoing…" })).toBeDisabled();
      await act(async () => {
        answers[0]?.({});
        await Promise.resolve();
      });
      expect(status).toHaveTextContent("Undoing…");
      expect(status).not.toHaveTextContent(/Undone/);
      await act(async () => {
        answers[1]?.({});
        await Promise.resolve();
      });
      expect(status).toHaveTextContent(/^Saved #05-124\. Undone\. Follow-up reopened\.$/);

      // A record that marked nothing clears the line.
      await recordFor(user, "#05-125");
      expect(screen.queryByRole("status")).toBeNull();
    });
  });

  it("puts the block and member filters in the URL too", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    expect(address()).toBe("/admin/records?blockId=b1");

    await user.selectOptions(screen.getByLabelText("Filter by member"), "u1");
    expect(address()).toBe("/admin/records?blockId=b1&memberId=u1");
  });

  it("keeps the search term out of the URL when another filter is chosen", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    const search = screen.getByLabelText("Search by unit, name or contact");
    await user.type(search, "123");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");

    expect(address()).toBe("/admin/records?blockId=b1");
    expect(search).toHaveValue("123");
  });

  it("closes the amend sheet without reloading when abandoned", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);

    await user.click(await screen.findByRole("button", amendRow()));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens and closes the on-behalf form", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    await user.click(screen.getByRole("button", { name: "Record for a member" }));
    expect(
      screen.getByRole("dialog", { name: "Record on behalf of a member" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Record on behalf of a member" }),
    ).not.toBeInTheDocument();
  });

  it("names the author, the teammates and the team on each row", async () => {
    serve([
      entry("#05-123", {
        member: "Alice Tan",
        team: {
          id: TEAM_ID,
          name: "Alice & Ben",
          members: [{ id: "u2", name: "Ben Lim", image: null }],
        },
      }),
    ]);
    render(<AdminRecords />);

    const row = await screen.findByRole("row", { name: /#05-123/ });
    expect(row).toHaveTextContent("By Alice Tan with Ben Lim");
    expect(row).toHaveTextContent("Team: Alice & Ben");
  });

  it("offers the running outing's teams as a filter and writes it to the URL", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/teams");
    await user.selectOptions(screen.getByLabelText("Filter by team"), TEAM_ID);
    expect(address()).toBe(`/admin/records?teamId=${TEAM_ID}`);
  });

  it("asks the server for one team's records when the URL names it", async () => {
    searchParams.value = new URLSearchParams(`teamId=${TEAM_ID}`);
    serve([]);
    render(<AdminRecords />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(`/history?sessionId=s1&limit=100&teamId=${TEAM_ID}`);
    });
  });

  it("drops a team id an edited URL made up", async () => {
    searchParams.value = new URLSearchParams("teamId=not-a-team");
    serve([]);
    render(<AdminRecords />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history?sessionId=s1&limit=100");
    });
  });

  it("still lists records when the teams cannot be loaded", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path.endsWith("/teams")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      return Promise.resolve({
        data: [entry("#05-123")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<AdminRecords />);

    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by team").querySelectorAll("option")).toHaveLength(1);
  });

  it.each([
    [
      "with the other filters kept",
      "interestLevel=high&",
      "/admin/records?interestLevel=high",
      "/history?sessionId=s1&limit=100&interestLevel=high",
    ],
    [
      "back to a bare URL when it was the only filter",
      "",
      "/admin/records",
      "/history?sessionId=s1&limit=100",
    ],
  ])(
    "drops a team that is not one of this outing's teams from the URL, %s",
    async (_, rest, url, request) => {
      // A real-looking id from an earlier outing would filter to nothing while
      // the picker said "Any team".
      const other = "0190a1b2-c3d4-7e5f-8a9b-ffffffffffff";
      openAt(`/admin/records?${rest}teamId=${other}`);
      serve([]);
      render(<AdminRecords />);

      await waitFor(() => {
        expect(address()).toBe(url);
      });
      // Read again without it, with no wait for the router to report it.
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledWith(request);
      });
    },
  );

  it("keeps a team that is one of this outing's", async () => {
    searchParams.value = new URLSearchParams(`teamId=${TEAM_ID}`);
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    expect(screen.getByLabelText("Filter by team")).toHaveValue(TEAM_ID);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("keeps the team while the teams cannot be listed, since nothing is known", async () => {
    const other = "0190a1b2-c3d4-7e5f-8a9b-ffffffffffff";
    searchParams.value = new URLSearchParams(`teamId=${other}`);
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path.endsWith("/teams")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      return Promise.resolve({
        data: [],
        pagination: { limit: 100, offset: 0, total: 0, hasMore: false },
      });
    });
    render(<AdminRecords />);
    await screen.findByText("Nothing here matches those filters.");
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each([`teamId=${TEAM_ID}`, "memberId=u1", "blockId=b1", "interestLevel=low"])(
    "says the filters match nothing, not that nothing was recorded, with %s",
    async (query) => {
      searchParams.value = new URLSearchParams(query);
      serve([]);
      render(<AdminRecords />);
      expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
      expect(screen.queryByText(/Nothing has been recorded/)).not.toBeInTheDocument();
    },
  );

  it("shows the household's name and the visit's notes on its row", async () => {
    const visit = entry("#05-123", { name: "Tan" });
    serve([{ ...visit, visit: { ...visit.visit, description: "Asked for Mandarin material" } }]);
    render(<AdminRecords />);

    expect(await screen.findByText("Blk 123 · Tan")).toBeInTheDocument();
    // On the card, and in the table's Description column.
    expect(screen.getAllByText("Asked for Mandarin material")).toHaveLength(2);
  });

  it("offers a member with no name in the picker by their email", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
      if (path.startsWith("/users")) {
        return Promise.resolve({
          ...userPage,
          data: userPage.data.map((user) => ({ ...user, name: null })),
        });
      }
      return Promise.resolve({
        data: [entry("#05-123")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<AdminRecords />);

    expect(await screen.findByRole("option", { name: "alice@t.local" })).toHaveValue("u1");
  });

  it("re-reads the records every 30 seconds, so a member's new record turns up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      serve([entry("#05-123")]);
      render(<AdminRecords />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText("#05-123")).toBeInTheDocument();

      serve([entry("#05-123"), entry("#05-124")]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(29_000);
      });
      expect(screen.queryByText("#05-124")).not.toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(screen.getByText("#05-124")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

/* An amendment patches the list where it stands: no re-read, so the order and
   the place stay, and a record the filters no longer take is replaced by a
   sentence (#304). */
describe("an amendment (#304)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const calls = () => apiFetch.mock.calls.map((call) => String(call[0]));
  const fromPatch = () => {
    const patch = calls().findIndex((path) => path.startsWith("/visits/"));
    return patch === -1 ? [] : calls().slice(patch + 1);
  };
  const doors = () =>
    screen
      .getAllByRole("button", { name: /^Amend the record at/ })
      .map((button) => button.getAttribute("aria-label")?.split(" · ")[1]);

  /* The amend is answered with the visit as the server stores it. */
  function serveAmend(entries: HistoryEntry[], total = entries.length, answer = {}) {
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      if (init?.method === "PATCH") {
        const id = path.split("/")[2];
        const found = entries.find((candidate) => candidate.visit.id === id);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      return Promise.resolve(page(entries, total));
    });
  }

  async function amendTo(
    user: ReturnType<typeof userEvent.setup>,
    unit: string,
    level: string,
    byKey = true,
  ) {
    const opener = screen.getByRole("button", amendRow(unit));
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener);
    await user.click(screen.getByRole("radio", { name: level }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    return opener;
  }

  it("shows the server's answer in the row, in its place, and reads nothing again", async () => {
    const user = userEvent.setup();
    serveAmend([entry("#05-1"), entry("#05-2"), entry("#05-3")], 3, {
      interestLevel: "high",
      description: "Corrected",
    });
    render(<AdminRecords />);
    await screen.findByText("#05-2");

    const opener = await amendTo(user, "#05-2", "High");

    expect(screen.getByRole("row", { name: /#05-2/ })).toHaveTextContent("High");
    expect(screen.getByRole("row", { name: /#05-2/ })).toHaveTextContent("Corrected");
    expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
    expect(fromPatch()).toEqual([]);
    // Still there, so focus is back on its Amend and no sentence is said (D-90-9).
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("sends a pick's read again after the amend, so the new filter's rows come from after it", async () => {
    const user = userEvent.setup();
    const picks: Held[] = [];
    serveAmend([entry("#05-1"), entry("#05-2")], 2, { description: "new notes" });
    const served: Served | undefined = apiFetch.getMockImplementation();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      path.startsWith("/history") && path.includes("blockId=b1")
        ? new Promise((resolve, reject) => {
            picks.push({ resolve, reject });
          })
        : (served?.(path, init) ?? Promise.resolve({})),
    );
    render(<AdminRecords />);
    await screen.findByText("#05-2");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", amendRow("#05-1")));
    await user.type(screen.getByLabelText("Notes"), "x");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    expect(picks).toHaveLength(2);
    const paths = apiFetch.mock.calls.map(([path]) => String(path));
    const patched = paths.findIndex((path) => path.startsWith("/visits/"));
    expect(paths.slice(patched + 1).filter((path) => path.includes("blockId=b1"))).toHaveLength(1);

    await act(async () => {
      picks[0]?.resolve(page([entry("#09-1")]));
      await Promise.resolve();
    });
    expect(screen.queryByText("#09-1")).toBeNull();

    await act(async () => {
      picks[1]?.resolve(page([entry("#09-2")]));
      await Promise.resolve();
    });
    expect(screen.getByText("#09-2")).toBeInTheDocument();
    expect(screen.queryByText("#05-2")).toBeNull();
  });

  it("keeps a pick's failure when the read sent again fails: the alert, not the old rows under a reload line", async () => {
    const user = userEvent.setup();
    const picks: Held[] = [];
    serveAmend([entry("#05-1"), entry("#05-2")], 2, { description: "new notes" });
    const served: Served | undefined = apiFetch.getMockImplementation();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      path.startsWith("/history") && path.includes("blockId=b1")
        ? new Promise((resolve, reject) => {
            picks.push({ resolve, reject });
          })
        : (served?.(path, init) ?? Promise.resolve({})),
    );
    render(<AdminRecords />);
    await screen.findByText("#05-2");

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", amendRow("#05-1")));
    await user.type(screen.getByLabelText("Notes"), "x");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(picks).toHaveLength(2);

    await act(async () => {
      picks[1]?.reject(new Error("offline"));
      await Promise.resolve();
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");
    expect(screen.queryByText("#05-2")).toBeNull();
    expect(screen.queryByText(/may be out of date/)).toBeNull();
  });

  it("puts the identity that was sent on every record of the household", async () => {
    const user = userEvent.setup();
    const other = {
      ...entry("#05-2"),
      visit: { ...entry("#05-2").visit, householdId: entry("#05-1").household.id },
      household: { ...entry("#05-1").household, unitNumber: "#05-2" },
    };
    serveAmend([entry("#05-1"), other]);
    render(<AdminRecords />);
    await screen.findByText("#05-2");

    fireEvent.click(screen.getByRole("button", amendRow("#05-2")));
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.type(screen.getByLabelText("Name"), "Mr Tan");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    expect(screen.getByRole("row", { name: /#05-1/ })).toHaveTextContent("Mr Tan");
    expect(fromPatch()).toEqual([]);
  });

  describe("on a list filtered to High", () => {
    beforeEach(() => {
      openAt("/admin/records?interestLevel=high");
    });
    const three = () => [
      entry("#05-1", { interestLevel: "high" }),
      entry("#05-2", { interestLevel: "high" }),
      entry("#05-3", { interestLevel: "high" }),
    ];

    it("replaces a record that is no longer High by the sentence, in its place, with focus, by key", async () => {
      const user = userEvent.setup();
      serveAmend(three(), 5, { interestLevel: "medium" });
      render(<AdminRecords />);
      await screen.findByText("#05-2");

      await amendTo(user, "#05-2", "Medium");

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(line).toHaveAttribute("role", "status");
      expect(line.closest("td")).toHaveAttribute("colspan", "6");
      const tr = line.closest("tr");
      expect(tr?.previousElementSibling).toHaveTextContent("#05-1");
      expect(tr?.nextElementSibling).toHaveTextContent("#05-3");
      expect(doors()).toEqual(["#05-1", "#05-3"]);
      expect(fromPatch()).toEqual([]);
      // The total drops by the record that left.
      expect(screen.getByText("Showing the first 2 of 4 records.")).toBeInTheDocument();

      await user.keyboard("{Enter}");
      expect(apiFetch.mock.calls.filter((call) => methodOf(call) === "PATCH")).toHaveLength(1);
    });

    it("gives the sentence focus after a tap too, through the sheet's returnFocus alone", async () => {
      const user = userEvent.setup();
      serveAmend(three(), 3, { interestLevel: "medium" });
      render(<AdminRecords />);
      await screen.findByText("#05-2");

      await amendTo(user, "#05-2", "Medium", false);

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(line.closest("tr")?.previousElementSibling).toHaveTextContent("#05-1");
    });

    it("puts the sentence under the old tap of the row-wide Amend, whose button is 1px at the row's top (#332)", async () => {
      const user = userEvent.setup();
      serveAmend(three(), 3, { interestLevel: "medium" });
      // The page at 1000; the row 788 tall and begun above the view, tapped 498 down it, as
      // 330 on the screen; the sentence drawn 82 tall where the row began.
      Object.defineProperty(window, "scrollY", { value: 1000, configurable: true, writable: true });
      onTestFinished(() => {
        Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
      });
      Object.defineProperty(document.documentElement, "scrollHeight", {
        value: 100000,
        configurable: true,
      });
      onTestFinished(() => {
        Reflect.deleteProperty(document.documentElement, "scrollHeight");
      });
      const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
        element.getAttribute("role") === "status"
          ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
          : real(element, pseudo),
      );
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        const [top, bottom] =
          this.getAttribute("data-left-row") === "records:v-#05-2"
            ? [-168, 620]
            : this.getAttribute("aria-label") === amendRow("#05-2").name
              ? [-168, -167]
              : this.getAttribute("role") === "status" || this.querySelector("[role=status]")
                ? [-168, -86]
                : [0, 0];
        return { top, bottom, height: bottom - top } as DOMRect;
      });
      render(<AdminRecords />);
      await screen.findByText("#05-2");

      fireEvent.click(screen.getByRole("button", amendRow("#05-2")), { detail: 1, clientY: 330 });
      await user.click(screen.getByRole("radio", { name: "Medium" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText(GONE);

      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
    });

    it("is drawn above the empty line when the last record goes, and goes with the next filter", async () => {
      const user = userEvent.setup();
      serveAmend([entry("#05-1", { interestLevel: "high" })], 1, { interestLevel: "medium" });
      render(<AdminRecords />);
      await screen.findByText("#05-1");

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

    it("keeps a record that is still High", async () => {
      const user = userEvent.setup();
      serveAmend(three(), 3, { interestLevel: "high", description: "Better notes" });
      render(<AdminRecords />);
      await screen.findByText("#05-2");

      const opener = await amendTo(user, "#05-2", "Medium");
      await waitFor(() => {
        expect(opener).toHaveFocus();
      });
      expect(screen.queryByText(GONE)).toBeNull();
      expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
    });
  });

  it("replaces a record the search no longer matches, without lowering the total", async () => {
    const user = userEvent.setup();
    serveAmend([entry("#05-1", { name: "Tan" }), entry("#05-2", { name: "Lim" })], 5);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await user.type(screen.getByRole("searchbox"), "Lim");
    expect(doors()).toEqual(["#05-2"]);

    fireEvent.click(screen.getByRole("button", amendRow("#05-2")));
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Ong");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText(GONE)).toBeInTheDocument();
    expect(screen.getByText("Showing the first 2 of 5 records.")).toBeInTheDocument();
  });
});

describe("the table (#283)", () => {
  const amended = () =>
    screen
      .getAllByRole("button", { name: /^Amend the record at/ })
      .map((button) => /#\d\d-\d+/.exec(button.getAttribute("aria-label") ?? "")?.[0]);
  const head = (name: string) => screen.getByRole("columnheader", { name: new RegExp(name) });
  const three = () => [
    entry("#05-123", { interestLevel: "low", member: "Cara" }),
    entry("#05-9", { interestLevel: "high", member: "Alice" }),
    entry("#04-1", { interestLevel: "medium", member: "Ben" }),
  ];

  it("keeps the server's order, newest first, with Recorded as the sorted column", async () => {
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    expect(amended()).toEqual(["#05-123", "#05-9", "#04-1"]);
    expect(head("Recorded")).toHaveAttribute("aria-sort", "descending");
    expect(head("Door")).toHaveAttribute("aria-sort", "none");
    expect(screen.queryByText(/^Sorted by/)).not.toBeInTheDocument();
  });

  it("makes every head a real column head", async () => {
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent.replace(/[▲▼]/, "")),
    ).toEqual(["Recorded", "Door", "Interest", "Member", "Description", "Amend"]);
    for (const name of ["Recorded", "Door", "Interest", "Member"]) {
      expect(within(head(name)).getByRole("button")).toBeInTheDocument();
    }
  });

  it.each([
    ["door", ["#04-1", "#05-9", "#05-123"]],
    ["interest", ["#05-9", "#04-1", "#05-123"]],
    ["member", ["#05-9", "#04-1", "#05-123"]],
  ])(
    "sorts on the device by %s, from the address, asking the server nothing new",
    async (key, order) => {
      searchParams.value = new URLSearchParams(`sort=${key}`);
      serve(three());
      render(<AdminRecords />);
      await screen.findByText("#05-9");

      expect(amended()).toEqual(order);
      const asked = apiFetch.mock.calls
        .map(([path]) => String(path))
        .filter((path) => path.startsWith("/history"));
      expect(asked).toEqual(["/history?sessionId=s1&limit=100"]);
    },
  );

  it("turns a pressed head, writes it to the address and keeps the filters in it", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("blockId=b1");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    await user.click(within(head("Door")).getByRole("button"));
    expect(address()).toBe("/admin/records?blockId=b1&sort=door");
    expect(amended()).toEqual(["#04-1", "#05-9", "#05-123"]);
    expect(head("Door")).toHaveAttribute("aria-sort", "ascending");

    await user.click(within(head("Door")).getByRole("button"));
    expect(address()).toBe("/admin/records?blockId=b1&sort=door&dir=desc");
    expect(amended()).toEqual(["#05-123", "#05-9", "#04-1"]);

    // Back to the first column: its own first direction, the newest.
    await user.click(within(head("Recorded")).getByRole("button"));
    expect(address()).toBe("/admin/records?blockId=b1");
  });

  it("keeps the order through a filter change and a clear, which is not a filter", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("sort=interest&blockId=b1");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    await user.selectOptions(screen.getByLabelText("Filter by member"), "u1");
    expect(address()).toBe("/admin/records?blockId=b1&memberId=u1&sort=interest");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(address()).toBe("/admin/records?sort=interest");
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("says, where there is no table, that the list is sorted, and goes back to newest first", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("sort=member");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    expect(screen.getByText(/^Sorted by member, A to Z\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Newest first" }));
    expect(address()).toBe("/admin/records");
  });

  it.each([
    ["sort=recorded&dir=asc", /^Sorted by oldest first\./],
    ["sort=door&dir=desc", /^Sorted by door, Z to A\./],
    ["sort=interest&dir=asc", /^Sorted by interest, lowest first\./],
    ["sort=interest", /^Sorted by interest, highest first\./],
  ])("names the direction in the sorted line (%s)", async (query, line) => {
    searchParams.value = new URLSearchParams(query);
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it("sorts what the search left, not the whole page", async () => {
    searchParams.value = new URLSearchParams("sort=door");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await userEvent.setup().type(screen.getByLabelText("Search by unit, name or contact"), "05");

    expect(amended()).toEqual(["#05-9", "#05-123"]);
  });

  it("opens the household's history from the door, and reads the list again after a change in it", async () => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-9" }));
    expect(screen.getByRole("dialog", { name: "History of Blk 123 · #05-9" })).toHaveAttribute(
      "data-household",
      "h-#05-9",
    );
    const before = apiFetch.mock.calls.filter(([path]) =>
      String(path).startsWith("/history"),
    ).length;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(
        apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/history")),
      ).toHaveLength(before + 1);
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sends focus back to the door, or to the search once the household's rows have gone", async () => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-9" }));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.getByRole("button", { name: "History for Blk 123 · #05-9" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-9" }));
    serve(three().filter((row) => row.household.unitNumber !== "#05-9"));
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "History for Blk 123 · #05-9" })).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.getByLabelText("Search by unit, name or contact")).toHaveFocus();
  });

  it("has an Amend button for each row, named for its door, that opens the amend sheet", async () => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");

    await user.click(screen.getByRole("button", { name: "Amend the record at Blk 123 · #04-1" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });
});

describe("a read that fails after the records were shown (#301)", () => {
  const door = "History for Blk 123 · #05-123";

  it("keeps the panel, what is typed in it and its focus when the re-read fails, with the line behind it", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    await user.click(screen.getByRole("button", { name: door }));

    const reads = holdRecords();
    await user.click(screen.getByRole("button", { name: "Change something" }));
    const field = screen.getByLabelText("Typed in the panel");
    await user.type(field, "call back after six");
    expect(field).toHaveFocus();

    const request = await reads.waiting("any");
    await act(async () => {
      request.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await nextFrame();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(field).toHaveValue("call back after six");
    expect(field).toHaveFocus();
    /* Behind the panel, and again at the top of its body, where it can be seen. */
    const lines = screen.getAllByRole("status");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent(
      "Could not load the records. What is shown may be out of date.",
    );
    expect(lines[1]).toHaveTextContent("The list behind this panel could not be read again.");
    expect(within(screen.getByRole("dialog")).getByRole("status")).toBe(lines[1]);
    expect(screen.getByText("#05-123")).toBeInTheDocument();
  });

  it("says nothing when a poll fails, and keeps the form being typed and its focus", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      serve([entry("#05-123")]);
      render(<AdminRecords />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      fireEvent.click(screen.getByRole("button", { name: "Record for a member" }));
      const unit = screen.getByLabelText("Unit number");
      fireEvent.change(unit, { target: { value: "#09-01" } });
      unit.focus();
      const rows = screen.getAllByRole("row");

      apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(apiFetch).toHaveBeenLastCalledWith(expect.stringContaining("/sessions/active"));
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByLabelText("Unit number")).toBe(unit);
      expect(unit).toHaveValue("#09-01");
      expect(unit).toHaveFocus();
      expect(screen.getAllByRole("row")).toEqual(rows);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the line in the panel and behind it, and both go when a poll then answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      serve([entry("#05-123")]);
      render(<AdminRecords />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      fireEvent.click(screen.getByRole("button", { name: door }));
      const panel = screen.getByRole("dialog");
      apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Change something" }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(within(panel).getByRole("status")).toHaveTextContent(
        "The list behind this panel could not be read again.",
      );
      expect(screen.getAllByRole("status")).toHaveLength(2);

      serve([entry("#05-123"), entry("#05-124")]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByText("#05-124")).toBeInTheDocument();
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers Try again after a failed re-read, gives focus back on a failure and to Loaded. on success", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");
    await user.click(screen.getByRole("button", { name: door }));

    let reads = holdRecords();
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await act(async () => {
      (await reads.waiting("any")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    await screen.findByText(/What is shown may be out of date/);

    reads = holdRecords();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      (await reads.waiting("any")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();

    reads = holdRecords();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await reads.answer("any", page([entry("#05-123"), entry("#05-124")]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText("#05-124")).toBeInTheDocument();
  });

  it("keeps the filters and says the failure in the table's place when a pick fails", async () => {
    const user = userEvent.setup();
    serve([entry("#05-123")]);
    render(<AdminRecords />);
    await screen.findByText("#05-123");

    const reads = holdRecords();
    fireEvent.change(screen.getByLabelText("Filter by interest level"), {
      target: { value: "high" },
    });
    await act(async () => {
      (await reads.waiting("high")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");
    expect(screen.getByLabelText("Filter by interest level")).toHaveValue("high");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    const again = holdRecords();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await again.answer("high", page([entry("#05-130", { interestLevel: "high" })]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText("#05-130")).toBeInTheDocument();
  });
});

/* An amendment saved while a first-page read is out sends that read again; if
   its answer does not draw the record, a sentence takes its place and focus
   (#317). */
describe("a filter change caught by an amendment (#317)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const NOT_AMONG = "Amended. It is not among these records.";
  const doors = () =>
    screen
      .getAllByRole("button", { name: /^Amend the record at/ })
      .map((button) => button.getAttribute("aria-label")?.split(" · ")[1]);
  const patches = () => apiFetch.mock.calls.filter((call) => methodOf(call) === "PATCH");

  /* Everything answers at once, the amend with the visit as stored; the first-page
     reads that `hold` picks out wait for the test. */
  function serveHeld(
    entries: HistoryEntry[],
    answer: object,
    hold: (path: string) => boolean,
  ): Held[] {
    const held: Held[] = [];
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      if (hold(path)) {
        return new Promise((resolve, reject) => {
          held.push({ resolve, reject });
        });
      }
      return Promise.resolve(page(entries));
    });
    return held;
  }
  const blockPick = (path: string) => path.startsWith("/history") && path.includes("blockId=b1");

  async function pickBlock(user: ReturnType<typeof userEvent.setup>, picks: Held[]) {
    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
  }

  /* The sheet saves and closes with the read sent again still out (D-90-9). */
  async function amendWhileOut(
    user: ReturnType<typeof userEvent.setup>,
    unit: string,
    level: string,
    byKey = true,
  ) {
    const opener = screen.getByRole("button", amendRow(unit));
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener);
    await user.click(screen.getByRole("radio", { name: level }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    return opener;
  }

  async function land(held: Held | undefined, value: unknown) {
    await act(async () => {
      held?.resolve(value);
      await Promise.resolve();
    });
  }

  const three = () => [entry("#05-1"), entry("#05-2"), entry("#05-3")];

  it("replaces a record the pick's answer lacks by the pick's sentence, in its place, with focus; a second Enter does nothing", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    const opener = await amendWhileOut(user, "#05-2", "Medium");
    expect(picks).toHaveLength(2);
    expect(opener).toHaveFocus();
    expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);

    await land(picks[1], page([entry("#05-1"), entry("#05-3"), entry("#05-4")]));

    const line = await screen.findByText(NOT_AMONG);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveAttribute("role", "status");
    expect(line).toHaveAttribute("tabindex", "-1");
    const tr = line.closest("tr");
    expect(tr?.previousElementSibling).toHaveTextContent("#05-1");
    expect(tr?.nextElementSibling).toHaveTextContent("#05-3");
    expect(screen.queryByText(GONE)).toBeNull();

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("keeps a record the answer draws: its Amend has focus and no sentence is said", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-2", "Medium");
    await land(picks[1], page(three()));

    await waitFor(() => {
      expect(screen.getByRole("button", amendRow("#05-2"))).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();

    // Nothing was kept to be said later: a reload that no longer draws it says nothing.
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-1" }));
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(picks).toHaveLength(3);
    });
    await land(picks[2], page([entry("#05-1"), entry("#05-3")]));
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("gives a kept record's Amend its focus back when the reorder drops it", async () => {
    openAt("/admin/records?sort=interest");
    const user = userEvent.setup();
    const start = [
      entry("#05-1", { interestLevel: "high" }),
      entry("#05-2", { interestLevel: "medium" }),
      entry("#05-3", { interestLevel: "medium" }),
    ];
    const picks = serveHeld(start, { interestLevel: "low" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-1", "Low");
    await land(
      picks[1],
      page([
        entry("#05-1", { interestLevel: "low" }),
        entry("#05-2", { interestLevel: "medium" }),
        entry("#05-3", { interestLevel: "medium" }),
      ]),
    );

    expect(doors()).toEqual(["#05-2", "#05-3", "#05-1"]);
    await waitFor(() => {
      expect(screen.getByRole("button", amendRow("#05-1"))).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says the amendment's own words when a reload sent again no longer draws the record", async () => {
    openAt("/admin/records?interestLevel=high");
    const user = userEvent.setup();
    const high = [
      entry("#05-1", { interestLevel: "high" }),
      entry("#05-2", { interestLevel: "high" }),
      entry("#05-3", { interestLevel: "high" }),
    ];
    let holding = false;
    const reloads = serveHeld(high, { interestLevel: "medium" }, (path) => {
      return holding && path.startsWith("/history");
    });
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    fireEvent.click(screen.getByRole("button", { name: "History for Blk 123 · #05-1" }));
    holding = true;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(reloads).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));

    await amendWhileOut(user, "#05-2", "Medium");
    expect(reloads).toHaveLength(2);
    await land(reloads[1], page([high[0], high[2]].filter((e) => e !== undefined)));

    const line = await screen.findByText(GONE);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(line.closest("tr")?.previousElementSibling).toHaveTextContent("#05-1");
  });

  it("gives the alert's message focus when a pick sent again fails; a second Enter does nothing", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    const opener = await amendWhileOut(user, "#05-2", "Medium");
    expect(opener).toHaveFocus();
    await act(async () => {
      picks[1]?.reject(new Error("offline"));
      await Promise.resolve();
    });

    const message = await screen.findByText("Could not load the records.");
    await waitFor(() => {
      expect(message).toHaveFocus();
    });
    expect(message).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("alert")).toContainElement(message);

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("leaves another record's sheet its Amend to return to when the first record's read lands under it", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-1", "Medium");
    await pressByKey(user, screen.getByRole("button", amendRow("#05-3")));
    await screen.findByRole("dialog");

    // The read the amendment superseded neither draws nor consumes the one sent again.
    await land(picks[0], page([entry("#05-9")]));
    expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
    await land(picks[1], page([entry("#05-2"), entry("#05-3")]));
    expect(screen.queryByText(NOT_AMONG)).toBeNull();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.getByRole("button", amendRow("#05-3"))).toHaveFocus();
    });

    await pressByKey(user, screen.getByRole("button", amendRow("#05-3")));
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", amendRow("#05-3"))).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when the search is typed while the read is out", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-2", "Medium");
    await user.type(screen.getByRole("searchbox"), "Lim");
    await land(picks[1], page([entry("#05-1", { name: "Tan" }), entry("#05-9", { name: "Lim" })]));

    expect(await screen.findByText("#05-9")).toBeInTheDocument();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("says nothing when another filter is chosen while the read is out", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-2", "Medium");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
    await waitFor(() => {
      expect(picks).toHaveLength(3);
    });
    await land(picks[2], page([entry("#05-1"), entry("#05-3")]));

    expect(await screen.findByText("#05-3")).toBeInTheDocument();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when Record for a member is opened while the read is out", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);

    await amendWhileOut(user, "#05-2", "Medium");
    await user.click(screen.getByRole("button", { name: "Record for a member" }));
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await land(picks[1], page([entry("#05-1"), entry("#05-3")]));

    expect(await screen.findByText("#05-3")).toBeInTheDocument();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when Clear filters empties the search while a reload is out", async () => {
    const user = userEvent.setup();
    let holding = false;
    const reloads = serveHeld(three(), { interestLevel: "medium" }, (path) => {
      return holding && path.startsWith("/history");
    });
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await user.type(screen.getByRole("searchbox"), "05");
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-1" }));
    holding = true;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(reloads).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));

    await amendWhileOut(user, "#05-2", "Medium");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await land(reloads[1], page([entry("#05-1"), entry("#05-3")]));

    expect(screen.getByText("#05-3")).toBeInTheDocument();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("draws the sentence, focuses it and brings it into view after a tap, which focused nothing", async () => {
    const user = userEvent.setup();
    const picks = serveHeld(three(), { interestLevel: "medium" }, blockPick);
    render(<AdminRecords />);
    await screen.findByText("#05-2");
    await pickBlock(user, picks);
    // An iPhone tap focuses nothing: the pick's select does not keep it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await amendWhileOut(user, "#05-2", "Medium", false);
    expect(document.body).toHaveFocus();

    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    await land(picks[1], page([entry("#05-1"), entry("#05-3")]));

    const line = await screen.findByText(NOT_AMONG);
    // D-350-1: the amend sheet took focus from the page and owes it back to the sentence, tap or key.
    expect(line).toHaveFocus();
    expect(scrolled).toContain(line);
    vi.restoreAllMocks();
  });
});

type Served = (path: string, init?: { method?: string }) => Promise<unknown>;

/* Last, with the other fake clocks: a sheet open as one ends leaks into the
   tests that wait on real ones. */
describe("an amendment among polls (#304)", () => {
  function serveAmend(entries: HistoryEntry[], total = entries.length, answer = {}) {
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      return Promise.resolve(page(entries, total));
    });
  }

  it("does not let a poll sent before the amend draw the old record back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      serveAmend([entry("#05-1", { interestLevel: "low" })], 1, { interestLevel: "high" });
      render(<AdminRecords />);
      await screen.findByText("#05-1");
      await user.click(screen.getByRole("button", amendRow("#05-1")));
      await user.click(screen.getByRole("radio", { name: "High" }));

      // The poll goes out while the sheet is open, and is held.
      const served: Served | undefined = apiFetch.getMockImplementation();
      let late: (value: unknown) => void = () => undefined;
      apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
        path.startsWith("/history")
          ? new Promise((resolve) => {
              late = resolve;
            })
          : (served?.(path, init) ?? Promise.resolve({})),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      apiFetch.mockImplementation(served ?? (() => Promise.resolve({})));

      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(screen.getByRole("row", { name: /#05-1/ })).toHaveTextContent("High");

      await act(async () => {
        late(page([entry("#05-1", { interestLevel: "low" })]));
        await Promise.resolve();
      });
      expect(screen.getByRole("row", { name: /#05-1/ })).toHaveTextContent("High");
      expect(screen.getByRole("row", { name: /#05-1/ })).not.toHaveTextContent("Low");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the no-session state when a poll finds the session ended under the open sheet", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      serveAmend([entry("#05-1")]);
      render(<AdminRecords />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      fireEvent.click(screen.getByRole("button", amendRow("#05-1")));
      fireEvent.click(screen.getByRole("radio", { name: "High" }));
      const served: Served | undefined = apiFetch.getMockImplementation();
      apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
        path.startsWith("/sessions/active")
          ? Promise.reject(new ApiRequestError(404))
          : (served?.(path, init) ?? Promise.resolve({})),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByText("No session is running.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

/* A poll that reorders the rows holds what the member is looking at (#331). The
   rows are 100 tall from `listTop`, read from the DOM, so what a commit moves
   shows in the next measure, and `scrollBy` takes the page with it. */
describe("a poll that reorders the records (#331)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const units = (ids: string[]) => ids.map((unit) => entry(`#05-${unit}`));
  const doors = () =>
    screen
      .getAllByRole("button", { name: /^Amend the record at/ })
      .map((button) => /#\d\d-\d+/.exec(button.getAttribute("aria-label") ?? "")?.[0]);

  function model(listTop: number) {
    const state = { scrolled: 0 };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const child = this.closest("tbody > *");
      const tbody = this.closest("tbody");
      if (tbody === null) return { top: 0, bottom: 0, height: 0 } as DOMRect;
      const index = child === null ? 0 : Array.from(tbody.children).indexOf(child);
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

  async function poll() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
  }

  function serveOrder(ids: string[], answer: object = {}) {
    const entries = units(ids);
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
      if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
      if (path.startsWith("/users")) return Promise.resolve(userPage);
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      return Promise.resolve(page(entries));
    });
  }

  async function shown() {
    render(<AdminRecords />);
    await screen.findAllByRole("button", { name: /^Amend the record at/ });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty("overflow-anchor");
  });

  it("keeps the sentence's focus and place when a record from below it comes to the top", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      openAt("/admin/records?interestLevel=low");
      serveOrder(["1", "2", "3", "4"], { interestLevel: "high" });
      await shown();
      await pressByKey(user, screen.getByRole("button", amendRow("#05-2")));
      await user.click(screen.getByRole("radio", { name: "High" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });

      const { state, scroll } = model(-150);
      const top = line.getBoundingClientRect().top;
      serveOrder(["4", "1", "3"]);
      await poll();

      expect(doors()).toEqual(["#05-4", "#05-1", "#05-3"]);
      expect(line.closest("tr")?.previousElementSibling).toHaveTextContent("#05-1");
      expect(line.closest("tr")?.nextElementSibling).toHaveTextContent("#05-3");
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
      expect(state.scrolled).toBe(100);
      expect(line.getBoundingClientRect().top).toBe(top);
      expect(line).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds the topmost record in view when no sentence is drawn", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      serveOrder(["1", "2", "3", "4"]);
      await shown();
      const { scroll } = model(-150);
      serveOrder(["4", "1", "2", "3"]);
      await poll();

      expect(doors()).toEqual(["#05-4", "#05-1", "#05-2", "#05-3"]);
      // The second record is the first in view; it moved down a row.
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a poll that only adds a record to the browser", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      serveOrder(["1", "2", "3"]);
      await shown();
      const { scroll } = model(-150);
      serveOrder(["4", "1", "2", "3"]);
      await poll();
      expect(doors()).toEqual(["#05-4", "#05-1", "#05-2", "#05-3"]);
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  const headButton = (name: RegExp) =>
    within(screen.getByRole("columnheader", { name })).getByRole("button");

  it("brings the new first record to the clearance when the admin sorts, even after a poll's answer, with no read", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      serveOrder(["3", "1", "2"]);
      await shown();
      await poll();
      const { state, scroll } = model(-150);
      const head = headButton(/Door/);
      const asked = () =>
        apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/history?")).length;
      const before = asked();
      await pressByKey(user, head);
      // A sort reads nothing (#352). Past a frame, so a late commit would show: the fake
      // clock holds jsdom's frame timer, so a real nextFrame() never comes.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(asked()).toBe(before);
      expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
      // jsdom has no scroll-margin, so the clearance is 0: the first row's top goes from -150 to it.
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
      expect(state.scrolled).toBe(-150);
      expect(head).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls nothing for a sort when the list begins in view", async () => {
    serveOrder(["3", "1", "2"]);
    const user = userEvent.setup();
    await shown();
    const { scroll } = model(100);
    await user.click(headButton(/Door/));
    expect(doors()).toEqual(["#05-1", "#05-2", "#05-3"]);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("takes the sentence away in the sort's own commit, not a tick later", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      openAt("/admin/records?interestLevel=low");
      serveOrder(["1", "2", "3", "4"], { interestLevel: "high" });
      await shown();
      await pressByKey(user, screen.getByRole("button", amendRow("#05-2")));
      await user.click(screen.getByRole("radio", { name: "High" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await screen.findByText(GONE);

      fireEvent.click(headButton(/Door/));
      expect(screen.queryByText(GONE)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a pick's answer alone, though a poll answered before it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      serveOrder(["1", "2", "3", "4"]);
      await shown();
      await poll();
      const { scroll } = model(-150);
      serveOrder(["4", "1", "2", "3"]);
      await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
      await waitFor(() => {
        expect(doors()).toEqual(["#05-4", "#05-1", "#05-2", "#05-3"]);
      });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("scrolls nothing for a search that drops rows", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      serveOrder(["1", "2", "3", "4"]);
      await shown();
      await poll();
      const { scroll } = model(-150);
      await user.type(screen.getByLabelText("Search by unit, name or contact"), "05-3");
      expect(doors()).toEqual(["#05-3"]);
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds nothing for the admin's own amendment, though a poll answered before it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      openAt("/admin/records?sort=interest");
      const levels = (): HistoryEntry[] => [
        entry("#05-1", { interestLevel: "high" }),
        entry("#05-2", { interestLevel: "medium" }),
        entry("#05-3", { interestLevel: "medium" }),
        entry("#05-4", { interestLevel: "medium" }),
      ];
      const serve = () =>
        apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
          if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
          if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
          if (path.startsWith("/users")) return Promise.resolve(userPage);
          if (init?.method === "PATCH") {
            const found = levels().find((candidate) => candidate.visit.id === path.split("/")[2]);
            return Promise.resolve({ ...found?.visit, interestLevel: "low" });
          }
          return Promise.resolve(page(levels()));
        });
      serve();
      await shown();
      // A poll answers with the same order: a new answer, nothing reordered.
      await poll();
      const { scroll } = model(-150);

      await pressByKey(user, screen.getByRole("button", amendRow("#05-1")));
      await user.click(screen.getByRole("radio", { name: "Low" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });

      // The amended record went from the top of the sort to the bottom, under the same filters.
      expect(doors()).toEqual(["#05-2", "#05-3", "#05-4", "#05-1"]);
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing and moves nothing when a poll fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      serveOrder(["1", "2", "3", "4"]);
      await shown();
      const { scroll } = model(-150);
      apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
      await poll();
      expect(doors()).toEqual(["#05-1", "#05-2", "#05-3", "#05-4"]);
      expect(scroll).not.toHaveBeenCalled();
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Newest first on cards (#342)", () => {
  const SAID = "Sorted by newest first.";
  const search = () => screen.getByLabelText("Search by unit, name or contact");

  async function opened() {
    searchParams.value = new URLSearchParams("sort=member");
    openAt("/admin/records?sort=member");
    serve([entry("#05-1"), entry("#05-2")]);
    render(<AdminRecords />);
    await screen.findByText("#05-1");
  }

  it("says what the list is sorted by, in place of the button, and gives it the focus", async () => {
    const user = userEvent.setup();
    await opened();
    await pressByKey(user, screen.getByRole("button", { name: "Newest first" }));
    expect(address()).toBe("/admin/records");
    const words = await screen.findByText(SAID);
    expect(words).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Newest first" })).toBeNull();
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    await opened();
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Newest first" }));
    const words = await screen.findByText(SAID);
    expect(words).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("takes the words away with the admin's next filter, search or sort", async () => {
    const user = userEvent.setup();
    await opened();
    await user.click(screen.getByRole("button", { name: "Newest first" }));
    await screen.findByText(SAID);
    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    expect(screen.queryByText(SAID)).toBeNull();

    const door = () =>
      within(screen.getByRole("columnheader", { name: /Door/ })).getByRole("button");
    await user.click(door());
    await user.click(screen.getByRole("button", { name: "Newest first" }));
    await screen.findByText(SAID);
    await user.click(door());
    expect(screen.queryByText(SAID)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Newest first" }));
    await screen.findByText(SAID);
    await user.type(search(), "1");
    expect(screen.queryByText(SAID)).toBeNull();
  });

  it("keeps the words through a poll", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await opened();
      await user.click(screen.getByRole("button", { name: "Newest first" }));
      await screen.findByText(SAID);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByText(SAID)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a sort reads nothing (#352)", () => {
  // Newest first, as the server sends them, a minute apart so Recorded has an order to show.
  const three = () =>
    [
      entry("#05-123", { interestLevel: "low", member: "Cara" }),
      entry("#05-9", { interestLevel: "high", member: "Alice" }),
      entry("#04-1", { interestLevel: "medium", member: "Ben" }),
    ].map((row, index) => ({
      ...row,
      visit: { ...row.visit, createdAt: new Date(Date.parse(AT) - index * 60_000).toISOString() },
    }));
  const doors = () =>
    screen
      .getAllByRole("button", { name: /^Amend the record at/ })
      .map((button) => /#\d\d-\d+/.exec(button.getAttribute("aria-label") ?? "")?.[0]);
  const headButton = (name: RegExp) =>
    within(screen.getByRole("columnheader", { name })).getByRole("button");
  const reads = () => apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/history?"));
  const later = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

  it.each([
    { head: /Door/, presses: 1, order: ["#04-1", "#05-9", "#05-123"] },
    { head: /Door/, presses: 2, order: ["#05-123", "#05-9", "#04-1"] },
    { head: /Interest/, presses: 1, order: ["#05-9", "#04-1", "#05-123"] },
    { head: /Member/, presses: 1, order: ["#05-9", "#04-1", "#05-123"] },
    { head: /Recorded/, presses: 1, order: ["#04-1", "#05-9", "#05-123"] },
  ])("sorts by $head, $presses press(es), with no request of any kind", async (c) => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();
    apiFetch.mockClear();

    for (let i = 0; i < c.presses; i += 1) await user.click(headButton(c.head));
    await later();

    expect(apiFetch).not.toHaveBeenCalled();
    expect(doors()).toEqual(c.order);
    expect(address()).toContain("sort=");
  });

  it("goes back to newest first with no request", async () => {
    const user = userEvent.setup();
    openAt("/admin/records?sort=member");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();
    apiFetch.mockClear();

    await user.click(screen.getByRole("button", { name: "Newest first" }));
    await later();

    expect(apiFetch).not.toHaveBeenCalled();
    expect(doors()).toEqual(["#05-123", "#05-9", "#04-1"]);
    expect(address()).toBe("/admin/records");
  });

  it("sorts offline, keeping the table and the head's focus", async () => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();
    apiFetch.mockReset();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));

    const head = headButton(/Door/);
    await pressByKey(user, head);
    await later();

    expect(doors()).toEqual(["#04-1", "#05-9", "#05-123"]);
    expect(address()).toBe("/admin/records?sort=door");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(head).toHaveFocus();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("goes back to newest first offline, the words taking focus and no alert", async () => {
    const user = userEvent.setup();
    openAt("/admin/records?sort=member");
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));

    await pressByKey(user, screen.getByRole("button", { name: "Newest first" }));
    await later();

    expect(await screen.findByText("Sorted by newest first.")).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(doors()).toEqual(["#05-123", "#05-9", "#04-1"]);
  });

  it("keeps a failed reload's line and Loaded. through a sort", async () => {
    const user = userEvent.setup();
    const door = "History for Blk 123 · #05-123";
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await user.click(screen.getByRole("button", { name: door }));

    let held = holdRecords();
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await act(async () => {
      (await held.waiting("any")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    const line = /What is shown may be out of date/;
    await screen.findByText(line);

    apiFetch.mockClear();
    await user.click(headButton(/Door/));
    await later();
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(doors()).toEqual(["#04-1", "#05-9", "#05-123"]);
    expect(apiFetch).not.toHaveBeenCalled();

    held = holdRecords();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await held.answer("any", page(three()));
    await screen.findByText("Loaded.");

    apiFetch.mockClear();
    await user.click(headButton(/Interest/));
    await later();
    expect(screen.getByText("Loaded.")).toBeInTheDocument();
    expect(doors()).toEqual(["#05-9", "#04-1", "#05-123"]);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("draws a pick that is out at the sort, in the new order, without asking again", async () => {
    const user = userEvent.setup();
    serve(three());
    render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();

    const held = holdRecords();
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await held.waiting("high");
    const before = reads().length;

    await user.click(headButton(/Door/));
    await later();
    expect(reads()).toHaveLength(before);

    // Only the pick's rows: the answer must be drawn, not the rows the sort re-ordered.
    await held.answer("high", page([entry("#05-9"), entry("#04-1")]));
    expect(doors()).toEqual(["#04-1", "#05-9"]);
    expect(reads()).toHaveLength(before);
  });

  it("re-sorts with no read when the address changes only its order, and reads for a filter", async () => {
    serve(three());
    const { rerender } = render(<AdminRecords />);
    await screen.findByText("#05-9");
    await later();
    apiFetch.mockClear();

    searchParams.value = new URLSearchParams("sort=door");
    rerender(<AdminRecords />);
    await later();
    expect(doors()).toEqual(["#04-1", "#05-9", "#05-123"]);
    expect(apiFetch).not.toHaveBeenCalled();

    searchParams.value = new URLSearchParams("sort=door&interestLevel=high");
    rerender(<AdminRecords />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history?sessionId=s1&limit=100&interestLevel=high");
    });
    expect(reads()).toHaveLength(1);
  });

  describe("with a re-send pending (#317)", () => {
    const NOT_AMONG = "Amended. It is not among these records.";
    const GONE = "Amended. It no longer matches these filters.";

    it("says nothing for the amendment after a sort", async () => {
      const user = userEvent.setup();
      const entries = [entry("#05-1"), entry("#05-2"), entry("#05-3")];
      const held: Held[] = [];
      apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
        if (path.startsWith("/sessions/active")) return Promise.resolve(activeSession);
        if (path === "/sessions/s1/teams") return Promise.resolve(teamList);
        if (path.startsWith("/users")) return Promise.resolve(userPage);
        if (init?.method === "PATCH") {
          const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
          return Promise.resolve({ ...found?.visit, interestLevel: "medium" });
        }
        if (path.includes("blockId=b1")) {
          return new Promise((resolve, reject) => {
            held.push({ resolve, reject });
          });
        }
        return Promise.resolve(page(entries));
      });
      render(<AdminRecords />);
      await screen.findByText("#05-2");
      await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
      await waitFor(() => {
        expect(held).toHaveLength(1);
      });

      await pressByKey(user, screen.getByRole("button", amendRow("#05-2")));
      await user.click(screen.getByRole("radio", { name: "Medium" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(held).toHaveLength(2);

      const head = headButton(/Door/);
      await pressByKey(user, head);
      expect(held).toHaveLength(2);
      await act(async () => {
        held[1]?.resolve(page([entry("#05-1"), entry("#05-3"), entry("#05-4")]));
        await Promise.resolve();
      });
      await later();

      expect(screen.queryByText(NOT_AMONG)).toBeNull();
      expect(screen.queryByText(GONE)).toBeNull();
      expect(head).toHaveFocus();
    });
  });

  describe("a poll after a sort (#331)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      document.documentElement.style.removeProperty("overflow-anchor");
    });

    it("is still held, and the sort itself read nothing", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        const levels = (first: InterestLevel) => [
          entry("#05-1", { interestLevel: first }),
          entry("#05-2", { interestLevel: "high" }),
          entry("#05-3", { interestLevel: "medium" }),
          entry("#05-4", { interestLevel: "medium" }),
        ];
        serve(levels("low"));
        render(<AdminRecords />);
        await screen.findByText("#05-4");

        const state = { scrolled: 0 };
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
          this: Element,
        ) {
          const child = this.closest("tbody > *");
          const tbody = this.closest("tbody");
          if (tbody === null) return { top: 0, bottom: 0, height: 0 } as DOMRect;
          const index = child === null ? 0 : Array.from(tbody.children).indexOf(child);
          const top = -150 + index * 100 - state.scrolled;
          return { top, bottom: top + 100, height: 100 } as DOMRect;
        });
        const scroll = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
          if (typeof options === "object" && options !== null && "top" in options) {
            if (typeof options.top === "number") state.scrolled += options.top;
          }
        });

        apiFetch.mockClear();
        await user.click(headButton(/Interest/));
        expect(apiFetch).not.toHaveBeenCalled();
        expect(doors()).toEqual(["#05-2", "#05-3", "#05-4", "#05-1"]);
        scroll.mockClear();
        state.scrolled = 0;

        serve(levels("high"));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(30_000);
        });

        expect(doors()).toEqual(["#05-1", "#05-2", "#05-3", "#05-4"]);
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe("Filters cleared (#365)", () => {
  const CLEARED = "Filters cleared.";
  const clearedWords = () => screen.getByText(CLEARED).closest("[data-hold]");

  async function opened(query = "sort=member&blockId=b1") {
    searchParams.value = new URLSearchParams(query);
    openAt(`/admin/records?${query}`);
    serve([entry("#05-1"), entry("#05-2")]);
    render(<AdminRecords />);
    await screen.findByText("#05-1");
  }

  it("by key, takes the button's focus and keeps the sort", async () => {
    const user = userEvent.setup();
    await opened();
    await pressByKey(user, screen.getByRole("button", { name: "Clear filters" }));

    expect(address()).toBe("/admin/records?sort=member");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(clearedWords()).toHaveFocus();
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(clearedWords()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("keeps the words through a sort", async () => {
    const user = userEvent.setup();
    await opened();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);

    await user.click(screen.getByRole("button", { name: "Newest first" }));

    expect(address()).toBe("/admin/records");
    expect(screen.getByText(CLEARED)).toBeInTheDocument();
  });

  it("keeps the words when only a leading space is typed", async () => {
    const user = userEvent.setup();
    await opened();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);

    await user.type(screen.getByLabelText("Search by unit, name or contact"), " ");

    expect(screen.getByText(CLEARED)).toBeInTheDocument();
  });

  it("gives way to the button when a block is picked, and goes when the search is typed in", async () => {
    const user = userEvent.setup();
    await opened();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    expect(screen.queryByText(CLEARED)).toBeNull();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "1");
    expect(screen.queryByText(CLEARED)).toBeNull();
  });
});

describe("The empty line while a read is out (#371)", () => {
  const WHOLE = "Nothing has been recorded in this session yet.";
  const MATCHES = "Nothing here matches those filters.";

  async function filteredEmpty() {
    openAt("/admin/records?interestLevel=high");
    const reads = holdRecords();
    render(<AdminRecords />);
    await reads.answer("high", page([]));
    expect(await screen.findByText(MATCHES)).toBeInTheDocument();
    return reads;
  }

  it("keeps the matches line after Clear filters until the new rows land", async () => {
    const user = userEvent.setup();
    const reads = await filteredEmpty();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await reads.waiting("any");
    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();

    await reads.answer("any", page([entry("#05-123")]));
    expect(await screen.findByText("#05-123")).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("keeps the matches line on picking Any interest, then says the whole session is empty once an unfiltered read lands empty", async () => {
    const user = userEvent.setup();
    const reads = await filteredEmpty();

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "");
    await reads.waiting("any");
    expect(screen.queryByText(WHOLE)).toBeNull();
    expect(screen.getByText(MATCHES)).toBeInTheDocument();

    await reads.answer("any", page([]));
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("says nothing matches at once when an unfiltered read came back empty", async () => {
    const user = userEvent.setup();
    const reads = holdRecords();
    render(<AdminRecords />);
    await reads.answer("any", page([]));
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");

    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();
  });
});
