import type { SessionFields, SessionKind } from "@/generated/types.gen";
import { formatDay } from "@/lib/history/dates";
import { dayAfterToInstant, dueDayToInstant, instantToDueDay } from "@/lib/history/follow-ups";
import { asUuid } from "@/lib/history/record-filters";
import { SESSION_KINDS } from "@/lib/session/sessions";

/*
 * The follow-up list's tab and filters, held in the address (D-29-4). The
 * address is editable, so anything that is not a known tab, a uuid or "none",
 * or a real calendar day, reads as unset rather than coming back a 400.
 */
export type FollowUpTab = "review" | "list" | "dismissed";

export function parseFollowUpTab(params: URLSearchParams): FollowUpTab {
  const tab = params.get("tab");
  return tab === "list" || tab === "dismissed" ? tab : "review";
}

/* `sessionId` is a session's id, "none" for notes written from no visit, or "" for any. */
export type FollowUpFilters = { sessionId: string; from: string; to: string };

export const NO_FOLLOW_UP_FILTERS: FollowUpFilters = { sessionId: "", from: "", to: "" };

/* A day that exists: "2026-02-30" would roll over into March, so it must round-trip.
   Any year is kept, as a half-typed one ("0002-") must stay in the field. */
function asDay(value: string | null): string {
  const instant = value === null ? null : dueDayToInstant(value);
  return value !== null && instant !== null && instantToDueDay(instant) === value ? value : "";
}

export function parseFollowUpFilters(params: URLSearchParams): FollowUpFilters {
  const session = params.get("sessionId");
  return {
    sessionId: session === "none" ? "none" : asUuid(session),
    from: asDay(params.get("from")),
    to: asDay(params.get("to")),
  };
}

/* Always the tab, then what is set, in one order: the address hook compares strings (D-257-4). */
export function toFollowUpSearch(tab: FollowUpTab, filters: FollowUpFilters): string {
  const params = new URLSearchParams({ tab });
  if (filters.sessionId !== "") params.set("sessionId", filters.sessionId);
  if (filters.from !== "") params.set("from", filters.from);
  if (filters.to !== "") params.set("to", filters.to);
  return params.toString();
}

export function hasFollowUpFilter(filters: FollowUpFilters): boolean {
  return filters.sessionId !== "" || filters.from !== "" || filters.to !== "";
}

const BASE: Record<FollowUpTab, Record<string, string>> = {
  review: { status: "suggested" },
  list: { status: "listed", outstanding: "true" },
  dismissed: { deleted: "true" },
};

/* A day is the device's: From starts at its midnight, To ends where the next day's begins. */
export function followUpFilterQuery(filters: FollowUpFilters): Record<string, string> {
  const since = filters.from === "" ? null : dueDayToInstant(filters.from);
  const before = filters.to === "" ? null : dayAfterToInstant(filters.to);
  return {
    ...(filters.sessionId === "none" ? { fromSession: "false" } : {}),
    ...(filters.sessionId === "" || filters.sessionId === "none"
      ? {}
      : { sessionId: filters.sessionId }),
    ...(since === null ? {} : { createdSince: since }),
    ...(before === null ? {} : { createdBefore: before }),
  };
}

export function followUpQuery(tab: FollowUpTab, filters: FollowUpFilters): Record<string, string> {
  return { ...BASE[tab], ...followUpFilterQuery(filters) };
}

const kindLabel = (kind: SessionKind) =>
  SESSION_KINDS.filter((spec) => spec.value === kind)
    .map((spec) => spec.label)
    .join("");

export type SessionOption = { value: string; label: string };

/* A draft never started, so it has no visits to narrow to. Newest start first. */
export function sessionOptions(sessions: readonly SessionFields[]): SessionOption[] {
  return sessions
    .flatMap((session) =>
      // Only a draft has no start.
      session.startedAt === null ? [] : [{ session, startedAt: session.startedAt }],
    )
    .sort(
      (a, b) =>
        Date.parse(b.startedAt) - Date.parse(a.startedAt) ||
        b.session.id.localeCompare(a.session.id),
    )
    .map(({ session, startedAt }) => ({
      value: session.id,
      label: `${session.title} · ${formatDay(startedAt)} · ${kindLabel(session.kind)}`,
    }));
}
