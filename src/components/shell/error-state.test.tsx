import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenTrailKeeper } from "@/components/shell/screen-trail-keeper";
import { ErrorState } from "@/components/shell/error-state";
import { arrived, resetTrail } from "@/lib/session/screen-trail";

const nav = vi.hoisted(() => ({ pathname: "/history" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

const role = vi.hoisted(() => {
  const state: { isSignedIn: boolean; userId: string | undefined } = {
    isSignedIn: true,
    userId: "u1",
  };
  return state;
});
vi.mock("@/lib/hooks/use-role", () => ({ useRole: () => role }));

const send = vi.hoisted(() => {
  const state: { sending: boolean } = { sending: false };
  return state;
});
vi.mock("@/lib/pwa/sw-update", async (original) => ({
  ...(await original()),
  hasRecordsToSend: (id: string | undefined) => Promise.resolve(id === "u1" && send.sending),
}));

function stubServiceWorker(waiting: boolean) {
  const postMessage = vi.fn();
  const worker = { postMessage } as unknown as ServiceWorker;
  const registration = {
    waiting: waiting ? worker : null,
    installing: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: { controller: {}, ready: Promise.resolve(registration), addEventListener: vi.fn() },
    configurable: true,
  });
  return { postMessage };
}

beforeEach(() => {
  nav.pathname = "/history";
  role.isSignedIn = true;
  role.userId = "u1";
  send.sending = false;
  resetTrail();
  stubServiceWorker(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ErrorState", () => {
  it("names the trouble without any detail, and moves focus to the heading", () => {
    render(<ErrorState retry={vi.fn()} />);
    const heading = screen.getByRole("heading", { name: "Something went wrong" });
    expect(heading).toHaveFocus();
    expect(
      screen.getByText("This screen could not be shown. Anything you saved is safe."),
    ).toBeInTheDocument();
  });

  it("tries again through Next's retry", async () => {
    const retry = vi.fn();
    render(<ErrorState retry={retry} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("offers Back only where there is somewhere to go", () => {
    nav.pathname = "/";
    const { unmount } = render(<ErrorState retry={vi.fn()} />);
    expect(screen.queryByRole("link", { name: "Back" })).toBeNull();
    unmount();

    // A trail through the app, even to the home screen: the keeper records
    // "/" in its effect, which runs before the error state reads the trail.
    resetTrail();
    arrived("/history");
    render(
      <>
        <ScreenTrailKeeper />
        <ErrorState retry={vi.fn()} />
      </>,
    );
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/");
  });

  it("offers Back on any other path", () => {
    render(<ErrorState retry={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Back" })).toBeInTheDocument();
  });

  it("offers no update when nothing is waiting", async () => {
    render(<ErrorState retry={vi.fn()} />);
    await act(() => Promise.resolve());
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-primary");
  });

  it("offers no update to someone signed out, even with one waiting", async () => {
    role.isSignedIn = false;
    role.userId = undefined;
    stubServiceWorker(true);
    render(<ErrorState retry={vi.fn()} />);
    await act(() => Promise.resolve());
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("offers the update first when a newer version waits, and Try again second", async () => {
    role.userId = "u1";
    const { postMessage } = stubServiceWorker(true);
    render(<ErrorState retry={vi.fn()} />);

    const update = await screen.findByRole("button", { name: "Reload" });
    expect(update).toHaveClass("btn-primary");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-secondary");
    expect(
      screen.getByText("A newer version of the app is ready, and may fix this."),
    ).toBeVisible();

    await userEvent.click(update);
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    });
  });

  it("waits for this member's records still being sent before it updates", async () => {
    send.sending = true;
    const { postMessage } = stubServiceWorker(true);
    render(<ErrorState retry={vi.fn()} />);

    await userEvent.click(await screen.findByRole("button", { name: "Reload" }));

    expect(
      await screen.findByText("Update ready. Reload once your saved visits have synced."),
    ).toBeInTheDocument();
    expect(postMessage).not.toHaveBeenCalled();
  });
});
