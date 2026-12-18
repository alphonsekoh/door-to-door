"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { AmendVisitSheet } from "@/components/visits/amend-visit-sheet";
import { EmptyUnderLine, LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote, PanelNote, PageFailure } from "@/components/ui/list-note";
import { InterestChip } from "@/components/ui/interest-chip";
import { VisitByline } from "@/components/visits/visit-byline";
import type {
  Block,
  BlockList,
  HistoryEntry,
  HistoryList,
  InterestLevel,
  OutingSession,
  Religion,
  SessionList,
  Team,
  TeamList,
  User,
} from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { answered, failed, type Held, patched, pickFailed, type Read } from "@/lib/lists/held";
import { wholeListEmpty } from "@/lib/lists/whole-list-empty";
import { failureLine } from "@/lib/failure-line";
import { historyToCsv } from "@/lib/csv";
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
import { ClearFilters } from "@/components/ui/clear-filters";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { leftRowAttr } from "@/lib/lists/left-row";
import { useSearchTerm } from "@/lib/hooks/use-search-term";
import { loadAllUsers } from "@/lib/session/users";
import { formatDay } from "@/lib/history/dates";
import {
  groupByHousehold,
  hasHistoryFilter,
  matchesHistorySearch,
  parseHistoryFilters,
  toHistoryRequest,
  toHistorySearch,
  type HistoryFilters,
} from "@/lib/history/history-filters";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber } from "@/components/ui/unit-number";

const PAGE_SIZE = 100;
/* An export walks the whole filtered set a page at a time, in the largest
   pages /history gives (#252). The cap stops a careless filter turning into a
   hundred round trips; the screen says when it bites, so the file is never
   quietly short. Eight pages hold the 2,000 records twenty of 100 did. */
const EXPORT_PAGE_SIZE = 250;
const EXPORT_MAX_PAGES = 8;

const RELIGIONS: { value: Religion; label: string }[] = [
  { value: "buddhist", label: "Buddhist" },
  { value: "christian", label: "Christian" },
  { value: "hindu", label: "Hindu" },
  { value: "freethinker", label: "Freethinker" },
  { value: "others", label: "Others" },
];

/* `filtered` is whether the rows were read with a filter, not whether one is chosen now (#371). */
type Records = { entries: HistoryEntry[]; total: number; filtered: boolean };

export function ConsolidatedHistory() {
  const params = useSearchParams();
  const [search, chooseFilters] = useAddressFilters(
    "/admin/history",
    toHistorySearch(parseHistoryFilters(new URLSearchParams(params.toString()))),
  );
  /* Held here, never in the URL (history-filters). */
  const [q, setQ] = useSearchTerm("/admin/history", search);
  const filters: HistoryFilters = { ...parseHistoryFilters(new URLSearchParams(search)), q };

  const [state, setState] = useState<Held<Records>>({ status: "loading" });
  /* A read of the list is out. Show more waits for it: tapped while a pick's
     first page loaded, its page went onto the old list. */
  const [busy, setBusy] = useState(false);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [sessions, setSessions] = useState<OutingSession[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  /* Tagged with the session they belong to; null while unknown (no session,
     still loading, or the list could not be read). */
  const [teamState, setTeamState] = useState<{ outing: string; teams: Team[] } | null>(null);
  /* Switching sessions quickly must not leave the previous session's teams. */
  const teamsGeneration = useRef(0);
  /* With where the record was, in its household's and among the households, for the sentence that replaces it. */
  const [amending, setAmending] = useState<{
    entry: HistoryEntry;
    at: number;
    groupAt: number;
  } | null>(null);
  const [viewing, setViewing] = useState<{ householdId: string; door: string } | null>(null);
  /* Where focus goes as the panel closes on a household whose records have
     gone (an erasure; a reload to the first page); otherwise the door. */
  const searchRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const exportFocus = usePressFocus();
  const { notePress: notePressMore, forget: forgetMore, giveBack: giveBackMore } = usePressFocus();
  /* Replaces Show more on the last page, and takes its focus with no scroll:
     the records just read sit above it (D-300-8). */
  const endLine = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  /* Each pick loads at once, so on a slow line an older answer can land last
     (D-28-7). A first page supersedes every load before it; a further page
     belongs to the list it extends. */
  const generation = useRef(0);
  /* A record an amendment takes off the list is replaced by a sentence
     (D-304-2). Its sheet's save lands in the render it was pressed in, so the
     list it patches is read from here. */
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

  /* The first page still out, and the page whose offset the list is at while a
     further one is out: an amendment cannot patch rows that are for other
     filters, so it sends the first again; a page it would drop it sends at the
     patched list's offset (D-304-3). */
  const listRead = useRef<{ filters: HistoryFilters; read: Read } | null>(null);
  const pageOut = useRef(false);

  const load = useCallback(
    async (current: HistoryFilters, at: number, read: Read) => {
      const mine = at === 0 ? ++generation.current : generation.current;
      if (at === 0) {
        listRead.current = { filters: current, read };
        pageOut.current = false;
      } else {
        pageOut.current = true;
      }
      setBusy(true);
      try {
        const page = await apiFetch<HistoryList>(
          `/history?${toHistoryRequest(current, { limit: PAGE_SIZE, offset: at })}`,
        );
        if (mine !== generation.current) return;
        listRead.current = null;
        if (at === 0) {
          const sent = resent.current;
          resent.current = null;
          if (sent !== null) {
            const row = leftAfterRead(page.data, sent);
            if (row === null) giveBackRow();
            else leaveRow({ ...row, replaced: true }, sent.words);
          }
        }
        setState((previous) =>
          answered(
            previous,
            {
              entries:
                at === 0 || previous.status !== "ready"
                  ? page.data
                  : [...previous.data.entries, ...page.data],
              total: page.pagination.total,
              filtered:
                at === 0 || previous.status !== "ready"
                  ? toHistorySearch(current) !== ""
                  : previous.data.filtered,
            },
            read,
          ),
        );
      } catch (error) {
        if (mine !== generation.current) return;
        listRead.current = null;
        if (at === 0) {
          const sent = resent.current;
          resent.current = null;
          if (sent !== null && read === "pick") {
            failedRead();
            giveBackRow(pickAlert, { scroll: false });
          }
        }
        setState((previous) =>
          failed(previous, read, failureLine(error, "Could not load the records.")),
        );
      } finally {
        if (mine === generation.current) {
          pageOut.current = false;
          setBusy(false);
          giveBackMore(endLine, { scroll: false });
        }
      }
    },
    [giveBackMore, leaveRow, giveBackRow, failedRead],
  );

  /* The three pickers are a convenience; losing any of them must not take the
     records with it. They do not change with the filters, so they are read
     once (#252); after a failure, the next filter asks again. */
  const pickersRead = useRef(false);
  const loadPickers = useCallback(async () => {
    if (pickersRead.current) return;
    pickersRead.current = true;
    const [block, session, user] = await Promise.allSettled([
      apiFetch<BlockList>("/blocks?limit=100"),
      apiFetch<SessionList>("/sessions?limit=100"),
      loadAllUsers(),
    ]);
    if (block.status === "fulfilled") setBlocks(block.value.data);
    if (session.status === "fulfilled") setSessions(session.value.data);
    if (user.status === "fulfilled") setMembers(user.value);
    if ([block, session, user].some((read) => read.status === "rejected")) {
      pickersRead.current = false;
    }
  }, []);

  useEffect(() => {
    const current = parseHistoryFilters(new URLSearchParams(search));
    /* Deferred with the loads rather than run inline: React warns that setting
       state synchronously in an effect triggers a cascading render. */
    const timer = setTimeout(() => {
      clearLeft();
      resent.current = null;
      void load(current, 0, "pick");
      void loadPickers();
    }, 0);
    return () => {
      clearTimeout(timer);
      /* The next pick's load waits a tick; a read for the filters just left
         that lands in it must not be drawn (D-246-13). */
      generation.current += 1;
    };
  }, [load, loadPickers, search, clearLeft]);

  /* Teams belong to one session, so they are listed only once one is chosen,
     and a failure just leaves the picker empty. */
  const outing = filters.sessionId;
  useEffect(() => {
    const mine = ++teamsGeneration.current;
    const timer = setTimeout(() => {
      if (outing === "") {
        setTeamState(null);
        return;
      }
      apiFetch<TeamList>(`/sessions/${outing}/teams`).then(
        (list) => {
          if (mine === teamsGeneration.current) setTeamState({ outing, teams: list.data });
        },
        () => {
          if (mine === teamsGeneration.current) setTeamState(null);
        },
      );
    }, 0);
    return () => {
      clearTimeout(timer);
      teamsGeneration.current += 1;
    };
  }, [outing]);

  const teams = teamState?.outing === outing ? teamState.teams : [];

  /* A team that is not one of the chosen session's - deleted, or an edited or
     old URL - is unknown, and dropped rather than forwarded (D-29-4). */
  const unknownTeam =
    teamState?.outing === outing &&
    filters.teamId !== "" &&
    !teams.some((team) => team.id === filters.teamId);
  useEffect(() => {
    if (!unknownTeam) return;
    chooseFilters(
      toHistorySearch({ ...parseHistoryFilters(new URLSearchParams(search)), teamId: "" }),
    );
  }, [unknownTeam, search, chooseFilters]);

  function setFilter<K extends Exclude<keyof HistoryFilters, "q">>(
    key: K,
    value: HistoryFilters[K],
  ): void {
    /* A team from the old session means nothing in the new one. */
    const reset = key === "sessionId" ? { teamId: "" } : {};
    chooseFilters(toHistorySearch({ ...filters, ...reset, [key]: value }));
  }

  /*
   * Walks the filtered set rather than exporting what happens to be on screen.
   * "Reflects the active filters" is the whole promise of the button, and a
   * file that quietly held the first hundred rows would break it.
   */
  async function exportCsv(): Promise<void> {
    exportFocus.notePress();
    setExporting(true);
    setNotice(null);
    try {
      const collected: HistoryEntry[] = [];
      let page = 0;
      let more = true;
      while (more && page < EXPORT_MAX_PAGES) {
        const result = await apiFetch<HistoryList>(
          `/history?${toHistoryRequest(filters, { limit: EXPORT_PAGE_SIZE, offset: collected.length })}`,
        );
        collected.push(...result.data);
        more = result.pagination.hasMore;
        page += 1;
      }

      const rows = collected.filter((entry) => matchesHistorySearch(entry, filters.q));
      const blob = new Blob([historyToCsv(rows)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "door-to-door-records.csv";
      anchor.click();
      URL.revokeObjectURL(url);

      setNotice(
        more
          ? `Exported the first ${String(rows.length)} records. Narrow the filters to get the rest.`
          : `Exported ${String(rows.length)} records.`,
      );
    } catch (error) {
      setNotice(failureLine(error, "Could not export those records."));
    } finally {
      setExporting(false);
      exportFocus.giveBack();
    }
  }

  /* A re-sent read that lands while another record's sheet is open must not
     name its sentence as that sheet's returnFocus (D-300-6, D-304-4). */
  function dropOtherResent(visitId: string): void {
    if (resent.current?.visitId !== visitId) resent.current = null;
  }

  /* The server's answer replaces the record and the identity sent goes onto its
     household's; nothing is re-read, so the loaded pages stay. The patch is
     newer than any read out, so none of them may draw the old record back
     (D-304-1, D-304-3). */
  function amended(from: { entry: HistoryEntry; at: number; groupAt: number }, result: Amended) {
    const reading = listRead.current;
    if (reading !== null) {
      generation.current += 1;
      resent.current = {
        visitId: result.visit.id,
        householdId: from.entry.household.id,
        at: from.at,
        groupAt: from.groupAt,
        words: resentWords(reading.read),
        shown: (entry) => matchesHistorySearch(entry, filters.q),
      };
      void load(reading.filters, 0, reading.read);
      setAmending(null);
      return;
    }
    const data = loaded.current;
    if (data !== null) {
      const next = afterAmend(data, result, {
        taken: (entry) =>
          amendTakes(entry, { interestLevel: filters.interestLevel, religion: filters.religion }),
        shown: (entry) => matchesHistorySearch(entry, filters.q),
      });
      generation.current += 1;
      setBusy(false);
      setState((previous) =>
        patched(previous, (data) => ({ ...data, entries: next.entries, total: next.total })),
      );
      if (pageOut.current) void load(filters, next.entries.length, "more");
      if (next.gone) {
        const household = from.entry.household.id;
        /* Among its household's records while the household still shows one, else among the households. */
        const stays = next.entries.some(
          (entry) =>
            entry.household.id === household &&
            entry.visit.id !== result.visit.id &&
            matchesHistorySearch(entry, filters.q),
        );
        leftRows.leave(
          stays
            ? { list: household, id: result.visit.id, at: from.at }
            : { list: "households", id: household, at: from.groupAt },
          AMENDED_GONE,
        );
      }
    }
    setAmending(null);
  }

  const stillShown =
    viewing === null ||
    state.status !== "ready" ||
    state.data.entries.some(
      (entry) =>
        entry.household.id === viewing.householdId && matchesHistorySearch(entry, filters.q),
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
          onClick={() => void load(filters, 0, "first")}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  const { entries, total, filtered: readFiltered } = state.data;
  const { note } = state;
  const visible = entries.filter((entry) => matchesHistorySearch(entry, filters.q));
  const groups = groupByHousehold(visible);
  const goneHousehold = leftRows.placed(
    "households",
    groups.map((group) => group.key),
  );

  return (
    /* From lg, where the page has room for it, the filters are a pane beside
       the households (D-283-16's `planner`): it stays in view as they scroll,
       with its own scroll where it is taller than the screen. Under that they
       stack above them, as on a phone. */
    <div data-wide="" className="@container/plan">
      <div className="space-y-4 planner:grid planner:grid-cols-[var(--container-plan-pane)_minmax(0,1fr)] planner:items-start planner:space-y-0 planner:gap-x-4">
        <div className="space-y-2 planner:sticky planner:sticky-below-sync planner:-m-1 planner:max-h-[calc(100dvh-var(--banner-top,0px)-var(--sync-row,0px))] planner:overflow-y-auto planner:p-1">
          <div>
            <label htmlFor="history-q" className="sr-only">
              Search by unit, name or contact
            </label>
            <input
              id="history-q"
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

          <div className="grid grid-cols-2 gap-2 planner:grid-cols-1">
            <div>
              <label htmlFor="history-block" className="sr-only">
                Filter by block
              </label>
              <select
                id="history-block"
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

            <div>
              <label htmlFor="history-session" className="sr-only">
                Filter by session
              </label>
              <select
                id="history-session"
                value={filters.sessionId}
                onChange={(event) => {
                  setFilter("sessionId", event.target.value);
                }}
                className="h-12 min-h-12 field"
              >
                <option value="">All sessions</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.title}
                  </option>
                ))}
              </select>
            </div>

            {filters.sessionId === "" ? null : (
              <div>
                <label htmlFor="history-team" className="sr-only">
                  Filter by team
                </label>
                <select
                  id="history-team"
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
            )}

            <div>
              <label htmlFor="history-member" className="sr-only">
                Filter by member
              </label>
              <select
                id="history-member"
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

            <div>
              <label htmlFor="history-interest" className="sr-only">
                Filter by interest level
              </label>
              <select
                id="history-interest"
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

            <div>
              <label htmlFor="history-religion" className="sr-only">
                Filter by religion
              </label>
              <select
                id="history-religion"
                value={filters.religion}
                onChange={(event) => {
                  setFilter("religion", event.target.value as Religion | "");
                }}
                className="h-12 min-h-12 field"
              >
                <option value="">Any religion</option>
                {RELIGIONS.map((religion) => (
                  <option key={religion.value} value={religion.value}>
                    {religion.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Spans the row: nested in a grid cell each date input lost half
              its width and rendered as a clipped "dd/mm/". */}
            {/* The visible label is short to fit a half-width cell; aria-label
              keeps the full name a screen reader announced before. */}
            <div className="col-span-2 grid grid-cols-2 gap-2 planner:col-span-1 planner:grid-cols-1">
              <div>
                <label htmlFor="history-from" className="mb-1 block text-body font-medium">
                  From
                </label>
                <input
                  id="history-from"
                  aria-label="Recorded from"
                  type="date"
                  value={filters.from}
                  onChange={(event) => {
                    setFilter("from", event.target.value);
                  }}
                  className="min-h-12 field"
                />
              </div>
              <div>
                <label htmlFor="history-to" className="mb-1 block text-body font-medium">
                  To
                </label>
                <input
                  id="history-to"
                  aria-label="Recorded to"
                  type="date"
                  value={filters.to}
                  onChange={(event) => {
                    setFilter("to", event.target.value);
                  }}
                  className="min-h-12 field"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void exportCsv()}
              className="min-h-11 flex-1 btn-secondary rounded-lg text-body font-medium"
            >
              <BusyLabel busy={exporting} label="Export CSV" busyLabel="Exporting…" />
            </button>
            <ClearFilters
              filtered={hasHistoryFilter(filters)}
              view={`${search}\n${q.trim()}`}
              className="rounded-lg px-3"
              onClear={() => {
                forgetMore();
                clearLeft();
                resent.current = null;
                setQ("");
                chooseFilters("");
              }}
            />
          </div>

          {notice === null ? null : (
            <p role="status" className="text-caption text-foreground-muted">
              {notice}
            </p>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <ListNote note={note} onRetry={() => load(filters, 0, "retry")} alertRef={pickAlert} />
          {pickFailed(note) ? null : (
            <>
              {groups.length === 0 ? (
                /* A list left empty says what happened above its empty line. */
                <EmptyUnderLine>
                  {goneHousehold === null ? null : (
                    <LeftLine rows={leftRows} left={goneHousehold.left} as="div" />
                  )}
                  <p className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted">
                    {entries.length === 0 &&
                    wholeListEmpty(readFiltered, toHistorySearch(filters) !== "")
                      ? "Nothing has been recorded yet."
                      : "Nothing here matches those filters."}
                  </p>
                </EmptyUnderLine>
              ) : (
                <ul className="space-y-2">
                  {withLeftLine(
                    groups,
                    goneHousehold,
                    (group) => group.key,
                    (group, groupAt) => {
                      const { household, block } = group;
                      return (
                        <li
                          {...leftRowAttr("households", group.key)}
                          className="rounded-xl border border-border bg-surface p-4"
                        >
                          {/* The count drops under, on the right, once the door would
                    have under 12ch: squeezed, the name was cut to a few
                    letters at the largest text. */}
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <Link
                              href={`/households/${household.id}`}
                              className="flex min-h-11 min-w-0 flex-[1_1_12ch] flex-col justify-center lg:hidden"
                            >
                              <span className="block text-body font-semibold tabular-nums">
                                Blk {block.name}, <UnitNumber value={household.unitNumber} />
                              </span>
                              {household.name === null ? null : (
                                <span className="block truncate text-caption text-foreground-muted">
                                  {household.name}
                                </span>
                              )}
                            </Link>
                            {/* From lg the door opens its history beside the list
                      (D-283-23), and is a link to its page below that. */}
                            <button
                              type="button"
                              onClick={() => {
                                setViewing({
                                  householdId: household.id,
                                  door: `Blk ${block.name} · ${household.unitNumber}`,
                                });
                              }}
                              className="hidden min-h-11 min-w-0 flex-[1_1_12ch] flex-col justify-center text-left lg:flex"
                            >
                              <span className="block text-body font-semibold tabular-nums">
                                <span className="sr-only">History for</span>{" "}
                                {`Blk ${block.name}, ${household.unitNumber}`}
                              </span>
                              {household.name === null ? null : (
                                <span className="block truncate text-caption text-foreground-muted">
                                  {household.name}
                                </span>
                              )}
                            </button>
                            <span className="ml-auto shrink-0 text-caption text-foreground-muted">
                              {group.entries.length}{" "}
                              {group.entries.length === 1 ? "visit" : "visits"}
                            </span>
                          </div>

                          {/* Oldest first, so the trajectory reads left to right. */}
                          <ol className="mt-3 space-y-2">
                            {withLeftLine(
                              group.entries,
                              leftRows.placed(
                                group.key,
                                group.entries.map((entry) => entry.visit.id),
                              ),
                              (entry) => entry.visit.id,
                              (entry, at) => (
                                <li {...leftRowAttr(group.key, entry.visit.id)}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      leftRows.notePress();
                                      leftRows.clear();
                                      dropOtherResent(entry.visit.id);
                                      setAmending({ entry, at, groupAt });
                                    }}
                                    className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-1 press-row py-1 text-left"
                                  >
                                    <span className="min-w-0 flex-[1_1_12ch]">
                                      <span className="block text-caption break-words text-foreground-muted">
                                        {formatDay(entry.visit.createdAt)} · {entry.session.title}
                                      </span>
                                      <VisitByline visit={entry.visit} prefix="By " />
                                      {entry.visit.description === "" ? null : (
                                        <span className="block truncate text-caption">
                                          {entry.visit.description}
                                        </span>
                                      )}
                                    </span>
                                    <InterestChip level={entry.visit.interestLevel} />
                                  </button>
                                </li>
                              ),
                              (left) => (
                                <LeftLine rows={leftRows} left={left} />
                              ),
                            )}
                          </ol>
                        </li>
                      );
                    },
                    (left) => (
                      <LeftLine rows={leftRows} left={left} />
                    ),
                  )}
                </ul>
              )}

              {/* From the rows loaded, not a count of taps. */}
              {entries.length >= total && entries.length > PAGE_SIZE ? (
                <p
                  ref={endLine}
                  tabIndex={-1}
                  className="scroll-clear-nav text-body text-foreground-muted"
                >
                  All {total} are shown.
                </p>
              ) : null}
              {entries.length < total ? (
                <button
                  ref={moreButton}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    notePressMore();
                    void load(filters, entries.length, "more");
                  }}
                  className="min-h-12 w-full btn-secondary rounded-xl text-body font-medium"
                >
                  <BusyLabel
                    busy={busy}
                    label={`Show more (${String(entries.length)} of ${String(total)})`}
                    busyLabel="Loading…"
                  />
                </button>
              ) : null}
              <PageFailure note={note} control={moreButton} />
            </>
          )}
        </div>
      </div>

      <SheetPresence>
        {viewing === null ? null : (
          <HouseholdHistorySheet
            householdId={viewing.householdId}
            door={viewing.door}
            above={<PanelNote note={note} onRetry={() => load(filters, 0, "retry")} />}
            returnFocus={returnTo}
            onClose={() => {
              setViewing(null);
            }}
            onChanged={() => void load(filters, 0, "reload")}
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
    </div>
  );
}
