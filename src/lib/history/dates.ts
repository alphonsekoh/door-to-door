/*
 * Every date the app shows, in one style on every screen and every browser:
 * "3 Mar 2026", day first as dates are written where the app is used, in the
 * phone's own time zone. A household's history once showed "Due 15 Jul 2026"
 * beside "3/14/2026". The one machine form, the CSV export's local time with
 * its offset (D-369-1), lives here too.
 */
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true });

type Instant = string | number | Date;

export function formatDay(instant: Instant): string {
  return DAY.format(new Date(instant));
}

/* "3:38 pm" */
export function formatTime(instant: Instant): string {
  return TIME.format(new Date(instant));
}

/* "19 Oct 2026 at 3:38 pm" */
export function formatDayTime(instant: Instant): string {
  const date = new Date(instant);
  return `${DAY.format(date)} at ${TIME.format(date)}`;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/*
 * "2026-03-01T00:30:00+08:00": the instant on the viewer's own clock with its
 * offset, so a file agrees with the From/To days they filtered by (D-364-1).
 * Milliseconds are cut, not rounded, so a time never reads as the next second.
 * getTimezoneOffset() is minutes behind UTC, the reverse of an ISO offset. The
 * clock is read from the instant shifted by that same whole-minute offset, so
 * the time and the offset agree even where a zone once had seconds in it.
 */
export function instantToLocalIso(instant: string): string {
  const ahead = -new Date(instant).getTimezoneOffset();
  const shifted = new Date(
    Math.floor((new Date(instant).getTime() + ahead * 60_000) / 1000) * 1000,
  );
  const sign = ahead < 0 ? "-" : "+";
  const minutes = Math.abs(ahead);
  const day = `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  const time = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
  return `${day}T${time}${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
