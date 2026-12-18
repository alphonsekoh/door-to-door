import type { SessionFields, SessionKind, SessionStatus } from "@/generated/types.gen";
import { formatDay } from "@/lib/history/dates";

/*
 * What an admin may do to a session, and what to call it.
 *
 * Kept out of the components because getting it wrong is how a session ends up
 * unrecoverable: an ended session must always offer reopen, or a member who is
 * mid-amendment loses their work.
 */

export type SessionAction = "start" | "end" | "reopen";

export type ActionSpec = {
  action: SessionAction;
  label: string;
  /* Ending locks members out until someone reopens, so it asks first. */
  confirm: string | null;
  /* Styled as taking something away, the same on the list and the detail. */
  destructive: boolean;
};

/* One per status: the list and a session's page keep one button for it, which
   turns from End to Reopen in place when the session moves under it. */
const SPECS: Record<SessionStatus, ActionSpec> = {
  draft: { action: "start", label: "Start session", confirm: null, destructive: false },
  active: {
    action: "end",
    label: "End session",
    confirm: "Members will not be able to record or amend until it is reopened.",
    destructive: true,
  },
  ended: { action: "reopen", label: "Reopen session", confirm: null, destructive: false },
};

export function sessionAction(status: SessionStatus): ActionSpec {
  return SPECS[status];
}

/* Only a draft can be deleted: a session ever started keeps its records (D-382-2). */
export function deletable(status: SessionStatus): boolean {
  return status === "draft";
}

export const DRAFT_DELETED = "Draft deleted.";
export const DRAFT_ALREADY_GONE = "This draft was already deleted.";
export const DELETE_FAILED = "Could not delete this draft.";

/* What a follow-up draft's delete leaves behind differs: its households are on the list. */
const WHAT_STAYS: Record<SessionKind, string> = {
  regular: "its blocks stay",
  follow_up: "its households stay on the follow-up list",
};

export function deleteDraftConfirm(session: { title: string; kind: SessionKind }): {
  title: string;
  detail: string;
} {
  return {
    title: `Delete ${session.title}?`,
    detail: `It never started, so no records are lost. Any teams formed for it are deleted too; ${WHAT_STAYS[session.kind]}. This can't be undone.`,
  };
}

const LABELS: Record<SessionStatus, string> = {
  draft: "Draft",
  active: "Running now",
  ended: "Ended",
};

export function statusLabel(status: SessionStatus): string {
  return LABELS[status];
}

type Dated = Pick<SessionFields, "status" | "createdAt" | "startedAt" | "endedAt">;

/*
 * When a session happened, for the Sessions table: a draft is when it was
 * created, a running one when it started, an ended one the days it ran. A
 * session that started and ended on one day says that day once.
 */
export function sessionDates(session: Dated): string {
  if (session.status === "draft") return `Created ${formatDay(session.createdAt)}`;
  const from = formatDay(session.startedAt ?? session.createdAt);
  if (session.status === "active") return `Started ${from}`;
  const to = session.endedAt === null ? from : formatDay(session.endedAt);
  return to === from ? from : `${from} to ${to}`;
}

export type KindSpec = { value: SessionKind; label: string; hint: string };

/* The choice an admin makes once, when the session is created. */
export const SESSION_KINDS: readonly KindSpec[] = [
  {
    value: "regular",
    label: "Door-to-door",
    hint: "Knock on every unit in the blocks you attach.",
  },
  {
    value: "follow_up",
    label: "Follow-up",
    hint: "Go back to households you pick from the follow-up list. Members can record any unit in its blocks; a visit at a listed household marks its follow-up done.",
  },
];
