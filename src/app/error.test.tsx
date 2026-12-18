import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import { AppShell } from "@/components/shell/app-shell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/history",
  useSelectedLayoutSegment: () => "history",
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
vi.mock("@/lib/session/users", () => ({
  sharedCurrentUser: () => Promise.resolve({ id: "u1", role: "member" }),
}));

beforeEach(() => {
  // The shell's install prompt reads the display mode on a timer.
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn() }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the app's error boundary", () => {
  it("is drawn inside the shell, as the root layout draws a screen, and hands retry on", async () => {
    const retry = vi.fn();
    render(
      <AppShell>
        <ErrorPage error={new Error("boom")} retry={retry} />
      </AppShell>,
    );

    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("heading", { name: "Something went wrong" }),
    );
    expect(screen.queryByText("boom")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
