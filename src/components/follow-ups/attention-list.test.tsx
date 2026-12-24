import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LINE_HEIGHT, linesPushDown } from "../../../test/lines-push-down";
import userEvent from "@testing-library/user-event";
import { type ReactElement, type ReactNode, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import {
  AttentionList,
  daysSince,
  sinceLabel,
  whyHere,
} from "@/components/follow-ups/attention-list";
import type { HouseholdAttention, InterestLevel } from "@/generated/types.gen";
import type * as ApiClientModule from "@/lib/api-client";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { nextFrame } from "../../../test/next-frame";
import { at, methodOf } from "../../../test/at";

/* A door's label, drawn in pieces so its unit number never breaks: the
   innermost element in a card's link holding the whole of it. The table's door
   button says it again, and is for the table (it is CSS that shows one). */
const door = (label: string) => (_: string, element: Element | null) =>
  element?.closest("a") != null &&
  element.textContent === label &&
  ![...element.children].some((child) => child.textContent === label);

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

/* The address as Next's router last read it; a test says when that moves.
   No useRouter: a router navigation waits on the server (useAddressFilters). */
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

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

const AT = "2026-03-14T11:00:00.000Z";

const BLOCK_A = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5a";
const BLOCK_B = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

function row(
  unitNumber: string,
  options: {
    name?: string | null;
    contact?: string | null;
    interestLevel?: InterestLevel;
    lastVisitedAt?: string;
    description?: string;
  } = {},
): HouseholdAttention {
  const {
    name = null,
    contact = null,
    interestLevel = "high",
    lastVisitedAt = AT,
    description = "",
  } = options;
  return {
    household: {
      id: `h-${unitNumber}`,
      blockId: "b1",
      unitNumber,
      name,
      contact,
      religion: null,
      createdAt: AT,
      updatedAt: AT,
    },
    block: { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
    latestVisit: {
      id: `v-${unitNumber}`,
      householdId: `h-${unitNumber}`,
      sessionId: "s1",
      member: { id: "u1", name: "Alice", image: null },
      team: null,
      interestLevel,
      description,
      clientCreatedAt: lastVisitedAt,
      createdAt: lastVisitedAt,
      updatedAt: lastVisitedAt,
    },
    visitCount: 1,
    lastVisitedAt,
  };
}

const page = (rows: HouseholdAttention[], total = rows.length) => ({
  data: rows,
  pagination: { limit: 50, offset: 0, total, hasMore: rows.length < total },
});

const BLOCKS = {
  data: [
    { id: BLOCK_A, name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
    { id: BLOCK_B, name: "125", street: "Test Ave", postalCode: null, createdAt: AT },
  ],
  pagination: { limit: 100, offset: 0, total: 2, hasMore: false },
};

/* The block picker, the follow-up sheet's look for a session to offer and
   its save, and the list itself, answered from the request's query. */
function serve(list: (query: URLSearchParams) => unknown, onAdd: () => void = () => undefined) {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      onAdd();
      return Promise.resolve({});
    }
    if (path === "/blocks?limit=100") return Promise.resolve(BLOCKS);
    if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
    const [where = "", query = ""] = path.split("?");
    if (where !== "/households/attention") return Promise.reject(new Error(`unexpected ${path}`));
    return Promise.resolve(list(new URLSearchParams(query)));
  });
}

const serveRows = (rows: HouseholdAttention[], total = rows.length) => {
  serve(() => page(rows, total));
};

/* A request held until the test lets it answer or fail. */
function held() {
  let settle: { answer: (value: unknown) => void; refuse: (reason: unknown) => void } = {
    answer: () => undefined,
    refuse: () => undefined,
  };
  const promise = new Promise((answer, refuse) => {
    settle = { answer, refuse };
  });
  /* A macrotask after it, so whatever the screen does with the page has
     happened by the time the test looks. */
  const then = async (run: () => void) => {
    await act(async () => {
      run();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  return {
    promise,
    answer: (value: unknown) =>
      then(() => {
        settle.answer(value);
      }),
    refuse: (reason: unknown) =>
      then(() => {
        settle.refuse(reason);
      }),
  };
}

/* Next's patched replaceState hands the new address to useSearchParams; here
   the test does, and the screen reads it back. */
function follow(rerender: (ui: ReactElement) => void) {
  searchParams.value = new URLSearchParams(window.location.search);
  rerender(<AttentionList />);
}

const address = () => `${window.location.pathname}${window.location.search}`;

const listRequests = () =>
  apiFetch.mock.calls
    .map(([path]) => String(path))
    .filter((path) => path.startsWith("/households/attention"));

const doors = () =>
  screen.getAllByRole("link").map((link) => /#\d\d-\d+/.exec(link.textContent)?.[0]);

const searchBox = () => screen.getByLabelText("Search by unit, name or contact");
const blockPicker = () => screen.getByLabelText("Filter by block");

async function blocksListed(): Promise<void> {
  await waitFor(() => {
    expect(within(blockPicker()).getByRole("option", { name: "Blk 125" })).toBeInTheDocument();
  });
}

/* What Next's router keeps in the history entry. */
const NEXT = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: "t" } };

let replaceState: MockInstance<History["replaceState"]>;

beforeEach(() => {
  vi.clearAllMocks();
  searchParams.value = new URLSearchParams();
  window.history.replaceState(NEXT, "", "/admin/attention");
  replaceState = vi.spyOn(window.history, "replaceState");
  useRole.mockReturnValue({ userId: "a1", isAdmin: true });
  useOnline.mockReturnValue(true);
});

afterEach(() => {
  replaceState.mockRestore();
});

describe("daysSince", () => {
  it("counts whole days", () => {
    const now = new Date("2026-03-14T11:00:00.000Z");
    expect(daysSince("2026-03-11T11:00:00.000Z", now)).toBe(3);
  });

  it("rounds down, so most of a day is not yet a day", () => {
    const now = new Date("2026-03-14T11:00:00.000Z");
    expect(daysSince("2026-03-13T12:00:00.000Z", now)).toBe(0);
  });
});

describe("sinceLabel", () => {
  it.each([
    [0, "today"],
    [1, "yesterday"],
    [3, "3 days ago"],
    [60, "60 days ago"],
    [90, "3 months ago"],
  ])("reads %s days as %s", (days, label) => {
    expect(sinceLabel(days)).toBe(label);
  });

  it("treats a visit dated in the future as today rather than negative", () => {
    // A device with a wrong clock can queue a visit stamped ahead of now.
    expect(sinceLabel(-2)).toBe("today");
  });
});

describe("AttentionList", () => {
  it("lists the doors that showed interest and were left", async () => {
    serveRows([row("#05-123", { name: "Mr Tan" })]);
    render(<AttentionList />);

    expect(await screen.findByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(within(screen.getByRole("link")).getByText(/Mr Tan/)).toBeInTheDocument();
  });

  it("asks for the first page, high interest only, in every block by default", async () => {
    serveRows([]);
    render(<AttentionList />);

    await waitFor(() => {
      expect(listRequests()).toEqual(["/households/attention?limit=50&offset=0"]);
    });
  });

  it("says how long the door has been waiting", async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    serveRows([row("#05-123", { lastVisitedAt: threeDaysAgo })]);
    render(<AttentionList />);

    expect(await screen.findByText(/last visited 3 days ago/)).toBeInTheDocument();
    // And the table's Last visit column, with the day beside it.
    expect(screen.getByRole("cell", { name: /3 days ago/ })).toBeInTheDocument();
  });

  it("shows the interest level in words", async () => {
    serveRows([row("#05-123", { interestLevel: "medium" })]);
    render(<AttentionList />);
    expect(await screen.findByText("Medium")).toBeInTheDocument();
  });

  it("carries the note from the visit that put it on the list", async () => {
    serveRows([row("#05-123", { description: "Asked for a Bible" })]);
    render(<AttentionList />);
    // On the card, and under the name in the table.
    expect(await screen.findAllByText("Asked for a Bible")).toHaveLength(2);
  });

  it("links to the unit's full timeline", async () => {
    serveRows([row("#05-123")]);
    render(<AttentionList />);

    expect(await screen.findByRole("link", { name: /#05-123/ })).toHaveAttribute(
      "href",
      "/households/h-#05-123",
    );
  });

  it("offers a retry when the list fails to load", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AttentionList />);

    // The screen's sentence, never the browser's (#194).
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the list.");

    serveRows([row("#05-123")]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(door("Blk 123, #05-123"))).toBeInTheDocument();
  });

  it("copes with a non-Error failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<AttentionList />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the list.");
  });
});

describe("filtering by block and interest", () => {
  it("offers every block, after All blocks", async () => {
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));
    await blocksListed();

    expect(
      within(blockPicker())
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["All blocks", "Blk 123", "Blk 125"]);
  });

  it("reads the block and the medium toggle from the address and sends both", async () => {
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}&minimumInterest=medium`);
    serveRows([row("#07-07")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #07-07"));

    expect(listRequests()).toEqual([
      `/households/attention?limit=50&offset=0&minimumInterest=medium&blockId=${BLOCK_B}`,
    ]);
    expect(screen.getByRole("button", { name: "High interest only" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await blocksListed();
    expect(blockPicker()).toHaveValue(BLOCK_B);
  });

  it("never sends a block id that is not one, which the API would refuse", async () => {
    searchParams.value = new URLSearchParams("blockId=125");
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));

    expect(listRequests()).toEqual(["/households/attention?limit=50&offset=0"]);
  });

  it("writes the block to the address and keeps the toggle", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("minimumInterest=medium");
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));
    await blocksListed();

    await user.selectOptions(blockPicker(), BLOCK_B);
    expect(address()).toBe(`/admin/attention?blockId=${BLOCK_B}&minimumInterest=medium`);
  });

  it("goes back to every block", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));
    await blocksListed();

    await user.selectOptions(blockPicker(), "");
    expect(address()).toBe("/admin/attention");
  });

  it("writes the toggle to the address and keeps the block", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));

    const toggle = screen.getByRole("button", { name: "Include medium interest" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(address()).toBe(`/admin/attention?blockId=${BLOCK_B}&minimumInterest=medium`);
  });

  it("narrows back to high interest", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("minimumInterest=medium");
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));

    await user.click(screen.getByRole("button", { name: "High interest only" }));
    expect(address()).toBe("/admin/attention");
  });

  it.each([
    [
      "a block",
      () => userEvent.selectOptions(blockPicker(), BLOCK_B),
      `/admin/attention?blockId=${BLOCK_B}`,
    ],
    [
      "the toggle",
      () => userEvent.click(screen.getByRole("button", { name: "Include medium interest" })),
      "/admin/attention?minimumInterest=medium",
    ],
  ])(
    "moves the address itself for %s, handing it to Next with no state",
    async (_, change, href) => {
      // Not router.replace, which waits on the server: the controls would show
      // the filter just left until it answered, and offline the screen would
      // become Offline. Given Next's own state, its patch would not tell
      // useSearchParams.
      serveRows([row("#05-123")]);
      render(<AttentionList />);
      await screen.findByText(door("Blk 123, #05-123"));
      await blocksListed();
      replaceState.mockClear();

      await change();

      expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", href);
      expect(address()).toBe(href);
    },
  );

  it("shows each change at once and keeps it through the next, before the router reports either", async () => {
    // Read from the router's copy, a second change made before it caught up
    // was built on the first's old value and dropped it.
    const user = userEvent.setup();
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));
    await blocksListed();

    await user.click(screen.getByRole("button", { name: "Include medium interest" }));
    await user.selectOptions(blockPicker(), BLOCK_B);

    expect(screen.getByRole("button", { name: "High interest only" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(blockPicker()).toHaveValue(BLOCK_B);
    expect(address()).toBe(`/admin/attention?blockId=${BLOCK_B}&minimumInterest=medium`);
    await waitFor(() => {
      expect(listRequests()).toContain(
        `/households/attention?limit=50&offset=0&minimumInterest=medium&blockId=${BLOCK_B}`,
      );
    });
  });

  it("keeps the rows and the picker's focus while the block's doors load, and reads the blocks once", async () => {
    // Swapped for "Loading…", the picker would leave the page mid-choice.
    const user = userEvent.setup();
    const blockB = held();
    serve((query) =>
      query.get("blockId") === BLOCK_B ? blockB.promise : page([row("#05-123")], 2),
    );
    const { rerender } = render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-123"));
    await blocksListed();

    await user.selectOptions(blockPicker(), BLOCK_B);
    follow(rerender);
    await waitFor(() => {
      expect(listRequests()).toContain(
        `/households/attention?limit=50&offset=0&blockId=${BLOCK_B}`,
      );
    });

    expect(screen.getByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(blockPicker()).toHaveFocus();
    // Pressed now, it would ask for the next page of rows about to go.
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await blockB.answer(page([row("#07-07")]));
    expect(await screen.findByText(door("Blk 123, #07-07"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #05-123"))).not.toBeInTheDocument();
    expect(blockPicker()).toHaveFocus();
    expect(apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/blocks"))).toHaveLength(
      1,
    );
  });

  it("still lists the doors when the blocks cannot be read", async () => {
    apiFetch.mockImplementation((path: string) =>
      path.startsWith("/blocks")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(page([row("#05-123")])),
    );
    render(<AttentionList />);

    expect(await screen.findByText(door("Blk 123, #05-123"))).toBeInTheDocument();
    expect(within(blockPicker()).getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never lets a page for the filters just left land under the new ones", async () => {
    const everyBlock = held();
    serve((query) =>
      query.get("blockId") === BLOCK_B ? page([row("#07-07")]) : everyBlock.promise,
    );
    const { rerender } = render(<AttentionList />);
    await waitFor(() => {
      expect(listRequests()).toHaveLength(1);
    });

    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    rerender(<AttentionList />);
    expect(await screen.findByText(door("Blk 123, #07-07"))).toBeInTheDocument();

    await everyBlock.answer(page([row("#01-01")]));
    expect(screen.getByText(door("Blk 123, #07-07"))).toBeInTheDocument();
    expect(screen.queryByText(door("Blk 123, #01-01"))).not.toBeInTheDocument();
  });

  it("never lets a failure for the filters just left replace the new ones' doors", async () => {
    const everyBlock = held();
    serve((query) =>
      query.get("blockId") === BLOCK_B ? page([row("#07-07")]) : everyBlock.promise,
    );
    const { rerender } = render(<AttentionList />);
    await waitFor(() => {
      expect(listRequests()).toHaveLength(1);
    });

    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    rerender(<AttentionList />);
    expect(await screen.findByText(door("Blk 123, #07-07"))).toBeInTheDocument();

    await everyBlock.refuse(new TypeError("Failed to fetch"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(door("Blk 123, #07-07"))).toBeInTheDocument();
  });

  it("gives focus back to Show more after a page that leaves more", async () => {
    const user = userEvent.setup();
    const next = held();
    serve((query) => (query.get("offset") === "0" ? page([row("#01-01")], 3) : next.promise));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-01"));
    const button = screen.getByRole("button", { name: "Show more (1 of 3)" });
    await pressByKey(user, button);
    expect(button).toBeDisabled();
    await focusDropped();

    await next.answer(page([row("#01-02")], 3));
    expect(doors()).toEqual(["#01-01", "#01-02"]);
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  it("never adds a Show more page to a block chosen while it was out", async () => {
    const user = userEvent.setup();
    const next = held();
    serve((query) => {
      if (query.get("blockId") === BLOCK_B) return page([row("#07-07")]);
      return query.get("offset") === "0" ? page([row("#01-01")], 2) : next.promise;
    });
    const { rerender } = render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-01"));
    await blocksListed();

    await user.click(screen.getByRole("button", { name: "Show more (1 of 2)" }));
    await user.selectOptions(blockPicker(), BLOCK_B);
    follow(rerender);
    expect(await screen.findByText(door("Blk 123, #07-07"))).toBeInTheDocument();

    await next.answer(page([row("#01-02")], 2));
    expect(doors()).toEqual(["#07-07"]);
    expect(screen.queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
  });

  /* Enabled again by the overtaken read, Show more sat under the old doors and
     asked the new block for the page after them, skipping its first ones. */
  it.each([
    ["a Show more page", "more"],
    ["an older pick's first page", "pick"],
  ])("keeps Show more waiting when %s lands while a newer pick loads", async (_, overtaken) => {
    const user = userEvent.setup();
    const late = held();
    const blockB = held();
    serve((query) => {
      if (query.get("blockId") === BLOCK_B) {
        return query.get("offset") === "0" ? blockB.promise : page([row("#07-09")], 3);
      }
      if (query.get("blockId") === BLOCK_A || query.get("offset") !== "0") return late.promise;
      return page([row("#01-01")], 3);
    });
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-01"));
    await blocksListed();

    if (overtaken === "more") {
      await user.click(screen.getByRole("button", { name: "Show more (1 of 3)" }));
    } else {
      await user.selectOptions(blockPicker(), BLOCK_A);
    }
    await waitFor(() => {
      expect(listRequests()).toHaveLength(2);
    });
    await user.selectOptions(blockPicker(), BLOCK_B);
    await waitFor(() => {
      expect(listRequests()).toHaveLength(3);
    });
    await late.answer(page([row("#09-09")], 3));

    const waiting = screen.getByRole("button", { name: "Loading…" });
    expect(waiting).toBeDisabled();
    await user.click(waiting);
    expect(listRequests()).toHaveLength(3);

    await blockB.answer(page([row("#07-07"), row("#07-08")], 3));
    await user.click(await screen.findByRole("button", { name: "Show more (2 of 3)" }));
    expect(listRequests().at(-1)).toBe(
      `/households/attention?limit=50&offset=2&blockId=${BLOCK_B}`,
    );
  });
});

describe("searching by unit, name or contact", () => {
  it("searches the loaded doors by unit, name or contact, in the server's order, asking nothing and writing nothing", async () => {
    // The term is a name or a phone number: in a request or the address it
    // would reach the server's logs and the phone's history (D-129-7).
    const user = userEvent.setup();
    serveRows([
      row("#09-56", { contact: "91234567" }),
      row("#05-12", { name: "Mr Tan" }),
      row("#07-34", { name: "Mdm Lim" }),
    ]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    apiFetch.mockClear();

    await user.type(searchBox(), "0734");
    expect(doors()).toEqual(["#07-34"]);

    await user.clear(searchBox());
    await user.type(searchBox(), "#05-1");
    expect(doors()).toEqual(["#05-12"]);

    await user.clear(searchBox());
    await user.type(searchBox(), "TAN");
    expect(doors()).toEqual(["#05-12"]);

    await user.clear(searchBox());
    await user.type(searchBox(), "9123");
    expect(doors()).toEqual(["#09-56"]);

    await user.clear(searchBox());
    await user.type(searchBox(), "0");
    expect(doors()).toEqual(["#09-56", "#05-12", "#07-34"]);

    // Let any deferred load run: typing must not start one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(apiFetch).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
    expect(address()).toBe("/admin/attention");
  });

  it("keeps the search through a block change and searches the block's doors", async () => {
    const user = userEvent.setup();
    serve((query) =>
      query.get("blockId") === BLOCK_A
        ? page([row("#01-01", { name: "Mr Tan" }), row("#01-02", { name: "Mdm Lim" })])
        : page([row("#05-12", { name: "Mrs Tan" }), row("#07-34")]),
    );
    const { rerender } = render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await blocksListed();
    await user.type(searchBox(), "tan");

    await user.selectOptions(blockPicker(), BLOCK_A);
    // Nor is the term written along with the block.
    expect(address()).toBe(`/admin/attention?blockId=${BLOCK_A}`);
    follow(rerender);

    expect(await screen.findByText(door("Blk 123, #01-01"))).toBeInTheDocument();
    expect(doors()).toEqual(["#01-01"]);
    expect(searchBox()).toHaveValue("tan");
    expect(listRequests().filter((path) => /q=|tan/i.test(path))).toEqual([]);
  });

  it("moves an old link's search term from the address into the search (#163)", async () => {
    const link = "/admin/attention?q=Tan&minimumInterest=medium";
    window.history.replaceState(null, "", link);
    searchParams.value = new URL(link, window.location.href).searchParams;
    serveRows([row("#05-12", { name: "Mr Tan" }), row("#07-34", { name: "Mdm Lim" })]);
    render(<AttentionList />);

    expect(await screen.findByText(door("Blk 123, #05-12"))).toBeInTheDocument();
    expect(doors()).toEqual(["#05-12"]);
    expect(searchBox()).toHaveValue("Tan");
    expect(address()).toBe("/admin/attention?minimumInterest=medium");
    expect(listRequests()).toEqual([
      "/households/attention?limit=50&offset=0&minimumInterest=medium",
    ]);
  });
});

describe("clearing the filters", () => {
  it.each(["", "minimumInterest=medium"])(
    "is not offered with nothing narrowing the list (%j)",
    async (query) => {
      // The toggle widens the list, so there is nothing to clear.
      searchParams.value = new URLSearchParams(query);
      serveRows([row("#05-12")]);
      render(<AttentionList />);
      await screen.findByText(door("Blk 123, #05-12"));

      expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    },
  );

  it("empties a search without touching the address", async () => {
    const user = userEvent.setup();
    serveRows([row("#05-12"), row("#07-34")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.type(searchBox(), "0734");
    expect(doors()).toEqual(["#07-34"]);

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(searchBox()).toHaveValue("");
    expect(doors()).toEqual(["#05-12", "#07-34"]);
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("clears the block and the search, and keeps the toggle", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}&minimumInterest=medium`);
    serveRows([row("#05-12"), row("#07-34")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.type(searchBox(), "0734");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(address()).toBe("/admin/attention?minimumInterest=medium");
    expect(searchBox()).toHaveValue("");
  });
});

describe("an empty list", () => {
  it.each(["", "minimumInterest=medium"])(
    "reads as good news when nothing is waiting (%j)",
    async (query) => {
      searchParams.value = new URLSearchParams(query);
      serveRows([]);
      render(<AttentionList />);
      expect(await screen.findByText("Nothing is waiting.")).toBeInTheDocument();
    },
  );

  it("says the block matches nothing, not that nothing is waiting", async () => {
    // An empty block says nothing about the doors in the others.
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    serveRows([]);
    render(<AttentionList />);

    expect(await screen.findByText("Nothing here matches those filters.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing is waiting.")).not.toBeInTheDocument();
  });

  it("says the search matches nothing when it excludes every loaded door", async () => {
    const user = userEvent.setup();
    serveRows([row("#05-12")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    await user.type(searchBox(), "zzz");
    expect(screen.getByText("Nothing here matches those filters.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing is waiting.")).not.toBeInTheDocument();
  });
});

describe("Show more", () => {
  const first = Array.from({ length: 50 }, (_, i) =>
    row(`#01-${String(i).padStart(2, "0")}`, { name: "Mr Lim" }),
  );

  it("adds the next page, for the same filters, to the end of the list", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_A}&minimumInterest=medium`);
    const next = held();
    serve((query) => (query.get("offset") === "0" ? page(first, 51) : next.promise));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-00"));

    await user.click(screen.getByRole("button", { name: "Show more (50 of 51)" }));
    expect(listRequests().at(-1)).toBe(
      `/households/attention?limit=50&offset=50&minimumInterest=medium&blockId=${BLOCK_A}`,
    );
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();

    await next.answer(page([row("#09-99")], 51));
    expect(await screen.findByText(door("Blk 123, #09-99"))).toBeInTheDocument();
    expect(doors()).toHaveLength(51);
    expect(doors().at(0)).toBe("#01-00");
    expect(doors().at(-1)).toBe("#09-99");
    // Everything is loaded.
    expect(screen.queryByRole("button", { name: /Show more|Loading/ })).not.toBeInTheDocument();
  });

  it("is how a search reaches past the first page", async () => {
    const user = userEvent.setup();
    serve((query) =>
      query.get("offset") === "0" ? page(first, 51) : page([row("#09-99", { name: "Mr Tan" })], 51),
    );
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-00"));
    await user.type(searchBox(), "tan");
    expect(screen.getByText("Nothing here matches those filters.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show more (50 of 51)" }));

    expect(await screen.findByText(door("Blk 123, #09-99"))).toBeInTheDocument();
    expect(doors()).toEqual(["#09-99"]);
  });

  it("keeps the rows and Show more when a page fails, says so under it and gives focus back", async () => {
    const user = userEvent.setup();
    let next = held();
    serve((query) => (query.get("offset") === "0" ? page([row("#05-12")], 2) : next.promise));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    const button = screen.getByRole("button", { name: "Show more (1 of 2)" });
    await pressByKey(user, button);
    await focusDropped();
    expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=1");
    await next.refuse(new TypeError("Failed to fetch"));
    expect(await screen.findByText("Could not load more.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(doors()).toEqual(["#05-12"]);
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();

    // Show more is the retry, for the same page.
    next = held();
    await pressByKey(user, button);
    await focusDropped();
    expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=1");
    await next.answer(page([row("#05-13")], 2));
    expect(doors()).toEqual(["#05-12", "#05-13"]);
    expect(screen.queryByText("Could not load more.")).not.toBeInTheDocument();
  });
});

describe("a read that fails after the list was shown (#301)", () => {
  /* The panel's change re-reads from the first page; `read` is the next answer, held. */
  function reloading() {
    const state = { read: null as ReturnType<typeof held> | null };
    serve(() => (state.read === null ? page([row("#05-12")]) : state.read.promise));
    return state;
  }

  it("keeps the panel, what is typed in it and its focus when the re-read fails", async () => {
    const user = userEvent.setup();
    const state = reloading();
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));

    const read = held();
    state.read = read;
    await user.click(screen.getByRole("button", { name: "Change something" }));
    const field = screen.getByLabelText("Typed in the panel");
    await user.type(field, "call back after six");
    expect(field).toHaveFocus();

    await read.refuse(new TypeError("Failed to fetch"));
    await nextFrame();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(field).toHaveValue("call back after six");
    expect(field).toHaveFocus();
    /* Behind the panel, where a locked page cannot reach it, and in the panel. */
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent(
      "The list behind this panel could not be read again.",
    );
    expect(doors()).toEqual(["#05-12"]);
  });

  it("offers Try again inside the panel, which reads the list and gives focus to Loaded. there", async () => {
    const user = userEvent.setup();
    const state = reloading();
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    state.read = held();
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await state.read.refuse(new TypeError("Failed to fetch"));
    const panel = screen.getByRole("dialog");

    state.read = held();
    await pressByKey(user, within(panel).getByRole("button", { name: "Try again" }));
    await focusDropped();
    await state.read.answer(page([row("#05-12")]));
    expect(within(panel).getByText("Loaded.")).toHaveFocus();
    expect(screen.getByRole("dialog")).toBe(panel);
  });

  it("offers Try again, which gives focus to Loaded. when the read answers", async () => {
    const user = userEvent.setup();
    const state = reloading();
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    state.read = held();
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await state.read.refuse(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(await screen.findByText(/What is shown may be out of date/)).toBeInTheDocument();

    // Still down: focus goes back to Try again and the line is a new node.
    const line = screen.getByRole("status");
    state.read = held();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();
    await focusDropped();
    await state.read.refuse(new TypeError("Failed to fetch"));
    expect(screen.getByRole("status")).not.toBe(line);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();

    state.read = held();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await state.read.answer(page([row("#05-12")]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=0");
    expect(doors()).toEqual(["#05-12"]);
  });

  it("keeps the filters and says the list's failure in the rows' place when a pick fails", async () => {
    const user = userEvent.setup();
    let next: ReturnType<typeof held> | null = null;
    serve((query) =>
      next !== null && query.get("blockId") === BLOCK_B ? next.promise : page([row("#05-12")]),
    );
    const { rerender } = render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await blocksListed();

    next = held();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    rerender(<AttentionList />);
    await waitFor(() => {
      expect(listRequests()).toHaveLength(2);
    });
    await next.refuse(new TypeError("Failed to fetch"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the list.");
    expect(blockPicker()).toHaveValue(BLOCK_B);
    expect(searchBox()).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    next = held();
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await focusDropped();
    await next.answer(page([row("#05-12")]));
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(doors()).toEqual(["#05-12"]);
  });
});

describe("adding a door to the follow-up list", () => {
  it("says why the door is here", () => {
    expect(whyHere(row("#05-123", { lastVisitedAt: new Date(2026, 2, 3, 12).toISOString() }))).toBe(
      "Showed high interest on 3 Mar 2026.",
    );
    expect(
      whyHere(
        row("#05-123", {
          interestLevel: "medium",
          lastVisitedAt: new Date(2026, 2, 3, 12).toISOString(),
        }),
      ),
    ).toBe("Showed medium interest on 3 Mar 2026.");
  });

  it("adds a row's household, anchored to its latest visit, then re-reads the list", async () => {
    const user = userEvent.setup();
    let added = false;
    serve(
      () => page(added ? [] : [row("#05-123")]),
      () => {
        added = true;
      },
    );
    render(<AttentionList />);
    await user.click(await screen.findByRole("button", { name: "Add to list" }));

    const sheet = within(
      screen.getByRole("dialog", { name: "Add to the follow-up list, #05-123" }),
    );
    // Why it is here is said, not saved as what the next visit should do.
    expect(sheet.getByText(whyHere(row("#05-123")))).toBeVisible();
    expect(sheet.getByLabelText("What should the next visit do?")).toHaveValue("");
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);

    expect(await screen.findByRole("status")).toHaveTextContent("Added to the follow-up list.");
    expect(apiFetch).toHaveBeenCalledWith("/follow-ups", {
      method: "POST",
      body: JSON.stringify({
        householdId: "h-#05-123",
        visitId: "v-#05-123",
        note: "Bring the booklet",
        dueDate: null,
      }),
    });
    // Listed now, so it has left this list.
    expect(await screen.findByText("Nothing is waiting.")).toBeInTheDocument();
  });

  it("re-reads from the top with the search kept", async () => {
    const user = userEvent.setup();
    let added = false;
    serve(
      () =>
        page([
          ...(added ? [] : [row("#05-12", { name: "Mr Tan" })]),
          row("#05-13", { name: "Mrs Tan" }),
          row("#07-34", { name: "Mdm Lim" }),
        ]),
      () => {
        added = true;
      },
    );
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.type(searchBox(), "tan");
    expect(doors()).toEqual(["#05-12", "#05-13"]);

    const [first] = screen.getAllByRole("button", { name: "Add to list" });
    if (!first) throw new Error("no Add to list");
    await user.click(first);
    const sheet = within(screen.getByRole("dialog", { name: "Add to the follow-up list, #05-12" }));
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);

    expect(await screen.findByRole("status")).toHaveTextContent("Added to the follow-up list.");
    await waitFor(() => {
      expect(doors()).toEqual(["#05-13"]);
    });
    expect(searchBox()).toHaveValue("tan");
    expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=0");
  });

  it("puts the action beside the row, never inside its link", async () => {
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    const button = await screen.findByRole("button", { name: "Add to list" });
    expect(button.closest("a")).toBeNull();
  });

  it("closes without a request on Cancel", async () => {
    const user = userEvent.setup();
    serveRows([row("#05-123")]);
    render(<AttentionList />);
    await user.click(await screen.findByRole("button", { name: "Add to list" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(apiFetch).not.toHaveBeenCalledWith("/follow-ups", expect.anything());
  });
});

/* A door that leaves the list after Add to list is replaced, where it was,
   by what the sheet said, which takes focus (#300). */
describe("a door that leaves the list (#300)", () => {
  const three = [row("#05-12"), row("#05-13"), row("#06-01")];

  /* The add is answered at once; the re-read after it waits for the test. */
  function serveAdd(after: HouseholdAttention[]) {
    const reread = held();
    let added = false;
    serve(
      () => (added ? reread.promise : page(three)),
      () => {
        added = true;
      },
    );
    return { reread, answer: () => reread.answer(page(after)) };
  }

  async function addAt(user: ReturnType<typeof userEvent.setup>, index: number, byKey = true) {
    const adds = await screen.findAllByRole("button", { name: "Add to list" });
    const opener = at(adds, index);
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener, { detail: 1 });
    const sheet = within(screen.getByRole("dialog"));
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    return opener;
  }

  it("ends on the message in the row's place, as a row of one cell, after the sheet gave focus back", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 2)]);
    render(<AttentionList />);
    const opener = await addAt(user, 1);

    // The premise: the sheet closed with the row still there, so focus went to its opener.
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });

    await answer();
    const line = await screen.findByText("Added to the follow-up list.");
    expect(line).toHaveFocus();
    expect(line).toHaveAttribute("role", "status");
    const cell = line.closest("td");
    expect(cell).toHaveAttribute("colspan", "6");
    const tr = cell?.closest("tr");
    expect(tr?.previousElementSibling).toHaveTextContent("#05-12");
    expect(tr?.nextElementSibling).toHaveTextContent("#06-01");
    expect(doors()).toEqual(["#05-12", "#06-01"]);

    await user.keyboard("{Enter}");
    expect(apiFetch.mock.calls.filter((call) => methodOf(call) === "POST")).toHaveLength(1);
  });

  it("puts the message last when the last door was added", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 1)]);
    render(<AttentionList />);
    await addAt(user, 2);
    await answer();
    const line = await screen.findByText("Added to the follow-up list.");
    expect(line.closest("tr")?.nextElementSibling).toBeNull();
  });

  it("is drawn above the empty line when the last door goes", async () => {
    const user = userEvent.setup();
    const reread = held();
    let added = false;
    serve(
      () => (added ? reread.promise : page([row("#05-12")])),
      () => {
        added = true;
      },
    );
    render(<AttentionList />);
    await addAt(user, 0);
    await reread.answer(page([]));
    const line = await screen.findByText("Added to the follow-up list.");
    expect(line).toHaveFocus();
    expect(line.parentElement?.nextElementSibling).toHaveTextContent("Nothing is waiting.");
  });

  it("is drawn in place, and takes focus, after a tap", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 2)]);
    render(<AttentionList />);
    await addAt(user, 1, false);
    await answer();
    const line = await screen.findByText("Added to the follow-up list.");
    expect(doors()).toEqual(["#05-12", "#06-01"]);
    expect(line.closest("tr")?.previousElementSibling).toHaveTextContent("#05-12");
    // D-350-1: the sheet opened from the row took focus and owes it back, tap or key.
    expect(line).toHaveFocus();
  });

  it("goes when the search changes", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 2)]);
    render(<AttentionList />);
    await addAt(user, 1);
    await answer();
    await screen.findByText("Added to the follow-up list.");
    await user.type(searchBox(), "0");
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
  });

  it("goes when the block changes", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 2)]);
    render(<AttentionList />);
    await addAt(user, 1);
    await answer();
    await screen.findByText("Added to the follow-up list.");
    await blocksListed();
    await user.selectOptions(blockPicker(), "Blk 125");
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
  });

  it("Cancel on the sheet with an earlier message showing returns to Add to list", async () => {
    const user = userEvent.setup();
    const { answer } = serveAdd([at(three, 0), at(three, 2)]);
    render(<AttentionList />);
    await addAt(user, 1);
    await answer();
    await screen.findByText("Added to the follow-up list.");

    const adds = screen.getAllByRole("button", { name: "Add to list" });
    await pressByKey(user, at(adds, 0));
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(adds[0]).toHaveFocus();
    });
    expect(screen.queryByText("Added to the follow-up list.")).not.toBeInTheDocument();
  });

  it("takes focus from a Show more pressed earlier whose page never came", async () => {
    const user = userEvent.setup();
    const first = Array.from({ length: 50 }, (_, index) =>
      row(`#${String(index).padStart(2, "0")}-01`),
    );
    const next = held();
    const reread = held();
    let added = false;
    serve(
      (query) =>
        query.get("offset") !== "0" ? next.promise : added ? reread.promise : page(first, 51),
      () => {
        added = true;
      },
    );
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #00-01"));
    // Show more is pressed by key and its page is left out, still noted.
    await pressByKey(user, screen.getByRole("button", { name: "Show more (50 of 51)" }));
    await focusDropped();

    const adds = await screen.findAllByRole("button", { name: "Add to list" });
    await pressByKey(user, at(adds, 1));
    const sheet = within(screen.getByRole("dialog"));
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    await reread.answer(page([...first.slice(0, 1), ...first.slice(2)], 50));
    const line = await screen.findByText("Added to the follow-up list.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
  });

  it("is replaced by an end line on the last page of Show more, which takes focus and does not scroll", async () => {
    const user = userEvent.setup();
    const first = Array.from({ length: 50 }, (_, index) =>
      row(`#${String(index).padStart(2, "0")}-01`),
    );
    const next = held();
    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    serve((query) => (query.get("offset") === "0" ? page(first, 51) : next.promise));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #00-01"));
    await pressByKey(user, screen.getByRole("button", { name: "Show more (50 of 51)" }));
    await focusDropped();

    await next.answer(page([row("#99-01")], 51));
    const end = await screen.findByText("All 51 are shown.");
    expect(end).toHaveFocus();
    expect(screen.queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });
});

describe("the table's sort (#283)", () => {
  const four = [row("#05-12"), row("#05-13"), row("#06-01"), row("#07-02")];
  const head = (name: string) => screen.getByRole("columnheader", { name: new RegExp(name) });

  it("shows the order asked for on its head, and the default as the longest waiting", async () => {
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    expect(head("Last visit")).toHaveAttribute("aria-sort", "ascending");
    expect(head("Door")).toHaveAttribute("aria-sort", "none");
    expect(head("Interest")).toHaveAttribute("aria-sort", "none");
    expect(screen.queryByText(/^Sorted by/)).not.toBeInTheDocument();
  });

  it("reads the sort from the address, asks the server for it and shows it", async () => {
    searchParams.value = new URLSearchParams("sort=interest");
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    expect(listRequests()).toEqual(["/households/attention?limit=50&offset=0&sort=interest"]);
    expect(head("Interest")).toHaveAttribute("aria-sort", "descending");
    expect(head("Last visit")).toHaveAttribute("aria-sort", "none");
  });

  it("writes a pressed head to the address and reads the list again from the first page", async () => {
    const user = userEvent.setup();
    serveRows(four);
    const { rerender } = render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    await user.click(within(head("Door")).getByRole("button"));
    expect(address()).toBe("/admin/attention?sort=door");
    follow(rerender);
    await waitFor(() => {
      expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=0&sort=door");
    });
    expect(head("Door")).toHaveAttribute("aria-sort", "ascending");
  });

  it("turns Last visit between the longest waiting and the newest", async () => {
    const user = userEvent.setup();
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    await user.click(within(head("Last visit")).getByRole("button"));
    expect(address()).toBe("/admin/attention?sort=recent");
    expect(head("Last visit")).toHaveAttribute("aria-sort", "descending");

    await user.click(within(head("Last visit")).getByRole("button"));
    expect(address()).toBe("/admin/attention");
  });

  it("keeps the block and the toggle when a head is pressed, and the sort when they change", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    await user.click(within(head("Interest")).getByRole("button"));
    expect(address()).toBe(`/admin/attention?blockId=${BLOCK_B}&sort=interest`);
    await user.click(screen.getByRole("button", { name: "Include medium interest" }));
    expect(address()).toBe(
      `/admin/attention?blockId=${BLOCK_B}&minimumInterest=medium&sort=interest`,
    );
  });

  it("keeps the next page in the order asked for, from the rows already read", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("sort=door");
    serveRows([row("#05-12"), row("#05-13")], 4);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    await user.click(screen.getByRole("button", { name: "Show more (2 of 4)" }));
    await waitFor(() => {
      expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=2&sort=door");
    });
  });

  it("says, where there is no table, that the list is sorted, and goes back to the default", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams("sort=recent");
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    expect(screen.getByText(/^Sorted by newest last visit\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Longest waiting first" }));
    expect(address()).toBe("/admin/attention");
  });

  it("makes every head a real column head", async () => {
    serveRows(four);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent.replace(/[▲▼]/, "")),
    ).toEqual(["Door", "Name", "Interest", "Last visit", "Visits", "Add to list"]);
    for (const name of ["Door", "Interest", "Last visit"]) {
      expect(within(head(name)).getByRole("button")).toBeInTheDocument();
    }
  });
});

describe("the door in the table (#283)", () => {
  it("opens the household's history in the panel, and stays a link to its page as a card", async () => {
    const user = userEvent.setup();
    serveRows([row("#05-12", { name: "Mr Tan" })]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    expect(screen.getByRole("link")).toHaveAttribute("href", "/households/h-#05-12");
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    const panel = screen.getByRole("dialog", { name: "History of Blk 123 · #05-12" });
    expect(panel).toHaveAttribute("data-household", "h-#05-12");
  });

  it("reads the list again from the first page when something changed in the panel", async () => {
    const user = userEvent.setup();
    serveRows([row("#05-12")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    const before = listRequests().length;

    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(listRequests()).toHaveLength(before + 1);
    });
    expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=0");
  });

  it("sends focus back to the search when the door has left the list, and to the door otherwise", async () => {
    const user = userEvent.setup();
    let rows = [row("#05-12"), row("#05-13")];
    serve(() => page(rows));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));

    // Still listed: nothing is named, so focus goes back to the door.
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "History for Blk 123 · #05-12" })).toHaveFocus();

    // Listed from inside the panel: the row is gone after the re-read.
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    rows = [row("#05-13")];
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "History for Blk 123 · #05-12" })).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(searchBox()).toHaveFocus();
  });
});

/* An Add to list that saved, then a re-read that failed: the row says so (D-315-5). */
describe("a saved Add to list whose re-read fails (#315)", () => {
  let scrollBy: MockInstance<Window["scrollBy"]>;

  const three = [row("#05-12"), row("#05-13"), row("#06-01")];
  const SAID = "Added to the follow-up list. What is shown may be out of date.";

  beforeEach(() => {
    scrollBy = linesPushDown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /* Each add saves at once; every read after the first is held for the test. */
  function serveAdds(saves = true) {
    const rereads: ReturnType<typeof held>[] = [];
    let added = 0;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        if (!saves) return Promise.reject(new TypeError("offline"));
        added += 1;
        return Promise.resolve({});
      }
      if (path === "/blocks?limit=100") return Promise.resolve(BLOCKS);
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      if (added === 0) return Promise.resolve(page(three));
      const reread = held();
      rereads.push(reread);
      return reread.promise;
    });
    return rereads;
  }

  async function addAt(user: ReturnType<typeof userEvent.setup>, index: number, byKey = true) {
    const adds = await screen.findAllByRole("button", { name: "Add to list" });
    const opener = at(adds, index);
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener, { detail: 1 });
    const sheet = within(screen.getByRole("dialog"));
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    return opener;
  }

  it("says it in the cell just above the button, a plain line, its width contained in a table", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    const opener = await addAt(user, 1);
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    await rereads[0]?.refuse(new TypeError("offline"));

    const line = await screen.findByText(SAID);
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
    const cell = line.closest("td");
    expect(cell).toContainElement(opener);
    expect(line.compareDocumentPosition(opener) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.parentElement).toHaveClass("list-table:[contain:inline-size]");
    // The row, and its button, stay as read, and the list says it too.
    expect(doors()).toEqual(["#05-12", "#05-13", "#06-01"]);
    expect(opener).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("What is shown may be out of date.");
  });

  it("keeps the pressed button where it was, and the rows above shift up, while the member is at it after a tap", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    await addAt(user, 0, false);
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    await rereads[0]?.refuse(new TypeError("offline"));

    await screen.findByText(SAID);
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("moves nothing once focus has moved on", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    await addAt(user, 0, false);
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    screen.getByRole("searchbox").focus();
    await rereads[0]?.refuse(new TypeError("offline"));

    await screen.findByText(SAID);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the first row's line when a second is added, and says both after the next failure", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    await addAt(user, 0);
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    await rereads[0]?.refuse(new TypeError("offline"));
    await screen.findByText(SAID);

    await addAt(user, 1);
    expect(screen.getAllByText(SAID)).toHaveLength(1);
    await waitFor(() => {
      expect(rereads).toHaveLength(2);
    });
    await rereads[1]?.refuse(new TypeError("offline"));
    await waitFor(() => {
      expect(screen.getAllByText(SAID)).toHaveLength(2);
    });
  });

  it("goes with the next whole read, whose row leaves with its sentence", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    await addAt(user, 1);
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    await rereads[0]?.refuse(new TypeError("offline"));
    await screen.findByText(SAID);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(rereads).toHaveLength(2);
    });
    await rereads[1]?.answer(page([at(three, 0), at(three, 2)]));
    await screen.findByText("Loaded.");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(screen.getByText("Added to the follow-up list.")).toBeInTheDocument();
  });

  it("goes with a whole read that keeps the row", async () => {
    const user = userEvent.setup();
    const rereads = serveAdds();
    render(<AttentionList />);
    await addAt(user, 1);
    await waitFor(() => {
      expect(rereads).toHaveLength(1);
    });
    await rereads[0]?.refuse(new TypeError("offline"));
    await screen.findByText(SAID);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(rereads).toHaveLength(2);
    });
    await rereads[1]?.answer(page(three));
    await screen.findByText("Loaded.");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(doors()).toEqual(["#05-12", "#05-13", "#06-01"]);
  });

  it("says nothing when the save itself failed", async () => {
    const user = userEvent.setup();
    serveAdds(false);
    render(<AttentionList />);
    const adds = await screen.findAllByRole("button", { name: "Add to list" });
    fireEvent.click(at(adds, 0));
    const sheet = within(screen.getByRole("dialog"));
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    await user.click(sheet.getByRole("button", { name: "Add to list" }));
    // The sheet says it failed; the list was never read again, so nothing is out of date.
    await screen.findByRole("alert");
    expect(screen.queryByText(/What is shown may be out of date/)).toBeNull();
  });
});

/* Focus is on the page as the read fails, as a tap on blank page leaves it. */
describe("whose press a failed re-read gives focus back to (#355)", () => {
  /* The list once, then a read held for the test after each change. */
  function serveOnce() {
    const reread = held();
    let reads = 0;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.resolve({});
      if (path === "/blocks?limit=100") return Promise.resolve(BLOCKS);
      if (path.startsWith("/sessions?")) return Promise.resolve({ data: [] });
      reads += 1;
      return reads === 1 ? Promise.resolve(page([row("#05-12")])) : reread.promise;
    });
    return reread;
  }

  async function failsOnBlankPage(
    user: ReturnType<typeof userEvent.setup>,
    reread: ReturnType<typeof held>,
  ) {
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(listRequests()).toHaveLength(2);
    });
    await user.click(document.body);
    expect(document.body).toHaveFocus();
    await reread.refuse(new TypeError("offline"));
    expect(screen.getByText(/^Could not load the list\./)).toBeInTheDocument();
  }

  it("is Add to list when its save was first refused for a blank note", async () => {
    const user = userEvent.setup();
    const reread = serveOnce();
    render(<AttentionList />);
    const opener = await screen.findByRole("button", { name: "Add to list" });
    await user.click(opener);
    const sheet = within(screen.getByRole("dialog"));
    const add = sheet.getByRole("button", { name: "Add to list" });
    await waitFor(() => {
      expect(add).toBeEnabled();
    });
    await user.click(add);
    await user.click(
      within(await screen.findByRole("alertdialog", { name: "Not saved" })).getByRole("button", {
        name: "OK",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
    await user.click(add);
    await failsOnBlankPage(user, reread);
    expect(opener).toHaveFocus();
  });

  it("is not an Add to list that was cancelled before a change in the panel", async () => {
    const user = userEvent.setup();
    const reread = serveOnce();
    render(<AttentionList />);
    await user.click(await screen.findByRole("button", { name: "Add to list" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "History for Blk 123 · #05-12" }));
    await user.click(screen.getByRole("button", { name: "Change something" }));
    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    await failsOnBlankPage(user, reread);
    expect(document.body).toHaveFocus();
  });
});

/* A sort is read from the server, so the rows change in the answer's commit, not at the press
   (#351). Rows are 100 tall from `listTop`, read from the DOM; `scrollBy` takes the page with it. */
describe("a sort change (#351)", () => {
  const four = [row("#05-12"), row("#05-13"), row("#06-01"), row("#07-02")];
  const reversed = [...four].reverse();
  const head = (name: string) =>
    within(screen.getByRole("columnheader", { name: new RegExp(name) })).getByRole("button");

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

  /* Every sort is answered by the test, in `reads`; the default order is answered at once. */
  function serveSorts(first: HouseholdAttention[] = four) {
    const reads = new Map<string, ReturnType<typeof held>>();
    serve((query) => {
      const sort = query.get("sort");
      if (sort === null || query.get("offset") !== "0") return page(first);
      const read = held();
      reads.set(sort, read);
      return read.promise;
    });
    return reads;
  }

  async function shown(listTop: number) {
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
    return model(listTop);
  }

  async function requested(reads: Map<string, ReturnType<typeof held>>, sort: string) {
    await waitFor(() => {
      expect(reads.has(sort)).toBe(true);
    });
    const read = reads.get(sort);
    if (read === undefined) throw new Error("not asked for");
    return read;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty("overflow-anchor");
  });

  it("scrolls nothing at the press, and brings the new first row into view when the answer lands", async () => {
    const user = userEvent.setup();
    const reads = serveSorts();
    const { scroll } = await shown(-150);

    await pressByKey(user, head("Door"));
    const read = await requested(reads, "door");
    expect(doors()).toEqual(["#05-12", "#05-13", "#06-01", "#07-02"]);
    expect(scroll).not.toHaveBeenCalled();

    await read.answer(page(reversed));
    expect(doors()).toEqual(["#07-02", "#06-01", "#05-13", "#05-12"]);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
    expect(head("Door")).toHaveFocus();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("scrolls nothing when the list begins in view", async () => {
    const reads = serveSorts();
    const { scroll } = await shown(100);

    fireEvent.click(head("Interest"));
    await (await requested(reads, "interest")).answer(page(reversed));
    expect(doors()).toEqual(["#07-02", "#06-01", "#05-13", "#05-12"]);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("scrolls once, for the newest answer, when a second sort is pressed before the first lands", async () => {
    const reads = serveSorts();
    const { scroll } = await shown(-150);

    fireEvent.click(head("Door"));
    const door = await requested(reads, "door");
    fireEvent.click(head("Interest"));
    const interest = await requested(reads, "interest");

    await door.answer(page(reversed));
    expect(scroll).not.toHaveBeenCalled();
    await interest.answer(page([at(four, 1), at(four, 0), at(four, 2), at(four, 3)]));
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("scrolls nothing for a sort undone before its answer, as the rows never changed", async () => {
    const reads = serveSorts();
    const { scroll } = await shown(-150);

    fireEvent.click(head("Door"));
    const door = await requested(reads, "door");
    // Last visit after Door is the longest waiting again: the default, read at once.
    fireEvent.click(head("Last visit"));
    await waitFor(() => {
      expect(listRequests().at(-1)).toBe("/households/attention?limit=50&offset=0");
    });
    await door.answer(page(reversed));

    expect(doors()).toEqual(["#05-12", "#05-13", "#06-01", "#07-02"]);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("leaves a block and a toggle to the browser, though their answers reorder", async () => {
    const user = userEvent.setup();
    // The toggle's request carries the block too, so it is checked first.
    const swapped = [at(four, 1), at(four, 0), at(four, 2), at(four, 3)];
    serve((query) =>
      page(query.has("minimumInterest") ? swapped : query.has("blockId") ? reversed : four),
    );
    const { scroll } = await shown(-150);
    await blocksListed();

    await user.selectOptions(blockPicker(), BLOCK_B);
    await waitFor(() => {
      expect(doors()).toEqual(["#07-02", "#06-01", "#05-13", "#05-12"]);
    });
    await user.click(screen.getByRole("button", { name: "Include medium interest" }));
    await waitFor(() => {
      expect(listRequests().at(-1)).toContain("minimumInterest=medium");
      expect(doors()).toEqual(["#05-13", "#05-12", "#06-01", "#07-02"]);
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("leaves Show more to the browser", async () => {
    const user = userEvent.setup();
    serve((query) =>
      query.get("offset") === "2"
        ? page([row("#08-01"), row("#08-02")], 4)
        : page(four.slice(0, 2), 4),
    );
    const { scroll } = await shown(-150);
    await user.click(screen.getByRole("button", { name: "Show more (2 of 4)" }));
    await waitFor(() => {
      expect(doors()).toHaveLength(4);
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("scrolls nothing and leaves anchoring alone when the sort read fails", async () => {
    const reads = serveSorts();
    const { scroll } = await shown(-150);

    fireEvent.click(head("Door"));
    await (await requested(reads, "door")).refuse(new TypeError("Failed to fetch"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(scroll).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  describe("after Add to list", () => {
    async function listed() {
      const user = userEvent.setup();
      const reads = new Map<string, ReturnType<typeof held>>();
      const reread = held();
      let added = false;
      serve(
        (query) => {
          const sort = query.get("sort");
          if (sort !== null) {
            const read = held();
            reads.set(sort, read);
            return read.promise;
          }
          return added ? reread.promise : page(four);
        },
        () => {
          added = true;
        },
      );
      const { scroll } = await shown(-150);
      const [first] = screen.getAllByRole("button", { name: "Add to list" });
      if (first === undefined) throw new Error("no Add to list");
      await user.click(first);
      const sheet = within(screen.getByRole("dialog"));
      await user.type(sheet.getByLabelText("What should the next visit do?"), "Bring the booklet");
      const add = sheet.getByRole("button", { name: "Add to list" });
      await waitFor(() => {
        expect(add).toBeEnabled();
      });
      await user.click(add);
      return { reads, reread, scroll };
    }

    it("scrolls nothing for the reload, though it reorders", async () => {
      const { reread, scroll } = await listed();
      await reread.answer(page([at(four, 3), at(four, 2), at(four, 1)]));
      await screen.findByText("Added to the follow-up list.");
      expect(scroll).not.toHaveBeenCalled();
    });

    it("has its sentence gone in the commit of the press on a head", async () => {
      const { reread } = await listed();
      await reread.answer(page(four.slice(1)));
      await screen.findByText("Added to the follow-up list.");

      fireEvent.click(head("Door"));
      expect(screen.queryByText("Added to the follow-up list.")).toBeNull();
    });
  });
});

describe("Longest waiting first on cards (#351)", () => {
  const SAID = "Sorted by longest waiting.";
  const two = [row("#05-12"), row("#05-13")];

  async function opened(rows = two, total = rows.length) {
    searchParams.value = new URLSearchParams("sort=interest");
    window.history.replaceState(NEXT, "", "/admin/attention?sort=interest");
    serveRows(rows, total);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
  }
  const button = () => screen.getByRole("button", { name: "Longest waiting first" });
  const head = (name: string) =>
    within(screen.getByRole("columnheader", { name: new RegExp(name) })).getByRole("button");

  it("says what the list is sorted by, in place of the button, and gives it the focus by key", async () => {
    const user = userEvent.setup();
    await opened();
    await pressByKey(user, button());
    expect(address()).toBe("/admin/attention");
    const words = await screen.findByText(SAID);
    expect(words).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Longest waiting first" })).toBeNull();
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    await opened();
    expect(document.body).toHaveFocus();
    fireEvent.click(button());
    const words = await screen.findByText(SAID);
    expect(words).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("takes the words away with the next block, toggle, search, sort or Clear filters", async () => {
    const user = userEvent.setup();
    await opened();
    await blocksListed();
    const press = async () => {
      await user.click(button());
      await screen.findByText(SAID);
    };

    await press();
    await user.selectOptions(blockPicker(), BLOCK_B);
    expect(screen.queryByText(SAID)).toBeNull();

    await user.click(head("Door"));
    await press();
    await user.click(screen.getByRole("button", { name: "Include medium interest" }));
    expect(screen.queryByText(SAID)).toBeNull();

    // Back to the default sort is the address the words were said at: they must not return.
    await user.click(head("Door"));
    await press();
    await user.click(head("Door"));
    expect(screen.queryByText(SAID)).toBeNull();
    await user.click(head("Last visit"));
    expect(screen.queryByText(SAID)).toBeNull();

    await user.click(head("Door"));
    await press();
    await user.type(searchBox(), "1");
    expect(screen.queryByText(SAID)).toBeNull();

    await user.click(head("Door"));
    await press();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByText(SAID)).toBeNull();
  });

  it("keeps the words through the answer and Show more", async () => {
    const user = userEvent.setup();
    await opened(two, 4);
    await user.click(button());
    await screen.findByText(SAID);
    await user.click(await screen.findByRole("button", { name: /^Show more/ }));
    await waitFor(() => {
      expect(listRequests().at(-1)).toContain("offset=2");
    });
    expect(screen.getByText(SAID)).toBeInTheDocument();
  });
});

describe("Filters cleared (#365)", () => {
  const CLEARED = "Filters cleared.";
  const clearedWords = () => screen.getByText(CLEARED).closest("[data-hold]");
  const clearButton = () => screen.getByRole("button", { name: "Clear filters" });
  const head = (name: string) =>
    within(screen.getByRole("columnheader", { name: new RegExp(name) })).getByRole("button");

  async function opened(query: string) {
    searchParams.value = new URLSearchParams(query);
    window.history.replaceState(NEXT, "", `/admin/attention?${query}`);
    serveRows([row("#05-12"), row("#07-34")]);
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #05-12"));
  }

  it("with only a search term, takes focus by key and sends nothing", async () => {
    const user = userEvent.setup();
    await opened("");
    await user.type(searchBox(), "0734");
    replaceState.mockClear();
    apiFetch.mockClear();

    await pressByKey(user, clearButton());

    expect(clearedWords()).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(listRequests()).toEqual([]);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("with a block set, keeps the toggle pressed and takes focus", async () => {
    const user = userEvent.setup();
    await opened(`blockId=${BLOCK_B}&minimumInterest=medium`);

    await pressByKey(user, clearButton());

    expect(address()).toBe("/admin/attention?minimumInterest=medium");
    expect(clearedWords()).toHaveFocus();
    expect(screen.getByRole("button", { name: "High interest only" })).toBeInTheDocument();
  });

  it("draws the words after a tap that focused nothing, and takes no focus", async () => {
    await opened(`blockId=${BLOCK_B}`);

    fireEvent.click(clearButton());

    expect(clearedWords()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("keeps the words when only a leading space is typed", async () => {
    const user = userEvent.setup();
    await opened(`blockId=${BLOCK_B}`);
    await user.click(clearButton());
    await screen.findByText(CLEARED);

    await user.type(searchBox(), " ");

    expect(screen.getByText(CLEARED)).toBeInTheDocument();
  });

  it("goes with the toggle, and stays through a sort", async () => {
    const user = userEvent.setup();
    await opened(`blockId=${BLOCK_B}`);
    await user.click(clearButton());
    await screen.findByText(CLEARED);

    await user.click(head("Door"));
    expect(screen.getByText(CLEARED)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Include medium interest" }));
    expect(screen.queryByText(CLEARED)).toBeNull();
  });

  it("forgets a Show more press, so its overtaken page does not take focus", async () => {
    const user = userEvent.setup();
    const late = held();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    window.history.replaceState(NEXT, "", `/admin/attention?blockId=${BLOCK_B}`);
    serve((query) => (query.get("offset") === "0" ? page([row("#01-01")], 3) : late.promise));
    render(<AttentionList />);
    await screen.findByText(door("Blk 123, #01-01"));

    await pressByKey(user, screen.getByRole("button", { name: "Show more (1 of 3)" }));
    await waitFor(() => {
      expect(listRequests()).toHaveLength(2);
    });
    await focusDropped();
    fireEvent.click(clearButton());

    expect(await screen.findByRole("button", { name: "Show more (1 of 3)" })).toBeEnabled();
    expect(document.body).toHaveFocus();
  });
});

describe("The empty line while a read is out (#371)", () => {
  const WAITING = "Nothing is waiting.";
  const MATCHES = "Nothing here matches those filters.";

  /* A read for a block answers empty at once; one for none waits. */
  function blockEmptyUnfilteredHeld() {
    const unfiltered = held();
    serve((query) => (query.get("blockId") === null ? unfiltered.promise : page([])));
    return unfiltered;
  }

  it("keeps the matches line after Clear filters until the new rows land", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    const unfiltered = blockEmptyUnfilteredHeld();
    render(<AttentionList />);
    expect(await screen.findByText(MATCHES)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      expect(listRequests()).toHaveLength(2);
    });
    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WAITING)).toBeNull();

    await unfiltered.answer(page([row("#05-12")]));
    expect(await screen.findByText(door("Blk 123, #05-12"))).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("keeps the matches line on picking All blocks, then says nothing is waiting once an unfiltered read lands empty", async () => {
    const user = userEvent.setup();
    searchParams.value = new URLSearchParams(`blockId=${BLOCK_B}`);
    const unfiltered = blockEmptyUnfilteredHeld();
    render(<AttentionList />);
    await screen.findByText(MATCHES);
    await blocksListed();

    await user.selectOptions(blockPicker(), "");
    await waitFor(() => {
      expect(listRequests()).toHaveLength(2);
    });
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByText(MATCHES)).toBeInTheDocument();

    await unfiltered.answer(page([]));
    expect(await screen.findByText(WAITING)).toBeInTheDocument();
    expect(screen.queryByText(MATCHES)).toBeNull();
  });

  it("says nothing matches at once when an unfiltered read came back empty", async () => {
    const user = userEvent.setup();
    serve((query) => (query.get("blockId") === null ? page([]) : held().promise));
    render(<AttentionList />);
    expect(await screen.findByText(WAITING)).toBeInTheDocument();
    await blocksListed();

    await user.selectOptions(blockPicker(), BLOCK_B);

    expect(screen.getByText(MATCHES)).toBeInTheDocument();
    expect(screen.queryByText(WAITING)).toBeNull();
  });
});
