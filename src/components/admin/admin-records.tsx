"use client";

import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AmendVisitSheet } from "@/components/visits/amend-visit-sheet";
import { UndoMarkedButton } from "@/components/follow-ups/undo-marked-button";
import { InterestChip } from "@/components/ui/interest-chip";
import { RecordOnBehalfForm } from "@/components/visits/record-on-behalf-form";
import { VisitByline } from "@/components/visits/visit-byline";
import type {
  ActiveSession,
  HistoryEntry,
  HistoryList,
  InterestLevel,
  Team,
  TeamList,
  User,
} from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import {
  UNDO_READY,
  type UndoState,
  markedDoneLine,
  undoMarkedDone,
} from "@/lib/follow-ups/marked-done";
import { asHouseholdSummary } from "@/lib/history/history";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { useOnline } from "@/lib/hooks/use-online";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useSearchTerm } from "@/lib/hooks/use-search-term";
import { loadAllUsers } from "@/lib/session/users";
import {
  hasAnyFilter,
  hasServerFilter,
  matchesSearch,
  parseFilters,
  toHistoryQuery,
  toSearchParams,
  type RecordFilters,
} from "@/lib/history/record-filters";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber, WholeWords } from "@/components/ui/unit-number";

const PAGE_SIZE = 100;
const POLL_INTERVAL_MS = 30_000;

type State =
  | { status: "loading" }
  | { status: "none" }
  | {
      status: "ready";
      session: ActiveSession;
      /* Null when the list could not be read: then nothing is known about
         which team ids are real. */
      teams: Team[] | null;
      entries: HistoryEntry[];
      total: number;
    }
  | { status: "error"; message: string };

/*
 * A record entered for a member that marked follow-ups done: in a follow-up
 * session the server does that for every new visit at a door on the list,
 * crediting the member, so the admin is told and can undo it.
 */
type Marked = {
  visitId: string;
  unitNumber: string;
  memberName: string | null;
  ids: string[];
  undo: UndoState;
};

/* The team picker is a convenience; failing to list teams must not take the
   records with it. */
async function teamsOf(sessionId: string): Promise<Team[] | null> {
  try {
    return (await apiFetch<TeamList>(`/sessions/${sessionId}/teams`)).data;
  } catch {
    return null;
  }
}

export function AdminRecords() {
  const params = useSearchParams();
  const [search, chooseFilters] = useAddressFilters(
    "/admin/records",
    toSearchParams(parseFilters(new URLSearchParams(params.toString()))),
  );
  /* Held here, never in the URL (record-filters). */
  const [q, setQ] = useSearchTerm("/admin/records", search);
  const filters: RecordFilters = { ...parseFilters(new URLSearchParams(search)), q };

  const [state, setState] = useState<State>({ status: "loading" });
  const [members, setMembers] = useState<User[]>([]);
  const [amending, setAmending] = useState<HistoryEntry | null>(null);
  const [recording, setRecording] = useState(false);
  const [marked, setMarked] = useState<Marked | null>(null);
  const online = useOnline();
  /* The record whose Undo is on its way, as on the member's Saved line. */
  const undoing = useRef<string | null>(null);
  /* Undo is disabled while it reopens. One that got no answer stays for a
     second try and has focus back; one refused goes, and its button too, and
     so does one that worked: focus goes to the words that say what happened
     (D-233-6). */
  const undoFocus = usePressFocus();
  const markedWords = useRef<HTMLSpanElement>(null);
  const markedLine = useRef<HTMLDivElement>(null);
  const markedId = marked?.visitId ?? null;
  /* Each pick loads at once, and the poll reads on its own, so on a slow line
     an older answer can land last (D-28-7). */
  const generation = useRef(0);

  /* At large text the line landed under the nav once the sheet had gone.
     Each record that marks something done brings it into view, clear of the
     nav, before it is painted, as the member's Saved line is; Undo, which
     changes only its words, does not. */
  useLayoutEffect(() => {
    if (markedId !== null) markedLine.current?.scrollIntoView({ block: "nearest" });
  }, [markedId]);

  const load = useCallback(async (current: RecordFilters) => {
    const mine = ++generation.current;
    try {
      const session = await apiFetch<ActiveSession>("/sessions/active");
      const [page, teams] = await Promise.all([
        apiFetch<HistoryList>(`/history?${toHistoryQuery(current, session.session.id, PAGE_SIZE)}`),
        teamsOf(session.session.id),
      ]);
      if (mine !== generation.current) return;
      setState({
        status: "ready",
        session,
        teams,
        entries: page.data,
        total: page.pagination.total,
      });
    } catch (error) {
      if (mine !== generation.current) return;
      if (error instanceof ApiRequestError && error.status === 404) {
        // No session is running: an ordinary state, not a failure.
        setState({ status: "none" });
        return;
      }
      setState({
        status: "error",
        message: failureLine(error, "Could not load the records."),
      });
    }
  }, []);

  /* Deliberately forgiving: the picker is a convenience, and losing it must
     not take the records with it. */
  const loadMembers = useCallback(async () => {
    try {
      setMembers(await loadAllUsers());
    } catch {
      setMembers([]);
    }
  }, []);

  useEffect(() => {
    const current = parseFilters(new URLSearchParams(search));
    const initial = setTimeout(() => {
      void load(current);
      void loadMembers();
    }, 0);
    const timer = setInterval(() => void load(current), POLL_INTERVAL_MS);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      /* The next pick's load waits a tick; a read for the filters just left
         that lands in it must not be drawn (D-246-13). */
      generation.current += 1;
    };
  }, [load, loadMembers, search]);

  /*
   * A team id that is not one of this session's teams - the session changed, the
   * team was deleted, or the URL was edited - is unknown, and unknown values
   * are dropped rather than forwarded (D-29-4). Kept, it would filter to
   * nothing while the picker claimed "Any team".
   */
  const knownTeams = state.status === "ready" ? state.teams : null;
  const unknownTeam =
    knownTeams !== null &&
    filters.teamId !== "" &&
    !knownTeams.some((team) => team.id === filters.teamId);
  useEffect(() => {
    if (!unknownTeam) return;
    chooseFilters(toSearchParams({ ...parseFilters(new URLSearchParams(search)), teamId: "" }));
  }, [unknownTeam, search, chooseFilters]);

  /* Written to the URL too, so the view can be sent to someone else and
     survives a reload. The search term is not: it names people. */
  function setFilter<K extends Exclude<keyof RecordFilters, "q">>(
    key: K,
    value: RecordFilters[K],
  ): void {
    chooseFilters(toSearchParams({ ...filters, [key]: value }));
  }

  if (state.status === "loading") {
    return <p className="text-body text-foreground-muted">Loading…</p>;
  }

  if (state.status === "none") {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
        <p className="text-body font-medium">No session is running.</p>
        <p className="mt-1 text-body text-foreground-muted">
          Start one from Sessions, then the records will appear here as members knock.
        </p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-body">{state.message}</p>
        <button
          type="button"
          onClick={() => void load(filters)}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  /* Reopens exactly what that record marked done; the record stays. An
     answer for a record no longer shown is dropped. */
  async function undoMarked(current: Marked, ids: string[]): Promise<void> {
    if (undoing.current === current.visitId) return;
    undoing.current = current.visitId;
    const onThis = (undo: UndoState) => (shown: Marked | null) =>
      shown?.visitId === current.visitId ? { ...shown, undo } : shown;
    setMarked(onThis({ kind: "undoing" }));
    const outcome = await undoMarkedDone(
      current.visitId,
      ids,
      current.undo.kind === "failed" ? current.undo.reopened : 0,
    );
    /* No newer Undo has gone out since: an older answer landing late would
       spend the press noted for the newer one. */
    const newest = undoing.current === current.visitId;
    if (newest) undoing.current = null;
    setMarked(onThis(outcome));
    if (newest) undoFocus.giveBack(markedWords);
  }

  const { session, entries, total } = state;
  const teams = state.teams ?? [];
  const visible = entries.filter((entry) => matchesSearch(entry, filters.q));
  const blocks = session.blocks.map((entry) => entry.block);
  const markedText = marked === null ? null : markedDoneLine(0, marked.ids, marked.undo);
  const undoIds = markedText?.undo ?? null;

  return (
    <div className="space-y-4">
      {/* At large text the button drops under the title rather than push
          the screen sideways. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 flex-[1_1_12ch] text-body font-medium break-words">
          {session.session.title}
        </p>
        <button
          type="button"
          onClick={() => {
            setRecording(true);
          }}
          className="min-h-11 btn-secondary rounded-lg px-3 text-body font-medium"
        >
          Record for a member
        </button>
      </div>

      {marked === null || markedText === null ? null : (
        <div
          ref={markedLine}
          role="status"
          className="flex min-h-14 scroll-clear-nav flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-border bg-surface-muted px-3 py-1 text-body"
        >
          <span
            ref={markedWords}
            tabIndex={-1}
            className="min-w-0 flex-[1_1_16ch] scroll-clear-nav break-words"
          >
            Saved <UnitNumber value={marked.unitNumber} />
            {marked.memberName === null ? "" : ` for ${marked.memberName}`}.{" "}
            <WholeWords text={markedText.text} />
          </span>
          {undoIds === null ? null : (
            <UndoMarkedButton
              count={undoIds.length}
              undoing={marked.undo.kind === "undoing"}
              disabled={!online}
              onUndo={() => {
                undoFocus.notePress();
                void undoMarked(marked, undoIds);
              }}
            />
          )}
        </div>
      )}

      <div className="space-y-2">
        <div>
          <label htmlFor="records-search" className="sr-only">
            Search by unit, name or contact
          </label>
          <input
            id="records-search"
            type="search"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
            }}
            placeholder="Unit, name or contact"
            className="min-h-12 field"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex-1">
            <label htmlFor="records-block" className="sr-only">
              Filter by block
            </label>
            <select
              id="records-block"
              value={filters.blockId}
              onChange={(event) => {
                setFilter("blockId", event.target.value);
              }}
              className="h-12 min-h-12 field"
            >
              <option value="">All blocks</option>
              {blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  Blk {block.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1">
            <label htmlFor="records-member" className="sr-only">
              Filter by member
            </label>
            <select
              id="records-member"
              value={filters.memberId}
              onChange={(event) => {
                setFilter("memberId", event.target.value);
              }}
              className="h-12 min-h-12 field"
            >
              <option value="">Everyone</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name ?? member.email}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1">
            <label htmlFor="records-team" className="sr-only">
              Filter by team
            </label>
            <select
              id="records-team"
              value={filters.teamId}
              onChange={(event) => {
                setFilter("teamId", event.target.value);
              }}
              className="h-12 min-h-12 field"
            >
              <option value="">Any team</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1">
            <label htmlFor="records-interest" className="sr-only">
              Filter by interest level
            </label>
            <select
              id="records-interest"
              value={filters.interestLevel}
              onChange={(event) => {
                setFilter("interestLevel", event.target.value as InterestLevel | "");
              }}
              className="h-12 min-h-12 field"
            >
              <option value="">Any interest</option>
              {INTEREST_OUTCOMES.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasAnyFilter(filters) ? (
          <button
            type="button"
            onClick={() => {
              setQ("");
              chooseFilters("");
            }}
            className="min-h-11 text-body font-medium btn-text"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted">
          {entries.length === 0 && !hasServerFilter(filters)
            ? "Nothing has been recorded in this session yet."
            : "Nothing here matches those filters."}
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-surface">
          {visible.map((entry) => (
            <li key={entry.visit.id}>
              <button
                type="button"
                onClick={() => {
                  setAmending(entry);
                }}
                className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 border-b border-border press-row px-4 py-2 text-left last:border-b-0"
              >
                {/* At large text the chip drops under the unit rather than cut
                    its block and name to a few letters. */}
                <span className="min-w-0 flex-[1_1_12ch]">
                  <span className="block text-body font-semibold tabular-nums">
                    <UnitNumber value={entry.household.unitNumber} />
                  </span>
                  <span className="block truncate text-caption text-foreground-muted">
                    Blk {entry.block.name}
                    {entry.household.name === null ? "" : ` · ${entry.household.name}`}
                  </span>
                  <VisitByline visit={entry.visit} prefix="By " />
                  {entry.visit.description === "" ? null : (
                    <span className="mt-0.5 block truncate text-caption text-foreground-muted">
                      {entry.visit.description}
                    </span>
                  )}
                </span>
                <InterestChip level={entry.visit.interestLevel} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {total > entries.length ? (
        <p className="text-caption text-foreground-muted">
          Showing the first {entries.length} of {total} records.
        </p>
      ) : null}

      <SheetPresence>
        {amending === null ? null : (
          <AmendVisitSheet
            entry={asHouseholdSummary(amending)}
            onClose={() => {
              setAmending(null);
            }}
            onSaved={() => {
              setAmending(null);
              void load(filters);
            }}
          />
        )}
      </SheetPresence>

      <SheetPresence>
        {recording ? (
          <RecordOnBehalfForm
            members={members}
            blocks={blocks}
            onRecorded={(visit, unitNumber) => {
              setRecording(false);
              setMarked(
                visit.followUpsMarkedDone.length === 0
                  ? null
                  : {
                      visitId: visit.id,
                      unitNumber,
                      memberName: visit.member.name,
                      ids: visit.followUpsMarkedDone,
                      undo: UNDO_READY,
                    },
              );
              void load(filters);
            }}
            onClose={() => {
              setRecording(false);
            }}
          />
        ) : null}
      </SheetPresence>
    </div>
  );
}
