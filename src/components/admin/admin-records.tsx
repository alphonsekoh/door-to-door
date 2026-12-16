"use client";

import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AmendVisitSheet } from "@/components/visits/amend-visit-sheet";
import { UndoMarkedButton } from "@/components/follow-ups/undo-marked-button";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { HoldReorder } from "@/components/ui/hold-reorder";
import { EmptyUnderLine, LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote, PanelNote } from "@/components/ui/list-note";
import { InterestChip } from "@/components/ui/interest-chip";
import { LIST_HEAD_CELL, SortHeader } from "@/components/ui/sort-header";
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
import { answered, failed, type Held, patched, pickFailed, type Read } from "@/lib/lists/held";
import { wholeListEmpty } from "@/lib/lists/whole-list-empty";
import { failureLine } from "@/lib/failure-line";
import {
  UNDO_READY,
  type UndoState,
  markedDoneLine,
  undoMarkedDone,
} from "@/lib/follow-ups/marked-done";
import { formatDay, formatTime } from "@/lib/history/dates";
import {
  AMENDED_GONE,
  afterAmend,
  amendTakes,
  leftAfterRead,
  resentWords,
  type Amended,
  type ResentAmend,
} from "@/lib/history/amended";
import { asHouseholdSummary } from "@/lib/history/history";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { type LeftRow, leftRowAttr } from "@/lib/lists/left-row";
import { useOnline } from "@/lib/hooks/use-online";
import { ClearFilters } from "@/components/ui/clear-filters";
import { SCROLL_TOGETHER, usePressFocus } from "@/lib/hooks/use-press-focus";
import { useSearchTerm } from "@/lib/hooks/use-search-term";
import { loadAllUsers } from "@/lib/session/users";
import {
  DEFAULT_RECORD_SORT,
  EMPTY_FILTERS,
  FIRST_RECORD_DIRECTION,
  hasAnyFilter,
  hasServerFilter,
  isDefaultSort,
  matchesSearch,
  parseFilters,
  serverSearch,
  sortRecords,
  toHistoryQuery,
  toSearchParams,
  type RecordFilters,
  type RecordSortKey,
} from "@/lib/history/record-filters";
import { type SortDirection, nextSort } from "@/lib/tables/sort";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber, WholeWords } from "@/components/ui/unit-number";

const PAGE_SIZE = 100;
const POLL_INTERVAL_MS = 30_000;

/* The direction too: Records turns round on a second press, so the line must
   say which way it is going. */
const SORTED_BY: Record<RecordSortKey, Record<SortDirection, string>> = {
  recorded: { ascending: "oldest first", descending: "newest first" },
  door: { ascending: "door, A to Z", descending: "door, Z to A" },
  interest: { ascending: "interest, lowest first", descending: "interest, highest first" },
  member: { ascending: "member, A to Z", descending: "member, Z to A" },
};

type Records = {
  session: ActiveSession;
  /* Null when the list could not be read: then nothing is known about
     which team ids are real. */
  teams: Team[] | null;
  entries: HistoryEntry[];
  total: number;
  /* Whether the rows were read with a filter, not whether one is chosen now (#371). */
  filtered: boolean;
};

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
  const asked = serverSearch(filters);

  /* Null data is a session that is not running: an ordinary state, not a failure. */
  const [state, setState] = useState<Held<Records | null>>({ status: "loading" });
  /* The answer a poll drew: a reorder it brings is unasked, so it is held (#331). */
  const [polled, setPolled] = useState<Records | null>(null);
  const [members, setMembers] = useState<User[]>([]);
  /* With where the row was among those drawn, for the sentence that replaces it. */
  const [amending, setAmending] = useState<{ entry: HistoryEntry; at: number } | null>(null);
  const [viewing, setViewing] = useState<HistoryEntry | null>(null);
  const [recording, setRecording] = useState(false);
  /* Where focus goes as the panel closes on a household whose rows have gone
     (a changed interest the filter drops, an erasure); otherwise the door. */
  const searchRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const [marked, setMarked] = useState<Marked | null>(null);
  /* The line "Newest first" leaves in its place, until the admin's next filter, search or sort. */
  const [said, setSaid] = useState<{ search: string; q: string } | null>(null);
  if (said !== null && (said.search !== search || said.q !== q)) setSaid(null);
  const sortFocus = usePressFocus();
  const sortWords = useRef<HTMLSpanElement>(null);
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
  /* An interval poll waits while another read is out: it would be the
     newest, and drop that read's answer or its failure line. */
  const out = useRef(0);
  /* A row an amendment takes off the list is replaced by a sentence (D-304-2).
     Its sheet's save lands in the render it was pressed in, so the list it
     patches is read from here. */
  const leftRows = useLeftRow();
  const { clear: clearLeft, leave: leaveRow, giveBack: giveBackRow, failed: failedRead } = leftRows;
  /* The amendment that sent the first-page read again, for the first answer
     of that read to say where its record went (D-317-5). */
  const resent = useRef<ResentAmend | null>(null);
  const pickAlert = useRef<HTMLParagraphElement>(null);
  const loaded = useRef<Records | null>(null);
  useLayoutEffect(() => {
    loaded.current = state.status === "ready" ? state.data : null;
  });

  /* At large text the line landed under the nav once the sheet had gone.
     Each record that marks something done brings it into view, clear of the
     nav, before it is painted, as the member's Saved line is; Undo, which
     changes only its words, does not. */
  useLayoutEffect(() => {
    if (markedId !== null) markedLine.current?.scrollIntoView({ block: "nearest" });
  }, [markedId]);

  /* The first-page read still out, other than a poll: an amendment cannot
     patch rows that are for other filters, so it sends that read again
     (D-304-3). */
  const listRead = useRef<{ filters: RecordFilters; read: Read } | null>(null);

  const load = useCallback(
    async (current: RecordFilters, read: Read) => {
      if (read === "poll" && out.current > 0) return;
      out.current += 1;
      const mine = ++generation.current;
      if (read !== "poll") listRead.current = { filters: current, read };
      try {
        const session = await apiFetch<ActiveSession>("/sessions/active");
        const [page, teams] = await Promise.all([
          apiFetch<HistoryList>(
            `/history?${toHistoryQuery(current, session.session.id, PAGE_SIZE)}`,
          ),
          teamsOf(session.session.id),
        ]);
        if (mine !== generation.current) return;
        listRead.current = null;
        const sent = resent.current;
        resent.current = null;
        if (sent !== null) {
          const row = leftAfterRead(page.data, sent);
          if (row === null) giveBackRow();
          else leaveRow({ ...row, replaced: true }, sent.words);
        }
        const data = {
          session,
          teams,
          entries: page.data,
          total: page.pagination.total,
          filtered: hasServerFilter(current),
        };
        setState((previous) => answered(previous, data, read));
        setPolled(read === "poll" ? data : null);
      } catch (error) {
        if (mine !== generation.current) return;
        listRead.current = null;
        const sent = resent.current;
        resent.current = null;
        if (error instanceof ApiRequestError && error.status === 404) {
          setState((previous) => answered(previous, null, read));
          return;
        }
        if (sent !== null && read === "pick") {
          failedRead();
          giveBackRow(pickAlert, { scroll: false });
        }
        setState((previous) =>
          failed(previous, read, failureLine(error, "Could not load the records.")),
        );
      } finally {
        out.current -= 1;
      }
    },
    [leaveRow, giveBackRow, failedRead],
  );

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
    /* Keyed on what is asked, not the address: a sort is the device's and
       reads nothing (#352). */
    const current = parseFilters(new URLSearchParams(asked));
    const initial = setTimeout(() => {
      clearLeft();
      resent.current = null;
      void load(current, "pick");
      void loadMembers();
    }, 0);
    const timer = setInterval(() => void load(current, "poll"), POLL_INTERVAL_MS);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      /* The next pick's load waits a tick; a read for the filters just left
         that lands in it must not be drawn (D-246-13). */
      generation.current += 1;
    };
  }, [load, loadMembers, asked, clearLeft]);

  /*
   * A team id that is not one of this session's teams - the session changed, the
   * team was deleted, or the URL was edited - is unknown, and unknown values
   * are dropped rather than forwarded (D-29-4). Kept, it would filter to
   * nothing while the picker claimed "Any team".
   */
  const knownTeams = state.status === "ready" ? (state.data?.teams ?? null) : null;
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
  function sortBy(key: RecordSortKey): void {
    chooseSort(nextSort(filters.sort, key, FIRST_RECORD_DIRECTION[key]));
  }

  /* The sentence and a pending re-send go in the sort's own commit: one leaving
     a tick later would pull the first row up under the head (#342). */
  function chooseSort(sort: RecordFilters["sort"]): string {
    clearLeft();
    resent.current = null;
    const next = toSearchParams({ ...filters, sort });
    chooseFilters(next);
    return next;
  }

  function setFilter<K extends Exclude<keyof RecordFilters, "q" | "sort">>(
    key: K,
    value: RecordFilters[K],
  ): void {
    chooseFilters(toSearchParams({ ...filters, [key]: value }));
  }

  const stillShown =
    viewing === null ||
    state.status !== "ready" ||
    state.data === null ||
    state.data.entries.some(
      (entry) => entry.household.id === viewing.household.id && matchesSearch(entry, filters.q),
    );
  useEffect(() => {
    returnTo.current = stillShown ? null : searchRef.current;
  }, [stillShown]);

  if (state.status === "loading") {
    return (
      <p data-wide="" className="text-body text-foreground-muted">
        Loading…
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <div
        data-wide=""
        role="alert"
        className="rounded-xl border border-border bg-surface-muted p-4"
      >
        <p className="text-body">{state.message}</p>
        <button
          type="button"
          onClick={() => void load(filters, "first")}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  if (state.data === null) {
    return (
      <div
        data-wide=""
        className="rounded-xl border border-dashed border-border bg-surface-muted p-5"
      >
        <p className="text-body font-medium">No session is running.</p>
        <p className="mt-1 text-body text-foreground-muted">
          Start one from Sessions, then the records will appear here as members knock.
        </p>
      </div>
    );
  }

  /* A re-sent read that lands while another record's sheet is open must not
     name its sentence as that sheet's returnFocus (D-300-6, D-304-4). */
  function dropOtherResent(visitId: string): void {
    if (resent.current?.visitId !== visitId) resent.current = null;
  }

  /* The server's answer replaces the record and the identity sent goes onto its
     household's; nothing is re-read, so the order and the place stay. The patch
     is newer than any read out, so none of them may draw the old record back
     (D-304-1, D-304-3). */
  function amended(from: { entry: HistoryEntry; at: number }, result: Amended): void {
    const reading = listRead.current;
    if (reading !== null) {
      generation.current += 1;
      resent.current = {
        visitId: result.visit.id,
        householdId: result.visit.householdId,
        at: from.at,
        words: resentWords(reading.read),
        shown: (entry) => matchesSearch(entry, filters.q),
      };
      void load(reading.filters, reading.read);
      setAmending(null);
      return;
    }
    const data = loaded.current;
    if (data !== null) {
      const next = afterAmend(data, result, {
        taken: (entry) => amendTakes(entry, { interestLevel: filters.interestLevel }),
        shown: (entry) => matchesSearch(entry, filters.q),
      });
      generation.current += 1;
      setState((previous) =>
        patched(previous, (current) =>
          current === null ? null : { ...current, entries: next.entries, total: next.total },
        ),
      );
      if (next.gone) {
        leftRows.leave({ list: "records", id: result.visit.id, at: from.at }, AMENDED_GONE);
      }
    }
    setAmending(null);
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

  const { session, entries, total, filtered: readFiltered } = state.data;
  const teams = state.data.teams ?? [];
  const { note } = state;
  const visible = sortRecords(
    entries.filter((entry) => matchesSearch(entry, filters.q)),
    filters.sort,
  );
  const blocks = session.blocks.map((entry) => entry.block);
  const visibleIds = visible.map((entry) => entry.visit.id);
  const gone = leftRows.placed("records", visibleIds);
  const leftLine = (left: LeftRow) => <LeftLine rows={leftRows} left={left} as="tr" colSpan={6} />;
  const markedText = marked === null ? null : markedDoneLine(0, marked.ids, marked.undo);
  const undoIds = markedText?.undo ?? null;

  return (
    <div data-wide="" className="space-y-4">
      {/* At large text the button drops under the title rather than push
          the screen sideways. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 flex-[1_1_12ch] text-body font-medium break-words">
          {session.session.title}
        </p>
        <button
          type="button"
          onClick={() => {
            clearLeft();
            resent.current = null;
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
            ref={searchRef}
            type="search"
            value={q}
            onChange={(event) => {
              clearLeft();
              resent.current = null;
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

        <ClearFilters
          filtered={hasAnyFilter(filters)}
          view={`${asked}\n${q.trim()}`}
          onClear={() => {
            clearLeft();
            resent.current = null;
            setQ("");
            chooseFilters(toSearchParams({ ...EMPTY_FILTERS, sort: filters.sort }));
          }}
        />
      </div>

      <ListNote note={note} onRetry={() => load(filters, "retry")} alertRef={pickAlert} />
      {pickFailed(note) ? null : (
        <>
          {visible.length === 0 ? (
            /* A list left empty says what happened above its empty line. */
            <EmptyUnderLine>
              {gone === null ? null : <LeftLine rows={leftRows} left={gone.left} as="div" />}
              <p className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted">
                {entries.length === 0 && wholeListEmpty(readFiltered, hasServerFilter(filters))
                  ? "Nothing has been recorded in this session yet."
                  : "Nothing here matches those filters."}
              </p>
            </EmptyUnderLine>
          ) : (
            /* A real table with its roles said outright, a table only where there
           is room for one (D-283-14); below that, the cards a phone has. */
            <div className="@container/data-table">
              {isDefaultSort(filters.sort) ? (
                said === null ? null : (
                  <p className="mb-4 text-caption text-foreground-muted list-table:hidden">
                    <span ref={sortWords} tabIndex={-1} className="scroll-clear-nav">
                      Sorted by {SORTED_BY.recorded.descending}.
                    </span>
                  </p>
                )
              ) : (
                <p className="mb-4 text-caption text-foreground-muted list-table:hidden">
                  Sorted by {SORTED_BY[filters.sort.key][filters.sort.direction]}.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      sortFocus.notePress();
                      setSaid({ search: chooseSort(DEFAULT_RECORD_SORT), q });
                      sortFocus.giveBack(sortWords);
                    }}
                    className="min-h-11 font-medium btn-text"
                  >
                    Newest first
                  </button>
                </p>
              )}
              <table
                role="table"
                aria-label="Records of this session"
                className="block w-full overflow-hidden rounded-xl border border-border bg-surface list-table:table list-table:border-collapse list-table:overflow-visible list-table:rounded-none list-table:border-0 list-table:bg-transparent"
              >
                <thead role="rowgroup" className="hidden list-table:table-header-group">
                  <tr role="row" className="list-table:table-row">
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Recorded"
                      sortKey="recorded"
                      sort={filters.sort}
                      onSort={sortBy}
                    />
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Door"
                      sortKey="door"
                      sort={filters.sort}
                      onSort={sortBy}
                    />
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Interest"
                      sortKey="interest"
                      sort={filters.sort}
                      onSort={sortBy}
                    />
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Member"
                      sortKey="member"
                      sort={filters.sort}
                      onSort={sortBy}
                    />
                    <th
                      role="columnheader"
                      scope="col"
                      className={`${LIST_HEAD_CELL} list-table:py-2`}
                    >
                      Description
                    </th>
                    <th role="columnheader" scope="col" className={LIST_HEAD_CELL}>
                      <span className="sr-only">Amend</span>
                    </th>
                  </tr>
                </thead>
                {/* One body whatever the first row is: a key that moved with it
                would remount the table and drop focus. */}
                <tbody role="rowgroup" className="block list-table:table-row-group">
                  <HoldReorder
                    list="records"
                    ids={visibleIds}
                    at={gone?.at ?? null}
                    watch={state.data}
                    still={polled !== null && state.data === polled}
                    order={`${filters.sort.key}:${filters.sort.direction}`}
                  >
                    {withLeftLine(
                      visible,
                      gone,
                      (entry) => entry.visit.id,
                      (entry, index) => (
                        <RecordRow
                          entry={entry}
                          onAmend={() => {
                            leftRows.notePress();
                            leftRows.clear();
                            dropOtherResent(entry.visit.id);
                            setAmending({ entry, at: index });
                          }}
                          onHistory={() => {
                            setViewing(entry);
                          }}
                        />
                      ),
                      leftLine,
                    )}
                  </HoldReorder>
                </tbody>
              </table>
            </div>
          )}

          {total > entries.length ? (
            <p className="text-caption text-foreground-muted">
              Showing the first {entries.length} of {total} records.
            </p>
          ) : null}
        </>
      )}

      <SheetPresence>
        {viewing === null ? null : (
          <HouseholdHistorySheet
            householdId={viewing.household.id}
            door={`Blk ${viewing.block.name} · ${viewing.household.unitNumber}`}
            above={<PanelNote note={note} onRetry={() => load(filters, "retry")} />}
            returnFocus={returnTo}
            onClose={() => {
              setViewing(null);
            }}
            onChanged={() => void load(filters, "reload")}
          />
        )}
      </SheetPresence>

      <SheetPresence>
        {amending === null ? null : (
          <AmendVisitSheet
            entry={asHouseholdSummary(amending.entry)}
            returnFocus={leftRows.line}
            onClose={() => {
              setAmending(null);
            }}
            onSaved={(result) => {
              amended(amending, result);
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
              void load(filters, "reload");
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

/*
 * One record, a card below a table's width and a row in it, in one tree. The
 * card is the whole of it a button, as ever: the Amend button's own box is a
 * speck and its ::after is stretched across the row (as a card's link is), and
 * it is the column's own button where there is a table. The
 * door's button, and the columns the card says in its lines, are the table's.
 */
function RecordRow({
  entry,
  onAmend,
  onHistory,
}: {
  entry: HistoryEntry;
  onAmend: () => void;
  onHistory: () => void;
}) {
  const { household, block, visit } = entry;
  const door = `Blk ${block.name} · ${household.unitNumber}`;
  return (
    <tr
      {...leftRowAttr("records", entry.visit.id)}
      {...{ [SCROLL_TOGETHER]: "" }}
      role="row"
      className="relative flex min-h-14 scroll-clear-list-head scroll-clear-nav-bottom flex-wrap items-center gap-x-3 gap-y-1 border-b border-border press-row-within px-4 py-2 last:border-b-0 list-table:static list-table:table-row list-table:min-h-0 list-table:p-0 list-table:has-[[data-row-action]:active]:bg-transparent"
    >
      <td
        role="cell"
        className="hidden text-body whitespace-nowrap list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        {formatDay(visit.createdAt)}
        <span className="block text-caption text-foreground-muted">
          {formatTime(visit.createdAt)}
        </span>
      </td>
      <th
        role="rowheader"
        scope="row"
        className="block min-w-0 flex-[1_1_12ch] text-start font-normal list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        {/* At large text the chip drops under the unit rather than cut its
            block and name to a few letters. */}
        <span className="block list-table:hidden">
          <span className="block text-body font-semibold tabular-nums">
            <UnitNumber value={household.unitNumber} />
          </span>
          <span className="block truncate text-caption text-foreground-muted">
            Blk {block.name}
            {household.name === null ? "" : ` · ${household.name}`}
          </span>
          <VisitByline visit={visit} prefix="By " />
          {visit.description === "" ? null : (
            <span className="mt-0.5 block truncate text-caption text-foreground-muted">
              {visit.description}
            </span>
          )}
        </span>
        {/* From a table the door opens the household's history beside the
            list (D-283-23). */}
        <button
          type="button"
          aria-label={`History for ${door}`}
          onClick={onHistory}
          className="hidden min-h-11 min-w-11 items-center text-body font-semibold whitespace-nowrap btn-text tabular-nums list-table:inline-flex"
        >
          {`Blk ${block.name}, ${household.unitNumber}`}
        </button>
        {household.name === null ? null : (
          <span className="hidden text-caption wrap-anywhere text-foreground-muted list-table:block">
            {household.name}
          </span>
        )}
      </th>
      <td
        role="cell"
        className="shrink-0 list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        <InterestChip level={visit.interestLevel} />
      </td>
      <td
        role="cell"
        className="hidden list-table:table-cell list-table:min-w-32 list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        <VisitByline visit={visit} />
      </td>
      <td
        role="cell"
        className="hidden text-body list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        <span className="line-clamp-3 wrap-anywhere">{visit.description}</span>
      </td>
      <td
        role="cell"
        className="absolute inset-0 list-table:static list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
      >
        <button
          type="button"
          data-row-action=""
          aria-label={`Amend the record at ${door}`}
          onClick={onAmend}
          className="block size-px after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary list-table:size-auto list-table:min-h-11 list-table:btn-secondary list-table:rounded-lg list-table:px-4 list-table:text-body list-table:font-medium list-table:after:hidden list-table:focus-visible:[outline-style:auto]"
        >
          <span className="sr-only list-table:not-sr-only">Amend</span>
        </button>
      </td>
    </tr>
  );
}
