import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ApiClientModule from "@/lib/api-client";
import type { FollowUp } from "@/generated/types.gen";
import {
  groupListedByHousehold,
  loadAllListed,
  loadAllListedHouseholds,
} from "@/lib/follow-ups/listed";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const page = (ids: string[], hasMore: boolean) => ({
  data: ids.map((id) => ({ id })),
  pagination: { limit: 2, offset: 0, total: 99, hasMore },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadAllListed", () => {
  it("walks every page of what is still owed", async () => {
    apiFetch
      .mockResolvedValueOnce(page(["a", "b"], true))
      .mockResolvedValueOnce(page(["c"], false));
    expect((await loadAllListed({ pageSize: 2 })).map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(apiFetch.mock.calls.map(([path]) => String(path))).toEqual([
      "/follow-ups?status=listed&outstanding=true&limit=2&offset=0",
      "/follow-ups?status=listed&outstanding=true&limit=2&offset=2",
    ]);
  });

  it("reads a hundred at a time unless told otherwise", async () => {
    apiFetch.mockResolvedValueOnce(page(["a"], false));
    await loadAllListed();
    expect(String(apiFetch.mock.calls[0]?.[0])).toContain("limit=100&offset=0");
  });
});

describe("groupListedByHousehold", () => {
  const listed = (id: string, householdId: string, blockName = "123") =>
    ({
      id,
      householdId,
      blockId: `b-${blockName}`,
      blockName,
      unitNumber: `#0${householdId}`,
    }) as FollowUp;
  /* The server's order, soonest due first: h2 carries two listed notes. */
  const notes = [
    listed("n1", "h2"),
    listed("n2", "h1"),
    listed("n3", "h2"),
    listed("n4", "h3", "9"),
    listed("n5", "h4"),
  ];

  it("makes a household with two listed notes one entry, its notes in order", () => {
    const groups = groupListedByHousehold(notes);
    expect(groups.map((group) => [group.householdId, group.notes.map((note) => note.id)])).toEqual([
      ["h2", ["n1", "n3"]],
      ["h1", ["n2"]],
      ["h3", ["n4"]],
      ["h4", ["n5"]],
    ]);
    expect(groups[0]).toMatchObject({ blockName: "123", unitNumber: "#0h2" });
  });
});

describe("loadAllListedHouseholds", () => {
  const entry = (id: string) => ({ household: { id }, notes: [] });
  const households = (ids: string[], hasMore: boolean) => ({
    data: ids.map(entry),
    pagination: { limit: 2, offset: 0, total: 99, hasMore },
  });

  it("walks every page of the list by household", async () => {
    apiFetch
      .mockResolvedValueOnce(households(["a", "b"], true))
      .mockResolvedValueOnce(households(["c"], false));
    expect((await loadAllListedHouseholds(2)).map((row) => row.household.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(apiFetch.mock.calls.map(([path]) => String(path))).toEqual([
      "/households/listed?limit=2&offset=0",
      "/households/listed?limit=2&offset=2",
    ]);
  });

  it("keeps a household once when a page hands it back again", async () => {
    apiFetch
      .mockResolvedValueOnce(households(["a", "b"], true))
      .mockResolvedValueOnce(households(["b", "c"], false));
    expect((await loadAllListedHouseholds()).map((row) => row.household.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("stops on an empty page though the server says there is more", async () => {
    apiFetch.mockResolvedValueOnce(households([], true));
    expect(await loadAllListedHouseholds()).toEqual([]);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("reads a hundred at a time unless told otherwise", async () => {
    apiFetch.mockResolvedValueOnce(households(["a"], false));
    await loadAllListedHouseholds();
    expect(String(apiFetch.mock.calls[0]?.[0])).toContain("limit=100&offset=0");
  });

  it("fails the whole read when a page fails", async () => {
    apiFetch
      .mockResolvedValueOnce(households(["a"], true))
      .mockRejectedValueOnce(new Error("offline"));
    await expect(loadAllListedHouseholds(1)).rejects.toThrow("offline");
  });
});

describe("loadAllListed with filters", () => {
  it("passes the extra query on to every page", async () => {
    apiFetch.mockResolvedValueOnce(page(["a"], false));
    await loadAllListed({
      pageSize: 2,
      query: { sessionId: "s1", createdSince: "2026-01-01T00:00:00.000Z" },
    });
    const path = String(apiFetch.mock.calls[0]?.[0]);
    expect(Object.fromEntries(new URLSearchParams(path.split("?")[1]))).toEqual({
      status: "listed",
      outstanding: "true",
      sessionId: "s1",
      createdSince: "2026-01-01T00:00:00.000Z",
      limit: "2",
      offset: "0",
    });
  });
});
