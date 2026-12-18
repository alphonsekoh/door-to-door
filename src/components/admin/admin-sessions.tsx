"use client";

import Link from "next/link";
import { type ReactNode, startTransition, useCallback, useEffect, useRef, useState } from "react";
import { CreateSessionForm } from "@/components/sessions/create-session-form";
import { KindBadge } from "@/components/sessions/kind-badge";
import { DeleteDraftButton } from "@/components/sessions/delete-draft-button";
import { SessionActionButton } from "@/components/sessions/session-action-button";
import type { SessionList, SessionListEntry, SessionStatus } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { type LeftRows, useLeftRow } from "@/lib/hooks/use-left-row";
import { leftRowAttr } from "@/lib/lists/left-row";
import { sessionAction, sessionDates, statusLabel } from "@/lib/session/sessions";

const PAGE_SIZE = 25;

const ADMIN_SCREENS = [
  { href: "/admin/follow-ups", label: "Follow-up list" },
  { href: "/admin/attention", label: "Needs a return visit" },
  { href: "/admin/history", label: "All records" },
  { href: "/admin/team", label: "Team" },
  { href: "/admin/privacy", label: "Erasure requests" },
] as const;

type State =
  | { status: "loading" }
  | { status: "ready"; sessions: SessionListEntry[] }
  | { status: "error"; message: string };

/* Keyed by SessionStatus rather than string, so every status is covered and
   the lookup needs no fallback. */
const STATUS_STYLE: Record<SessionStatus, string> = {
  active: "border-interest-high bg-interest-high/20",
  draft: "border-interest-medium bg-interest-medium/20",
  ended: "border-interest-none bg-interest-none/15",
};

/*
 * The admin landing page's body. New session comes first and stays put: below
 * the notices and four links, it sat behind the bottom nav on a 664px iPhone.
 * `notices` (what waits for a decision, what is overdue) follow it, and only
 * the list waits for the sessions to load. From lg the list is a table of
 * dates and sizes, and the page is as wide as a table wants (D-283-15).
 */
export function AdminSessions({ notices }: { notices?: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  /* Every read of the list drawn, counted with what it read: a row's action
     button tells by it that a read since its refusal has landed. */
  const [reads, setReads] = useState(0);
  /* A refusal's re-read, another row's reload and a new session's can cross;
     only the newest answer may land (D-28-7). An older one drew "Running
     now" over a session read since as ended. */
  const generation = useRef(0);
  const left = useLeftRow();
  const { failed } = left;

  /* A transition: it draws New session's form again, and set urgently inside
     the input event of a name being typed it put the name back (#171). The
     count goes in the same one, so it lands with the rows it counts. */
  const load = useCallback(async () => {
    const mine = ++generation.current;
    let next: State;
    try {
      const page = await apiFetch<SessionList>(`/sessions?limit=${String(PAGE_SIZE)}`);
      next = { status: "ready", sessions: page.data };
    } catch (error) {
      next = {
        status: "error",
        message: failureLine(error, "Could not load the sessions."),
      };
    }
    /* Before the transition, so a dropped answer counts no read either. */
    if (mine !== generation.current) return;
    if (next.status === "error") failed();
    startTransition(() => {
      setState(next);
      setReads((count) => count + 1);
    });
  }, [failed]);

  /* Another change to the list: a row's sentence goes with it (D-300-2). */
  const changed = useCallback(async () => {
    left.clear();
    await load();
  }, [left, load]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load]);

  return (
    <div data-wide="" className="space-y-4">
      <CreateSessionForm onCreated={() => void changed()} />
      {notices}

      {/* Two a row while each has 12ch, one a row past that: squeezed, "All
          records" was set a word a line at the largest text. */}
      <nav
        aria-label="Admin screens"
        className="flex flex-wrap gap-2 lg:grid lg:grid-cols-[repeat(auto-fit,minmax(12ch,1fr))]"
      >
        {ADMIN_SCREENS.map((screen) => (
          <Link
            key={screen.href}
            href={screen.href}
            className="flex min-h-12 flex-[1_1_max(40%,12ch)] btn-secondary items-center justify-center rounded-xl px-3 text-center text-body font-medium"
          >
            {screen.label}
          </Link>
        ))}
      </nav>

      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading…</p>
      ) : state.status === "error" ? (
        <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
          <p className="text-body">{state.message}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
          >
            Try again
          </button>
        </div>
      ) : (
        <SessionRows
          sessions={state.sessions}
          read={reads}
          left={left}
          onChanged={() => void changed()}
          onDeleted={() => void load()}
        />
      )}
    </div>
  );
}

const NEW_COLUMN =
  "hidden basis-full order-2 text-caption text-foreground-muted lg:block wide-table:table-cell wide-table:px-3 wide-table:py-3 wide-table:text-body wide-table:text-foreground wide-table:align-middle";

const HEAD_CELL =
  "wide-table:table-cell wide-table:border-b wide-table:border-border wide-table:px-3 wide-table:py-2 wide-table:text-start wide-table:text-caption wide-table:font-semibold wide-table:text-foreground-muted";

function SessionRows({
  sessions,
  read,
  left,
  onChanged,
  onDeleted,
}: {
  sessions: SessionListEntry[];
  read: number;
  left: LeftRows;
  /* Any change but a delete's. */
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const gone = left.placed(
    "sessions",
    sessions.map((session) => session.id),
  );
  return sessions.length === 0 ? (
    <>
      {gone === null ? null : <LeftLine rows={left} left={gone.left} as="div" />}
      <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
        <p className="text-body font-medium">No sessions yet.</p>
        <p className="mt-1 text-body text-foreground-muted">
          Create one, attach the blocks, then start it when everyone is ready.
        </p>
      </div>
    </>
  ) : (
    /* A real table with its roles said outright, a table only where there is
       room for one, and the cards below that (D-283-14). */
    <div className="@container/data-table">
      <table
        role="table"
        aria-label="Sessions"
        className="block w-full wide-table:table wide-table:border-collapse"
      >
        <thead role="rowgroup" className="hidden wide-table:table-header-group">
          <tr role="row" className="wide-table:table-row">
            {["Session", "Kind", "Status", "Dates", "Blocks", "Visits"].map((label) => (
              <th key={label} role="columnheader" scope="col" className={HEAD_CELL}>
                {label}
              </th>
            ))}
            <th role="columnheader" scope="col" className={HEAD_CELL}>
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody
          role="rowgroup"
          className="block space-y-2 wide-table:table-row-group wide-table:space-y-0"
        >
          {withLeftLine(
            sessions,
            gone,
            (session) => session.id,
            (session, index) => (
              /* At large text the action drops under the title rather than
                 squeeze it to a sliver that paints over the button. */
              <tr
                {...leftRowAttr("sessions", session.id)}
                role="row"
                className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-surface p-4 wide-table:table-row wide-table:rounded-none wide-table:border-0 wide-table:border-b wide-table:p-0"
              >
                <th
                  role="rowheader"
                  scope="row"
                  className="block min-w-0 flex-[1_1_12ch] text-start font-normal wide-table:table-cell wide-table:px-3 wide-table:py-3 wide-table:align-middle"
                >
                  <Link href={`/admin/sessions/${session.id}`} className="block min-w-0">
                    <span className="block text-title font-semibold wrap-anywhere">
                      {session.title}
                    </span>
                    {/* The table has these as columns of their own. */}
                    <span className="mt-1 flex flex-wrap gap-2 wide-table:hidden">
                      <StatusChip status={session.status} />
                      <KindBadge kind={session.kind} />
                    </span>
                  </Link>
                </th>
                {/* Said by the badge under the title until the table has its column. */}
                <td
                  role="cell"
                  className="hidden wide-table:table-cell wide-table:px-3 wide-table:align-middle wide-table:whitespace-nowrap"
                >
                  {session.kind === "follow_up" ? <KindBadge kind="follow_up" /> : "Door-to-door"}
                </td>
                <td
                  role="cell"
                  className="hidden wide-table:table-cell wide-table:px-3 wide-table:align-middle"
                >
                  <StatusChip status={session.status} />
                </td>
                <td role="cell" className={NEW_COLUMN}>
                  {sessionDates(session)}
                </td>
                <td role="cell" className={`${NEW_COLUMN} wide-table:tabular-nums`}>
                  <span className="wide-table:hidden">Blocks: </span>
                  {session.blockCount}
                </td>
                <td role="cell" className={`${NEW_COLUMN} wide-table:tabular-nums`}>
                  <span className="wide-table:hidden">Visits: </span>
                  {session.visitCount}
                </td>
                {/*
                The action sits on the row, not behind the detail screen.
                Reopening a session ended by mistake has to be two taps from
                here, because a member mid-amendment is locked out until it is.
                One slot, keyed by nothing that changes with the status: when a
                refused End reads the session back as ended, the same button
                turns into Reopen, keeping its failure and its focus.
              */}
                <td
                  role="cell"
                  className="order-1 block wide-table:table-cell wide-table:px-3 wide-table:py-2 wide-table:align-middle"
                >
                  <div className="flex flex-col items-start gap-2">
                    <SessionActionButton
                      sessionId={session.id}
                      spec={sessionAction(session.status)}
                      read={read}
                      primary={false}
                      stacked
                      onDone={onChanged}
                      onStale={onChanged}
                    />
                    <DeleteDraftButton
                      session={session}
                      read={read}
                      at={index}
                      left={left}
                      onDeleted={onDeleted}
                      onStale={onDeleted}
                    />
                  </div>
                </td>
              </tr>
            ),
            (line) => (
              <LeftLine rows={left} left={line} as="tr" colSpan={7} table="wide" />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function StatusChip({ status }: { status: SessionStatus }) {
  return (
    <span
      className={`inline-block rounded-md border px-2 py-0.5 text-caption font-medium whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      {statusLabel(status)}
    </span>
  );
}
