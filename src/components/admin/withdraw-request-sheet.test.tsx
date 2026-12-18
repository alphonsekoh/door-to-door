import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WithdrawRequestSheet } from "@/components/admin/withdraw-request-sheet";
import type { ErasureRequest } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const request = { id: "r1" } as ErasureRequest;

function show() {
  const handlers = { onClose: vi.fn(), onDone: vi.fn(), onConflict: vi.fn() };
  render(<WithdrawRequestSheet request={request} subject="Blk 123 #05-123" {...handlers} />);
  return handlers;
}

const send = () => screen.getByRole("button", { name: /Withdraw request|Working/ });

beforeEach(() => {
  vi.clearAllMocks();
  apiFetch.mockResolvedValue({});
});

describe("the withdraw sheet (#282)", () => {
  it("names the unit and says nothing is erased, with two reasons and none chosen", () => {
    show();
    expect(screen.getByText("Withdraw this request?")).toBeVisible();
    expect(screen.getByText("Blk 123 #05-123")).toBeVisible();
    expect(screen.getByText(/Nothing is erased\./)).toBeVisible();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).not.toBeChecked();
  });

  it("waits on a reason, saying so, and sends nothing until one is chosen", async () => {
    const user = userEvent.setup();
    const { onDone } = show();
    expect(send()).toBeDisabled();
    expect(send()).toHaveAccessibleDescription("Choose a reason to continue.");
    await user.click(send());
    expect(apiFetch).not.toHaveBeenCalled();

    await user.click(screen.getByRole("radio", { name: /changed their mind/ }));
    expect(screen.queryByText("Choose a reason to continue.")).toBeNull();
    expect(send()).toBeEnabled();
    await user.click(send());

    await waitFor(() => {
      expect(onDone).toHaveBeenCalledOnce();
    });
    expect(apiFetch).toHaveBeenCalledWith("/erasure-requests/r1/withdraw", {
      method: "POST",
      body: JSON.stringify({ reason: "changed_mind" }),
    });
  });

  it("sends once however often the button is tapped", async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => undefined;
    apiFetch.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
    const button = send();
    // Both clicks land before React re-renders the button disabled.
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent("Working…");
    finish({});
  });

  it("stays open with the failure, and does not read the list again for one that is not a conflict", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const { onDone, onClose, onConflict } = show();
    await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
    await user.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not send that. Check your connection and try again.",
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onConflict).not.toHaveBeenCalled();
    expect(send()).toBeEnabled();
  });

  it("calls for the list to be read again on a conflict, and stays open", async () => {
    const user = userEvent.setup();
    apiFetch.mockRejectedValue(
      new ApiRequestError(409, {
        error: { code: "conflict", message: "That request has already been carried out." },
      }),
    );
    const { onConflict, onDone } = show();
    await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
    await user.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That request has already been carried out.",
    );
    expect(onConflict).toHaveBeenCalledOnce();
    expect(onDone).not.toHaveBeenCalled();
  });
});
