import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActiveSessionScreen } from "@/components/sessions/active-session";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { knownSessionKind } from "@/lib/session/known-kind";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

/* What reaches the offline shell's copy (#77). */
const { noteOuting, noteBlock } = vi.hoisted(() => ({ noteOuting: vi.fn(), noteBlock: vi.fn() }));
vi.mock("@/components/sync/local-copy-writer", () => ({
  useLocalCopyWriter: () => ({ noteOuting, noteBlock }),
}));

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

/* Tested on its own; here only that it is given the session and the beat. */
const { listMounted } = vi.hoisted(() => ({ listMounted: vi.fn<(id: string) => void>() }));
vi.mock("@/components/follow-ups/revisit-list", () => ({
  RevisitList: ({
    active,
    tick,
    isAdmin,
  }: {
    active: { session: { id: string } };
    tick: number;
    isAdmin: boolean;
  }) => {
    const first = useRef(active.session.id);
    useEffect(() => {
      listMounted(first.current);
    }, []);
    return <p>{`revisits ${active.session.id} tick ${String(tick)} admin ${String(isAdmin)}`}</p>;
  },
}));

vi.mock("@/components/teams/outing-team", () => ({
  OutingTeam: ({ sessionId, tick }: { sessionId: string; tick: number }) => (
    <p>{`team card ${sessionId} tick ${String(tick)}`}</p>
  ),
}));

const block = (name: string, over: Record<string, unknown> = {}) => ({
  block: { id: `b-${name}`, name, street: "Ang Mo Kio Ave 3", postalCode: null, createdAt: "" },
  visitCount: 0,
  householdCount: 0,
  activeMembers: [],
  ...over,
});

const session = (blocks: unknown[], kind = "regular") => ({
  session: {
    id: "s1",
    title: "March outing",
    kind,
    status: "active",
    startedAt: null,
    endedAt: null,
    createdBy: { id: "u1", name: "Admin", image: null },
    createdAt: "",
  },
  blocks,
});

beforeEach(() => {
  vi.clearAllMocks();
  useRole.mockReturnValue({ userId: "u1", isAdmin: false });
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("no active session", () => {
  it("says so plainly rather than showing an error", async () => {
    // A quiet evening is a normal state, not a failure.
    apiFetch.mockRejectedValue(new ApiRequestError(404, undefined));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("No session is running.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("with blocks", () => {
  it("lists each block for the member to pick", async () => {
    apiFetch.mockResolvedValue(session([block("123"), block("125")]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("Blk 123")).toBeInTheDocument();
    expect(screen.getByText("Blk 125")).toBeInTheDocument();
  });

  it("links each block to its recording screen", async () => {
    apiFetch.mockResolvedValue(session([block("123")]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByRole("link", { name: /Blk 123/ })).toHaveAttribute(
      "href",
      "/blocks/b-123",
    );
  });

  it("shows progress so far", async () => {
    apiFetch.mockResolvedValue(session([block("123", { householdCount: 6, visitCount: 8 })]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("6")).toBeInTheDocument();
    // This session's units, not the block's size.
    expect(screen.getByText("visited in this session")).toBeInTheDocument();
    // Visits only shown when they exceed units, or it is noise.
    expect(screen.getByText("8 visits")).toBeInTheDocument();
  });

  it("hides the visit count when it matches the unit count", async () => {
    apiFetch.mockResolvedValue(session([block("123", { householdCount: 3, visitCount: 3 })]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");
    expect(screen.queryByText("3 visits")).not.toBeInTheDocument();
  });

  it("says who is already working a block, without locking it", async () => {
    /*
     * Blocks are shared. Naming who is here lets a pair split floors; it must
     * not read as "taken".
     */
    apiFetch.mockResolvedValue(
      session([block("123", { activeMembers: [{ id: "u2", name: "Ben", image: null }] })]),
    );
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("Ben here now")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Blk 123/ })).toBeInTheDocument();
  });

  it("falls back to a placeholder for a member with no name", async () => {
    apiFetch.mockResolvedValue(
      session([block("123", { activeMembers: [{ id: "u2", name: null, image: null }] })]),
    );
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("Someone here now")).toBeInTheDocument();
  });

  it("says the same for one unit, with no plural to get wrong", async () => {
    apiFetch.mockResolvedValue(session([block("123", { householdCount: 1, visitCount: 1 })]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("1")).toBeInTheDocument();
    expect(screen.getByText("visited in this session")).toBeInTheDocument();
  });
});

describe("a session with no blocks yet", () => {
  it("explains that an admin can add them mid-outing", async () => {
    apiFetch.mockResolvedValue(session([]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("No blocks yet.")).toBeInTheDocument();
    expect(screen.getByText(/add blocks while the session is running/)).toBeInTheDocument();
  });
});

describe("the team card", () => {
  it("is shown for the running outing", async () => {
    apiFetch.mockResolvedValue(session([block("123")]));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText(/team card s1 tick 1/)).toBeInTheDocument();
  });

  it("is told to re-read whenever the screen does", async () => {
    apiFetch.mockResolvedValue(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText(/tick 1/);
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText(/tick 2/)).toBeInTheDocument();
  });

  it("is absent when no outing is running", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(404, undefined));
    render(<ActiveSessionScreen />);
    await screen.findByText("No session is running.");
    expect(screen.queryByText(/team card/)).not.toBeInTheDocument();
  });
});

describe("refreshing", () => {
  it("picks up a block an admin added", async () => {
    // The contingency path: no one should have to restart the app.
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");

    apiFetch.mockResolvedValueOnce(session([block("123"), block("127")]));
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Blk 127")).toBeInTheDocument();
  });

  /* Disabled while it reads, Refresh loses focus to the page (#233, D-208-6). */
  it("gives focus back to Refresh once the read is drawn", async () => {
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: "Refresh" });
    await pressByKey(user, button);
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
    await focusDropped();

    finish(session([block("123"), block("127")]));
    await screen.findByText("Blk 127");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  it("skips a poll that comes due while Refresh is out, and gives focus back when Refresh lands", async () => {
    /* jsdom's frames run on setInterval, so only the poll's is caught, not faked. */
    let poll: () => void = () => undefined;
    const realSetInterval = globalThis.setInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation((handler, delay) => {
      if (delay === 30_000) {
        poll = () => {
          handler();
        };
      }
      return realSetInterval(handler, delay);
    });
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: "Refresh" });
    await pressByKey(user, button);
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
    await focusDropped();

    await act(() => {
      poll();
      return Promise.resolve();
    });
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();

    await act(() => {
      finish(session([block("123"), block("127")]));
      return Promise.resolve();
    });
    await screen.findByText("Blk 127");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });

  describe("a poll reads quietly (#316)", () => {
    /* jsdom's frames run on setInterval, so only the poll's is caught, not faked. */
    const catchPoll = () => {
      const caught = { poll: (): undefined => undefined };
      const realSetInterval = globalThis.setInterval;
      vi.spyOn(globalThis, "setInterval").mockImplementation((handler, delay) => {
        if (delay === 30_000) {
          caught.poll = () => {
            handler();
          };
        }
        return realSetInterval(handler, delay);
      });
      return caught;
    };
    /* Frames a browser would run before dropping a disabled button's focus. */
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    const held = () => {
      const out = { finish: (_value: unknown): void => undefined };
      apiFetch.mockReturnValueOnce(
        new Promise((resolve) => {
          out.finish = resolve;
        }),
      );
      return out;
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("leaves Refresh enabled, named Refresh and focused while a poll is out and when it lands", async () => {
      const caught = catchPoll();
      apiFetch.mockResolvedValueOnce(session([block("123")]));
      render(<ActiveSessionScreen />);
      await screen.findByText("Blk 123");
      const button = screen.getByRole("button", { name: "Refresh" });
      button.focus();
      const poll = held();

      await act(() => {
        caught.poll();
        return Promise.resolve();
      });
      expect(apiFetch).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Refresh" })).toBe(button);
      expect(button).toBeEnabled();
      expect(button).toHaveFocus();
      await settle();
      expect(button).toHaveFocus();

      await act(() => {
        poll.finish(session([block("123"), block("127")]));
        return Promise.resolve();
      });
      await screen.findByText("Blk 127");
      expect(button).toBeEnabled();
      expect(button).toHaveFocus();
    });

    it("still reads when Refresh is pressed while a poll is out, and draws Refresh's answer", async () => {
      const caught = catchPoll();
      apiFetch.mockResolvedValueOnce(session([block("123")]));
      render(<ActiveSessionScreen />);
      await screen.findByText("Blk 123");
      const poll = held();
      await act(() => {
        caught.poll();
        return Promise.resolve();
      });
      const press = held();
      const user = userEvent.setup();
      await pressByKey(user, screen.getByRole("button", { name: "Refresh" }));
      expect(apiFetch).toHaveBeenCalledTimes(3);
      expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();

      await act(() => {
        poll.finish(session([block("999")]));
        return Promise.resolve();
      });
      expect(screen.queryByText("Blk 999")).toBeNull();
      expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();

      await act(() => {
        press.finish(session([block("127")]));
        return Promise.resolve();
      });
      await screen.findByText("Blk 127");
      expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    });

    it("says nothing and keeps Refresh as it was when a poll fails", async () => {
      const caught = catchPoll();
      apiFetch.mockResolvedValueOnce(session([block("123")]));
      render(<ActiveSessionScreen />);
      await screen.findByText("Blk 123");
      const button = screen.getByRole("button", { name: "Refresh" });
      button.focus();
      apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      await act(() => {
        caught.poll();
        return Promise.resolve();
      });
      await settle();

      expect(apiFetch).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(button).toBeEnabled();
      expect(button).toHaveFocus();
    });
  });

  it("polls without the member touching anything", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    apiFetch.mockResolvedValue(session([block("123")]));
    render(<ActiveSessionScreen />);
    await vi.advanceTimersByTimeAsync(0);
    expect(apiFetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("stops polling once the screen is gone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    apiFetch.mockResolvedValue(session([block("123")]));
    const { unmount } = render(<ActiveSessionScreen />);
    await vi.advanceTimersByTimeAsync(0);
    unmount();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  describe("in a tab nobody can see (#252)", () => {
    const tab = (state: "hidden" | "visible") => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("asks nothing while hidden, and reads at once when seen again", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      apiFetch.mockResolvedValue(session([block("123")]));
      render(<ActiveSessionScreen />);
      await vi.advanceTimersByTimeAsync(0);
      expect(apiFetch).toHaveBeenCalledTimes(1);

      tab("hidden");
      await vi.advanceTimersByTimeAsync(90_000);
      expect(apiFetch).toHaveBeenCalledTimes(1);

      tab("visible");
      await vi.advanceTimersByTimeAsync(0);
      expect(apiFetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(apiFetch).toHaveBeenCalledTimes(3);
    });

    it("does not read again on being seen when no poll fell while hidden", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      apiFetch.mockResolvedValue(session([block("123")]));
      render(<ActiveSessionScreen />);
      await vi.advanceTimersByTimeAsync(0);

      tab("hidden");
      await vi.advanceTimersByTimeAsync(10_000);
      tab("visible");
      await vi.advanceTimersByTimeAsync(0);
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });

    it("stops listening once the screen is gone", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      apiFetch.mockResolvedValue(session([block("123")]));
      const { unmount } = render(<ActiveSessionScreen />);
      await vi.advanceTimersByTimeAsync(0);
      tab("hidden");
      await vi.advanceTimersByTimeAsync(30_000);
      unmount();

      tab("visible");
      await vi.advanceTimersByTimeAsync(0);
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
  });
});

describe("when loading fails", () => {
  it("shows the message and offers a retry", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(500, undefined));
    render(<ActiveSessionScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");

    apiFetch.mockResolvedValue(session([block("123")]));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.getByText("Blk 123")).toBeInTheDocument();
    });
  });

  /* #194: not the browser's words for a lost connection. */
  it("says its own sentence when the request gets no answer", async () => {
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ActiveSessionScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the session.");
  });

  it("copes with something thrown that is not an Error", async () => {
    apiFetch.mockRejectedValue("boom");
    render(<ActiveSessionScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the session.");
  });
});

describe("the offline copy", () => {
  it("is given each outing the screen loads", async () => {
    const data = session([block("123")]);
    apiFetch.mockResolvedValue(data);
    render(<ActiveSessionScreen />);
    await waitFor(() => {
      expect(noteOuting).toHaveBeenCalledWith(data);
    });
  });

  it("is told no outing is running on a 404", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(404, undefined));
    render(<ActiveSessionScreen />);
    await screen.findByText("No session is running.");
    expect(noteOuting).toHaveBeenCalledWith(null);
  });

  it.each([
    ["a server failure", new ApiRequestError(500, undefined)],
    ["no signal", new TypeError("Failed to fetch")],
  ])("is left alone after %s, which says nothing about the outing", async (_, failure) => {
    apiFetch.mockRejectedValue(failure);
    render(<ActiveSessionScreen />);
    await screen.findByRole("alert");
    expect(noteOuting).not.toHaveBeenCalled();
  });
});

describe("what the next screen is told", () => {
  it("is the kind of session running, so a block opens knowing it", async () => {
    apiFetch.mockResolvedValue(session([block("123")], "follow_up"));
    render(<ActiveSessionScreen />);
    await waitFor(() => {
      expect(knownSessionKind.getSnapshot()).toBe("follow_up");
    });
  });

  it("is that none is running on a 404, and nothing after a failure", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(404, undefined));
    const view = render(<ActiveSessionScreen />);
    await screen.findByText("No session is running.");
    expect(knownSessionKind.getSnapshot()).toBeNull();
    view.unmount();

    knownSessionKind.forget();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ActiveSessionScreen />);
    await screen.findByRole("alert");
    expect(knownSessionKind.getSnapshot()).toBeUndefined();
  });
});

describe("a follow-up session", () => {
  it("says what kind of session it is and what it allows", async () => {
    apiFetch.mockResolvedValue(session([block("123")], "follow_up"));
    render(<ActiveSessionScreen />);
    // The badge beside its title, and the notice under it.
    expect(await screen.findAllByText("Follow-up")).toHaveLength(2);
    const notice = screen.getByText(/other units in their blocks can be recorded too\.$/);
    // "Follow-" over "up" read as two words at large text (#196).
    expect(within(notice).getByText("Follow-up")).toHaveClass("whole-word");
    expect(notice).toHaveTextContent(
      /^Follow-up session\. Visit the households below; other units in their blocks can be recorded too\.$/,
    );
    // Said at any hour: a session is not always in the evening.
    expect(screen.queryByText(/Tonight/)).toBeNull();
  });

  it("asks a member to tap a household, not to pick a block", async () => {
    // There are no block cards to pick in a follow-up session.
    apiFetch.mockResolvedValue(session([block("123")], "follow_up"));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("Tap a household to record your visit.")).toBeVisible();
    expect(screen.queryByText("Pick a block to start recording.")).toBeNull();
  });

  it("asks for a block in a door-to-door session, and nothing until the kind is known", async () => {
    let answer: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ActiveSessionScreen />);
    expect(screen.getByRole("heading", { name: "Active session" })).toBeVisible();
    expect(screen.queryByText(/Pick a block|Tap a household/)).toBeNull();
    answer(session([block("123")]));
    expect(await screen.findByText("Pick a block to start recording.")).toBeVisible();
  });

  it("shows every member the session's blocks, so any unit in them can be recorded", async () => {
    for (const isAdmin of [false, true]) {
      useRole.mockReturnValue({ userId: "u1", isAdmin });
      apiFetch.mockResolvedValue(session([block("123"), block("125")], "follow_up"));
      const view = render(<ActiveSessionScreen />);
      await screen.findByText(new RegExp(`admin ${String(isAdmin)}`));
      // A block with nobody on the list is still reachable from here.
      const blocks = screen.getByRole("region", { name: "Blocks in this session" });
      expect(within(blocks).getByRole("link", { name: /Blk 125/ })).toHaveAttribute(
        "href",
        "/blocks/b-125",
      );
      view.unmount();
    }
  });

  it("leaves the block list out when the session has no blocks", async () => {
    apiFetch.mockResolvedValue(session([], "follow_up"));
    render(<ActiveSessionScreen />);
    await screen.findByText(/admin false/);
    expect(screen.queryByRole("region", { name: "Blocks in this session" })).toBeNull();
  });

  it("drives the screen from the list of households, with the blocks below it", async () => {
    apiFetch.mockResolvedValue(session([block("123")], "follow_up"));
    render(<ActiveSessionScreen />);
    expect(await screen.findByText("revisits s1 tick 1 admin false")).toBeInTheDocument();
    // The list stands in for the cards; the blocks are below it.
    const blocks = screen.getByRole("region", { name: "Blocks in this session" });
    expect(within(blocks).getByRole("link", { name: /Blk 123/ })).toBeVisible();
    // The team card still works as in any session.
    expect(screen.getByText(/team card s1/)).toBeInTheDocument();
  });

  it("re-reads the list with every refresh", async () => {
    apiFetch.mockResolvedValue(session([], "follow_up"));
    render(<ActiveSessionScreen />);
    await screen.findByText(/revisits s1 tick 1/);
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText(/revisits s1 tick 2/)).toBeInTheDocument();
  });

  it("starts the list over when another session runs, rather than carrying the old one", async () => {
    apiFetch.mockResolvedValueOnce(session([], "follow_up"));
    render(<ActiveSessionScreen />);
    await screen.findByText(/revisits s1 tick 1/);
    const next = session([], "follow_up");
    apiFetch.mockResolvedValue({ ...next, session: { ...next.session, id: "s2" } });
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText(/revisits s2/);
    expect(listMounted.mock.calls).toEqual([["s1"], ["s2"]]);
  });

  it("explains how it works once, until dismissed on this phone", async () => {
    apiFetch.mockResolvedValue(session([block("123")], "follow_up"));
    render(<ActiveSessionScreen />);
    const hint = await screen.findByRole("region", { name: "How a follow-up session works" });
    // Its title keeps the word whole: "follow-" over "up" read as two (#196).
    expect(within(hint).getAllByText("follow-up")[0]).toHaveClass("whole-word");
    // Saving marks the follow-up done; Mark done is for one finished without a visit.
    expect(hint).toHaveTextContent(
      "Tap a household to record your visit. Saving your visit marks the household's follow-up done. If it still needs another visit, tap Undo, or Reopen on this list.",
    );
    expect(hint).toHaveTextContent("Use Mark done for one finished without a visit.");
    expect(hint).toHaveTextContent(
      "Knocked on a door that isn't on the list? Record it in its block as usual, then tap Suggest a return visit if it needs one; an admin reviews it.",
    );
    expect(hint).not.toHaveTextContent(/ask an admin/i);
    fireEvent.click(within(hint).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "How a follow-up session works" })).toBeNull();
  });

  it("carries no badge or rule for a door-to-door session", async () => {
    apiFetch.mockResolvedValue(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");
    expect(screen.queryByText("Follow-up")).toBeNull();
    expect(screen.queryByText(/revisits/)).toBeNull();
  });
});

describe("a read that fails after the session was shown (#301)", () => {
  it("says nothing when a poll fails, keeps the blocks and does not rewrite the offline copy", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(noteOuting).toHaveBeenCalledTimes(1);
    const card = screen.getByText("Blk 123");

    apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Blk 123")).toBe(card);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(noteOuting).toHaveBeenCalledTimes(1);
  });

  it("says a failed Refresh under it, with no Try again, and gives focus back to Refresh", async () => {
    const user = userEvent.setup();
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await screen.findByText("Blk 123");
    let fail: (reason: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const button = screen.getByRole("button", { name: "Refresh" });
    await pressByKey(user, button);
    await focusDropped();

    await act(async () => {
      fail(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Could not load the session. What is shown may be out of date.",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText("Blk 123")).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    // A failure says nothing about the session, so the copy keeps what it had.
    expect(noteOuting).toHaveBeenCalledTimes(1);

    // Refresh is the retry.
    apiFetch.mockResolvedValueOnce(session([block("123"), block("127")]));
    await user.click(button);
    expect(await screen.findByText("Blk 127")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  /* A Refresh out, then the poll's tick; the test answers by hand. */
  async function refreshOutAcrossATick() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    apiFetch.mockResolvedValueOnce(session([block("123")]));
    render(<ActiveSessionScreen />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const answers: {
      ok: (value: unknown) => void;
      fail: (reason: unknown) => void;
    }[] = [];
    apiFetch.mockImplementation(
      () =>
        new Promise((ok, fail) => {
          answers.push({ ok, fail });
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    return answers;
  }

  it("skips a poll that comes due while Refresh is out, and draws Refresh's answer", async () => {
    const answers = await refreshOutAcrossATick();
    expect(answers).toHaveLength(1);
    await act(async () => {
      answers[0]?.ok(session([block("123"), block("127")]));
      await Promise.resolve();
    });
    expect(screen.getByText("Blk 127")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it("says a failed Refresh's line although a poll came due meanwhile", async () => {
    const answers = await refreshOutAcrossATick();
    expect(answers).toHaveLength(1);
    await act(async () => {
      answers[0]?.fail(new TypeError("Failed to fetch"));
      await Promise.resolve();
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Could not load the session. What is shown may be out of date.",
    );
    expect(screen.getByText("Blk 123")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it("polls again once the read that held it back has ended", async () => {
    const answers = await refreshOutAcrossATick();
    await act(async () => {
      answers[0]?.ok(session([block("123")]));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(answers).toHaveLength(2);
  });
});
