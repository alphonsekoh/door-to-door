import { afterEach, describe, expect, it, vi } from "vitest";
import { readRevisits } from "@/lib/offline/read-revisits";
import { entryFor, history, visit } from "../../../test/thread-fixtures";

const OUTING = "0190a000-0000-7000-8000-0000000000cc";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function respond(status: number, json: () => Promise<unknown>) {
  const fetch = vi.fn().mockResolvedValue({ ok: status < 400, status, json });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("readRevisits", () => {
  it("asks the server afresh for the outing's list", async () => {
    const fetch = respond(200, () => Promise.resolve({ data: [] }));
    expect(await readRevisits(OUTING)).toEqual([]);
    expect(fetch).toHaveBeenCalledWith(
      `/api/sessions/${OUTING}/revisits`,
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("keeps a list whose latest visit and household hold values this build does not know", async () => {
    const h = history(
      1,
      [visit("0190a000-0000-7000-8000-000000000091", { interestLevel: "maybe" as never })],
      "jedi" as never,
    );
    const note = {
      id: "0190a000-0000-7000-8000-0000000000f1",
      householdId: h.household.id,
      blockId: h.block.id,
      blockName: "123",
      unitNumber: "#05-01",
      visitId: null,
      status: "listed",
      author: { id: "0190a000-0000-7000-8000-00000000000a", name: "Admin", image: null },
      note: "Bring the booklet",
      dueDate: null,
      doneAt: null,
      doneBy: null,
      listedAt: "2026-10-15T09:00:00.000Z",
      listedBy: { id: "0190a000-0000-7000-8000-00000000000a", name: "Admin", image: null },
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
      waitingSuggestionBy: null,
      createdAt: "2026-10-15T09:00:00.000Z",
    };
    const entry = {
      ...entryFor(h),
      notes: [note],
      household: { ...h.household, religion: "jedi" as never },
    };
    respond(200, () => Promise.resolve({ data: [entry] }));
    expect(await readRevisits(OUTING)).toEqual([entry]);
  });

  it.each([
    ["a refusal, such as nobody signed in", 401, { error: { code: "unauthorized" } }],
    ["a server failure", 500, { data: [] }],
    ["an answer that is not the list", 200, { data: [{ household: null }] }],
  ])("is null for %s", async (_, status, body) => {
    respond(status, () => Promise.resolve(body));
    expect(await readRevisits(OUTING)).toBeNull();
  });

  it("is null with no signal, or when the read stalls", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await readRevisits(OUTING)).toBeNull();

    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => {
              reject(new DOMException("timed out", "TimeoutError"));
            });
          }),
      ),
    );
    const read = readRevisits(OUTING, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await read).toBeNull();
  });
});
