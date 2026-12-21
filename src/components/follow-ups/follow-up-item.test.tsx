import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FollowUpItem } from "@/components/follow-ups/follow-up-item";
import type { FollowUp } from "@/generated/types.gen";

const { useRole } = vi.hoisted(() => ({ useRole: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));

const { useOnline } = vi.hoisted(() => ({ useOnline: vi.fn() }));
vi.mock("@/lib/hooks/use-online", () => ({ useOnline }));

const suggestion: FollowUp = {
  id: "1",
  householdId: "h1",
  blockId: "b1",
  blockName: "123",
  unitNumber: "#05-1",
  visitId: null,
  status: "suggested",
  author: { id: "u2", name: "Ann" },
  note: "Note 1",
  dueDate: null,
  doneAt: null,
  doneBy: null,
  listedAt: null,
  listedBy: null,
  deletedAt: null,
  deletedBy: null,
  deleteReason: null,
  waitingSuggestionBy: null,
  createdAt: "2026-10-01T04:00:00.000Z",
};

describe("FollowUpItem's onCancel (#355)", () => {
  beforeEach(() => {
    useRole.mockReturnValue({ userId: "a1", isAdmin: true });
    useOnline.mockReturnValue(true);
  });

  async function cancelled(opener: string, cancel: string) {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <FollowUpItem
        note={suggestion}
        now={new Date("2026-10-02")}
        active={null}
        onCancel={onCancel}
      />,
    );
    await user.click(screen.getByRole("button", { name: opener }));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: cancel }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
  }

  it("fires when the Dismiss sheet is cancelled", async () => {
    await cancelled("Dismiss", "Keep it");
  });

  it("fires when the Add to list sheet is cancelled", async () => {
    await cancelled("Add to list", "Cancel");
  });
});
