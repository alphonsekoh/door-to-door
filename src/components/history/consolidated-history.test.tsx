import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConsolidatedHistory } from "@/components/history/consolidated-history";
import type { HistoryEntry, InterestLevel } from "@/generated/types.gen";
import type * as ApiClientModule from "@/lib/api-client";
import { at as nth, methodOf } from "../../../test/at";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { nextFrame } from "../../../test/next-frame";

/* A door's label, drawn in pieces so its unit number never breaks: the
   innermost element in the card's link holding the whole of it. The door's
   button says it again, and is for lg (it is CSS that shows one). */
const door = (label: string) => (_: string, element: Element | null) =>
  element?.closest("a") != null &&
  element.textContent === label &&
  ![...element.children].some((child) => child.textContent === label);

/* The panel is tested on its own (household-history-sheet.test.tsx); here it is
   what a door opens, and what it tells the list. */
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

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

/* The router's copy of the address. A test moves it only where the router
   would: on a link, Back or Forward. Next reports the screen's own writes
   back a render later, and router.replace did not until the server answered,
   so here it never does, and the screen must not need it. */
const { searchParams } = vi.hoisted(() => ({ searchParams: { value: new URLSearchParams() } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams.value,
}));

function at(query: string) {
  searchParams.value = new URLSearchParams(query);
  window.history.replaceState(
    null,
    "",
    query === "" ? "/admin/history" : `/admin/history?${query}`,
  );
}

const address = () => `${window.location.pathname}${window.location.search}`;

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
  householdId: string,
  options: {
    unitNumber?: string;
    createdAt?: string;
    interestLevel?: InterestLevel;
    sessionTitle?: string;
    description?: string;
    team?: HistoryEntry["visit"]["team"];
  } = {},
): HistoryEntry {
  const {
    unitNumber = "#05-123",
    createdAt = AT,
    interestLevel = "low",
    sessionTitle = "March outing",
    description = "",
    team = null,
  } = options;
  return {
    visit: {
      id: `v-${householdId}-${createdAt}`,
      householdId,
      sessionId: "s1",
      member: { id: "u1", name: "Alice", image: null },
      team,
      interestLevel,
      description,
      clientCreatedAt: createdAt,
      createdAt,
      updatedAt: createdAt,
    },
    household: {
      id: householdId,
      blockId: "b1",
      unitNumber,
      name: null,
      contact: null,
      religion: null,
      createdAt,
      updatedAt: createdAt,
    },
    block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt },
    session: {
      id: "s1",
      title: sessionTitle,
      kind: "regular",
      status: "ended",
      startedAt: null,
      endedAt: null,
      createdBy: { id: "admin", name: "Admin", image: null },
      createdAt,
    },
  };
}

/* The outing picker holds the same titles as the rows, so assertions about a
   door are scoped to that door's card. */
async function card(unit: string): Promise<HTMLElement> {
  const heading = await screen.findByText(door(unit));
  const row = heading.closest("li");
  if (!row) throw new Error(`no card for ${unit}`);
  return row;
}

const pickers = {
  blocks: {
    data: [{ id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT }],
    pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
  },
  sessions: {
    data: [
      {
        id: "s1",
        title: "March outing",
        status: "ended",
        startedAt: null,
        endedAt: null,
        createdBy: { id: "admin", name: "Admin", image: null },
        createdAt: AT,
      },
    ],
    pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
  },
  users: {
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
  },
};

const TEAM_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const teamsOf = (sessionId: string, name: string) => ({
  data: [{ id: TEAM_ID, sessionId, name, members: [], createdAt: AT }],
});

function serve(entries: HistoryEntry[], total = entries.length) {
  apiFetch.mockImplementation((path: string) => {
    if (path === "/sessions/s1/teams") return Promise.resolve(teamsOf("s1", "Alice & Ben"));
    if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
    if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
    if (path.startsWith("/users")) return Promise.resolve(pickers.users);
    return Promise.resolve({
      data: entries,
      pagination: { limit: 100, offset: 0, total, hasMore: entries.length < total },
    });
  });
}

const list = (entries: HistoryEntry[], total = entries.length) => ({
  data: entries,
  pagination: { limit: 100, offset: 0, total, hasMore: entries.length < total },
});

type Held = { resolve: (value: unknown) => void; reject: (reason: unknown) => void };

/* The pickers answer at once; each records request waits, keyed by `key`,
   for the test to settle it, in whatever order it likes. */
function holdHistory(key: (path: string) => string | null) {
  const held = new Map<string | null, Held>();
  apiFetch.mockImplementation((path: string) => {
    if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
    if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
    if (path.startsWith("/users")) return Promise.resolve(pickers.users);
    return new Promise((resolve, reject) => {
      held.set(key(path), { resolve, reject });
    });
  });
  async function waiting(name: string | null): Promise<Held> {
    let found: Held | undefined;
    await waitFor(() => {
      found = held.get(name);
      expect(found, `a request for ${String(name)}`).toBeDefined();
    });
    if (found === undefined) throw new Error(`no request for ${String(name)}`);
    return found;
  }
  return {
    waiting,
    async answer(name: string | null, value: unknown) {
      const request = await waiting(name);
      await act(async () => {
        request.resolve(value);
        await Promise.resolve();
      });
    },
  };
}

let csv = "";

beforeEach(() => {
  vi.clearAllMocks();
  at("");
  csv = "";
  /* jsdom has no object URLs and cannot follow a download, so the blob is
     captured here instead - which is also the only way to assert its contents. */
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:stub");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  vi.spyOn(globalThis, "Blob").mockImplementation(function MockBlob(parts: BlobPart[]) {
    csv = parts.map(String).join("");
    return { size: csv.length, type: "text/csv" } as unknown as Blob;
  } as unknown as typeof Blob);
});

describe("ConsolidatedHistory", () => {
  it("puts every visit to one door on one row", async () => {
    // The consolidated timeline: March and August are one unit, not two rows.
    serve([
      entry("h1", { createdAt: "2026-03-01T10:00:00.000Z", interestLevel: "low" }),
      entry("h1", {
        createdAt: "2026-08-01T10:00:00.000Z",
        interestLevel: "high",
        sessionTitle: "August outing",
      }),
    ]);
    render(<ConsolidatedHistory />);

    const row = await card("Blk 123, #05-123");
    expect(within(row).getByText("2 visits")).toBeInTheDocument();
    expect(within(row).getByText(/March outing/)).toBeInTheDocument();
    expect(within(row).getByText(/August outing/)).toBeInTheDocument();
  });

  it("asks for the first page with no filters by default", async () => {
    serve([]);
    render(<ConsolidatedHistory />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/history?limit=100&offset=0");
    });
  });

  it("reads its filters from the URL", async () => {
    at("religion=buddhist&from=2026-03-01");
    serve([]);
    render(<ConsolidatedHistory />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        `/history?limit=100&offset=0&religion=buddhist&from=${encodeURIComponent(new Date(2026, 2, 1).toISOString())}`,
      );
    });
  });

  it("writes each filter back to the URL", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    expect(address()).toBe("/admin/history?religion=hindu");

    await user.selectOptions(screen.getByLabelText("Filter by session"), "s1");
    expect(address()).toBe("/admin/history?sessionId=s1&religion=hindu");
  });

  it("wires every control to its own parameter", async () => {
    // Each select writes a different key; crossing two of them silently
    // filters by the wrong thing and still looks like it worked.
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    await user.selectOptions(screen.getByLabelText("Filter by block"), "b1");
    expect(address()).toBe("/admin/history?blockId=b1");

    await user.selectOptions(screen.getByLabelText("Filter by member"), "u1");
    expect(address()).toBe("/admin/history?blockId=b1&memberId=u1");

    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    expect(address()).toBe("/admin/history?blockId=b1&memberId=u1&interestLevel=high");

    await user.type(screen.getByLabelText("Recorded from"), "2026-03-01");
    expect(address()).toBe(
      "/admin/history?blockId=b1&memberId=u1&interestLevel=high&from=2026-03-01",
    );

    await user.type(screen.getByLabelText("Recorded to"), "2026-03-31");
    expect(address()).toBe(
      "/admin/history?blockId=b1&memberId=u1&interestLevel=high&from=2026-03-01&to=2026-03-31",
    );
  });

  it("shows From and To as visible labels tied to their date fields, still announced in full", async () => {
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    for (const [visible, full, id] of [
      ["From", "Recorded from", "history-from"],
      ["To", "Recorded to", "history-to"],
    ] as const) {
      const field = screen.getByLabelText(full);
      expect(field).toHaveAttribute("id", id);
      const label = document.querySelector(`label[for="${id}"]`);
      expect(label).toHaveTextContent(visible);
      expect(label).toBeVisible();
      expect(label).not.toHaveClass("sr-only");
    }
  });

  /* router.replace waited on a server round trip: until it answered the field
     read its old value, and a second pick, built on stale filters, dropped
     the first (#245). */
  it("shows each pick at once and keeps it through the next, before the router reports either", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    const from = screen.getByLabelText("Recorded from");
    const to = screen.getByLabelText("Recorded to");

    await user.type(from, "2026-03-01");
    expect(from).toHaveValue("2026-03-01");

    await user.type(to, "2026-03-31");
    expect(from).toHaveValue("2026-03-01");
    expect(to).toHaveValue("2026-03-31");
    expect(address()).toBe("/admin/history?from=2026-03-01&to=2026-03-31");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        `/history?limit=100&offset=0&from=${encodeURIComponent(new Date(2026, 2, 1).toISOString())}&to=${encodeURIComponent(new Date(2026, 3, 1, 0, 0, 0, -1).toISOString())}`,
      );
    });
  });

  it.each([
    [
      "answers",
      (late: Held) => {
        late.resolve(list([entry("h3", { unitNumber: "#05-125" })]));
      },
    ],
    [
      "fails",
      (late: Held) => {
        late.reject(new TypeError("Load failed"));
      },
    ],
  ])("keeps the newest pick's records when an older pick %s last", async (_, settle) => {
    const user = userEvent.setup();
    const held = holdHistory((path) => new URLSearchParams(path.split("?")[1]).get("religion"));
    render(<ConsolidatedHistory />);
    await held.answer(null, list([entry("h1")]));
    await card("Blk 123, #05-123");

    const religion = screen.getByLabelText("Filter by religion");
    await user.selectOptions(religion, "hindu");
    const late = await held.waiting("hindu");
    await user.selectOptions(religion, "buddhist");
    await held.answer("buddhist", list([entry("h2", { unitNumber: "#05-124" })]));
    await card("Blk 123, #05-124");

    await act(async () => {
      settle(late);
      await Promise.resolve();
    });

    expect(screen.getByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-125"))).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never adds a page of the old filters to the list of a newer pick", async () => {
    const user = userEvent.setup();
    const held = holdHistory((path) => {
      const query = new URLSearchParams(path.split("?")[1]);
      return `${query.get("religion") ?? "any"}@${query.get("offset") ?? ""}`;
    });
    render(<ConsolidatedHistory />);
    await held.answer("any@0", list([entry("h1")], 2));
    await card("Blk 123, #05-123");

    await user.click(screen.getByRole("button", { name: /Show more/ }));
    const late = await held.waiting("any@1");
    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    await held.answer("hindu@0", list([entry("h2", { unitNumber: "#05-124" })]));
    await card("Blk 123, #05-124");
    await act(async () => {
      late.resolve(list([entry("h3", { unitNumber: "#05-125" })], 2));
      await Promise.resolve();
    });

    expect(screen.queryByText(door("Blk 123, #05-125"))).not.toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();
  });

  /* Enabled again by the overtaken read, Show more sat under the old list and
     asked the new filters for the page after it: after 200 old rows, records
     101 to 200 of the new ones never appeared (#257). */
  it.each([
    ["a Show more page", "any@1"],
    ["an older pick's first page", "buddhist@0"],
  ])("keeps Show more waiting when %s lands while a newer pick loads", async (_, overtaken) => {
    const user = userEvent.setup();
    const held = holdHistory((path) => {
      const query = new URLSearchParams(path.split("?")[1]);
      return `${query.get("religion") ?? "any"}@${query.get("offset") ?? ""}`;
    });
    const asked = () =>
      apiFetch.mock.calls
        .map(([path]) => new URLSearchParams(String(path).split("?")[1]))
        .filter((query) => query.get("religion") === "hindu")
        .map((query) => query.get("offset"));
    render(<ConsolidatedHistory />);
    await held.answer("any@0", list([entry("h1")], 3));
    await card("Blk 123, #05-123");

    const religion = screen.getByLabelText("Filter by religion");
    if (overtaken === "any@1") {
      await user.click(screen.getByRole("button", { name: "Show more (1 of 3)" }));
    } else {
      await user.selectOptions(religion, "buddhist");
    }
    const late = await held.waiting(overtaken);
    await user.selectOptions(religion, "hindu");
    await held.waiting("hindu@0");
    await act(async () => {
      late.resolve(list([entry("h9", { unitNumber: "#05-129" })], 3));
      await Promise.resolve();
    });

    const waiting = screen.getByRole("button", { name: "Loading…" });
    expect(waiting).toBeDisabled();
    await user.click(waiting);
    expect(asked()).toEqual(["0"]);

    await held.answer(
      "hindu@0",
      list([entry("h2", { unitNumber: "#05-124" }), entry("h3", { unitNumber: "#05-125" })], 3),
    );
    await user.click(await screen.findByRole("button", { name: "Show more (2 of 3)" }));
    expect(asked()).toEqual(["0", "2"]);
  });

  /* Tapped while a pick's first page loaded, Show more's page went onto the
     old list, and the first page then replaced it while the count of pages
     moved on: records 101 to 200 never appeared (#257). Each request runs on
     its own, so here the further page is answered at once, before the first. */
  it("waits while a pick's first page loads, so a further page cannot skip records", async () => {
    const user = userEvent.setup();
    const numbered = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) =>
        entry(`h${String(from + i)}`, { unitNumber: `#01-${String(from + i)}` }),
      );
    let first: Held = { resolve: () => undefined, reject: () => undefined };
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      const query = new URLSearchParams(path.split("?")[1]);
      const offset = Number(query.get("offset"));
      if (query.get("religion") === null) return Promise.resolve(list([entry("h0")], 201));
      if (offset > 0) return Promise.resolve(list(numbered(offset + 1, offset + 100), 201));
      return new Promise((resolve, reject) => {
        first = { resolve, reject };
      });
    });
    const offsets = () =>
      apiFetch.mock.calls
        .map(([path]) => new URLSearchParams(String(path).split("?")[1]))
        .filter((query) => query.get("religion") === "hindu")
        .map((query) => query.get("offset"));
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    await waitFor(() => {
      expect(offsets()).toEqual(["0"]);
    });
    const waiting = screen.getByRole("button", { name: "Loading…" });
    expect(waiting).toBeDisabled();
    await user.click(waiting);
    expect(offsets()).toEqual(["0"]);

    await act(async () => {
      first.resolve(list(numbered(1, 100), 201));
      await Promise.resolve();
    });
    await user.click(await screen.findByRole("button", { name: "Show more (100 of 201)" }));

    expect(await screen.findByText(door("Blk 123, #01-101"))).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #01-1"))).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #01-200"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();
    expect(offsets()).toEqual(["0", "100"]);
    expect(screen.getByRole("button", { name: "Show more (200 of 201)" })).toBeEnabled();
  });

  /* On the last page the button is replaced by a line, which takes focus and
     does not scroll: the records just read sit above it (#300, D-300-8). */
  it("ends on 'All 101 are shown.' where Show more was, with no scroll", async () => {
    const user = userEvent.setup();
    const held = holdHistory((path) => new URLSearchParams(path.split("?")[1]).get("offset"));
    const numbered = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) =>
        entry(`h${String(from + i)}`, { unitNumber: `#01-${String(from + i)}` }),
      );
    render(<ConsolidatedHistory />);
    await held.answer("0", list(numbered(1, 100), 101));
    await screen.findByText(door("Blk 123, #01-100"));
    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);

    await pressByKey(user, screen.getByRole("button", { name: "Show more (100 of 101)" }));
    await focusDropped();
    await held.answer("100", list([entry("h2", { unitNumber: "#05-124" })], 101));

    const end = await screen.findByText("All 101 are shown.");
    await waitFor(() => {
      expect(end).toHaveFocus();
    });
    expect(screen.queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });

  it("reads Loading… while its own page loads, so a second tap cannot ask for it again", async () => {
    const user = userEvent.setup();
    const held = holdHistory((path) => new URLSearchParams(path.split("?")[1]).get("offset"));
    render(<ConsolidatedHistory />);
    await held.answer("0", list([entry("h1")], 3));
    await card("Blk 123, #05-123");

    await user.click(screen.getByRole("button", { name: "Show more (1 of 3)" }));
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await held.answer("1", list([entry("h2", { unitNumber: "#05-124" })], 3));
    expect(await screen.findByRole("button", { name: "Show more (2 of 3)" })).toBeEnabled();
    expect(screen.getByText(door("Blk 123, #05-124"))).toBeInTheDocument();
  });

  it("keeps the rows and Show more when a page fails, and Show more asks for that page again", async () => {
    // Counting taps instead, a page that failed was counted as loaded, and
    // the next Show more skipped it.
    const user = userEvent.setup();
    const key = (path: string) => new URLSearchParams(path.split("?")[1]).get("offset");
    let held = holdHistory(key);
    render(<ConsolidatedHistory />);
    await held.answer("0", list([entry("h1")], 3));
    await card("Blk 123, #05-123");

    const button = screen.getByRole("button", { name: "Show more (1 of 3)" });
    await pressByKey(user, button);
    await focusDropped();
    const failed = await held.waiting("1");
    await act(async () => {
      failed.reject(new TypeError("Load failed"));
      await Promise.resolve();
    });
    expect(await screen.findByText("Could not load more.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();

    held = holdHistory(key);
    await pressByKey(user, button);
    await focusDropped();
    await held.answer("1", list([entry("h2", { unitNumber: "#05-124" })], 3));

    expect(await screen.findByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(screen.queryByText("Could not load more.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show more (2 of 3)" })).toBeInTheDocument();
  });

  it("never draws a read for the filters just left that lands before the next pick's load starts", async () => {
    // The pick's load waits a tick; the screen already shows the new filter.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const held = new Map<string, Held>();
      apiFetch.mockImplementation((path: string) => {
        if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
        if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
        if (path.startsWith("/users")) return Promise.resolve(pickers.users);
        const religion = new URLSearchParams(path.split("?")[1]).get("religion");
        if (religion === null) return Promise.resolve(list([entry("h1")]));
        return new Promise((resolve, reject) => {
          held.set(religion, { resolve, reject });
        });
      });
      render(<ConsolidatedHistory />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();

      const religion = screen.getByLabelText("Filter by religion");
      fireEvent.change(religion, { target: { value: "hindu" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const hindu = held.get("hindu");
      expect(hindu).toBeDefined();

      fireEvent.change(religion, { target: { value: "buddhist" } });
      await act(async () => {
        hindu?.resolve(list([entry("h3", { unitNumber: "#05-125" })]));
        for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
      });

      expect(held.has("buddhist")).toBe(false);
      expect(screen.queryByText(door("Blk 123, #05-125"))).not.toBeInTheDocument();
      expect(religion).toHaveValue("buddhist");
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the amend sheet without reloading when abandoned", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    const row = await card("Blk 123, #05-123");

    await user.click(within(within(row).getByRole("list")).getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("clears back to a bare URL", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(address()).toBe("/admin/history");
    expect(screen.getByLabelText("Filter by religion")).toHaveValue("");
  });

  it("searches within what is loaded, with nothing in the URL and nothing asked of the server", async () => {
    // The term is a name or a phone number: a query string would carry it to
    // the server's logs, the phone's history and a sign-in's callbackUrl (#130).
    const user = userEvent.setup();
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    apiFetch.mockClear();

    await user.type(screen.getByLabelText("Search by unit, name or contact"), "124");

    expect(screen.getByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();
    expect(address()).toBe("/admin/history");
    // Let any deferred load run: typing must not start one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("keeps the search term through a filter change", async () => {
    const user = userEvent.setup();
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    const search = screen.getByLabelText("Search by unit, name or contact");
    await user.type(search, "124");

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");

    // Nor is the term written along with the filter.
    expect(address()).toBe("/admin/history?religion=hindu");
    expect(search).toHaveValue("124");
  });

  it("moves an old link's search term from the address into the search (#163)", async () => {
    // Left in the address, it would ride into a sign-in's callbackUrl.
    at("q=124&religion=hindu");
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);

    expect(await screen.findByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();
    expect(screen.getByLabelText("Search by unit, name or contact")).toHaveValue("124");
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
    expect(address()).toBe("/admin/history?religion=hindu");
    const asked = apiFetch.mock.calls.map(([path]) => String(path));
    expect(asked.filter((path) => /q=|124/.test(path))).toEqual([]);
  });

  it("clears a search typed with no other filter", async () => {
    const user = userEvent.setup();
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "124");
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(screen.getByLabelText("Search by unit, name or contact")).toHaveValue("");
    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("appends the next page rather than replacing it", async () => {
    const user = userEvent.setup();
    serve([entry("h1")], 2);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      return Promise.resolve({
        data: [entry("h2", { unitNumber: "#05-124" })],
        pagination: { limit: 100, offset: 100, total: 2, hasMore: false },
      });
    });
    await user.click(screen.getByRole("button", { name: /Show more/ }));

    expect(await screen.findByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
  });

  it("exports the whole filtered set, not the page on screen", async () => {
    // The promise of the button. A file holding the first hundred rows while
    // the filter matched three hundred would be worse than no export.
    const user = userEvent.setup();
    at("religion=buddhist");
    const first = Array.from({ length: 100 }, (_, i) =>
      entry(`h${String(i)}`, { unitNumber: `#05-${String(i)}` }),
    );
    let requested: string[] = [];
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      requested.push(path);
      const offset = Number(new URLSearchParams(path.split("?")[1]).get("offset"));
      return Promise.resolve(
        offset === 0
          ? { data: first, pagination: { limit: 100, offset, total: 101, hasMore: true } }
          : {
              data: [entry("last", { unitNumber: "#09-99" })],
              pagination: { limit: 100, offset, total: 101, hasMore: false },
            },
      );
    });

    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-0"));

    requested = [];
    await user.click(screen.getByRole("button", { name: "Export CSV" }));

    expect(await screen.findByText("Exported 101 records.")).toBeInTheDocument();
    // Every request carried the filter and asked for the largest page (#252),
    // and the second one went on from the records the first brought.
    expect(requested.every((path) => path.includes("religion=buddhist"))).toBe(true);
    expect(requested.every((path) => path.includes("limit=250"))).toBe(true);
    expect(requested.some((path) => path.includes("offset=100"))).toBe(true);
    expect(csv).toContain("#09-99");
  });

  it("applies the search term to the export as well as the screen", async () => {
    const user = userEvent.setup();
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-124"));
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "124");

    await user.click(screen.getByRole("button", { name: "Export CSV" }));

    expect(await screen.findByText("Exported 1 records.")).toBeInTheDocument();
    expect(csv).toContain("#05-124");
    expect(csv).not.toContain("#05-123");
  });

  it("says so rather than quietly truncating a very large export", async () => {
    const user = userEvent.setup();
    let pages = 0;
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      pages += 1;
      return Promise.resolve({
        data: [entry("h1")],
        pagination: { limit: 100, offset: 0, total: 100000, hasMore: true },
      });
    });
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    pages = 0;
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText(/Narrow the filters to get the rest/)).toBeInTheDocument();
    // Eight pages of 250: the 2,000 records twenty of 100 held (#252).
    expect(pages).toBe(8);
  });

  it("reports an export that failed instead of writing an empty file", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    apiFetch.mockRejectedValue(new TypeError("Load failed"));
    await user.click(screen.getByRole("button", { name: "Export CSV" }));

    // The screen's sentence, never the browser's (#194).
    expect(await screen.findByText("Could not export those records.")).toBeInTheDocument();
  });

  /* Disabled while it exports, Export CSV loses focus to the page (#221).
     Held until it has, as a real failure is (D-208-6). */
  it("gives focus back to Export CSV after a failed export", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    let refuse: (reason: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const button = screen.getByRole("button", { name: "Export CSV" });
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Exporting…" });
    await focusDropped();

    refuse(new TypeError("Load failed"));
    await screen.findByText("Could not export those records.");
    expect(button).toHaveFocus();
  });

  /* The same drop after a success (#233, D-208-6). */
  it("gives focus back to Export CSV after an export that worked", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const button = screen.getByRole("button", { name: "Export CSV" });
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Exporting…" });
    await focusDropped();

    finish(list([entry("h1")]));
    await screen.findByText("Exported 1 records.");
    expect(button).toHaveFocus();
  });

  it("gives focus back to Show more after a page that left more to show", async () => {
    const user = userEvent.setup();
    serve([entry("h1")], 3);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const button = screen.getByRole("button", { name: /Show more/ });
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Loading…" });
    await focusDropped();

    finish({
      data: [entry("h2", { unitNumber: "#05-124" })],
      pagination: { limit: 100, offset: 1, total: 3, hasMore: true },
    });
    await screen.findByText(door("Blk 123, #05-124"));
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  it("says nothing has been recorded when nothing is filtered", async () => {
    serve([]);
    render(<ConsolidatedHistory />);
    expect(await screen.findByText("Nothing has been recorded yet.")).toBeInTheDocument();
  });

  it.each(["religion=hindu", "memberId=u1", "sessionId=s1", "from=2026-01-01"])(
    "says the filters match nothing with %s",
    async (query) => {
      at(query);
      serve([]);
      render(<ConsolidatedHistory />);
      expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
    },
  );

  it("says the filters match nothing when only the search excludes everything", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "zzz");
    expect(screen.getByText("Nothing here matches those filters.")).toBeInTheDocument();
  });

  it("amends any historical record", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    const row = await card("Blk 123, #05-123");
    await user.click(within(within(row).getByRole("list")).getByRole("button"));
    expect(screen.getByRole("dialog", { name: "Amend #05-123" })).toBeInTheDocument();
  });

  /* The pickers do not change with the filters (#252). */
  it("reads the pickers once, however often the filters change", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.selectOptions(screen.getByLabelText("Filter by religion"), "buddhist");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "high");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining("interestLevel=high"));
    });

    const asked = (prefix: string) =>
      apiFetch.mock.calls.filter(([path]) => String(path).startsWith(prefix)).length;
    expect(asked("/blocks")).toBe(1);
    expect(asked("/sessions?")).toBe(1);
    expect(asked("/users")).toBe(1);
    expect(screen.getByRole("option", { name: "Blk 123" })).toBeInTheDocument();
  });

  it("asks for the pickers again with the next filter after one could not be read", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    const answer = apiFetch.getMockImplementation();
    let blocksDown = true;
    apiFetch.mockImplementation((path: string) =>
      blocksDown && path.startsWith("/blocks")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : (answer?.(path) as unknown),
    );
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    expect(screen.queryByRole("option", { name: "Blk 123" })).not.toBeInTheDocument();

    blocksDown = false;
    await user.selectOptions(screen.getByLabelText("Filter by religion"), "buddhist");
    expect(await screen.findByRole("option", { name: "Blk 123" })).toBeInTheDocument();
  });

  it("still lists records when a picker cannot be loaded", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/sessions")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/users")) return Promise.reject(new Error("nope"));
      return Promise.resolve({
        data: [entry("h1")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<ConsolidatedHistory />);

    expect(await screen.findByText(door("Blk 123, #05-123"))).toBeInTheDocument();
  });

  it("offers a retry when the records fail to load", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ConsolidatedHistory />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");

    serve([entry("h1")]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(door("Blk 123, #05-123"))).toBeInTheDocument();
  });

  it("copes with a non-Error failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<ConsolidatedHistory />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");
  });
});

describe("teams", () => {
  const PAIR = {
    id: TEAM_ID,
    name: "Alice & Ben",
    members: [{ id: "u2", name: "Ben Lim", image: null }],
  };

  it("names the author, teammates and team on every visit", async () => {
    serve([entry("h1", { team: PAIR })]);
    render(<ConsolidatedHistory />);

    const row = await card("Blk 123, #05-123");
    expect(within(row).getByText("By Alice with Ben Lim")).toBeInTheDocument();
    expect(within(row).getByText("Team: Alice & Ben")).toBeInTheDocument();
  });

  it("offers no team filter until an outing is chosen", async () => {
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");

    expect(screen.queryByLabelText("Filter by team")).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("/teams"));
  });

  it("lists the chosen outing's teams and writes the choice to the URL", async () => {
    const user = userEvent.setup();
    at("sessionId=s1");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);

    const picker = await screen.findByLabelText("Filter by team");
    await waitFor(() => {
      expect(within(picker).getByRole("option", { name: "Alice & Ben" })).toBeInTheDocument();
    });
    await user.selectOptions(picker, TEAM_ID);
    expect(address()).toBe(`/admin/history?sessionId=s1&teamId=${TEAM_ID}`);
  });

  it("asks the server for that team's records", async () => {
    at(`sessionId=s1&teamId=${TEAM_ID}`);
    serve([]);
    render(<ConsolidatedHistory />);

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(
        `/history?limit=100&offset=0&sessionId=s1&teamId=${TEAM_ID}`,
      );
    });
  });

  it("forgets the team when the outing changes", async () => {
    const user = userEvent.setup();
    at(`sessionId=s1&teamId=${TEAM_ID}`);
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");

    await user.selectOptions(screen.getByLabelText("Filter by session"), "");
    expect(address()).toBe("/admin/history");
  });

  it("leaves the team picker empty when the teams cannot be listed", async () => {
    at("sessionId=s1");
    apiFetch.mockImplementation((path: string) => {
      if (path.endsWith("/teams")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      return Promise.resolve({
        data: [entry("h1")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/teams");
    });
    expect(screen.getByLabelText("Filter by team").querySelectorAll("option")).toHaveLength(1);
  });

  it("never shows a previous outing's teams after a quick switch", async () => {
    const late: { s1: (value: unknown) => void; fail: (error: unknown) => void } = {
      s1: () => undefined,
      fail: () => undefined,
    };
    at("sessionId=s1");
    apiFetch.mockImplementation((path: string) => {
      if (path === "/sessions/s1/teams") {
        return new Promise((resolve) => {
          late.s1 = resolve;
        });
      }
      if (path === "/sessions/s2/teams") return Promise.resolve(teamsOf("s2", "Second pair"));
      if (path === "/sessions/s3/teams") {
        return new Promise((_resolve, reject) => {
          late.fail = reject;
        });
      }
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      return Promise.resolve({
        data: [entry("h1")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    const { rerender } = render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/teams");
    });

    at("sessionId=s3");
    rerender(<ConsolidatedHistory />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/sessions/s3/teams");
    });
    at("sessionId=s2");
    rerender(<ConsolidatedHistory />);
    const picker = await screen.findByLabelText("Filter by team");
    await waitFor(() => {
      expect(within(picker).getByRole("option", { name: "Second pair" })).toBeInTheDocument();
    });

    await act(async () => {
      late.s1(teamsOf("s1", "Old pair"));
      late.fail(new Error("late"));
      await Promise.resolve();
    });
    expect(within(picker).queryByRole("option", { name: "Old pair" })).not.toBeInTheDocument();
    expect(within(picker).getByRole("option", { name: "Second pair" })).toBeInTheDocument();
  });

  it("exports the team and teammates", async () => {
    const user = userEvent.setup();
    serve([entry("h1", { team: PAIR })]);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");

    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => {
      expect(csv).toContain("Alice,Alice & Ben,Ben Lim,March outing");
    });
  });

  it("drops a team that is not one of the chosen outing's from the URL", async () => {
    const other = "0190a1b2-c3d4-7e5f-8a9b-ffffffffffff";
    at(`sessionId=s1&religion=hindu&teamId=${other}`);
    serve([]);
    render(<ConsolidatedHistory />);
    await waitFor(() => {
      expect(address()).toBe("/admin/history?sessionId=s1&religion=hindu");
    });
  });

  it("keeps a team that belongs to the outing", async () => {
    at(`sessionId=s1&teamId=${TEAM_ID}`);
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    const picker = await screen.findByLabelText("Filter by team");
    await waitFor(() => {
      expect(picker).toHaveValue(TEAM_ID);
    });
    expect(address()).toBe(`/admin/history?sessionId=s1&teamId=${TEAM_ID}`);
  });

  it("keeps the team while the outing's teams cannot be listed", async () => {
    const other = "0190a1b2-c3d4-7e5f-8a9b-ffffffffffff";
    at(`sessionId=s1&teamId=${other}`);
    apiFetch.mockImplementation((path: string) => {
      if (path.endsWith("/teams")) return Promise.reject(new Error("nope"));
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      return Promise.resolve({
        data: [],
        pagination: { limit: 100, offset: 0, total: 0, hasMore: false },
      });
    });
    render(<ConsolidatedHistory />);
    await screen.findByText("Nothing here matches those filters.");
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/teams");
    });
    expect(address()).toBe(`/admin/history?sessionId=s1&teamId=${other}`);
  });

  it("names the household under its door when a name is known, and the notes under each visit", async () => {
    const named = entry("h1", { description: "Asked for Mandarin material" });
    serve([
      { ...named, household: { ...named.household, name: "Tan" } },
      entry("h2", { unitNumber: "#05-124" }),
    ]);
    render(<ConsolidatedHistory />);

    const known = await card("Blk 123, #05-123");
    // Under the door as a link, and as the button that opens its history from lg.
    expect(within(known).getAllByText("Tan")).toHaveLength(2);
    expect(within(known).getByText("Asked for Mandarin material")).toBeInTheDocument();
    expect(within(known).getByRole("link")).toHaveAttribute("href", "/households/h1");
    // The button's name carries the door and who lives there, as it reads.
    expect(
      within(known).getByRole("button", { name: /^History for Blk 123, #05-123\s*Tan$/ }),
    ).toBeInTheDocument();
    // A door nobody has named shows just its unit.
    expect(within(await card("Blk 123, #05-124")).getByRole("link")).toHaveTextContent(
      /^Blk 123, #05-124$/,
    );
  });

  it("offers a member with no name in the picker by their email", async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/users")) {
        return Promise.resolve({
          ...pickers.users,
          data: pickers.users.data.map((user) => ({ ...user, name: null })),
        });
      }
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      return Promise.resolve({
        data: [entry("h1")],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false },
      });
    });
    render(<ConsolidatedHistory />);

    expect(await screen.findByRole("option", { name: "alice@t.local" })).toHaveValue("u1");
  });

  it("reports an export that failed for no stated reason", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    apiFetch.mockRejectedValue("boom");
    await user.click(screen.getByRole("button", { name: "Export CSV" }));

    expect(await screen.findByText("Could not export those records.")).toBeInTheDocument();
    expect(csv).toBe("");
  });
});

describe("the wide layout (#283)", () => {
  const filterPane = () => screen.getByLabelText("Filter by block").closest("div.space-y-2");

  it("puts the filters in a pane of their own, the households in the other", async () => {
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    const row = await card("Blk 123, #05-123");

    const pane = filterPane();
    expect(pane).not.toBeNull();
    expect(pane?.contains(row)).toBe(false);
  });

  it("opens a household's history from its door, keeping the page's grouping", async () => {
    const user = userEvent.setup();
    serve([entry("h1"), entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    // Still one card for the door, linking to its page below lg.
    expect(screen.getAllByRole("link")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "History for Blk 123, #05-123" }));
    expect(screen.getByRole("dialog", { name: "History of Blk 123 · #05-123" })).toHaveAttribute(
      "data-household",
      "h1",
    );
  });

  it("reads the list from its first page again after a change in the panel, and closes it", async () => {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.click(screen.getByRole("button", { name: "History for Blk 123, #05-123" }));
    const reads = () =>
      apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/history?")).length;
    const before = reads();

    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(reads()).toBe(before + 1);
    });
    expect(
      String(
        apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/history?")).at(-1)?.[0],
      ),
    ).toContain("offset=0");
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.queryByRole("dialog", { name: /History of/ })).not.toBeInTheDocument();
  });

  it("sends focus back to the door, or to the search once the household's records have gone", async () => {
    const user = userEvent.setup();
    serve([entry("h1"), entry("h2", { unitNumber: "#05-124" })]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    await user.click(screen.getByRole("button", { name: "History for Blk 123, #05-123" }));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.getByRole("button", { name: "History for Blk 123, #05-123" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "History for Blk 123, #05-123" }));
    serve([entry("h2", { unitNumber: "#05-124" })]);
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "History for Blk 123, #05-123" })).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.getByLabelText("Search by unit, name or contact")).toHaveFocus();
  });
});

describe("a read that fails after the records were shown (#301)", () => {
  const byOffset = (path: string) => new URLSearchParams(path.split("?")[1]).get("offset");

  async function shown() {
    const user = userEvent.setup();
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");
    return user;
  }

  it("keeps the panel, what is typed in it and its focus when the re-read fails, with the line behind it", async () => {
    const user = await shown();
    await user.click(screen.getByRole("button", { name: /History for/ }));

    const reads = holdHistory(byOffset);
    await user.click(screen.getByRole("button", { name: "Change something" }));
    const field = screen.getByLabelText("Typed in the panel");
    await user.type(field, "call back after six");
    expect(field).toHaveFocus();

    await act(async () => {
      (await reads.waiting("0")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await nextFrame();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(field).toHaveValue("call back after six");
    expect(field).toHaveFocus();
    /* Behind the panel, and at the top of its body, where it can be seen. */
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent(
      "The list behind this panel could not be read again.",
    );
    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
  });

  it("offers Try again inside the panel, which reads the list and gives focus to Loaded. there", async () => {
    const user = await shown();
    await user.click(screen.getByRole("button", { name: /History for/ }));
    let reads = holdHistory(byOffset);
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await act(async () => {
      (await reads.waiting("0")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    const panel = screen.getByRole("dialog");

    reads = holdHistory(byOffset);
    await pressByKey(user, within(panel).getByRole("button", { name: "Try again" }));
    await focusDropped();
    await reads.answer("0", list([entry("h1"), entry("h2", { unitNumber: "#05-124" })]));
    expect(within(panel).getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText(door("Blk 123, #05-124"))).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBe(panel);
  });

  it("offers Try again from the first page, with focus back on a failure and on Loaded. after", async () => {
    const user = await shown();
    await user.click(screen.getByRole("button", { name: /History for/ }));
    let reads = holdHistory(byOffset);
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await act(async () => {
      (await reads.waiting("0")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    await screen.findByText(/What is shown may be out of date/);

    reads = holdHistory(byOffset);
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await act(async () => {
      (await reads.waiting("0")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();

    reads = holdHistory(byOffset);
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await reads.answer("0", list([entry("h1"), entry("h2", { unitNumber: "#05-124" })]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText(door("Blk 123, #05-124"))).toBeInTheDocument();
  });

  it("keeps the filters and says the failure in the households' place when a pick fails", async () => {
    const user = await shown();
    const reads = holdHistory(byOffset);
    fireEvent.change(screen.getByLabelText("Filter by religion"), {
      target: { value: "buddhist" },
    });
    await act(async () => {
      (await reads.waiting("0")).reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the records.");
    expect(screen.getByLabelText("Filter by religion")).toHaveValue("buddhist");
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();

    const again = holdHistory(byOffset);
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await again.answer("0", list([entry("h3", { unitNumber: "#05-130" })]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.getByText(door("Blk 123, #05-130"))).toBeInTheDocument();
  });
});

/* An amendment patches the list where it stands: no re-read, so the loaded
   pages and the place stay, and a record the filters no longer take is
   replaced by a sentence (#304). */
describe("an amendment (#304)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const numbered = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) =>
      entry(`h${String(from + i)}`, { unitNumber: `#01-${String(from + i)}` }),
    );
  const hindu = (value: HistoryEntry): HistoryEntry => ({
    ...value,
    household: { ...value.household, religion: "hindu" },
  });
  const later = "2026-03-15T11:00:00.000Z";

  /* Pages of 100 from `all`; the amend is answered with the visit as stored. */
  function serveAmend(all: HistoryEntry[], total = all.length, answer = {}) {
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      if (init?.method === "PATCH") {
        const id = path.split("/")[2];
        const found = all.find((candidate) => candidate.visit.id === id);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      const offset = Number(new URLSearchParams(path.split("?")[1]).get("offset"));
      return Promise.resolve(list(all.slice(offset, offset + 100), total));
    });
  }
  const historyOffsets = () =>
    apiFetch.mock.calls
      .map(([path]) => String(path))
      .filter((path) => path.startsWith("/history"))
      .map((path) => new URLSearchParams(path.split("?")[1]).get("offset"));
  const afterPatch = () => {
    const paths = apiFetch.mock.calls.map(([path]) => String(path));
    return paths.slice(paths.findIndex((path) => path.startsWith("/visits/")) + 1);
  };
  const recordIn = (row: HTMLElement) =>
    within(within(row).getByRole("list")).getAllByRole("button");

  async function save(user: ReturnType<typeof userEvent.setup>, level: string) {
    await user.click(screen.getByRole("radio", { name: level }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  }

  it("keeps every loaded page and the place, with nothing read after it, and the next page from the rows loaded", async () => {
    const user = userEvent.setup();
    serveAmend(numbered(1, 201), 201, { interestLevel: "high" });
    render(<ConsolidatedHistory />);
    await user.click(await screen.findByRole("button", { name: "Show more (100 of 201)" }));
    const row = await card("Blk 123, #01-150");

    await user.click(nth(recordIn(row), 0));
    await save(user, "High");

    expect(within(await card("Blk 123, #01-150")).getByText("High")).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #01-1"))).toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #01-200"))).toBeInTheDocument();
    expect(afterPatch()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Show more (200 of 201)" }));
    expect(historyOffsets()).toEqual(["0", "100", "200"]);
  });

  it("puts the identity that was sent on every record of the household", async () => {
    const user = userEvent.setup();
    serveAmend([
      entry("h1", { createdAt: AT }),
      entry("h1", { createdAt: later }),
      entry("h2", { unitNumber: "#05-9" }),
    ]);
    render(<ConsolidatedHistory />);
    const row = await card("Blk 123, #05-123");

    await user.click(nth(recordIn(row), 0));
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.type(screen.getByLabelText("Name"), "Mr Tan");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    expect(within(row).getByText("Mr Tan", { selector: "a *" })).toBeInTheDocument();
    expect(within(await card("Blk 123, #05-9")).queryByText("Mr Tan")).toBeNull();
    expect(afterPatch()).toEqual([]);
  });

  describe("under an interest filter", () => {
    const two = () => [
      entry("h1", { interestLevel: "high", createdAt: AT }),
      entry("h1", { interestLevel: "high", createdAt: later }),
      entry("h2", { unitNumber: "#05-9", interestLevel: "high" }),
    ];
    beforeEach(() => {
      at("interestLevel=high");
    });

    it("replaces the record by the sentence among its household's, with focus, by key, and lowers the total", async () => {
      const user = userEvent.setup();
      serveAmend(two(), 5, { interestLevel: "medium" });
      render(<ConsolidatedHistory />);
      const row = await card("Blk 123, #05-123");

      await pressByKey(user, nth(recordIn(row), 0));
      await save(user, "Medium");

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(line).toHaveAttribute("role", "status");
      // Where the record was, in its household's list, which keeps the other.
      expect(line.closest("ol")).toBe(row.querySelector("ol"));
      expect(line.closest("li")?.nextElementSibling).toHaveTextContent("Mar");
      expect(recordIn(row)).toHaveLength(1);
      expect(row).toHaveTextContent("1 visit");
      expect(afterPatch()).toEqual([]);

      // Three were loaded of five, and one left: the next page starts at two.
      await user.click(screen.getByRole("button", { name: "Show more (2 of 4)" }));
      expect(historyOffsets().at(-1)).toBe("2");
    });

    it("gives the sentence focus after a tap too", async () => {
      const user = userEvent.setup();
      serveAmend(two(), 3, { interestLevel: "medium" });
      render(<ConsolidatedHistory />);
      const row = await card("Blk 123, #05-123");

      fireEvent.click(nth(recordIn(row), 1));
      await save(user, "Medium");

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
    });

    it("replaces the household by the sentence among the households when its last record goes", async () => {
      const user = userEvent.setup();
      serveAmend(two(), 3, { interestLevel: "medium" });
      render(<ConsolidatedHistory />);
      const row = await card("Blk 123, #05-9");

      await pressByKey(user, nth(recordIn(row), 0));
      await save(user, "Medium");

      const line = await screen.findByText(GONE);
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(line.closest("ul")).toBe((await card("Blk 123, #05-123")).closest("ul"));
      expect(line.closest("li")?.previousElementSibling).toBe(await card("Blk 123, #05-123"));
      expect(screen.queryByText(door("Blk 123, #05-9"))).toBeNull();
    });

    it("is drawn above the empty line when the last household goes, and goes with the next filter", async () => {
      const user = userEvent.setup();
      serveAmend([entry("h1", { interestLevel: "high" })], 1, { interestLevel: "medium" });
      render(<ConsolidatedHistory />);
      const row = await card("Blk 123, #05-123");

      await user.click(nth(recordIn(row), 0));
      await save(user, "Medium");

      const line = await screen.findByText(GONE);
      expect(line.parentElement?.nextElementSibling).toHaveTextContent(
        "Nothing here matches those filters.",
      );
      await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
      await waitFor(() => {
        expect(screen.queryByText(GONE)).toBeNull();
      });
    });

    it("keeps a record that is still High, with focus on its button", async () => {
      const user = userEvent.setup();
      serveAmend(two(), 3, { interestLevel: "high", description: "Better notes" });
      render(<ConsolidatedHistory />);
      const row = await card("Blk 123, #05-123");
      const opener = nth(recordIn(row), 0);

      await pressByKey(user, opener);
      await save(user, "Medium");

      await waitFor(() => {
        expect(opener).toHaveFocus();
      });
      expect(screen.queryByText(GONE)).toBeNull();
      expect(screen.getByText("Better notes")).toBeInTheDocument();
    });
  });

  it("takes the whole household off a religion filter its amendment left", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    serveAmend(
      [
        hindu(entry("h1", { createdAt: AT })),
        hindu(entry("h1", { createdAt: later })),
        hindu(entry("h2", { unitNumber: "#05-9" })),
      ],
      6,
    );
    render(<ConsolidatedHistory />);
    const row = await card("Blk 123, #05-123");

    await pressByKey(user, nth(recordIn(row), 0));
    await user.click(screen.getByRole("button", { name: "Add details" }));
    await user.selectOptions(screen.getByLabelText("Religion"), "christian");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    const line = await screen.findByText(GONE);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(screen.queryByText(door("Blk 123, #05-123"))).toBeNull();
    expect(line.closest("li")?.nextElementSibling).toBe(await card("Blk 123, #05-9"));
    // Both loaded records of the household left, so the total drops by two.
    expect(screen.getByRole("button", { name: "Show more (1 of 4)" })).toBeInTheDocument();
  });

  it("sends the page in flight again at the patched list's offset, and draws only that one", async () => {
    const user = userEvent.setup();
    const all = numbered(1, 201);
    const pages: Held[] = [];
    serveAmend(all, 201, { interestLevel: "high" });
    const served: ((path: string, init?: { method?: string }) => Promise<unknown>) | undefined =
      apiFetch.getMockImplementation();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      new URLSearchParams(path.split("?")[1]).get("offset") === "100"
        ? new Promise((resolve, reject) => {
            pages.push({ resolve, reject });
          })
        : served?.(path, init),
    );
    render(<ConsolidatedHistory />);
    await user.click(await screen.findByRole("button", { name: "Show more (100 of 201)" }));
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await user.click(nth(recordIn(await card("Blk 123, #01-5")), 0));
    await save(user, "High");
    expect(pages).toHaveLength(2);
    expect(afterPatch().filter((path) => path.startsWith("/history"))).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await act(async () => {
      pages[0]?.resolve(list([entry("hOld", { unitNumber: "#09-1" })], 201));
      await Promise.resolve();
    });
    expect(screen.queryByText(door("Blk 123, #09-1"))).toBeNull();
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await act(async () => {
      pages[1]?.resolve(list(numbered(101, 200), 201));
      await Promise.resolve();
    });
    expect(screen.getByText(door("Blk 123, #01-101"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show more (200 of 201)" })).toBeEnabled();
  });

  it("sends a pick's read again after the amend, so the new filter's rows come from after it", async () => {
    const user = userEvent.setup();
    const all = numbered(1, 100);
    const picks: Held[] = [];
    serveAmend(all, 250, { description: "new notes" });
    const served: ((path: string, init?: { method?: string }) => Promise<unknown>) | undefined =
      apiFetch.getMockImplementation();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      path.startsWith("/history") && path.includes("religion=hindu")
        ? new Promise((resolve, reject) => {
            picks.push({ resolve, reject });
          })
        : served?.(path, init),
    );
    render(<ConsolidatedHistory />);
    await card("Blk 123, #01-5");

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
    await user.click(nth(recordIn(await card("Blk 123, #01-5")), 0));
    await user.click(screen.getByLabelText("Notes"));
    await user.type(screen.getByLabelText("Notes"), "x");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    expect(picks).toHaveLength(2);
    expect(afterPatch().filter((path) => path.includes("religion=hindu"))).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await act(async () => {
      picks[0]?.resolve(list([entry("hOld", { unitNumber: "#09-1" })], 1));
      await Promise.resolve();
    });
    expect(screen.queryByText(door("Blk 123, #09-1"))).toBeNull();
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await act(async () => {
      picks[1]?.resolve(list([entry("hNew", { unitNumber: "#09-2" })], 150));
      await Promise.resolve();
    });
    expect(screen.getByText(door("Blk 123, #09-2"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #01-5"))).toBeNull();
    expect(screen.getByRole("button", { name: "Show more (1 of 150)" })).toBeEnabled();
  });
});

/* An amendment saved while a first-page read is out sends that read again; if
   its answer does not draw the record, a sentence takes its place and focus
   (#317). */
describe("a filter change caught by an amendment (#317)", () => {
  const GONE = "Amended. It no longer matches these filters.";
  const NOT_AMONG = "Amended. It is not among these records.";
  const later = "2026-03-15T11:00:00.000Z";
  const three = () => [
    entry("h1", { createdAt: AT }),
    entry("h1", { createdAt: later }),
    entry("h2", { unitNumber: "#05-9" }),
  ];
  const patches = () => apiFetch.mock.calls.filter((call) => methodOf(call) === "PATCH");
  const recordIn = (row: HTMLElement) =>
    within(within(row).getByRole("list")).getAllByRole("button");

  /* Everything answers at once, the amend with the visit as stored; a
     first-page read `hold` says to hold waits for the test, and `fail` makes
     the next one fail. `rows` is what the others answer. */
  function serveHeld(
    entries: HistoryEntry[],
    answer: object,
    hold: (path: string) => boolean,
    control: { rows: HistoryEntry[]; fail: boolean } = { rows: entries, fail: false },
  ) {
    const held: Held[] = [];
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      if (init?.method === "PATCH") {
        const found = entries.find((candidate) => candidate.visit.id === path.split("/")[2]);
        return Promise.resolve({ ...found?.visit, ...answer });
      }
      if (control.fail && path.startsWith("/history")) {
        control.fail = false;
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      if (hold(path)) {
        return new Promise((resolve, reject) => {
          held.push({ resolve, reject });
        });
      }
      return Promise.resolve(list(control.rows));
    });
    return { held, control };
  }
  const hinduPick = (path: string) =>
    path.startsWith("/history") && path.includes("religion=hindu");

  async function pickReligion(user: ReturnType<typeof userEvent.setup>, picks: Held[]) {
    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });
  }

  /* The sheet saves and closes with the read sent again still out (D-90-9). */
  async function amendWhileOut(
    user: ReturnType<typeof userEvent.setup>,
    button: HTMLElement,
    level: string,
    byKey = true,
  ) {
    if (byKey) await pressByKey(user, button);
    else fireEvent.click(button);
    await user.click(screen.getByRole("radio", { name: level }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  }

  async function land(held: Held | undefined, value: unknown) {
    await act(async () => {
      held?.resolve(value);
      await Promise.resolve();
    });
  }

  it("replaces a household the pick's answer lacks by the sentence among the households, with focus", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);

    const opener = nth(recordIn(await card("Blk 123, #05-9")), 0);
    await amendWhileOut(user, opener, "Medium");
    expect(opener).toHaveFocus();
    expect(picks).toHaveLength(2);

    await land(
      picks[1],
      list([
        entry("h1"),
        entry("h3", { unitNumber: "#05-30" }),
        entry("h4", { unitNumber: "#05-40" }),
      ]),
    );

    const line = await screen.findByText(NOT_AMONG);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveAttribute("role", "status");
    expect(line).toHaveAttribute("tabindex", "-1");
    expect(line.closest("li")?.previousElementSibling).toBe(await card("Blk 123, #05-123"));
    expect(line.closest("li")?.nextElementSibling).toBe(await card("Blk 123, #05-30"));
    expect(screen.queryByText(door("Blk 123, #05-9"))).toBeNull();

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("puts the sentence among its household's records while another of them is drawn", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");
    await pickReligion(user, picks);

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-123")), 0), "Medium");
    await land(
      picks[1],
      list([entry("h1", { createdAt: later }), entry("h2", { unitNumber: "#05-9" })]),
    );

    const line = await screen.findByText(NOT_AMONG);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    const row = await card("Blk 123, #05-123");
    expect(line.closest("ol")).toBe(row.querySelector("ol"));
    expect(recordIn(row)).toHaveLength(1);
    expect(screen.getByText(door("Blk 123, #05-9"))).toBeInTheDocument();
  });

  it("keeps a record the answer draws: its button has focus and no sentence is said", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    await land(picks[1], list(three()));

    const row = await card("Blk 123, #05-9");
    await waitFor(() => {
      expect(nth(recordIn(row), 0)).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();

    // Nothing was kept to be said later: a reload that no longer draws it says nothing.
    await user.click(nth(screen.getAllByRole("button", { name: /History for/ }), 0));
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(picks).toHaveLength(3);
    });
    await land(picks[2], list([entry("h1")]));
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("says the amendment's own words when a retry sent again no longer draws the record, and keeps Loaded. unfocused", async () => {
    const user = userEvent.setup();
    let holding = false;
    const { held: retries, control } = serveHeld(three(), { interestLevel: "medium" }, (path) => {
      return holding && path.startsWith("/history");
    });
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-123");
    await user.click(nth(screen.getAllByRole("button", { name: /History for/ }), 0));
    control.fail = true;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    await screen.findByText(/What is shown may be out of date/);

    holding = true;
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(retries).toHaveLength(1);
    });
    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    expect(retries).toHaveLength(2);

    await land(retries[1], list([entry("h1"), entry("h1", { createdAt: later })]));

    const line = await screen.findByText(GONE);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(screen.getByText("Loaded.")).not.toHaveFocus();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("gives the alert's message focus when a pick sent again fails", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    await act(async () => {
      picks[1]?.reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    const message = await screen.findByText("Could not load the records.");
    await waitFor(() => {
      expect(message).toHaveFocus();
    });
    expect(screen.getByRole("alert")).toContainElement(message);

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(patches()).toHaveLength(1);
    expect(picks).toHaveLength(2);
  });

  it("leaves another record's sheet its button to return to when the first record's read lands under it", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, (path) =>
      path.includes("interestLevel=medium"),
    );
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "medium");
    await waitFor(() => {
      expect(picks).toHaveLength(1);
    });

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-123")), 0), "Medium");
    await pressByKey(user, nth(recordIn(await card("Blk 123, #05-9")), 0));
    await screen.findByRole("dialog");

    // The read the amendment superseded neither draws nor consumes the one sent again.
    await land(picks[0], list([entry("h3", { unitNumber: "#05-30" })]));
    expect(screen.queryByText(door("Blk 123, #05-30"))).toBeNull();
    await land(
      picks[1],
      list([entry("h1", { createdAt: later }), entry("h2", { unitNumber: "#05-9" })]),
    );
    expect(screen.queryByText(NOT_AMONG)).toBeNull();

    await user.keyboard("{Escape}");
    const row = await card("Blk 123, #05-9");
    await waitFor(() => {
      expect(nth(recordIn(row), 0)).toHaveFocus();
    });

    await pressByKey(user, nth(recordIn(await card("Blk 123, #05-9")), 0));
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    const after = await card("Blk 123, #05-9");
    await waitFor(() => {
      expect(nth(recordIn(after), 0)).toHaveFocus();
    });
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when another filter is chosen while the read is out", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    await user.selectOptions(screen.getByLabelText("Filter by interest level"), "low");
    await waitFor(() => {
      expect(picks).toHaveLength(3);
    });
    await land(picks[2], list([entry("h1"), entry("h3", { unitNumber: "#05-30" })]));

    expect(await card("Blk 123, #05-30")).toBeInTheDocument();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("says nothing when the search is typed while the read is out", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    await user.type(screen.getByRole("searchbox"), "05-3");
    await land(picks[1], list([entry("h1"), entry("h3", { unitNumber: "#05-30" })]));

    expect(await card("Blk 123, #05-30")).toBeInTheDocument();
    expect(screen.queryByText(NOT_AMONG)).toBeNull();
  });

  it("says nothing when Clear filters empties the search while a reload is out", async () => {
    const user = userEvent.setup();
    let holding = false;
    const { held: reloads } = serveHeld(three(), { interestLevel: "medium" }, (path) => {
      return holding && path.startsWith("/history");
    });
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await user.type(screen.getByRole("searchbox"), "05");
    await user.click(nth(screen.getAllByRole("button", { name: /History for/ }), 0));
    holding = true;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(reloads).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));

    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await land(reloads[1], list([entry("h1"), entry("h3", { unitNumber: "#05-30" })]));

    expect(await card("Blk 123, #05-30")).toBeInTheDocument();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it("draws the sentence, focuses it and brings it into view after a tap, which focused nothing", async () => {
    const user = userEvent.setup();
    const { held: picks } = serveHeld(three(), { interestLevel: "medium" }, hinduPick);
    render(<ConsolidatedHistory />);
    await card("Blk 123, #05-9");
    await pickReligion(user, picks);
    // An iPhone tap focuses nothing: the pick's select does not keep it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await amendWhileOut(user, nth(recordIn(await card("Blk 123, #05-9")), 0), "Medium", false);
    expect(document.body).toHaveFocus();

    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    await land(picks[1], list([entry("h1")]));

    const line = await screen.findByText(NOT_AMONG);
    // D-350-1: the amend sheet took focus from the page and owes it back to the sentence, tap or key.
    expect(line).toHaveFocus();
    expect(scrolled).toContain(line);
    vi.restoreAllMocks();
  });
});

describe("Filters cleared (#365)", () => {
  const CLEARED = "Filters cleared.";
  const clearedWords = () => screen.getByText(CLEARED).closest("[data-hold]");

  it("by key, takes the button's focus and leaves Export CSV in the row", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    await pressByKey(user, screen.getByRole("button", { name: "Clear filters" }));

    expect(address()).toBe("/admin/history");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(clearedWords()).toHaveFocus();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeInTheDocument();
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    at("religion=hindu");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(clearedWords()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("keeps the words when only a leading space is typed", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);

    await user.type(screen.getByLabelText("Search by unit, name or contact"), " ");

    expect(screen.getByText(CLEARED)).toBeInTheDocument();
  });

  it("goes with the next filter or search", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    serve([entry("h1")]);
    render(<ConsolidatedHistory />);
    await screen.findByText(door("Blk 123, #05-123"));
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");
    expect(screen.queryByText(CLEARED)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByText(CLEARED);
    await user.type(screen.getByLabelText("Search by unit, name or contact"), "1");
    expect(screen.queryByText(CLEARED)).toBeNull();
  });

  it("forgets a Show more press, so its page landing later does not take focus", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    const held = holdHistory((path) => {
      const query = new URLSearchParams(path.split("?")[1]);
      return `${query.get("religion") ?? "any"}@${query.get("offset") ?? ""}`;
    });
    render(<ConsolidatedHistory />);
    await held.answer("hindu@0", list([entry("h1")], 3));
    await card("Blk 123, #05-123");
    await pressByKey(user, screen.getByRole("button", { name: /Show more/ }));
    await held.waiting("hindu@1");
    await focusDropped();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await held.answer("any@0", list([entry("h2", { unitNumber: "#05-124" })], 3));
    await card("Blk 123, #05-124");

    expect(screen.getByRole("button", { name: /Show more/ })).toBeEnabled();
    expect(document.body).toHaveFocus();
  });
});

describe("The empty line while a read is out (#371)", () => {
  const WHOLE = "Nothing has been recorded yet.";
  const MATCHES = "Nothing here matches those filters.";

  /* A read with a religion is answered empty at once; one without waits. */
  function serveEmptyFiltered() {
    const unfiltered: Held[] = [];
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/blocks")) return Promise.resolve(pickers.blocks);
      if (path.startsWith("/sessions")) return Promise.resolve(pickers.sessions);
      if (path.startsWith("/users")) return Promise.resolve(pickers.users);
      if (new URLSearchParams(path.split("?")[1]).get("religion") !== null) {
        return Promise.resolve(list([]));
      }
      return new Promise((resolve, reject) => {
        unfiltered.push({ resolve, reject });
      });
    });
    return unfiltered;
  }
  const land = async (read: Held | undefined, value: unknown) => {
    await act(async () => {
      read?.resolve(value);
      await Promise.resolve();
    });
  };

  it("keeps the matches line after Clear filters until the new rows land", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    const reads = serveEmptyFiltered();
    render(<ConsolidatedHistory />);
    expect(await screen.findByText(MATCHES)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      expect(reads).toHaveLength(1);
    });
    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();

    await land(reads[0], list([entry("h1")]));
    expect(await card("Blk 123, #05-123")).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("keeps the matches line on picking Any religion, then says the whole list is empty once an unfiltered read lands empty", async () => {
    const user = userEvent.setup();
    at("religion=hindu");
    const reads = serveEmptyFiltered();
    render(<ConsolidatedHistory />);
    await screen.findByText(MATCHES);

    await user.selectOptions(screen.getByLabelText("Filter by religion"), "");
    await waitFor(() => {
      expect(reads).toHaveLength(1);
    });
    expect(screen.queryByText(WHOLE)).toBeNull();
    expect(screen.getByText(MATCHES)).toBeInTheDocument();

    await land(reads[0], list([]));
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("counts an address value the filters drop as no filter", async () => {
    at("from=20261-03-05");
    serve([]);
    render(<ConsolidatedHistory />);

    expect(await screen.findByText(WHOLE)).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("says no filter matches at once when an unfiltered read came back empty", async () => {
    const user = userEvent.setup();
    at("");
    serve([]);
    render(<ConsolidatedHistory />);
    expect(await screen.findByText(WHOLE)).toBeInTheDocument();

    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/history")) return new Promise(() => undefined);
      return Promise.resolve(pickers.blocks);
    });
    await user.selectOptions(screen.getByLabelText("Filter by religion"), "hindu");

    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WHOLE)).toBeNull();
  });
});
