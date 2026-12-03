import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { SheetPresence } from "@/components/ui/sheet";
import type { FollowUp, HouseholdHistory } from "@/generated/types.gen";
import type * as ApiClientModule from "@/lib/api-client";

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

function Opener({ onChanged = vi.fn() }: { onChanged?: () => void }) {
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

  it("keeps the history on screen when a read after a change fails", async () => {
    serve((call) =>
      call === 1 ? { ...history, followUps: [owed] } : Promise.reject(new TypeError("offline")),
    );
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByText("Mr Tan")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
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
    contact: null,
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
