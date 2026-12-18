import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSessions } from "@/components/admin/admin-sessions";
import type { SessionKind, SessionListEntry, SessionStatus } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { pressByKey } from "../../../test/focus-dropped";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

function session(
  id: string,
  title: string,
  status: SessionStatus = "draft",
  kind: SessionKind = "regular",
): SessionListEntry {
  return {
    id,
    title,
    kind,
    status,
    startedAt: null,
    endedAt: null,
    createdBy: { id: "admin", name: "Admin", image: null },
    createdAt: "2026-03-01T12:00:00.000Z",
    blockCount: 0,
    visitCount: 0,
  };
}

const page = (rows: SessionListEntry[]) => ({
  data: rows,
  pagination: { limit: 25, offset: 0, total: rows.length, hasMore: false },
});

const refusal = (status: number, message: string) =>
  new ApiRequestError(status, { error: { code: "conflict", message } });

let rows: SessionListEntry[];
let remove: (() => unknown) | undefined;

const deletes = () =>
  apiFetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE");
const listReads = () =>
  apiFetch.mock.calls.filter(([path]) => path === "/sessions?limit=25").length;

beforeEach(() => {
  vi.clearAllMocks();
  rows = [session("s1", "First"), session("s2", "Second"), session("s3", "Third")];
  remove = undefined;
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return Promise.resolve(remove?.());
    return Promise.resolve(page(rows));
  });
});

const opener = (title: string) => screen.findByRole("button", { name: `Delete draft ${title}` });
const confirmButton = () =>
  within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete draft" });
const dialogGone = () =>
  waitFor(() => {
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

describe("Delete draft", () => {
  it("asks first, naming the draft and what goes, and Keep it sends nothing", async () => {
    const user = userEvent.setup();
    render(<AdminSessions />);
    const button = await opener("Second");
    await pressByKey(user, button);

    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Delete Second?")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Any teams formed for it are deleted too; its blocks stay.");
    expect(dialog).toHaveTextContent("This can't be undone.");

    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await dialogGone();
    expect(deletes()).toHaveLength(0);
    expect(button).toHaveFocus();
  });

  it("says what a follow-up draft keeps", async () => {
    rows = [session("s1", "Return", "draft", "follow_up")];
    render(<AdminSessions />);
    await userEvent.click(await opener("Return"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "its households stay on the follow-up list.",
    );
  });

  it("sends one DELETE for a double press, reads again, and puts its sentence in the row's place", async () => {
    const user = userEvent.setup();
    remove = () => {
      rows = [session("s1", "First"), session("s3", "Third")];
      return undefined;
    };
    render(<AdminSessions />);
    const button = await opener("Second");
    const before = listReads();
    await pressByKey(user, button);
    const confirm = confirmButton();
    // Both taps land before React draws the busy button (D-74-44).
    act(() => {
      confirm.click();
      confirm.click();
    });

    const line = await screen.findByText("Draft deleted.");
    await dialogGone();
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(deletes()).toEqual([["/sessions/s2", { method: "DELETE" }]]);
    expect(listReads()).toBe(before + 1);
    expect(line).toHaveAttribute("role", "status");
    const row = line.closest("tr");
    expect(row?.previousElementSibling).toHaveTextContent("First");
    expect(row?.nextElementSibling).toHaveTextContent("Third");
    expect(screen.queryByText("Second")).not.toBeInTheDocument();
    // Enter on the sentence does nothing.
    await user.keyboard("{Enter}");
    expect(deletes()).toHaveLength(1);
  });

  it("draws the last draft's sentence above 'No sessions yet.'", async () => {
    const user = userEvent.setup();
    rows = [session("s1", "Only")];
    remove = () => {
      rows = [];
      return undefined;
    };
    render(<AdminSessions />);
    await pressByKey(user, await opener("Only"));
    await user.click(confirmButton());

    const line = await screen.findByText("Draft deleted.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line.parentElement?.nextElementSibling).toHaveTextContent("No sessions yet.");
  });

  it("leaves the row the same way, in the info tone, when it was deleted elsewhere", async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? Promise.reject(
            new ApiRequestError(404, { error: { code: "not_found", message: "No such session." } }),
          ).finally(() => {
            rows = [session("s1", "First"), session("s3", "Third")];
          })
        : Promise.resolve(page(rows)),
    );
    render(<AdminSessions />);
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());

    const line = await screen.findByText("This draft was already deleted.");
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveClass("notice-info");
  });

  it("says a refusal where the button was, takes focus, and keeps both through the one re-read", async () => {
    const user = userEvent.setup();
    const words = "This session has started, so it stays. Only a draft can be deleted.";
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        rows = [session("s1", "First"), session("s2", "Second", "active"), session("s3", "Third")];
        return Promise.reject(refusal(409, words));
      }
      return Promise.resolve(page(rows));
    });
    render(<AdminSessions />);
    const button = await opener("Second");
    const before = listReads();
    await pressByKey(user, button);
    await user.click(confirmButton());

    const alert = await screen.findByText(words);
    await dialogGone();
    await waitFor(() => {
      expect(alert).toHaveFocus();
    });
    expect(screen.queryByRole("button", { name: "Delete draft Second" })).not.toBeInTheDocument();
    // The one re-read turns the row's action into End; the line and its focus stay.
    expect(await screen.findByRole("button", { name: "End session" })).toBeInTheDocument();
    expect(listReads()).toBe(before + 1);
    expect(screen.getByText(words)).toBe(alert);
    expect(alert).toHaveFocus();
  });

  it("drops a refusal's line at the read after the one it set off", async () => {
    const user = userEvent.setup();
    const words = "This draft has records, so it stays.";
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "DELETE" ? Promise.reject(refusal(409, words)) : Promise.resolve(page(rows)),
    );
    render(<AdminSessions />);
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());
    await screen.findByText(words);
    await waitFor(() => {
      expect(listReads()).toBe(2);
    });
    expect(screen.getByText(words)).toBeInTheDocument();

    // Another row's change reads the list again.
    const first = screen.getByText("First").closest("tr") as HTMLElement;
    await user.click(within(first).getByRole("button", { name: "Start session" }));
    await waitFor(() => {
      expect(screen.queryByText(words)).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Delete draft Second" })).toBeInTheDocument();
  });

  it("says an offline failure under the button, keeps the row and focus, and reads nothing", async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(page(rows)),
    );
    render(<AdminSessions />);
    const button = await opener("Second");
    const before = listReads();
    await pressByKey(user, button);
    await user.click(confirmButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not delete this draft.");
    expect(alert).not.toHaveTextContent("Failed to fetch");
    expect(alert).not.toHaveClass("mt-2");
    await dialogGone();
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
    expect(within(screen.getByText("Second").closest("tr") as HTMLElement).getByRole("alert")).toBe(
      alert,
    );
    expect(listReads()).toBe(before);
  });

  it.each([
    [403, "Admins only."],
    [500, "Something went wrong."],
  ])("shows the server's sentence for a %i", async (status, words) => {
    const user = userEvent.setup();
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? Promise.reject(new ApiRequestError(status, { error: { code: "x", message: words } }))
        : Promise.resolve(page(rows)),
    );
    render(<AdminSessions />);
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(screen.getByRole("button", { name: "Delete draft Second" })).toBeInTheDocument();
  });

  it("shows the list's error, and no sentence, when the re-read after a delete fails", async () => {
    const user = userEvent.setup();
    let deleted = false;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        deleted = true;
        return Promise.resolve(undefined);
      }
      return deleted ? Promise.reject(new TypeError("offline")) : Promise.resolve(page(rows));
    });
    render(<AdminSessions />);
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());

    expect(await screen.findByText("Could not load the sessions.")).toBeInTheDocument();
    expect(screen.queryByText("Draft deleted.")).not.toBeInTheDocument();
  });

  describe("its sentence goes at the list's next change", () => {
    const deleteSecond = async (user: ReturnType<typeof userEvent.setup>) => {
      remove = () => {
        rows = [session("s1", "First"), session("s3", "Third")];
        return undefined;
      };
      await pressByKey(user, await opener("Second"));
      await user.click(confirmButton());
      await screen.findByText("Draft deleted.");
    };

    it("when another row's action lands", async () => {
      const user = userEvent.setup();
      render(<AdminSessions />);
      await deleteSecond(user);

      apiFetch.mockImplementation((path: string) =>
        path === "/sessions/s1/start"
          ? Promise.resolve(session("s1", "First", "active"))
          : Promise.resolve(page(rows)),
      );
      const first = screen.getByText("First").closest("tr") as HTMLElement;
      await user.click(within(first).getByRole("button", { name: "Start session" }));

      await waitFor(() => {
        expect(screen.queryByText("Draft deleted.")).not.toBeInTheDocument();
      });
    });

    it("when another draft's delete is refused as the list changed", async () => {
      const user = userEvent.setup();
      render(<AdminSessions />);
      await deleteSecond(user);

      const words = "This session has started, so it stays. Only a draft can be deleted.";
      apiFetch.mockImplementation((path: string, init?: RequestInit) =>
        init?.method === "DELETE"
          ? Promise.reject(refusal(409, words))
          : Promise.resolve(page(rows)),
      );
      await pressByKey(user, await opener("Third"));
      await user.click(confirmButton());

      expect(await screen.findByText(words)).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText("Draft deleted.")).not.toBeInTheDocument();
      });
      expect(screen.getByText(words)).toBeInTheDocument();
    });

    it("when a new session is created", async () => {
      const user = userEvent.setup();
      render(<AdminSessions />);
      await deleteSecond(user);

      apiFetch.mockImplementation((path: string) =>
        path === "/sessions"
          ? Promise.resolve(session("s4", "Fourth"))
          : Promise.resolve(page(rows)),
      );
      await user.click(screen.getByRole("button", { name: "New session" }));
      await user.type(screen.getByLabelText("Name this session"), "Fourth");
      await user.click(screen.getByRole("button", { name: "Create draft" }));

      await waitFor(() => {
        expect(screen.queryByText("Draft deleted.")).not.toBeInTheDocument();
      });
    });
  });

  it("draws the sentence as a row of the Sessions table, so a table does not get a block", async () => {
    const user = userEvent.setup();
    render(<AdminSessions />);
    remove = () => {
      rows = [session("s1", "First"), session("s3", "Third")];
      return undefined;
    };
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());

    const row = (await screen.findByText("Draft deleted.")).closest("tr");
    expect(row).toHaveClass("wide-table:table-row");
    expect(within(row as HTMLElement).getByRole("cell")).toHaveAttribute("colspan", "7");
  });

  it("drops its failure line when the draft becomes another status", async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(page(rows)),
    );
    render(<AdminSessions />);
    await pressByKey(user, await opener("Second"));
    await user.click(confirmButton());
    await screen.findByText("Could not delete this draft.");

    // Started elsewhere; another row's action reads the list again.
    rows = [session("s1", "First"), session("s2", "Second", "active"), session("s3", "Third")];
    apiFetch.mockImplementation(() => Promise.resolve(page(rows)));
    const first = screen.getByText("First").closest("tr") as HTMLElement;
    await user.click(within(first).getByRole("button", { name: "Start session" }));

    await waitFor(() => {
      expect(screen.queryByText("Could not delete this draft.")).not.toBeInTheDocument();
    });
  });
});
