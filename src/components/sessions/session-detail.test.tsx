import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionDetail } from "@/components/sessions/session-detail";
import type { OutingSession, SessionBlock, SessionStatus } from "@/generated/types.gen";
import { nextFrame } from "../../../test/next-frame";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

/* The households panel has its own tests; here it only has to be placed and fed. */
vi.mock("@/components/sessions/session-households", () => ({
  SessionHouseholds: ({
    session,
    blocks,
    tick,
    onChanged,
    onCounted,
  }: {
    session: OutingSession;
    blocks: readonly SessionBlock[];
    tick: number;
    onChanged: () => Promise<void>;
    onCounted: (onList: number) => void;
  }) => (
    <>
      <button type="button" onClick={() => void onChanged()}>
        Households panel: {session.status}, read {String(tick)}, blocks{" "}
        {blocks.map((entry) => `${entry.block.name} (${String(entry.visitCount)})`).join(", ")}
      </button>
      {[0, 2].map((count) => (
        <button
          key={count}
          type="button"
          onClick={() => {
            onCounted(count);
          }}
        >
          Read {String(count)} on the list
        </button>
      ))}
    </>
  ),
}));

/* The team panel has its own tests; here it only has to be placed and fed. */
vi.mock("@/components/admin/admin-teams", () => ({
  AdminTeams: ({ status, tick }: { status: string; tick: number }) => (
    <p>
      Teams panel: {status}, read {String(tick)}
    </p>
  ),
}));

const AT = "2026-03-01T00:00:00.000Z";

function session(status: SessionStatus): OutingSession {
  return {
    id: "s1",
    title: "June outing",
    kind: "regular",
    status,
    startedAt: null,
    endedAt: null,
    createdBy: { id: "admin", name: "Admin", image: null },
    createdAt: AT,
  };
}

function sessionBlock(
  id: string,
  name: string,
  options: { visitCount?: number; householdCount?: number; members?: string[] } = {},
): SessionBlock {
  const { visitCount = 0, householdCount = 0, members = [] } = options;
  return {
    block: { id, name, street: "Test Ave", postalCode: null, createdAt: AT },
    visitCount,
    householdCount,
    activeMembers: members.map((memberName, i) => ({
      id: `m${String(i)}`,
      name: memberName,
      image: null,
    })),
  };
}

/* Routed by path: the screen loads the outing and its blocks in parallel. */
/* The block registry is listed as soon as the attach sheet opens. */
const EMPTY_REGISTRY = { data: [], pagination: { limit: 50, offset: 0, total: 0, hasMore: false } };

function serve(status: SessionStatus, blocks: SessionBlock[]) {
  apiFetch.mockImplementation((path: string) =>
    path.endsWith("/blocks")
      ? Promise.resolve(blocks)
      : path.startsWith("/blocks")
        ? Promise.resolve(EMPTY_REGISTRY)
        : Promise.resolve(session(status)),
  );
}

const FAKE_CLOCK: { toFake: ("setTimeout" | "clearTimeout" | "setInterval" | "clearInterval")[] } =
  {
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  };

/* The page's 30 s poll, on a fake clock. */
async function poll(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

/* jsdom paces animation frames and the focus fixup on one interval. Left
   faked, the page's own poll interval keeps it from going idle, and every
   later test would get no frames (D-208-6, R-214); a tick lets it clear. */
afterEach(() => {
  if (vi.isFakeTimers()) vi.advanceTimersByTime(20);
  vi.useRealTimers();
});

describe("SessionDetail", () => {
  it("shows the outing, its status and its blocks", async () => {
    serve("active", [sessionBlock("b1", "123", { visitCount: 4, householdCount: 3 })]);
    render(<SessionDetail sessionId="s1" />);

    expect(await screen.findByText("June outing")).toBeInTheDocument();
    expect(screen.getByText("Running now")).toBeInTheDocument();
    expect(screen.getByText("Blk 123")).toBeInTheDocument();
    // Units visited in this session, never read as the size of the block.
    expect(screen.getByText("3 visited, 4 visits")).toBeInTheDocument();
  });

  it("names the members working a block right now", async () => {
    // Informational: blocks are shared and never locked.
    serve("active", [sessionBlock("b1", "123", { members: ["Alice", "Ben"] })]);
    render(<SessionDetail sessionId="s1" />);

    expect(await screen.findByText(/Alice, Ben\s+here now/)).toBeInTheDocument();
  });

  it("summarises what was recorded once the outing has ended", async () => {
    serve("ended", [
      sessionBlock("b1", "123", { visitCount: 4, householdCount: 3 }),
      sessionBlock("b2", "125", { visitCount: 2, householdCount: 2 }),
    ]);
    render(<SessionDetail sessionId="s1" />);

    expect(await screen.findByText("6 visits recorded across 2 blocks.")).toBeInTheDocument();
  });

  it("counts one visit to one unit on one block in the singular, with no repeat count", async () => {
    serve("ended", [sessionBlock("b1", "123", { visitCount: 1, householdCount: 1 })]);
    render(<SessionDetail sessionId="s1" />);

    expect(await screen.findByText("1 visit recorded across 1 block.")).toBeInTheDocument();
    // Every unit had one knock, so a visit count would only repeat the unit count.
    expect(screen.getByText("1 visited")).toBeInTheDocument();
  });

  it("calls a member working a block with no name on record Someone", async () => {
    const block = sessionBlock("b1", "123");
    serve("active", [{ ...block, activeMembers: [{ id: "m1", name: null, image: null }] }]);
    render(<SessionDetail sessionId="s1" />);

    expect(await screen.findByText(/Someone\s+here now/)).toBeInTheDocument();
  });

  it("offers reopen on an ended outing", async () => {
    serve("ended", []);
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByRole("button", { name: "Reopen session" })).toBeInTheDocument();
  });

  it("warns that a block with no attachment leaves members with nowhere to record", async () => {
    serve("draft", []);
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByText(/Members cannot record anywhere/)).toBeInTheDocument();
  });

  it("says that members need to refresh when a block is added mid-outing", async () => {
    const user = userEvent.setup();
    serve("active", []);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("June outing");

    apiFetch.mockImplementation((path: string) => {
      if (path === "/blocks?limit=50") {
        return Promise.resolve({
          data: [{ id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT }],
          pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
        });
      }
      if (path.endsWith("/blocks")) return Promise.resolve([sessionBlock("b1", "123")]);
      return Promise.resolve(session("active"));
    });

    await user.click(screen.getByRole("button", { name: "Add blocks" }));
    await user.click(await screen.findByRole("button", { name: /Blk 123/ }));
    await user.click(screen.getByRole("button", { name: "Attach 1 block" }));

    expect(
      await screen.findByText(/Members will see it the next time they refresh/),
    ).toBeInTheDocument();
  });

  it("does not promise a refresh on a draft nobody is working", async () => {
    const user = userEvent.setup();
    serve("draft", []);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("June outing");

    apiFetch.mockImplementation((path: string) => {
      if (path === "/blocks?limit=50") {
        return Promise.resolve({
          data: [{ id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT }],
          pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
        });
      }
      if (path.endsWith("/blocks")) return Promise.resolve([sessionBlock("b1", "123")]);
      return Promise.resolve(session("draft"));
    });

    await user.click(screen.getByRole("button", { name: "Add blocks" }));
    await user.click(await screen.findByRole("button", { name: /Blk 123/ }));
    await user.click(screen.getByRole("button", { name: "Attach 1 block" }));

    expect(await screen.findByText("Added.")).toBeInTheDocument();
  });

  it("asks before removing a block, and says what happens to its records", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123", { visitCount: 4, householdCount: 3 })]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByRole("alertdialog", { name: "Remove Blk 123?" })).toBeInTheDocument();
    expect(screen.getByText(/4 visits were recorded here. They are kept/)).toBeInTheDocument();
  });

  it("says plainly when an untouched block is removed", async () => {
    const user = userEvent.setup();
    serve("draft", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText(/no longer see it in the block picker/)).toBeInTheDocument();
  });

  it("removes nothing until the removal is confirmed", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Keep as it is" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("/blocks/b1"), {
      method: "DELETE",
    });
  });

  it("detaches once confirmed", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Remove the block" }));

    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/blocks/b1", { method: "DELETE" });
    });
  });

  it("reports a refused removal", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    apiFetch.mockRejectedValue(
      new ApiRequestError(409, {
        error: { code: "block_in_use", message: "Visits have been recorded on this block." },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Remove the block" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Visits have been recorded on this block.",
    );
  });

  it("copes with a non-Error removal failure", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    apiFetch.mockRejectedValue("boom");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Remove the block" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove that block.");
  });

  it("offers a retry when the outing will not load", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<SessionDetail sessionId="s1" />);

    // The screen's sentence, never the browser's (#194).
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this session.");

    serve("active", []);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("June outing")).toBeInTheDocument();
  });

  it("shows the server's sentence when it refuses the session", async () => {
    apiFetch.mockRejectedValue(
      new ApiRequestError(403, { error: { code: "forbidden", message: "Admins only." } }),
    );
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Admins only.");
  });

  it("says the session is gone, with no Try again, when its first read answers 404", async () => {
    apiFetch.mockRejectedValue(
      new ApiRequestError(404, { error: { code: "not_found", message: "No such session." } }),
    );
    render(<SessionDetail sessionId="s1" />);

    expect(
      await screen.findByText("No such session. It may have been a draft that was deleted."),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No such session.");
    expect(screen.getByRole("heading", { name: "Session" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Sessions/ })).toHaveAttribute(
      "href",
      "/admin/sessions",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  describe("when the draft is deleted while the page is open", () => {
    const NOT_FOUND = new ApiRequestError(404, {
      error: { code: "not_found", message: "No such session." },
    });
    const goneSoon = () => {
      let deleted = false;
      apiFetch.mockImplementation((path: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          deleted = true;
          return Promise.reject(NOT_FOUND);
        }
        if (deleted) return Promise.reject(NOT_FOUND);
        if (path === "/blocks?limit=50") {
          return Promise.resolve({
            data: [{ id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT }],
            pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
          });
        }
        return Promise.resolve(path.endsWith("/blocks") ? [] : session("draft"));
      });
    };

    it("says it is gone as soon as Start answers 404, not at the next poll", async () => {
      const user = userEvent.setup();
      goneSoon();
      render(<SessionDetail sessionId="s1" />);
      await user.click(await screen.findByRole("button", { name: "Start session" }));

      expect(
        await screen.findByText("No such session. It may have been a draft that was deleted."),
      ).toBeInTheDocument();
      expect(screen.queryByText("June outing")).not.toBeInTheDocument();
    });

    it("says it is gone as soon as attaching blocks answers 404", async () => {
      const user = userEvent.setup();
      goneSoon();
      render(<SessionDetail sessionId="s1" />);
      await user.click(await screen.findByRole("button", { name: "Add blocks" }));
      await user.click(await screen.findByRole("button", { name: /Blk 123/ }));
      await user.click(screen.getByRole("button", { name: "Attach 1 block" }));

      expect(
        await screen.findByText("No such session. It may have been a draft that was deleted."),
      ).toBeInTheDocument();
    });

    it("says it is gone on the poll that answers 404, and reads no more", async () => {
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      let deleted = false;
      apiFetch.mockImplementation((path: string) =>
        deleted
          ? Promise.reject(
              new ApiRequestError(404, {
                error: { code: "not_found", message: "No such session." },
              }),
            )
          : Promise.resolve(path.endsWith("/blocks") ? [] : session("draft")),
      );
      render(<SessionDetail sessionId="s1" />);
      await screen.findByText("June outing");

      deleted = true;
      await poll();
      expect(
        screen.getByText("No such session. It may have been a draft that was deleted."),
      ).toBeInTheDocument();
      expect(screen.queryByText("June outing")).not.toBeInTheDocument();
      expect(screen.queryByText(/Teams panel/)).not.toBeInTheDocument();

      const reads = apiFetch.mock.calls.length;
      await poll();
      expect(apiFetch).toHaveBeenCalledTimes(reads);
    });

    it("says nothing, and keeps the page, when a poll fails otherwise", async () => {
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      let failing = false;
      apiFetch.mockImplementation((path: string) =>
        failing
          ? Promise.reject(
              new ApiRequestError(500, { error: { code: "internal", message: "Broke." } }),
            )
          : Promise.resolve(path.endsWith("/blocks") ? [] : session("draft")),
      );
      render(<SessionDetail sessionId="s1" />);
      await screen.findByText("June outing");

      failing = true;
      await poll();
      expect(screen.getByText("June outing")).toBeInTheDocument();
      expect(screen.queryByText(/No such session/)).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("copes with a non-Error load failure", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this session.");
  });

  it("reflects a lifecycle change without a manual refresh", async () => {
    const user = userEvent.setup();
    serve("ended", []);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByRole("button", { name: "Reopen session" });

    apiFetch.mockImplementation((path: string) =>
      path.endsWith("/blocks") ? Promise.resolve([]) : Promise.resolve(session("active")),
    );
    await user.click(screen.getByRole("button", { name: "Reopen session" }));

    expect(await screen.findByText("Running now")).toBeInTheDocument();
  });

  /* Ended or started by another admin, the session moved under the page,
     which went on offering End beside "has already ended" (#226). */
  describe("a press refused because the session moved elsewhere", () => {
    const ENDED = "This session has already ended, so it cannot be ended.";
    const BLOCKS = [sessionBlock("b1", "123", { visitCount: 2, householdCount: 2 })];
    const reads = () => apiFetch.mock.calls.filter(([path]) => path === "/sessions/s1").length;

    it("reads it again, and turns End into Reopen in place, still saying why", async () => {
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      try {
        const user = userEvent.setup();
        serve("active", BLOCKS);
        render(<SessionDetail sessionId="s1" />);
        const end = await screen.findByRole("button", { name: "End session" });
        let reread: (value: unknown) => void = () => undefined;
        apiFetch.mockImplementation((path: string) => {
          if (path === "/sessions/s1/end") {
            return Promise.reject(
              new ApiRequestError(409, { error: { code: "conflict", message: ENDED } }),
            );
          }
          if (path.endsWith("/blocks")) return Promise.resolve(BLOCKS);
          return new Promise((resolve) => {
            reread = resolve;
          });
        });

        await user.click(end);
        await user.click(
          within(screen.getByRole("alertdialog")).getByRole("button", { name: "End session" }),
        );
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent(ENDED);
        await waitFor(() => {
          expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        });
        expect(reads()).toBe(2);
        const before = scrolled.mock.calls.length;

        reread(session("ended"));

        expect(await screen.findByText("Ended")).toBeInTheDocument();
        expect(screen.getByText("2 visits recorded across 1 block.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "End session" })).toBeNull();
        /* The very button End was, so the focus End's confirm gave back
           stays on it (D-90-9), and so does the failure under it. */
        const reopen = screen.getByRole("button", { name: "Reopen session" });
        expect(reopen).toBe(end);
        expect(reopen).toHaveFocus();
        expect(screen.getByRole("alert")).toBe(alert);
        expect(alert).toHaveTextContent(ENDED);
        // The summary drawn above it moved both down.
        expect(scrolled.mock.contexts.slice(before)).toEqual([alert, reopen]);
        // Only the session and its blocks: the panels keep their own beat.
        expect(screen.getByText("Teams panel: ended, read 0")).toBeInTheDocument();
      } finally {
        scrolled.mockRestore();
      }
    });

    it("reads a refused Reopen back as running, offering End", async () => {
      const refusal = "This session is already running, so it cannot be reopened.";
      const user = userEvent.setup();
      serve("ended", BLOCKS);
      render(<SessionDetail sessionId="s1" />);
      const reopen = await screen.findByRole("button", { name: "Reopen session" });
      apiFetch.mockImplementation((path: string) => {
        if (path === "/sessions/s1/reopen") {
          return Promise.reject(
            new ApiRequestError(409, { error: { code: "conflict", message: refusal } }),
          );
        }
        return Promise.resolve(path.endsWith("/blocks") ? BLOCKS : session("active"));
      });

      await user.click(reopen);

      expect(await screen.findByText("Running now")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "End session" })).toBe(reopen);
      expect(screen.queryByText(/visits recorded across/)).toBeNull();
      expect(screen.getByRole("alert")).toHaveTextContent(refusal);
      expect(screen.getByText("Teams panel: active, read 0")).toBeInTheDocument();
    });

    it("leaves the page as it is when the press never reached the server", async () => {
      const user = userEvent.setup();
      serve("draft", BLOCKS);
      render(<SessionDetail sessionId="s1" />);
      const start = await screen.findByRole("button", { name: "Start session" });
      apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));

      await user.click(start);

      expect(await screen.findByRole("alert")).toHaveTextContent("Could not do that.");
      expect(reads()).toBe(1);
      expect(screen.getByText("Draft")).toBeInTheDocument();
    });

    /* The session moves again while the page is open: what was said or
       opened for the action before belongs to it, not to the one the poll
       now draws. */
    describe("and moves again before the poll", () => {
      it("drops the sentence once it no longer names what is shown, scrolling nothing", async () => {
        vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
        const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
        try {
          const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
          let status: SessionStatus = "active";
          apiFetch.mockImplementation((path: string) =>
            path === "/sessions/s1/end"
              ? Promise.reject(
                  new ApiRequestError(409, { error: { code: "conflict", message: ENDED } }),
                )
              : Promise.resolve(path.endsWith("/blocks") ? BLOCKS : session(status)),
          );
          render(<SessionDetail sessionId="s1" />);
          const end = await screen.findByRole("button", { name: "End session" });

          // Ended by another admin while this page was open.
          status = "ended";
          await user.click(end);
          await user.click(
            within(screen.getByRole("alertdialog")).getByRole("button", { name: "End session" }),
          );
          expect(await screen.findByText("Ended")).toBeInTheDocument();
          expect(screen.getByRole("alert")).toHaveTextContent(ENDED);
          const before = scrolled.mock.calls.length;

          // And reopened by them.
          status = "active";
          await poll();

          expect(screen.getByText("Running now")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "End session" })).toBe(end);
          expect(screen.queryByRole("alert")).not.toBeInTheDocument();
          // Left wherever the admin had scrolled to (D-213-3).
          expect(scrolled).toHaveBeenCalledTimes(before);
        } finally {
          scrolled.mockRestore();
        }
      });

      /* Read back as it was, a draft, the clash was left armed for the next
         change: the poll drew End under it and scrolled down to it. */
      it("drops a clash's sentence once the session is started elsewhere, scrolling nothing", async () => {
        vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
        const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
        try {
          const clash =
            "Another session is already active. End it before starting or reopening this one.";
          const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
          let status: SessionStatus = "draft";
          let blocks = BLOCKS;
          apiFetch.mockImplementation((path: string) =>
            path === "/sessions/s1/start"
              ? Promise.reject(
                  new ApiRequestError(409, {
                    error: { code: "session_already_active", message: clash },
                  }),
                )
              : Promise.resolve(path.endsWith("/blocks") ? blocks : session(status)),
          );
          render(<SessionDetail sessionId="s1" />);
          const start = await screen.findByRole("button", { name: "Start session" });

          // A visit recorded since, so its re-read can be seen to land.
          blocks = [sessionBlock("b1", "123", { visitCount: 3, householdCount: 3 })];
          await user.click(start);
          expect(await screen.findByText("3 visited")).toBeInTheDocument();
          // Its own re-read: still a draft, and still said.
          expect(screen.getByText("Draft")).toBeInTheDocument();
          expect(screen.getByRole("alert")).toHaveTextContent(clash);
          const before = scrolled.mock.calls.length;

          // The other session ended and this one started, by another admin.
          status = "active";
          await poll();

          expect(screen.getByText("Running now")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "End session" })).toBe(start);
          expect(screen.queryByRole("alert")).not.toBeInTheDocument();
          expect(scrolled).toHaveBeenCalledTimes(before);
        } finally {
          scrolled.mockRestore();
        }
      });

      it("never opens End's confirm unasked when the session runs again", async () => {
        vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
        try {
          const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
          let status: SessionStatus = "active";
          apiFetch.mockImplementation((path: string) =>
            Promise.resolve(path.endsWith("/blocks") ? BLOCKS : session(status)),
          );
          render(<SessionDetail sessionId="s1" />);
          await user.click(await screen.findByRole("button", { name: "End session" }));
          expect(screen.getByRole("alertdialog")).toBeInTheDocument();

          // Ended elsewhere with the confirm left open: the poll closes it.
          status = "ended";
          await poll();
          expect(screen.getByRole("button", { name: "Reopen session" })).toBeInTheDocument();
          await waitFor(() => {
            expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
          });

          // Reopened elsewhere.
          status = "active";
          await poll();

          expect(screen.getByRole("button", { name: "End session" })).toBeInTheDocument();
          expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
          expect(apiFetch).not.toHaveBeenCalledWith("/sessions/s1/end", { method: "POST" });
        } finally {
        }
      });
    });
  });

  /* The poll and a refusal's re-read can cross on a slow line: an older
     answer landing last drew "Running now" over a session read since as
     ended (#234). Only the newest read is drawn (D-28-7). */
  describe("reads that cross", () => {
    const ENDED = "This session has already ended, so it cannot be ended.";

    /* Every read of the session is held until the test answers it, in any
       order. Its block is read as it stands when it is sent, with `visits`
       visits to as many units. */
    function serveHeld(refusals: ReadonlyMap<string, string>) {
      const sent: { resolve: (value: OutingSession) => void; reject: (reason: unknown) => void }[] =
        [];
      let visits = 1;
      apiFetch.mockImplementation((path: string) => {
        const refusal = refusals.get(path);
        if (refusal !== undefined) {
          return Promise.reject(
            new ApiRequestError(409, { error: { code: "conflict", message: refusal } }),
          );
        }
        if (path.endsWith("/blocks")) {
          return Promise.resolve([
            sessionBlock("b1", "123", { visitCount: visits, householdCount: visits }),
          ]);
        }
        return new Promise((resolve, reject) => {
          sent.push({ resolve, reject });
        });
      });
      const read = (index: number) => {
        const each = sent[index];
        if (each === undefined) throw new Error(`read ${String(index)} was never sent`);
        return each;
      };
      /* Lets an answer run its course, drawing whatever it sets before the
         test looks. */
      const settled = (answer: () => void) =>
        act(async () => {
          answer();
          await vi.advanceTimersByTimeAsync(0);
        });

      return {
        sent: () => sent.length,
        visits: (count: number) => {
          visits = count;
        },
        answer: (index: number, status: SessionStatus) =>
          settled(() => {
            read(index).resolve(session(status));
          }),
        fail: (index: number, error: unknown) =>
          settled(() => {
            read(index).reject(error);
          }),
      };
    }

    /* Read running with one visit; the poll reads it again with two, held;
       then End is refused, as another admin ended it, and its re-read, with
       three, is held too. */
    async function endRefusedBehindAPoll() {
      const reads = serveHeld(new Map([["/sessions/s1/end", ENDED]]));
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<SessionDetail sessionId="s1" />);
      await waitFor(() => {
        expect(reads.sent()).toBe(1);
      });
      await reads.answer(0, "active");
      const end = screen.getByRole("button", { name: "End session" });
      reads.visits(2);
      await poll();
      reads.visits(3);

      await user.click(end);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "End session" }),
      );
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(ENDED);
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      });
      expect(reads.sent()).toBe(3);
      return { reads, end, alert };
    }

    it("keeps the session ended when the poll's older read of it running lands last", async () => {
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      try {
        const { reads, end, alert } = await endRefusedBehindAPoll();
        await reads.answer(2, "ended");
        expect(screen.getByText("3 visits recorded across 1 block.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Reopen session" })).toBe(end);

        await reads.answer(1, "active");

        expect(screen.getByText("Ended")).toBeInTheDocument();
        expect(screen.queryByText("Running now")).toBeNull();
        expect(screen.getByText("3 visited")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Reopen session" })).toBe(end);
        expect(screen.getByRole("alert")).toBe(alert);
        expect(alert).toHaveTextContent(ENDED);
      } finally {
      }
    });

    /* Counted, the poll's answer ended End's wait for its re-read, and the
       re-read's change to Reopen then dropped "has already ended". */
    it("neither draws the poll's older read that lands first nor ends End's wait on it", async () => {
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      try {
        const { reads, end, alert } = await endRefusedBehindAPoll();
        await reads.answer(1, "active");
        expect(screen.getByText("1 visited")).toBeInTheDocument();
        expect(screen.queryByText("2 visited")).toBeNull();
        expect(screen.getByRole("alert")).toBe(alert);

        await reads.answer(2, "ended");

        expect(screen.getByText("Ended")).toBeInTheDocument();
        expect(screen.getByText("3 visited")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Reopen session" })).toBe(end);
        expect(screen.getByRole("alert")).toBe(alert);
        expect(alert).toHaveTextContent(ENDED);
      } finally {
      }
    });

    /* A poll that comes due while Reopen's re-read is out is skipped; that
       re-read ends the wait, keeping the sentence under End and in view. */
    it("skips a poll while a refused Reopen's re-read is out, and that re-read ends its wait", async () => {
      const RUNNING = "This session is already running, so it cannot be reopened.";
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      try {
        const reads = serveHeld(new Map([["/sessions/s1/reopen", RUNNING]]));
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        render(<SessionDetail sessionId="s1" />);
        await waitFor(() => {
          expect(reads.sent()).toBe(1);
        });
        await reads.answer(0, "ended");
        const reopen = screen.getByRole("button", { name: "Reopen session" });
        // Reopened by another admin, and members record again.
        reads.visits(2);
        await user.click(reopen);
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent(RUNNING);
        expect(reads.sent()).toBe(2);
        await poll();
        expect(reads.sent()).toBe(2);
        const before = scrolled.mock.calls.length;

        await reads.answer(1, "active");

        expect(screen.getByText("Running now")).toBeInTheDocument();
        expect(screen.getByText("2 visited")).toBeInTheDocument();
        const end = screen.getByRole("button", { name: "End session" });
        expect(end).toBe(reopen);
        expect(screen.getByRole("alert")).toBe(alert);
        expect(alert).toHaveTextContent(RUNNING);
        expect(scrolled.mock.contexts.slice(before)).toEqual([alert, end]);
      } finally {
        scrolled.mockRestore();
      }
    });

    it("skips a poll while the first read is out, and says that read's failure", async () => {
      vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
      const reads = serveHeld(new Map());
      render(<SessionDetail sessionId="s1" />);
      await waitFor(() => {
        expect(reads.sent()).toBe(1);
      });
      await poll();
      expect(reads.sent()).toBe(1);

      await reads.fail(0, new TypeError("Failed to fetch"));

      expect(screen.getByText(/Could not load this session\./)).toBeInTheDocument();
    });
  });

  it("does not offer a block the outing already has", async () => {
    const user = userEvent.setup();
    serve("active", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("Blk 123");

    apiFetch.mockImplementation((path: string) => {
      if (path === "/blocks?limit=50") {
        return Promise.resolve({
          data: [
            { id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT },
            { id: "b2", name: "125", street: "Test Ave", postalCode: null, createdAt: AT },
          ],
          pagination: { limit: 50, offset: 0, total: 2, hasMore: false },
        });
      }
      if (path.endsWith("/blocks")) return Promise.resolve([sessionBlock("b1", "123")]);
      return Promise.resolve(session("active"));
    });

    await user.click(screen.getByRole("button", { name: "Add blocks" }));
    expect(await screen.findByRole("button", { name: /Blk 125/ })).toBeInTheDocument();
    // Blk 123 still shows on the outing behind the sheet, never inside it.
    const sheet = screen.getByRole("dialog", { name: "Add blocks" });
    expect(sheet).not.toHaveTextContent("Blk 123");
  });

  it("closes the block sheet without attaching", async () => {
    const user = userEvent.setup();
    serve("active", []);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("June outing");

    await user.click(screen.getByRole("button", { name: "Add blocks" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows the team panel for the outing's state", async () => {
    serve("draft", []);
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByText("Teams panel: draft, read 0")).toBeInTheDocument();
  });

  it("re-reads the team panel on the same poll as the outing", async () => {
    vi.useFakeTimers(FAKE_CLOCK);
    try {
      serve("active", []);
      render(<SessionDetail sessionId="s1" />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText("Teams panel: active, read 0")).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByText("Teams panel: active, read 1")).toBeInTheDocument();
    } finally {
    }
  });
});

describe("a follow-up session", () => {
  function serveKind(kind: "regular" | "follow_up") {
    apiFetch.mockImplementation((path: string) =>
      path.endsWith("/blocks")
        ? Promise.resolve([sessionBlock("b1", "123", { visitCount: 2 })])
        : Promise.resolve({ ...session("draft"), kind }),
    );
  }

  it("says what kind it is and what that means for members", async () => {
    serveKind("follow_up");
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByText("Follow-up")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Members can record any unit in its blocks; a visit at a household on its list marks its follow-up done.",
      ),
    ).toBeVisible();
  });

  it("shows its households to revisit, fed the blocks and their visits", async () => {
    // A block holding this session's visits keeps its last pick (block_in_use).
    serveKind("follow_up");
    render(<SessionDetail sessionId="s1" />);
    expect(
      await screen.findByText(/Households panel: draft, read 0, blocks 123 \(2\)/),
    ).toBeInTheDocument();
  });

  it("reads its blocks again once the households change, since blocks follow them", async () => {
    serveKind("follow_up");
    render(<SessionDetail sessionId="s1" />);
    const calls = () =>
      apiFetch.mock.calls.filter(([path]) => path === "/sessions/s1/blocks").length;
    await screen.findByText(/Households panel/);
    const before = calls();
    await userEvent.click(screen.getByRole("button", { name: /Households panel/ }));
    await waitFor(() => {
      expect(calls()).toBe(before + 1);
    });
  });

  it("shows its blocks read-only, saying they follow the households", async () => {
    serveKind("follow_up");
    render(<SessionDetail sessionId="s1" />);
    expect(await screen.findByText("Blocks follow the households in this session.")).toBeVisible();
    expect(screen.getByText("Blk 123")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add blocks" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("holds Start once nothing picked is on the list, and says why", async () => {
    serveKind("follow_up");
    render(<SessionDetail sessionId="s1" />);
    const start = await screen.findByRole("button", { name: "Start session" });
    // Unread is not refused: the server decides.
    expect(start).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: "Read 0 on the list" }));
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(
      "Every household here is done or off the follow-up list, so members would find nothing to visit. Add households to start it.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Read 2 on the list" }));
    expect(start).toBeEnabled();
    expect(start).not.toHaveAccessibleDescription();
  });

  it("has neither for a door-to-door session", async () => {
    serveKind("regular");
    render(<SessionDetail sessionId="s1" />);
    await screen.findByText("June outing");
    expect(screen.queryByText("Follow-up")).toBeNull();
    expect(screen.queryByText(/Households panel/)).toBeNull();
    expect(screen.queryByText("Blocks follow the households in this session.")).toBeNull();
    expect(screen.getByRole("button", { name: "Add blocks" })).toBeInTheDocument();
  });
});

describe("a read that fails after the page was shown (#301)", () => {
  it("keeps the open sheet and what is ticked in it, and says nothing, when a poll fails", async () => {
    vi.useFakeTimers({ ...FAKE_CLOCK, shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    apiFetch.mockImplementation((path: string) => {
      if (path === "/blocks?limit=50") {
        return Promise.resolve({
          data: [{ id: "b1", name: "123", street: "Test Ave", postalCode: null, createdAt: AT }],
          pagination: { limit: 50, offset: 0, total: 1, hasMore: false },
        });
      }
      return Promise.resolve(path.endsWith("/blocks") ? [] : session("active"));
    });
    render(<SessionDetail sessionId="s1" />);
    await user.click(await screen.findByRole("button", { name: "Add blocks" }));
    await user.click(await screen.findByRole("button", { name: /Blk 123/ }));
    expect(screen.getByRole("button", { name: "Attach 1 block" })).toBeInTheDocument();

    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await poll();

    expect(screen.getByRole("dialog", { name: "Add blocks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Attach 1 block" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the page when the re-read after a change fails, with Try again", async () => {
    const user = userEvent.setup();
    serve("ended", [sessionBlock("b1", "123")]);
    render(<SessionDetail sessionId="s1" />);
    await screen.findByRole("button", { name: "Reopen session" });
    apiFetch.mockImplementation((path: string, init?: { method?: string }) =>
      init?.method === "POST"
        ? Promise.resolve(session("active"))
        : Promise.reject(new TypeError("Failed to fetch")),
    );
    await user.click(screen.getByRole("button", { name: "Reopen session" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Could not load this session. What is shown may be out of date.",
    );
    expect(screen.getByText("Blk 123")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    serve("active", [sessionBlock("b1", "123"), sessionBlock("b2", "125")]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Blk 125")).toBeInTheDocument();
    expect(screen.getByText("Loaded.")).toBeInTheDocument();
  });
});

/* Last in the file on purpose: a fake clock left running by an earlier test
   leaves jsdom no animation frames, so a focus test written here would hang
   (D-208-6, R-214). */
describe("the clocks the tests above faked", () => {
  it("leave later tests their frames and the focus fixup", async () => {
    const { unmount } = render(<button type="button">Probe</button>);
    const probe = screen.getByRole("button", { name: "Probe" });
    await nextFrame();
    probe.focus();
    expect(probe).toHaveFocus();
    probe.setAttribute("disabled", "");
    await nextFrame();
    expect(document.body).toHaveFocus();
    unmount();
  });
});
