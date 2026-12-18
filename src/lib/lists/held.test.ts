import { describe, expect, it } from "vitest";
import { answered, failed, type Held, type HeldNote, patched, pickFailed } from "@/lib/lists/held";

const ready = (note: HeldNote | null): Held<string> => ({ status: "ready", data: "old", note });

describe("answered", () => {
  it("is ready with no note after a first read, a pick or a reload", () => {
    for (const read of ["first", "pick", "reload"] as const) {
      expect(answered({ status: "loading" }, "new", read)).toEqual({
        status: "ready",
        data: "new",
        note: null,
      });
      expect(
        answered(ready({ kind: "failed", read: "reload", message: "x", n: 1 }), "new", read),
      ).toEqual({ status: "ready", data: "new", note: null });
      expect(answered(ready({ kind: "loaded", n: 2 }), "new", read)).toEqual({
        status: "ready",
        data: "new",
        note: null,
      });
    }
  });

  it("says Loaded after a retry, counting on", () => {
    expect(
      answered(ready({ kind: "failed", read: "pick", message: "x", n: 2 }), "new", "retry"),
    ).toEqual({ status: "ready", data: "new", note: { kind: "loaded", n: 3 } });
    expect(answered({ status: "error", message: "x" }, "new", "retry").status).toBe("ready");
  });

  it("keeps Loaded across a poll or a page", () => {
    const loaded = ready({ kind: "loaded", n: 3 });
    expect(answered(loaded, "new", "poll")).toEqual({ ...loaded, data: "new" });
    expect(answered(loaded, "new", "more")).toEqual({ ...loaded, data: "new" });
  });

  it("clears a failure on a poll, and keeps a reload's across a page", () => {
    const reload = ready({ kind: "failed", read: "reload", message: "x", n: 1 });
    expect(answered(reload, "new", "poll")).toEqual({ status: "ready", data: "new", note: null });
    expect(answered(reload, "new", "more")).toEqual({ ...reload, data: "new" });
  });

  it("drops a failed page and a failed pick when a page lands", () => {
    for (const read of ["more", "pick"] as const) {
      expect(answered(ready({ kind: "failed", read, message: "x", n: 1 }), "new", "more")).toEqual({
        status: "ready",
        data: "new",
        note: null,
      });
    }
  });
});

describe("failed", () => {
  it("replaces the screen when nothing was shown yet", () => {
    expect(failed({ status: "loading" }, "first", "No.")).toEqual({
      status: "error",
      message: "No.",
    });
    expect(failed({ status: "error", message: "Old." }, "retry", "No.")).toEqual({
      status: "error",
      message: "No.",
    });
  });

  it("says nothing of a poll: the state is the same one", () => {
    const held = ready(null);
    expect(failed(held, "poll", "No.")).toBe(held);
    const loaded = ready({ kind: "loaded", n: 1 });
    expect(failed(loaded, "poll", "No.")).toBe(loaded);
  });

  it("keeps the data and notes a failed pick, reload or page", () => {
    for (const read of ["pick", "reload", "more"] as const) {
      expect(failed(ready(null), read, "No.")).toEqual({
        status: "ready",
        data: "old",
        note: { kind: "failed", read, message: "No.", n: 1 },
      });
    }
  });

  it("counts failures so each is a new node", () => {
    const again = failed(
      ready({ kind: "failed", read: "reload", message: "A", n: 4 }),
      "reload",
      "B",
    );
    expect(again).toMatchObject({ note: { message: "B", n: 5 } });
  });

  it("keeps a pick failure through a reload failure", () => {
    const held = ready({ kind: "failed", read: "pick", message: "A", n: 1 });
    expect(failed(held, "reload", "B")).toMatchObject({ note: { read: "pick", n: 2 } });
  });

  it("keeps what failed through a failed retry, and counts on", () => {
    for (const read of ["pick", "reload"] as const) {
      expect(
        failed(ready({ kind: "failed", read, message: "A", n: 1 }), "retry", "B"),
      ).toMatchObject({ note: { read, message: "B", n: 2 } });
    }
  });

  it("calls a retry that finds no failure a reload", () => {
    expect(failed(ready({ kind: "loaded", n: 2 }), "retry", "B")).toMatchObject({
      note: { kind: "failed", read: "reload", n: 3 },
    });
  });
});

describe("patched", () => {
  it("changes what is shown and keeps the note", () => {
    const note: HeldNote = { kind: "failed", read: "reload", message: "x", n: 1 };
    expect(patched(ready(note), (data) => `${data}!`)).toEqual({
      status: "ready",
      data: "old!",
      note,
    });
  });

  it('clears "Loaded.", which an amendment is a change to, and keeps a null note null', () => {
    expect(patched(ready({ kind: "loaded", n: 2 }), (data) => `${data}!`)).toEqual({
      status: "ready",
      data: "old!",
      note: null,
    });
    expect(patched(ready(null), (data) => `${data}!`).status).toBe("ready");
  });

  it("leaves a screen with nothing shown yet as it is", () => {
    const loading: Held<string> = { status: "loading" };
    const error: Held<string> = { status: "error", message: "x" };
    expect(patched<string>(loading, (data) => `${data}!`)).toBe(loading);
    expect(patched<string>(error, (data) => `${data}!`)).toBe(error);
  });
});

describe("pickFailed", () => {
  it("is true only for a failed pick", () => {
    expect(pickFailed({ kind: "failed", read: "pick", message: "x", n: 1 })).toBe(true);
    expect(pickFailed({ kind: "failed", read: "reload", message: "x", n: 1 })).toBe(false);
    expect(pickFailed({ kind: "loaded", n: 1 })).toBe(false);
    expect(pickFailed(null)).toBe(false);
  });
});
