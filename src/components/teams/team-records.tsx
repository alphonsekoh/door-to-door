"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OwnRecords, TEAM_VIEW_NOTE } from "@/components/history/own-records";
import type { HistoryEntry, HistoryList } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { ownHistoryRequest } from "@/lib/teams/team-view";
import { usePressFocus } from "@/lib/hooks/use-press-focus";

const PAGE_SIZE = 20;

type State =
  | { status: "loading" }
  | { status: "ready"; entries: HistoryEntry[]; total: number }
  | { status: "error"; message: string };

/* Every record the member or a team they are on now made, newest first. */
export function TeamRecords() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  /* Show more is disabled while it reads, and gets focus back as it is enabled. */
  const { notePress, giveBack } = usePressFocus();
  /* Replaces Show earlier records on the last page, and takes its focus with
     no scroll: the records just read sit above it (D-300-8). */
  const endLine = useRef<HTMLParagraphElement>(null);
  /* A reload after an amend can cross a "Show more"; only the newest lands. */
  const generation = useRef(0);

  const load = useCallback(async (offset: number) => {
    const mine = ++generation.current;
    try {
      const page = await apiFetch<HistoryList>(
        `/history/mine?${ownHistoryRequest("team", {}, { limit: PAGE_SIZE, offset })}`,
      );
      if (mine !== generation.current) return;
      setState((current) => ({
        status: "ready",
        entries:
          offset === 0 || current.status !== "ready"
            ? page.data
            : [...current.entries, ...page.data],
        total: page.pagination.total,
      }));
    } catch (error) {
      if (mine !== generation.current) return;
      setState({
        status: "error",
        message: failureLine(error, "Could not load your team's records."),
      });
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(0), 0);
    return () => {
      clearTimeout(timer);
      generation.current += 1;
    };
  }, [load]);

  const note = (
    <p className="text-caption text-foreground-muted">
      Your session list counts only your own records. {TEAM_VIEW_NOTE}
    </p>
  );

  if (state.status === "loading") {
    return <p className="text-body text-foreground-muted">Loading…</p>;
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-body">{state.message}</p>
        <button
          type="button"
          onClick={() => void load(0)}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  const { entries, total } = state;

  return (
    <div className="space-y-4">
      {note}
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted">
          Nothing recorded by you or your team yet.
        </p>
      ) : (
        <OwnRecords entries={entries} showOuting onAmended={() => void load(0)} />
      )}

      {entries.length >= total && entries.length > PAGE_SIZE ? (
        <p ref={endLine} tabIndex={-1} className="scroll-clear-nav text-body text-foreground-muted">
          No earlier records.
        </p>
      ) : null}
      {entries.length < total ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => {
            notePress();
            setLoadingMore(true);
            void load(entries.length).finally(() => {
              setLoadingMore(false);
              giveBack(endLine, { scroll: false });
            });
          }}
          className="min-h-12 w-full btn-secondary rounded-xl text-body font-medium"
        >
          {loadingMore ? "Loading…" : "Show earlier records"}
        </button>
      ) : null}
    </div>
  );
}
