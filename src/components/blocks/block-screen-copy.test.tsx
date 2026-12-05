import "fake-indexeddb/auto";
import { render, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ApiClientModule from "@/lib/api-client";
import { BlockScreen } from "@/components/blocks/block-screen";
import { forgetThreads } from "@/components/sync/thread-cache";
import type { HouseholdHistory } from "@/generated/types.gen";
import { loadLocalCopy } from "@/lib/offline/local-copy-store";
import type { QueuedVisit } from "@/lib/sync/types";
import {
  BLOCK,
  BLOCK_ID,
  entryFor,
  history,
  OUTING_ID,
  STAMP,
} from "../../../test/thread-fixtures";

/* The real writer, thread cache and copy store, on fake-indexeddb: only the
   network, the sign-in and the queue are stood in for. */
const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const { useRole, useSession } = vi.hoisted(() => ({ useRole: vi.fn(), useSession: vi.fn() }));
vi.mock("@/lib/hooks/use-role", () => ({ useRole }));
vi.mock("next-auth/react", () => ({ useSession }));

const { readThread } = vi.hoisted(() => ({
  readThread: vi.fn<(id: string) => Promise<HouseholdHistory | null>>(),
}));
vi.mock("@/lib/offline/read-thread", () => ({ readThread }));

const { useSyncQueue } = vi.hoisted(() => ({ useSyncQueue: vi.fn() }));
vi.mock("@/components/sync/sync-provider", () => ({ useSyncQueue }));

const ALICE = "0190a000-0000-7000-8000-00000000000a";
const unit = history(1);
const member = { id: ALICE, name: "Alice Tan", image: null };
const entry = {
  ...entryFor(unit),
  notes: [
    {
      id: "0190a000-0000-7000-8000-0000000000f1",
      householdId: unit.household.id,
      blockId: BLOCK_ID,
      status: "listed" as const,
      listedAt: STAMP,
      listedBy: member,
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
      waitingSuggestionBy: null,
      blockName: BLOCK.name,
      unitNumber: unit.household.unitNumber,
      visitId: null,
      author: member,
      note: "Come back on Sunday",
      dueDate: null,
      doneAt: null,
      doneBy: null,
      createdAt: STAMP,
    },
  ],
};

const followUp = {
  session: {
    id: OUTING_ID,
    title: "Revisits",
    kind: "follow_up",
    status: "active",
    startedAt: STAMP,
    endedAt: null,
    createdBy: { id: ALICE, name: "Admin" },
    createdAt: STAMP,
  },
  blocks: [{ block: BLOCK, visitCount: 0, householdCount: 0, activeMembers: [] }],
  picks: [],
};

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  forgetThreads();
  useSyncQueue.mockReturnValue({
    records: [] as QueuedVisit[],
    inFlight: new Set<string>(),
    justSaved: new Set<string>(),
    block: null,
    syncedVersion: 0,
    ownerId: undefined,
    enqueue: null,
    retry: vi.fn(),
    retryAll: vi.fn(),
  });
  readThread.mockResolvedValue(unit);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the follow-up list on the block screen, with the real offline copy", () => {
  it("reaches the copy, and then its unit's thread, when the member loads while the list is read", async () => {
    useRole.mockReturnValue({ userId: undefined, isLoading: true });
    useSession.mockReturnValue({ data: null });
    let land: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith("/sessions/active")) return Promise.resolve(followUp);
      if (path.endsWith("/teams")) return Promise.resolve({ data: [] });
      if (path.endsWith("/revisits")) {
        return new Promise((resolve) => {
          land = resolve;
        });
      }
      return Promise.resolve({
        data: [],
        pagination: { limit: 100, offset: 0, total: 0, hasMore: false },
      });
    });
    const view = render(<BlockScreen blockId={BLOCK_ID} />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith(`/sessions/${OUTING_ID}/revisits`);
    });

    // The member is known while the read is still out.
    useRole.mockReturnValue({ userId: ALICE, role: "member", isAdmin: false, isMember: true });
    useSession.mockReturnValue({ data: { user: { id: ALICE, name: "Alice Tan" } } });
    view.rerender(<BlockScreen blockId={BLOCK_ID} />);
    land({ data: [entry] });

    await waitFor(async () => {
      const copy = await loadLocalCopy();
      expect(copy?.revisits?.map((entry) => entry.household.id)).toEqual([unit.household.id]);
      expect(copy?.threads.map((thread) => thread.history.household.id)).toEqual([
        unit.household.id,
      ]);
    });
    expect(apiFetch.mock.calls.filter(([path]) => String(path).endsWith("/revisits"))).toHaveLength(
      1,
    );
  });
});
