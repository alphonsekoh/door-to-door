import { afterAll, describe, expect, it } from "vitest";
import { formatDay, formatDayTime, formatTime, instantToLocalIso } from "@/lib/history/dates";

const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe("formatDay", () => {
  it("writes the day first with a short month, whatever the device locale", () => {
    expect(formatDay(local(2026, 10, 14).toISOString())).toBe("14 Oct 2026");
    expect(formatDay(local(2026, 3, 3).getTime())).toBe("3 Mar 2026");
    expect(formatDay(local(2026, 7, 15))).toBe("15 Jul 2026");
  });
});

describe("formatDayTime", () => {
  it("adds the time on the same day, in twelve-hour time", () => {
    expect(formatDayTime(local(2026, 10, 19, 15, 38))).toBe("19 Oct 2026 at 3:38 pm");
    expect(formatDayTime(local(2026, 10, 19, 9, 5).getTime())).toBe("19 Oct 2026 at 9:05 am");
  });
});

describe("formatTime", () => {
  it("is the time of day alone, in twelve-hour time", () => {
    expect(formatTime(local(2026, 10, 19, 15, 38))).toBe("3:38 pm");
    expect(formatTime(local(2026, 10, 19, 9, 5).toISOString())).toBe("9:05 am");
  });
});

describe("instantToLocalIso", () => {
  // Relies on vitest's forks pool: a threads pool ignores a runtime TZ change.
  const zone = process.env["TZ"];
  afterAll(() => {
    if (zone === undefined) delete process.env["TZ"];
    else process.env["TZ"] = zone;
  });

  it.each([
    ["Asia/Singapore", "2026-02-28T16:30:00.000Z", "2026-03-01T00:30:00+08:00"],
    ["America/New_York", "2026-01-15T03:00:00.000Z", "2026-01-14T22:00:00-05:00"],
    ["America/New_York", "2026-07-15T03:00:00.000Z", "2026-07-14T23:00:00-04:00"],
    ["America/New_York", "2026-11-01T05:30:00.000Z", "2026-11-01T01:30:00-04:00"],
    ["America/New_York", "2026-11-01T06:30:00.000Z", "2026-11-01T01:30:00-05:00"],
    ["America/St_Johns", "2026-01-15T03:00:00.000Z", "2026-01-14T23:30:00-03:30"],
    // Singapore ran on +06:55:25 before 1901; the offset is cut to the minute and the clock with it.
    ["Asia/Singapore", "1890-01-01T00:00:00.000Z", "1890-01-01T06:55:00+06:55"],
    ["UTC", "1969-12-31T23:59:59.999Z", "1969-12-31T23:59:59+00:00"],
    ["Asia/Kolkata", "2026-03-01T00:00:00.000Z", "2026-03-01T05:30:00+05:30"],
    ["Asia/Kathmandu", "2026-03-01T00:00:00.000Z", "2026-03-01T05:45:00+05:45"],
    ["UTC", "2026-03-01T00:30:00.000Z", "2026-03-01T00:30:00+00:00"],
  ])("in %s writes %s as %s", (tz, instant, expected) => {
    process.env["TZ"] = tz;
    expect(instantToLocalIso(instant)).toBe(expected);
  });

  it("drops the milliseconds, as rounding would move 28 Feb 23:59:59.999 into 1 March (D-364-1)", () => {
    process.env["TZ"] = "Asia/Singapore";
    expect(instantToLocalIso("2026-02-28T15:59:59.999Z")).toBe("2026-02-28T23:59:59+08:00");
  });

  it("pads a year below 1000 to four digits", () => {
    process.env["TZ"] = "UTC";
    expect(instantToLocalIso("0999-03-01T00:00:00.000Z")).toBe("0999-03-01T00:00:00+00:00");
  });
});
