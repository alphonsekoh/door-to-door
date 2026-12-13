"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OutstandingFollowUps } from "@/components/follow-ups/outstanding-follow-ups";
import { PageFailure } from "@/components/ui/list-note";
import { PageHeader } from "@/components/ui/page-header";
import { ScopeToggle } from "@/components/ui/scope-toggle";
import { SessionHistoryCard } from "@/components/history/session-history-card";
import { TeamRecords } from "@/components/teams/team-records";
import type {
  FollowUpList,
  SessionHistoryList,
  SessionHistorySummary,
} from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { answered, failed, type Held, type Read } from "@/lib/lists/held";
import { useRole } from "@/lib/hooks/use-role";
import { parseScope, scopeSearch } from "@/lib/teams/team-view";

/* Small enough to stay quick on a phone, large enough that most members never
   reach for "Show more". */
const PAGE_SIZE = 20;

type Outings = { sessions: SessionHistorySummary[]; total: number };

/*
 * "Me" is the list of sessions, counted from the member's own records only
 * (D-27-1). "My team" is a flat list of records including those made by teams
 * the member is on now: the session counts never change with it, so the two
 * are not mixed on one screen.
 */
export const HISTORY_SUBTITLE = {
  me: "Sessions you have worked, newest first.",
  team: "Records by you and the teams you are on now, newest first.",
} as const;

export function OwnHistoryScreen() {
  const { userId } = useRole();
  const [notes, setNotes] = useState<FollowUpList["data"]>([]);
  const params = useSearchParams();
  /* Not router.replace: once Next's copy of this route is five minutes old,
     that asks the server again, and with no signal left for Offline. */
  const [search, chooseScope] = useAddressFilters(
    "/history",
    scopeSearch(parseScope(new URLSearchParams(params.toString()))),
  );
  const scope = parseScope(new URLSearchParams(search));
  const toggle = (
    <ScopeToggle
      scope={scope}
      onChange={(next) => {
        chooseScope(scopeSearch(next));
      }}
    />
  );

  /* Deliberately forgiving: the notes are a bonus on this screen, and failing
     to fetch them must not hide the history itself. Shown in both views: a
     promise owed is the member's whichever list they are reading. */
  useEffect(() => {
    if (userId === undefined) return;
    const timer = setTimeout(() => {
      apiFetch<FollowUpList>(
        `/follow-ups?authorId=${userId}&status=listed&outstanding=true&limit=10`,
      ).then(
        (page) => {
          setNotes(page.data);
        },
        () => {
          setNotes([]);
        },
      );
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [userId]);

  return (
    <>
      <PageHeader title="History" subtitle={HISTORY_SUBTITLE[scope]} />
      <div className="space-y-4">
        {toggle}
        <OutstandingFollowUps notes={notes} />
        {scope === "team" ? <TeamRecords /> : <OwnOutings />}
      </div>
    </>
  );
}

function OwnOutings() {
  const [state, setState] = useState<Held<Outings>>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  /* Show more is disabled while it reads, and gets focus back as it is enabled. */
  const { notePress, giveBack } = usePressFocus();
  /* Replaces Show earlier sessions on the last page, and takes its focus with
     no scroll: the sessions just read sit above it (D-300-8). */
  const endLine = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (offset: number, read: Read) => {
    try {
      const page = await apiFetch<SessionHistoryList>(
        `/history/mine/sessions?limit=${String(PAGE_SIZE)}&offset=${String(offset)}`,
      );
      setState((current) =>
        answered(
          current,
          {
            sessions:
              offset === 0 || current.status !== "ready"
                ? page.data
                : [...current.data.sessions, ...page.data],
            total: page.pagination.total,
          },
          read,
        ),
      );
    } catch (error) {
      setState((current) =>
        failed(current, read, failureLine(error, "Could not load your history.")),
      );
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(0, "first"), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load]);

  if (state.status === "loading") {
    return <p className="text-body text-foreground-muted">Loading…</p>;
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-body">{state.message}</p>
        <button
          type="button"
          onClick={() => void load(0, "first")}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  const { sessions, total } = state.data;

  return (
    <div className="space-y-4">
      {sessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
          <p className="text-body font-medium">Nothing recorded yet.</p>
          <p className="mt-1 text-body text-foreground-muted">
            Once you knock on your first door, the session will appear here with what you found.
          </p>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {sessions.map((summary) => (
              <SessionHistoryCard key={summary.session.id} summary={summary} />
            ))}
          </ul>

          {sessions.length >= total && sessions.length > PAGE_SIZE ? (
            <p
              ref={endLine}
              tabIndex={-1}
              className="scroll-clear-nav text-body text-foreground-muted"
            >
              No earlier sessions.
            </p>
          ) : null}
          {sessions.length < total ? (
            <button
              ref={moreButton}
              type="button"
              disabled={loadingMore}
              onClick={() => {
                notePress();
                setLoadingMore(true);
                void load(sessions.length, "more").finally(() => {
                  setLoadingMore(false);
                  giveBack(endLine, { scroll: false });
                });
              }}
              className="min-h-12 w-full btn-secondary rounded-xl text-body font-medium"
            >
              <BusyLabel busy={loadingMore} label="Show earlier sessions" busyLabel="Loading…" />
            </button>
          ) : null}
          <PageFailure note={state.note} control={moreButton} />
        </>
      )}
    </div>
  );
}
