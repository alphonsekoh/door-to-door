import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ApiClientModule from "@/lib/api-client";
import { loadAllFollowUps, readFollowUps } from "@/lib/follow-ups/pages";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const page = (notes: { id: string; note?: string }[], hasMore: boolean) => ({
  data: notes,
  pagination: { limit: 2, offset: 0, total: 99, hasMore },
});
const ids = (...names: string[]) => names.map((id) => ({ id }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadAllFollowUps", () => {
  it("walks every page of the query, in the server's order", async () => {
    apiFetch
      .mockResolvedValueOnce(page(ids("a", "b"), true))
      .mockResolvedValueOnce(page(ids("c"), false));
    const notes = await loadAllFollowUps({ status: "listed", outstanding: "true" }, 2);
    expect(notes.map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(apiFetch.mock.calls.map(([path]) => String(path))).toEqual([
      "/follow-ups?status=listed&outstanding=true&limit=2&offset=0",
      "/follow-ups?status=listed&outstanding=true&limit=2&offset=2",
    ]);
  });

  it("keeps a note once, where it first came, when a note added ahead of it pushes it onto the next page", async () => {
    apiFetch
      .mockResolvedValueOnce(page(ids("a", "b"), true))
      .mockResolvedValueOnce(page([{ id: "b", note: "read again" }, { id: "c" }], true))
      .mockResolvedValueOnce(page(ids("d"), false));
    const notes = await loadAllFollowUps({}, 2);
    expect(notes.map((note) => note.id)).toEqual(["a", "b", "c", "d"]);
    // The offset counts what the server sent, so the next page starts where it left off.
    expect(String(apiFetch.mock.calls[2]?.[0])).toBe("/follow-ups?limit=2&offset=4");
  });

  it("stops on an empty page, so a miscounting server cannot loop it", async () => {
    apiFetch.mockResolvedValueOnce(page(ids("a"), true)).mockResolvedValueOnce(page([], true));
    expect(await loadAllFollowUps({}, 100)).toHaveLength(1);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("fails as a whole when any page fails", async () => {
    apiFetch
      .mockResolvedValueOnce(page(ids("a"), true))
      .mockRejectedValueOnce(new TypeError("offline"));
    await expect(loadAllFollowUps({}, 100)).rejects.toThrow("offline");
  });
});

describe("readFollowUps", () => {
  const rows = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `n${String(from + i)}` }));
  const query = (call: number) =>
    Object.fromEntries(new URLSearchParams(String(apiFetch.mock.calls[call]?.[0]).split("?")[1]));

  it("reads 280 rows as 100, 100 and 80", async () => {
    apiFetch
      .mockResolvedValueOnce(page(rows(0, 100), true))
      .mockResolvedValueOnce(page(rows(100, 100), true))
      .mockResolvedValueOnce(page(rows(200, 80), true));
    const read = await readFollowUps({ status: "suggested" }, { upTo: 280 });
    expect(read.notes).toHaveLength(280);
    expect(
      apiFetch.mock.calls.map((_, call) => [query(call)["limit"], query(call)["offset"]]),
    ).toEqual([
      ["100", "0"],
      ["100", "100"],
      ["80", "200"],
    ]);
  });

  it("asks for no more than the window in one request when it is smaller than a page", async () => {
    apiFetch.mockResolvedValueOnce(page(rows(0, 60), true));
    await readFollowUps({}, { upTo: 60 });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(query(0)["limit"]).toBe("60");
  });

  it("stops when the server has no more, or sends an empty page", async () => {
    apiFetch.mockResolvedValueOnce(page(rows(0, 5), false));
    expect((await readFollowUps({}, { upTo: 50 })).notes).toHaveLength(5);
    apiFetch.mockClear();
    apiFetch.mockResolvedValueOnce(page(rows(0, 5), true)).mockResolvedValueOnce(page([], true));
    expect((await readFollowUps({}, { upTo: 50 })).notes).toHaveLength(5);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("keeps each note once and takes the total from the last page", async () => {
    apiFetch
      .mockResolvedValueOnce({
        data: ids("a", "b"),
        pagination: { limit: 2, offset: 0, total: 10, hasMore: true },
      })
      .mockResolvedValueOnce({
        data: ids("b", "c"),
        pagination: { limit: 2, offset: 2, total: 11, hasMore: false },
      });
    const read = await readFollowUps({}, { upTo: 50, pageSize: 2 });
    expect(read.notes.map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(read.total).toBe(11);
  });

  it("fetches no further page once a newer read has overtaken it", async () => {
    let overtaken = false;
    apiFetch.mockImplementation(() => {
      overtaken = true;
      return Promise.resolve(page(rows(0, 100), true));
    });
    await readFollowUps({}, { upTo: 500, stale: () => overtaken });
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("fails as a whole when a page fails", async () => {
    apiFetch
      .mockResolvedValueOnce(page(ids("a"), true))
      .mockRejectedValueOnce(new TypeError("offline"));
    await expect(readFollowUps({}, { upTo: 500 })).rejects.toThrow("offline");
  });
});
