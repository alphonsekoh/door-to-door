import { describe, expect, it } from "vitest";
import { instantToDueDay } from "@/lib/history/follow-ups";
import type { SessionFields } from "@/generated/types.gen";
import {
  followUpQuery,
  hasFollowUpFilter,
  NO_FOLLOW_UP_FILTERS,
  parseFollowUpFilters,
  parseFollowUpTab,
  sessionOptions,
  toFollowUpSearch,
} from "@/lib/follow-ups/admin-filters";

const ID = "01960000-0000-7000-8000-000000000001";
const params = (search: string) => new URLSearchParams(search);
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d).toISOString();

describe("parseFollowUpTab", () => {
  it("is To review unless the address names another known tab", () => {
    expect(parseFollowUpTab(params(""))).toBe("review");
    expect(parseFollowUpTab(params("tab=nonsense"))).toBe("review");
    expect(parseFollowUpTab(params("tab=list"))).toBe("list");
    expect(parseFollowUpTab(params("tab=dismissed"))).toBe("dismissed");
  });
});

describe("parseFollowUpFilters", () => {
  it("has none by default", () => {
    expect(parseFollowUpFilters(params("tab=list"))).toEqual(NO_FOLLOW_UP_FILTERS);
  });

  it("keeps a session's id, and none", () => {
    expect(parseFollowUpFilters(params(`sessionId=${ID}`)).sessionId).toBe(ID);
    expect(parseFollowUpFilters(params("sessionId=none")).sessionId).toBe("none");
  });

  it("reads junk as unset", () => {
    expect(parseFollowUpFilters(params("sessionId=nope&from=yesterday&to=5")).sessionId).toBe("");
    expect(parseFollowUpFilters(params("from=yesterday&to=5"))).toEqual(NO_FOLLOW_UP_FILTERS);
  });

  it("keeps a year that is still being typed, as a date input passes through it", () => {
    for (const day of ["0002-12-16", "0020-12-16", "0202-12-16"]) {
      expect(parseFollowUpFilters(params(`from=${day}&to=${day}`))).toMatchObject({
        from: day,
        to: day,
      });
    }
    expect(parseFollowUpFilters(params("from=0004-02-29")).from).toBe("0004-02-29");
    expect(parseFollowUpFilters(params("from=0002-02-29")).from).toBe("");
  });

  it("keeps a real day and drops one that is not on the calendar or not padded", () => {
    expect(parseFollowUpFilters(params("from=2026-02-28&to=2026-12-31"))).toMatchObject({
      from: "2026-02-28",
      to: "2026-12-31",
    });
    expect(parseFollowUpFilters(params("from=2026-02-30&to=2026-1-5"))).toEqual(
      NO_FOLLOW_UP_FILTERS,
    );
  });
});

describe("toFollowUpSearch", () => {
  it("always writes the tab, then what is set, in a fixed order", () => {
    expect(toFollowUpSearch("list", NO_FOLLOW_UP_FILTERS)).toBe("tab=list");
    expect(
      toFollowUpSearch("review", { to: "2026-02-03", from: "2026-01-02", sessionId: ID }),
    ).toBe(`tab=review&sessionId=${ID}&from=2026-01-02&to=2026-02-03`);
  });

  it("round-trips through parse", () => {
    const filters = { sessionId: "none", from: "2026-01-02", to: "" };
    const search = toFollowUpSearch("dismissed", filters);
    expect(parseFollowUpTab(params(search))).toBe("dismissed");
    expect(parseFollowUpFilters(params(search))).toEqual(filters);
  });
});

describe("hasFollowUpFilter", () => {
  it("is true when any one is set", () => {
    expect(hasFollowUpFilter(NO_FOLLOW_UP_FILTERS)).toBe(false);
    expect(hasFollowUpFilter({ ...NO_FOLLOW_UP_FILTERS, sessionId: "none" })).toBe(true);
    expect(hasFollowUpFilter({ ...NO_FOLLOW_UP_FILTERS, from: "2026-01-02" })).toBe(true);
    expect(hasFollowUpFilter({ ...NO_FOLLOW_UP_FILTERS, to: "2026-01-02" })).toBe(true);
  });
});

describe("followUpQuery", () => {
  it("is each tab's own read with no filters", () => {
    expect(followUpQuery("review", NO_FOLLOW_UP_FILTERS)).toEqual({ status: "suggested" });
    expect(followUpQuery("list", NO_FOLLOW_UP_FILTERS)).toEqual({
      status: "listed",
      outstanding: "true",
    });
    expect(followUpQuery("dismissed", NO_FOLLOW_UP_FILTERS)).toEqual({ deleted: "true" });
  });

  it("sends a session as its id", () => {
    expect(followUpQuery("review", { ...NO_FOLLOW_UP_FILTERS, sessionId: ID })).toEqual({
      status: "suggested",
      sessionId: ID,
    });
  });

  it("sends none as fromSession=false, with no session", () => {
    expect(followUpQuery("review", { ...NO_FOLLOW_UP_FILTERS, sessionId: "none" })).toEqual({
      status: "suggested",
      fromSession: "false",
    });
  });

  it("sends the device's midnights: From's own, and the day after To's", () => {
    expect(
      followUpQuery("dismissed", { sessionId: "", from: "2026-03-05", to: "2026-12-31" }),
    ).toEqual({
      deleted: "true",
      createdSince: local(2026, 3, 5),
      createdBefore: local(2027, 1, 1),
    });
  });
});

describe("a partial year in the query", () => {
  it("is the year typed, never read as 19xx", () => {
    const query = followUpQuery("review", { sessionId: "", from: "0002-12-16", to: "0020-12-31" });
    expect(instantToDueDay(query["createdSince"] ?? null)).toBe("0002-12-16");
    expect(instantToDueDay(query["createdBefore"] ?? null)).toBe("0021-01-01");
  });
});

const session = (over: Partial<SessionFields>): SessionFields => ({
  id: ID,
  title: "March",
  kind: "regular",
  status: "ended",
  startedAt: new Date(2026, 2, 3, 12).toISOString(),
  endedAt: null,
  createdBy: { id: ID, name: "Admin" },
  createdAt: new Date(2026, 2, 1).toISOString(),
  ...over,
});

describe("sessionOptions", () => {
  it("leaves drafts out and labels each by title, day and kind", () => {
    const options = sessionOptions([
      session({ id: "a", status: "draft", startedAt: null }),
      session({ id: "b", title: "Return", kind: "follow_up" }),
      session({ id: "c" }),
    ]);
    expect(options.map((option) => option.label).sort()).toEqual([
      "March · 3 Mar 2026 · Door-to-door",
      "Return · 3 Mar 2026 · Follow-up",
    ]);
    expect(options.map((option) => option.value).sort()).toEqual(["b", "c"]);
  });

  it("puts the newest start first, and settles a tie by id, highest first", () => {
    const day = (d: number) => new Date(2026, 2, d, 12).toISOString();
    const options = sessionOptions([
      session({ id: "a", startedAt: day(1) }),
      session({ id: "b", startedAt: day(5) }),
      session({ id: "c", startedAt: day(3) }),
      session({ id: "d", startedAt: day(3) }),
    ]);
    expect(options.map((option) => option.value)).toEqual(["b", "d", "c", "a"]);
  });
});
