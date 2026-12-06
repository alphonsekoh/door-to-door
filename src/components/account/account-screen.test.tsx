import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AccountScreen } from "@/components/account/account-screen";
import type { User } from "@/generated/types.gen";
import { accountStore } from "@/lib/session/account-state";
import type * as ApiClientModule from "@/lib/api-client";
import type * as SignOutModule from "@/lib/session/sign-out";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { ignoreFocusWhileInert } from "../../../test/inert-focus";

const { apiFetch, update, signOut, hasUnsynced, signOutAndForget, role, sync } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  update: vi.fn(),
  signOut: vi.fn(),
  hasUnsynced: vi.fn(),
  signOutAndForget: vi.fn(),
  role: { userId: undefined as string | undefined },
  sync: { ownerId: undefined as string | undefined },
}));

vi.mock("next-auth/react", () => ({ useSession: () => ({ update }), signOut }));
vi.mock("@/lib/pwa/sw-update", () => ({ hasUnsyncedItems: hasUnsynced }));
/* The member whose records are asked about: their own, never the phone's
   other users' (D-33-1). */
vi.mock("@/lib/hooks/use-role", () => ({ useRole: () => role }));
/* Whose records the queue holds, which outlasts a session refresh that failed. */
vi.mock("@/components/sync/sync-provider", () => ({ useSyncQueue: () => sync }));
vi.mock("@/lib/session/sign-out", () => ({ signOutAndForget }));
vi.mock("@/lib/api-client", async () => ({
  ...(await vi.importActual<typeof ApiClientModule>("@/lib/api-client")),
  apiFetch,
}));
/* What the real sign-out clears and where it goes, for the test that runs it. */
const { replaceWith } = vi.hoisted(() => ({ replaceWith: vi.fn() }));
vi.mock("@/lib/session/navigate", () => ({ replaceWith }));
vi.mock("@/lib/pwa/sw-client", () => ({ clearServiceWorkerCaches: () => Promise.resolve() }));
vi.mock("@/lib/offline/local-copy-store", () => ({ clearLocalCopy: () => Promise.resolve() }));
vi.mock("@/lib/sync/forget-sent", () => ({ forgetSentRecords: () => Promise.resolve() }));

const { signOutAndForget: realSignOutAndForget } =
  await vi.importActual<typeof SignOutModule>("@/lib/session/sign-out");

const { ApiRequestError } = await import("@/lib/api-client");

const alice: User = {
  id: "u1",
  email: "alice@example.com",
  name: "Alice",
  image: null,
  role: "member",
  approval: "approved",
  deactivatedAt: null,
  lastRecordedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  role.userId = "u1";
  sync.ownerId = "u1";
  apiFetch.mockResolvedValue(alice);
  update.mockResolvedValue(null);
  hasUnsynced.mockResolvedValue(false);
  signOutAndForget.mockResolvedValue(undefined);
});

async function loaded() {
  render(<AccountScreen />);
  return screen.findByLabelText("Your name");
}

describe("AccountScreen: loading", () => {
  it("prefills the name and shows email and role as plain text", async () => {
    expect(await loaded()).toHaveValue("Alice");
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("Member")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("starts empty for somebody with no name, and labels an admin", async () => {
    apiFetch.mockResolvedValue({ ...alice, name: null, role: "admin" });
    expect(await loaded()).toHaveValue("");
    expect(screen.getByText("Admin")).toBeInTheDocument();
  });

  it("says so when the details cannot be loaded", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(500, undefined));
    render(<AccountScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
  });

  it.each([
    ["deactivated", 403, "account_deactivated"],
    ["gone", 401, "unauthenticated"],
  ])("keeps Sign out for an account that is %s, and nothing else", async (_label, status, code) => {
    apiFetch.mockRejectedValue(
      new ApiRequestError(status, { error: { code, message: "Not allowed." } }),
    );
    render(<AccountScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Not allowed.");
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(signOutAndForget).toHaveBeenCalledWith(signOut, "u1");
    });
  });

  it("offers no Sign out when the failure is not about the session", async () => {
    apiFetch.mockRejectedValue(new ApiRequestError(500, undefined));
    render(<AccountScreen />);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("uses a generic message for a failure that is not an API error", async () => {
    apiFetch.mockRejectedValue(new TypeError("offline"));
    render(<AccountScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your details.");
  });

  it("does not update after it is gone", async () => {
    let resolve: (user: User) => void = () => undefined;
    apiFetch.mockReturnValue(new Promise<User>((r) => (resolve = r)));
    const { unmount } = render(<AccountScreen />);
    unmount();
    resolve(alice);
    await Promise.resolve();
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
  });

  it("ignores a failure that arrives after it is gone", async () => {
    let reject: (error: Error) => void = () => undefined;
    apiFetch.mockReturnValue(new Promise<User>((_, r) => (reject = r)));
    const { unmount } = render(<AccountScreen />);
    unmount();
    reject(new Error("late"));
    await Promise.resolve();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AccountScreen: renaming", () => {
  it("saves the trimmed name, confirms, and refreshes the session", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    apiFetch.mockResolvedValueOnce({ ...alice, name: "Alice Tan" });

    await user.clear(input);
    await user.type(input, "  Alice Tan ");
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Name saved.");
    expect(apiFetch).toHaveBeenLastCalledWith("/users/me", {
      method: "PATCH",
      body: JSON.stringify({ name: "Alice Tan" }),
    });
    expect(update).toHaveBeenCalledWith({ name: "Alice Tan" });
    expect(input).toHaveValue("Alice Tan");
  });

  it("passes the role it read, and the one a save returns, to the nav", async () => {
    const user = userEvent.setup();
    await loaded();
    expect(accountStore.getSnapshot().serverUser).toEqual({ id: "u1", role: "member" });

    apiFetch.mockResolvedValueOnce({ ...alice, role: "admin" });
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByRole("status");
    expect(accountStore.getSnapshot().serverUser).toEqual({ id: "u1", role: "admin" });
  });

  /* Home's team card takes the record the page already has (#252). */
  it("hands the saved record on, so the next screen shows the new name without asking", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    apiFetch.mockResolvedValueOnce({ ...alice, name: "Alice Tan" });
    await user.clear(input);
    await user.type(input, "Alice Tan");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByRole("status");

    const { sharedCurrentUser } = await import("@/lib/session/users");
    const asked = apiFetch.mock.calls.length;
    expect(await sharedCurrentUser()).toMatchObject({ name: "Alice Tan" });
    expect(apiFetch).toHaveBeenCalledTimes(asked);
  });

  it("drops the saved note once the name is edited again", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    apiFetch.mockResolvedValueOnce(alice);
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByRole("status");

    await user.type(input, "x");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("still reports success when the session cannot be refreshed", async () => {
    const user = userEvent.setup();
    await loaded();
    update.mockRejectedValue(new Error("offline"));
    apiFetch.mockResolvedValueOnce(alice);

    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("refuses a blank name without asking the server", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    await user.clear(input);
    await user.type(input, "   ");
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter your name.");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("counts the name and lets a long one be typed, then explains the refusal", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    await user.clear(input);
    await user.click(input);
    await user.paste("a".repeat(85));

    expect(input).toHaveValue("a".repeat(85));
    expect(screen.getByText("85 of 80")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Keep your name to 80");
    expect(input).toHaveValue("a".repeat(85));
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("refuses a name that would show as blank", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    await user.clear(input);
    await user.click(input);
    await user.paste("\u200b\u200b");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot be shown");
  });

  it("keeps what was typed when the save fails", async () => {
    const user = userEvent.setup();
    const input = await loaded();
    apiFetch.mockRejectedValueOnce(new ApiRequestError(500, undefined));

    await user.clear(input);
    await user.type(input, "Alicia");
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(input).toHaveValue("Alicia");
    expect(update).not.toHaveBeenCalled();
  });

  it("uses a generic message for a failure that is not an API error", async () => {
    const user = userEvent.setup();
    await loaded();
    apiFetch.mockRejectedValueOnce(new TypeError("offline"));
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save your name.");
  });

  it("disables the button while saving", async () => {
    const user = userEvent.setup();
    await loaded();
    let finish: (value: User) => void = () => undefined;
    apiFetch.mockReturnValueOnce(new Promise<User>((r) => (finish = r)));

    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();

    finish(alice);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save name" })).toBeEnabled();
    });
  });

  /* Disabled while it saves, Save name loses focus to the page (#221). Held
     until it has, as a real refusal is (D-208-6). */
  it("gives focus back to Save name after the save is refused", async () => {
    const user = userEvent.setup();
    await loaded();
    let refuse: (reason: unknown) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const button = screen.getByRole("button", { name: "Save name" });
    await pressByKey(user, button);
    expect(button).toBeDisabled();
    await focusDropped();

    refuse(new TypeError("Failed to fetch"));
    const alert = await screen.findByRole("alert");
    expect(button).toHaveFocus();
    expect(alert).not.toHaveFocus();
  });

  it("gives focus back to Save name once the name is saved", async () => {
    const user = userEvent.setup();
    await loaded();
    let finish: (value: User) => void = () => undefined;
    apiFetch.mockReturnValueOnce(
      new Promise<User>((resolve) => {
        finish = resolve;
      }),
    );
    const button = screen.getByRole("button", { name: "Save name" });
    await pressByKey(user, button);
    expect(button).toBeDisabled();
    await focusDropped();

    finish(alice);
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    expect(button).toHaveFocus();
  });

  it("puts the save button above the bottom nav and tall enough to tap", async () => {
    await loaded();
    const button = screen.getByRole("button", { name: "Save name" });
    expect(button.className).toContain("min-h-12");
    expect(button.parentElement?.className).toContain("sticky above-nav");
  });
});

describe("AccountScreen: signing out", () => {
  it("signs straight out when nothing is waiting to sync", async () => {
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    // As this member: their sent records go with them, nobody else's (D-129-6).
    expect(signOutAndForget).toHaveBeenCalledWith(signOut, "u1");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("still names the member when a failed session refresh has made the page forget them", async () => {
    // Auth.js reads as signed out until the next page load; the queue does not.
    role.userId = undefined;
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(signOutAndForget).toHaveBeenCalledWith(signOut, "u1");
  });

  it("names nobody when neither the session nor the queue knows the member", async () => {
    role.userId = undefined;
    sync.ownerId = undefined;
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(signOutAndForget).toHaveBeenCalledWith(signOut, undefined);
  });

  it("warns first when records are waiting, and signs out only on confirmation", async () => {
    const user = userEvent.setup();
    hasUnsynced.mockResolvedValue(true);
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("wait here until you sign in again");
    // Held and stopped records count too; the helper is asked about this member.
    expect(hasUnsynced).toHaveBeenCalledWith("u1");
    expect(signOutAndForget).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Sign out anyway" }));
    expect(signOutAndForget).toHaveBeenCalledExactlyOnceWith(signOut, "u1");
  });

  it("stays signed in when the member keeps things as they are", async () => {
    const user = userEvent.setup();
    hasUnsynced.mockResolvedValue(true);
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: "Keep as it is" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(signOutAndForget).not.toHaveBeenCalled();
  });

  it("shows the sign-out as pending", async () => {
    const user = userEvent.setup();
    await loaded();
    signOutAndForget.mockReturnValue(new Promise(() => undefined));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Signing out…" })).toBeDisabled();
  });

  it("shows a sign-out the server could not complete, staying here signed in (#162)", async () => {
    // The real sign-out, given the server's answer when the sign-in could
    // not be ended: the cookie is kept, so the phone is still signed in.
    signOutAndForget.mockImplementationOnce(realSignOutAndForget);
    signOut.mockResolvedValueOnce({ url: "/sign-in?error=SignOutError" });
    const user = userEvent.setup();
    await loaded();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not sign out. Check your connection and try again.",
    );
    expect(signOut).toHaveBeenCalledWith({ redirect: false });
    expect(replaceWith).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("reports a failed sign-out and lets the member try again", async () => {
    const user = userEvent.setup();
    hasUnsynced.mockResolvedValue(true);
    await loaded();
    signOutAndForget.mockRejectedValueOnce(new Error("offline"));

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: "Sign out anyway" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign out");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  /* Disabled while it signs out, Sign out loses focus to the page, and a
     keyboard member was left at the top of it (#214). Each holds the refusal
     past a frame, as a real one is (D-208-6). */
  describe("focus after a refused sign-out", () => {
    function held(): (reason: Error) => void {
      let refuse: (reason: Error) => void = () => undefined;
      signOutAndForget.mockReturnValueOnce(
        new Promise((_, reject) => {
          refuse = reject;
        }),
      );
      return (reason) => {
        refuse(reason);
      };
    }

    it("goes back to Sign out, not to the message", async () => {
      const refuse = held();
      const user = userEvent.setup();
      await loaded();
      const button = screen.getByRole("button", { name: "Sign out" });
      await user.click(button);
      await screen.findByRole("button", { name: "Signing out…" });
      await focusDropped();

      refuse(new Error("offline"));
      const alert = await screen.findByRole("alert");
      expect(button).toHaveFocus();
      expect(alert).not.toHaveFocus();
    });

    it("ends on Sign out after Sign out anyway too, once its dialog has gone", async () => {
      const inert = ignoreFocusWhileInert();
      onTestFinished(() => {
        inert.mockRestore();
      });
      hasUnsynced.mockResolvedValue(true);
      const refuse = held();
      const user = userEvent.setup();
      await loaded();
      const button = screen.getByRole("button", { name: "Sign out" });
      await user.click(button);
      const dialog = await screen.findByRole("alertdialog");
      await user.click(within(dialog).getByRole("button", { name: "Sign out anyway" }));
      await within(dialog).findByRole("button", { name: "Working…" });
      await focusDropped();

      refuse(new Error("offline"));
      await screen.findByRole("alert");
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      });
      expect(button).toHaveFocus();
    });
  });

  /* Drawn above Sign out at the end of the page, the failure pushed it under
     the nav on an iPhone 13 (#164). jsdom lays nothing out: the E2E measures. */
  it("brings the failure into view with Sign out as it is drawn, leaving focus where it was", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    try {
      signOutAndForget.mockRejectedValueOnce(new Error("offline"));
      const user = userEvent.setup();
      await loaded();
      // Account opens at its top, not scrolled down to Sign out.
      expect(scrolled).not.toHaveBeenCalled();
      const button = screen.getByRole("button", { name: "Sign out" });
      await user.click(button);

      const alert = await screen.findByRole("alert");
      const both = alert.parentElement;
      expect(both).toContainElement(button);
      /* Clear of the nav, not flush with the bottom of the screen under it,
         and no further: no Save bar is ever pinned over Sign out. */
      expect(both).toHaveClass("scroll-clear-nav");
      expect(both).not.toHaveClass("scroll-clear-chrome");
      expect(scrolled.mock.contexts).toEqual([both]);
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      expect(button).toHaveFocus();
    } finally {
      scrolled.mockRestore();
    }
  });

  it("leaves the page where it is as a second try clears the failure", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    try {
      signOutAndForget.mockRejectedValueOnce(new Error("offline"));
      const user = userEvent.setup();
      await loaded();
      await user.click(screen.getByRole("button", { name: "Sign out" }));
      await screen.findByRole("alert");
      expect(scrolled).toHaveBeenCalledOnce();

      // Sign out is under the thumb that just pressed it again.
      signOutAndForget.mockReturnValue(new Promise(() => undefined));
      await user.click(screen.getByRole("button", { name: "Sign out" }));
      await screen.findByRole("button", { name: "Signing out…" });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(scrolled).toHaveBeenCalledOnce();
    } finally {
      scrolled.mockRestore();
    }
  });
});
