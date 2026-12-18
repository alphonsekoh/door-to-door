"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { OverdueBadge } from "@/components/follow-ups/follow-up-item";
import { ListNote } from "@/components/ui/list-note";
import { SavedLine } from "@/components/ui/saved-line";
import { RevisitPill } from "@/components/follow-ups/revisit-pill";
import { useLocalCopyWriter } from "@/components/sync/local-copy-writer";
import { useThreadCache } from "@/components/sync/thread-cache";
import { InterestChip } from "@/components/ui/interest-chip";
import { UnitNumber } from "@/components/ui/unit-number";
import type { ActiveSession, RevisitEntry, RevisitList as List } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { groupByBlock, progress, revisitState } from "@/lib/follow-ups/revisits";
import { MARKED_DONE, REOPENED } from "@/lib/follow-ups/left-words";
import { followUpRights, waitingCaption } from "@/lib/follow-ups/rights";
import { describeFollowUpFailure, isOverdue } from "@/lib/history/follow-ups";
import { formatDay } from "@/lib/history/dates";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import { useOnline } from "@/lib/hooks/use-online";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { answered, failed, type Held, type Read } from "@/lib/lists/held";
import {
  NO_SAVED_ROWS,
  type SavedRows,
  readFailed,
  readWhole,
  savedRow,
  sayAt,
} from "@/lib/lists/saved-rows";
import { useRole } from "@/lib/hooks/use-role";

const FAILED = "Could not load the follow-up list. Check your signal.";

/*
 * A follow-up session's households, grouped by block, which drive the
 * session screen: a member taps one to record there with its unit filled in
 * (saving the visit marks it done), marks one done that needed no visit,
 * and reopens one marked done too soon. A failed read stays in here, so the
 * team card and the rest of the screen still work.
 */
export function RevisitList({
  active,
  tick,
  isAdmin,
}: {
  active: ActiveSession;
  /* Bumped by the screen's poll and Refresh, so the list re-reads with them. */
  tick: number;
  isAdmin: boolean;
}) {
  const [state, setState] = useState<Held<RevisitEntry[]>>({ status: "loading" });
  /* Rows whose change saved, said once a re-read has failed and until one lands (D-315-7).
     Its rows never leave, so it has no `useLeftRow`. */
  const [saved, setSaved] = useState<SavedRows>(NO_SAVED_ROWS);
  const { noteRevisits } = useLocalCopyWriter();
  const sessionId = active.session.id;
  /* A poll and a Refresh can overlap; only the newest answer may land. */
  const generation = useRef(0);
  /* An interval poll waits while another read is out: it would be the
     newest, and drop that read's answer or its failure line. */
  const out = useRef(0);
  /* The newest session answer, for the offline copy, without re-reading
     the list every time the screen's poll hands over a new object. */
  const latest = useRef(active);
  useEffect(() => {
    latest.current = active;
  }, [active]);

  const load = useCallback(
    async (read: Read) => {
      if (read === "poll" && out.current > 0) return;
      out.current += 1;
      const mine = ++generation.current;
      try {
        const list = await apiFetch<List>(`/sessions/${sessionId}/revisits`);
        if (mine !== generation.current) return;
        setState((previous) => answered(previous, list.data, read));
        setSaved(readWhole);
      } catch {
        if (mine === generation.current) {
          setState((previous) => failed(previous, read, FAILED));
          if (read !== "poll") setSaved(readFailed);
        }
      } finally {
        out.current -= 1;
      }
    },
    [sessionId],
  );

  /* Its own effect, not part of the read: the writer changes once the member
     has loaded (it writes nothing before), and a read made then would be
     skipped while the first is out, leaving the copy with no list and the
     threads with nowhere to be kept (#313). */
  const entries = state.status === "ready" ? state.data : null;
  useEffect(() => {
    if (entries !== null) noteRevisits(latest.current, entries);
  }, [entries, noteRevisits]);

  /* Each read of the list fills the phone's threads of its units, so they
     open at once in the field, offline too. */
  useThreadCache({
    outingId: sessionId,
    revisits: state.status === "ready" ? state.data : null,
    preload: true,
  });

  useEffect(() => {
    /* The screen's own poll and Refresh: a failure says nothing here (D-301-3). */
    const timer = setTimeout(() => void load("poll"), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load, tick]);

  return (
    <section aria-labelledby="revisits-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="revisits-heading" className="text-title font-semibold">
          Households to revisit
        </h2>
        {state.status === "ready" && state.data.length > 0 ? (
          <p className="text-caption text-foreground-muted tabular-nums">{progress(state.data)}</p>
        ) : null}
      </div>

      {state.status === "ready" ? (
        <ListNote note={state.note} onRetry={() => load("retry")} />
      ) : null}

      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading the list…</p>
      ) : state.status === "error" ? (
        <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
          <p className="text-body">{state.message}</p>
          <button
            type="button"
            onClick={() => void load("first")}
            className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
          >
            Try again
          </button>
        </div>
      ) : state.data.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
          <p className="text-body font-medium">No households on the list yet.</p>
          {/* Being on the follow-up list is not enough: an admin adds a
              household to this session, on the session's own page. */}
          {isAdmin ? (
            <Link
              href={`/admin/sessions/${sessionId}`}
              className="mt-1 inline-flex min-h-11 items-center text-body font-medium btn-text"
            >
              Add households to this session
            </Link>
          ) : (
            <p className="mt-1 text-body text-foreground-muted">
              An admin adds households to this session. Tap Refresh to check again.
            </p>
          )}
        </div>
      ) : (
        groupByBlock(state.data).map((group) => (
          <div key={group.block.id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <p className="min-w-0 flex-[1_1_12ch] text-body font-semibold">
                <span className="whitespace-nowrap">Blk {group.block.name}</span>
                <span className="font-normal text-foreground-muted"> · {group.block.street}</span>
              </p>
              <Link
                href={`/blocks/${group.block.id}`}
                className="inline-flex min-h-11 items-center text-body font-medium btn-text"
              >
                Open block
              </Link>
            </div>
            <ul className="overflow-hidden rounded-xl border border-border bg-surface">
              {group.entries.map((entry) => (
                <RevisitRow
                  key={entry.household.id}
                  entry={entry}
                  active={active}
                  said={sayAt(saved, entry.household.id)}
                  onSaved={(words) => {
                    setSaved((rows) => savedRow(rows, entry.household.id, words));
                  }}
                  onChanged={() => void load("reload")}
                />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function RevisitRow({
  entry,
  active,
  said,
  onSaved,
  onChanged,
}: {
  entry: RevisitEntry;
  active: ActiveSession;
  /* What this row's saved change says once the re-read failed (D-315-5). */
  said: string | null;
  /* A change saved, before the list reads again. Not on a refusal. */
  onSaved: (words: string) => void;
  onChanged: () => void;
}) {
  const online = useOnline();
  const { userId, isAdmin } = useRole();
  const [now] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /* Synchronous, so two taps in one frame send one request (D-74-44). */
  const sending = useRef(false);
  const { notePress, giveBack } = usePressFocus();
  /* The failure and the button it pushed down, clear of the nav and a
     banner floating on it, as on Team (D-213-2): it pushed Mark done under
     the install banner (#232). */
  const controls = useFailureInView<HTMLDivElement>(failure);
  const state = revisitState(entry);
  const owed = entry.notes.filter((note) => note.doneAt === null);
  const first = owed[0] ?? entry.notes[0];
  const { household, block } = entry;
  /* A Done row reopens every note it counts, so only where the viewer may
     reopen each; a suggestion waiting at the door is said instead. */
  const rights = entry.notes.map((note) => followUpRights(note, { userId, isAdmin }, active));
  const canReopen = state === "done" && rights.every((right) => right.canResolve);
  const waiting =
    state === "done"
      ? (rights.find((right) => right.waitingSuggestion !== null)?.waitingSuggestion ?? null)
      : null;

  /* Every note that put the household on the list, usually one, closed or
     reopened together. The list is read again whatever came of it: with one
     note changed and the next refused, or a reply lost, only the server
     knows what is still owed. */
  async function change(done: boolean): Promise<void> {
    if (sending.current) return;
    notePress();
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      for (const note of done ? owed : entry.notes) {
        await apiFetch(`/follow-ups/${note.id}`, {
          method: "PATCH",
          body: JSON.stringify({ done }),
        });
      }
      onSaved(done ? MARKED_DONE : REOPENED);
    } catch (error) {
      setFailure(describeFollowUpFailure(error, done ? "save" : "reopen"));
    } finally {
      sending.current = false;
      setBusy(false);
      giveBack();
      onChanged();
    }
  }

  return (
    <li className="border-b border-border last:border-b-0">
      {/* The row opens the block with this unit filled in; Mark done or
          Reopen sits beside it, never inside the link. */}
      <Link
        href={`/blocks/${block.id}?unit=${encodeURIComponent(household.unitNumber)}`}
        className="block press-row px-4 py-3"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 flex-[1_1_12ch] text-body font-semibold tabular-nums">
            <UnitNumber value={household.unitNumber} />
          </span>
          {entry.latestVisit === null ? null : (
            <InterestChip level={entry.latestVisit.interestLevel} />
          )}
          <RevisitPill state={state} />
        </span>
        <span className="block text-caption text-foreground-muted">
          {household.name ?? "Name not known"}
        </span>
        {first === undefined ? null : (
          <span className="mt-1 line-clamp-2 block text-body break-words">{first.note}</span>
        )}
        {first?.dueDate == null ? null : isOverdue(first, now) ? (
          <span className="mt-1 inline-block">
            <OverdueBadge />
          </span>
        ) : (
          <span className="block text-caption text-foreground-muted">
            Due {formatDay(first.dueDate)}
          </span>
        )}
      </Link>
      {state === "done" &&
      !canReopen &&
      waiting === null &&
      failure === null &&
      said === null ? null : (
        <div ref={controls} className="scroll-clear-nav px-4 pb-3">
          <SavedLine words={said} controls={controls} className="mb-2" />
          {failure === null ? null : (
            <p role="alert" className="mb-2 notice-danger">
              {failure}
            </p>
          )}
          {state !== "done" || canReopen ? (
            <button
              type="button"
              disabled={busy || !online}
              onClick={() => void change(state !== "done")}
              className="min-h-11 btn-secondary rounded-lg px-4 text-body font-medium"
            >
              <BusyLabel
                busy={busy}
                label={state === "done" ? "Reopen" : "Mark done"}
                busyLabel="Saving…"
              >
                {/* Each row's button names its door to a screen reader. */}
                <span className="sr-only">, {household.unitNumber}</span>
              </BusyLabel>
            </button>
          ) : null}
          {waiting === null ? null : (
            <p className="mt-1 text-caption break-words text-foreground-muted">
              {waitingCaption(waiting, isAdmin)}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
