import { describe, expect, it } from "vitest";
import {
  deletable,
  deleteDraftConfirm,
  sessionAction,
  sessionDates,
  statusLabel,
} from "@/lib/session/sessions";

describe("sessionAction", () => {
  it("marks only ending as destructive", () => {
    expect(sessionAction("active").destructive).toBe(true);
    expect(sessionAction("draft").destructive).toBe(false);
    expect(sessionAction("ended").destructive).toBe(false);
  });

  it("offers start on a draft", () => {
    expect(sessionAction("draft").action).toBe("start");
  });

  it("offers end while it runs", () => {
    expect(sessionAction("active").action).toBe("end");
  });

  it("always offers reopen on an ended outing", () => {
    // The failure this guards against is ending by mistake, which locks a
    // member out mid-amendment. Reopen must never be missing.
    expect(sessionAction("ended").action).toBe("reopen");
  });

  it("asks before ending, because members lose access until it is reopened", () => {
    expect(sessionAction("active").confirm).toContain("reopened");
  });

  it("does not stand between an admin and reopening", () => {
    expect(sessionAction("ended").confirm).toBeNull();
  });

  it("does not stand between an admin and starting", () => {
    expect(sessionAction("draft").confirm).toBeNull();
  });

  it("labels every action", () => {
    for (const status of ["draft", "active", "ended"] as const) {
      expect(sessionAction(status).label).not.toBe("");
    }
  });
});

describe("statusLabel", () => {
  it.each([
    ["draft", "Draft"],
    ["active", "Running now"],
    ["ended", "Ended"],
  ] as const)("reads %s as %s", (status, label) => {
    expect(statusLabel(status)).toBe(label);
  });
});

describe("sessionDates", () => {
  const session = {
    createdAt: "2026-10-01T12:00:00Z",
    startedAt: "2026-10-03T12:00:00Z",
    endedAt: "2026-10-05T12:00:00Z",
  };

  it("dates a draft from when it was created", () => {
    expect(sessionDates({ ...session, status: "draft", startedAt: null, endedAt: null })).toBe(
      "Created 1 Oct 2026",
    );
  });

  it("dates a running session from its start", () => {
    expect(sessionDates({ ...session, status: "active", endedAt: null })).toBe(
      "Started 3 Oct 2026",
    );
  });

  it("gives the days an ended session ran", () => {
    expect(sessionDates({ ...session, status: "ended" })).toBe("3 Oct 2026 to 5 Oct 2026");
  });

  it("says one day once", () => {
    expect(sessionDates({ ...session, status: "ended", endedAt: "2026-10-03T13:00:00Z" })).toBe(
      "3 Oct 2026",
    );
  });

  it("falls back to when it was created if it never recorded a start or an end", () => {
    expect(sessionDates({ ...session, status: "active", startedAt: null, endedAt: null })).toBe(
      "Started 1 Oct 2026",
    );
    expect(sessionDates({ ...session, status: "ended", startedAt: null, endedAt: null })).toBe(
      "1 Oct 2026",
    );
  });
});

describe("deletable", () => {
  it("is true for a draft only, whatever a session did since", () => {
    expect(deletable("draft")).toBe(true);
    expect(deletable("active")).toBe(false);
    expect(deletable("ended")).toBe(false);
  });
});

describe("deleteDraftConfirm", () => {
  it("names the draft and says what stays, by kind", () => {
    const regular = deleteDraftConfirm({ title: "Sunday", kind: "regular" });
    expect(regular.title).toBe("Delete Sunday?");
    expect(regular.detail).toBe(
      "It never started, so no records are lost. Any teams formed for it are deleted too; its blocks stay. This can't be undone.",
    );
    expect(deleteDraftConfirm({ title: "Sunday", kind: "follow_up" }).detail).toContain(
      "its households stay on the follow-up list. This can't be undone.",
    );
  });
});
