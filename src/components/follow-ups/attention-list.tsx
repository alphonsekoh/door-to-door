"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FollowUpSheet, type FollowUpSheetMode } from "@/components/follow-ups/follow-up-sheet";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { HoldReorder } from "@/components/ui/hold-reorder";
import { SavedLine } from "@/components/ui/saved-line";
import { ListNote, PanelNote, PageFailure } from "@/components/ui/list-note";
import { InterestChip } from "@/components/ui/interest-chip";
import { LIST_HEAD_CELL, SortHeader } from "@/components/ui/sort-header";
import type {
  AttentionSort,
  Block,
  BlockList,
  HouseholdAttention,
  HouseholdAttentionList,
} from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import {
  columnSort,
  DEFAULT_ATTENTION_SORT,
  hasAttentionFilter,
  parseAttentionFilters,
  sortAfterPress,
  toAttentionRequest,
  toAttentionSearch,
  type AttentionFilters,
} from "@/lib/follow-ups/attention-filters";
import { formatDay } from "@/lib/history/dates";
import { answered, failed as failedRead, type Held, pickFailed, type Read } from "@/lib/lists/held";
import { wholeListEmpty } from "@/lib/lists/whole-list-empty";
import { type LeftRow, leftRowAttr } from "@/lib/lists/left-row";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { ClearFilters } from "@/components/ui/clear-filters";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useSearchTerm } from "@/lib/hooks/use-search-term";
import { matchesHouseholdSearch } from "@/lib/households/search";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber } from "@/components/ui/unit-number";

const PAGE_SIZE = 50;
const PATH = "/admin/attention";

const SORTED_BY: Record<AttentionSort, string> = {
  waiting: "longest waiting",
  recent: "newest last visit",
  door: "door",
  interest: "interest",
};

/* `sort` is the order the rows were drawn in: the address changes at the press, the rows at the answer.
   `filtered` is whether they were read with a filter, not whether one is chosen now (#371). */
type Page = { rows: HouseholdAttention[]; total: number; sort: AttentionSort; filtered: boolean };

/* Whole days, rounded down: "3 days ago" for anything inside the fourth day. */
export function daysSince(iso: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
}

export function sinceLabel(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 61) return `${String(days)} days ago`;
  return `${String(Math.floor(days / 30))} months ago`;
}

/* Why the door is on this list at all, for the admin writing what the next
   visit should do. The list holds only medium and high interest. */
export function whyHere(row: HouseholdAttention): string {
  const level = row.latestVisit.interestLevel === "medium" ? "medium" : "high";
  return `Showed ${level} interest on ${formatDay(row.latestVisit.createdAt)}.`;
}

function addMode(row: HouseholdAttention): FollowUpSheetMode {
  return {
    kind: "create",
    householdId: row.household.id,
    visitId: row.latestVisit.id,
    unitNumber: row.household.unitNumber,
    context: whyHere(row),
  };
}

/*
 * Add to list, beside its row. A saved change whose re-read failed says so just
 * above the button (D-315-5): in a table its width is contained, so the line
 * wraps in the column and never widens it (D-315-10).
 */
function AddToListCell({ said, onAdd }: { said: string | null; onAdd: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <td
      role="cell"
      className="relative basis-full list-table:static list-table:table-cell list-table:basis-auto list-table:px-3 list-table:py-2 list-table:align-middle"
    >
      <SavedLine words={said} controls={button} className="py-2 list-table:[contain:inline-size]" />
      <button
        ref={button}
        type="button"
        onClick={onAdd}
        className="min-h-11 btn-secondary scroll-clear-nav rounded-lg px-4 text-body font-medium list-table:whitespace-nowrap"
      >
        Add to list
      </button>
    </td>
  );
}

export function AttentionList() {
  const params = useSearchParams();
  const [search, chooseFilters] = useAddressFilters(
    PATH,
    toAttentionSearch(parseAttentionFilters(new URLSearchParams(params.toString()))),
  );
  const filters = parseAttentionFilters(new URLSearchParams(search));
  /* Held here, never in the address (attention-filters). */
  const [q, setQ] = useSearchTerm(PATH, search);

  const [state, setState] = useState<Held<Page>>({ status: "loading" });
  /* A read of the list is out. Show more waits for it: pressed under a reload,
     it would ask for the next page of rows about to be replaced. */
  const [busy, setBusy] = useState(false);
  /* Add to list's row leaves for a sentence. Show more has its own, so an old
     sentence drawn as the page lands cannot take its focus: on the last page
     it becomes an end line, which takes focus with no scroll as the rows just
     read sit above it (D-300-5, D-300-8). */
  const leftRows = useLeftRow();
  const { notePress: notePressMore, forget: forgetMore, giveBack: giveBackMore } = usePressFocus();
  const { clear: clearLeft, landed, failed, fresh, giveBack: giveBackLeft } = leftRows;
  /* The words "Longest waiting first" leaves in its place, until the admin's next filter, search or sort. */
  const [said, setSaid] = useState<{ search: string; q: string } | null>(null);
  if (said !== null && (said.search !== search || said.q !== q)) setSaid(null);
  const sortFocus = usePressFocus();
  const sortWords = useRef<HTMLSpanElement>(null);
  const endLine = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  /* With where the row was, for the sentence that replaces it. */
  const [adding, setAdding] = useState<{ mode: FollowUpSheetMode; id: string; at: number } | null>(
    null,
  );
  const [viewing, setViewing] = useState<HouseholdAttention | null>(null);
  /* Where focus goes as the panel closes on a household that has left the list
     (listed from inside it); otherwise the door that opened it. */
  const searchRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  /* Only the newest read lands: a page for the filters just left, or a Show
     more overtaken by a reload, must not appear under the new ones. */
  const generation = useRef(0);

  const load = useCallback(
    async (current: AttentionFilters, offset: number, read: Read) => {
      const mine = ++generation.current;
      setBusy(true);
      try {
        const page = await apiFetch<HouseholdAttentionList>(
          `/households/attention?${toAttentionRequest(current, { limit: PAGE_SIZE, offset })}`,
        );
        if (mine !== generation.current) return;
        setState((previous) =>
          answered(
            previous,
            {
              rows:
                previous.status === "ready" && offset > 0
                  ? [...previous.data.rows, ...page.data]
                  : page.data,
              total: page.pagination.total,
              sort: current.sort,
              filtered: hasAttentionFilter(current, ""),
            },
            read,
          ),
        );
        if (read !== "more") fresh();
        landed(
          "attention",
          page.data.map((row) => row.household.id),
        );
      } catch (error) {
        if (mine !== generation.current) return;
        failed(read);
        setState((previous) =>
          failedRead(previous, read, failureLine(error, "Could not load the list.")),
        );
        // A change's own button, dropped to the page while it read.
        if (read === "reload") giveBackLeft();
      } finally {
        if (mine === generation.current) {
          setBusy(false);
          giveBackMore(endLine, { scroll: false });
        }
      }
    },
    [giveBackMore, landed, failed, fresh, giveBackLeft],
  );

  /* The rows on screen stay while the new ones load, so the controls stay
     mounted and keep focus. Deferred, as React warns on a state change made
     synchronously in an effect. */
  useEffect(() => {
    const current = parseAttentionFilters(new URLSearchParams(search));
    const timer = setTimeout(() => {
      /* Filters reached through Back or Forward leave no sentence either. */
      clearLeft();
      void load(current, 0, "pick");
    }, 0);
    return () => {
      clearTimeout(timer);
      generation.current += 1;
    };
  }, [load, search, clearLeft]);

  /* A convenience: if the blocks cannot be read, All blocks still lists every
     door. */
  useEffect(() => {
    apiFetch<BlockList>("/blocks?limit=100").then(
      (list) => {
        setBlocks(list.data);
      },
      () => undefined,
    );
  }, []);

  function show(next: AttentionFilters): void {
    leftRows.clear();
    chooseFilters(toAttentionSearch(next));
  }

  const stillListed =
    viewing === null ||
    state.status !== "ready" ||
    state.data.rows.some((row) => row.household.id === viewing.household.id);
  useEffect(() => {
    returnTo.current = stillListed ? null : searchRef.current;
  }, [stillListed]);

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

  const { rows, total, filtered: readFiltered } = state.data;
  const { note } = state;
  const picked = pickFailed(note);
  /* In the server's order: longest waiting first. */
  const visible = rows.filter((row) => matchesHouseholdSearch(row.household, q));
  const filtered = hasAttentionFilter(filters, q);
  const now = new Date();
  const sorted = columnSort(filters.sort);
  const visibleIds = visible.map((row) => row.household.id);
  const gone = leftRows.placed("attention", visibleIds);
  const leftLine = (left: LeftRow) => <LeftLine rows={leftRows} left={left} as="tr" colSpan={6} />;

  return (
    <div data-wide="" className="space-y-4">
      {/* Stacked full width: at half width a lone select, or the toggle's
          label, wrapped at large text. */}
      <div className="space-y-2">
        <div>
          <label htmlFor="attention-q" className="sr-only">
            Search by unit, name or contact
          </label>
          <input
            ref={searchRef}
            id="attention-q"
            type="search"
            value={q}
            onChange={(event) => {
              leftRows.clear();
              setQ(event.target.value);
            }}
            placeholder="Unit, name or contact"
            className="min-h-12 field"
          />
        </div>

        <div>
          <label htmlFor="attention-block" className="sr-only">
            Filter by block
          </label>
          <select
            id="attention-block"
            value={filters.blockId}
            onChange={(event) => {
              show({ ...filters, blockId: event.target.value });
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

        <button
          type="button"
          aria-pressed={filters.includeMedium}
          onClick={() => {
            show({ ...filters, includeMedium: !filters.includeMedium });
          }}
          className="min-h-11 w-full btn-secondary rounded-lg text-body font-medium"
        >
          {filters.includeMedium ? "High interest only" : "Include medium interest"}
        </button>

        {/* The toggle stays: it widens the list rather than narrowing it,
            and one tap already undoes it. */}
        <ClearFilters
          filtered={filtered}
          view={`${toAttentionSearch({ ...filters, sort: DEFAULT_ATTENTION_SORT })}\n${q.trim()}`}
          onClear={() => {
            forgetMore();
            leftRows.clear();
            setQ("");
            if (filters.blockId !== "") show({ ...filters, blockId: "" });
          }}
        />
      </div>

      <ListNote note={note} onRetry={() => load(filters, 0, "retry")} />
      {picked ? null : (
        <>
          {/* A list left empty says what happened above its empty line. */}
          {visible.length === 0 && gone !== null ? (
            <LeftLine rows={leftRows} left={gone.left} as="div" />
          ) : null}
          {visible.length > 0 ? (
            /* A real table with its roles said outright, a table only where there
           is room for one (D-283-14); below that, the cards a phone has. */
            <div className="@container/data-table">
              {/* Pressed at a width with a table, the sort is under the heads; anywhere
              else nothing shows it, so a line says so (D-283-21). */}
              {filters.sort === DEFAULT_ATTENTION_SORT ? (
                said === null ? null : (
                  <p className="mb-4 text-caption text-foreground-muted list-table:hidden">
                    <span ref={sortWords} tabIndex={-1} className="scroll-clear-nav">
                      Sorted by {SORTED_BY[DEFAULT_ATTENTION_SORT]}.
                    </span>
                  </p>
                )
              ) : (
                <p className="mb-4 text-caption text-foreground-muted list-table:hidden">
                  Sorted by {SORTED_BY[filters.sort]}.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      sortFocus.notePress();
                      const next = { ...filters, sort: DEFAULT_ATTENTION_SORT };
                      show(next);
                      setSaid({ search: toAttentionSearch(next), q });
                      sortFocus.giveBack(sortWords);
                    }}
                    className="min-h-11 font-medium btn-text"
                  >
                    Longest waiting first
                  </button>
                </p>
              )}
              <table
                role="table"
                aria-label="Households that need a return visit"
                className="block w-full overflow-hidden rounded-xl border border-border bg-surface list-table:table list-table:border-collapse list-table:overflow-visible list-table:rounded-none list-table:border-0 list-table:bg-transparent"
              >
                <thead role="rowgroup" className="hidden list-table:table-header-group">
                  <tr role="row" className="list-table:table-row">
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Door"
                      sortKey="door"
                      sort={sorted}
                      onSort={(column) => {
                        show({ ...filters, sort: sortAfterPress(filters.sort, column) });
                      }}
                    />
                    <th
                      role="columnheader"
                      scope="col"
                      className={`${LIST_HEAD_CELL} list-table:py-2`}
                    >
                      Name
                    </th>
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Interest"
                      sortKey="interest"
                      sort={sorted}
                      onSort={(column) => {
                        show({ ...filters, sort: sortAfterPress(filters.sort, column) });
                      }}
                    />
                    <SortHeader
                      cell={LIST_HEAD_CELL}
                      label="Last visit"
                      sortKey="lastVisit"
                      sort={sorted}
                      onSort={(column) => {
                        show({ ...filters, sort: sortAfterPress(filters.sort, column) });
                      }}
                    />
                    <th
                      role="columnheader"
                      scope="col"
                      className={`${LIST_HEAD_CELL} list-table:py-2`}
                    >
                      Visits
                    </th>
                    <th role="columnheader" scope="col" className={LIST_HEAD_CELL}>
                      <span className="sr-only">Add to list</span>
                    </th>
                  </tr>
                </thead>
                {/* One body whatever the first row is: a key that moved with it
                would remount the table and drop focus. */}
                <tbody role="rowgroup" className="block list-table:table-row-group">
                  <HoldReorder
                    list="attention"
                    ids={visibleIds}
                    at={gone?.at ?? null}
                    watch={state.data}
                    still={false}
                    order={state.data.sort}
                  >
                    {withLeftLine(
                      visible,
                      gone,
                      (row) => row.household.id,
                      (row, index) => {
                        const door = `Blk ${row.block.name} · ${row.household.unitNumber}`;
                        const named = row.household.name ?? "Nobody named yet";
                        return (
                          <tr
                            {...leftRowAttr("attention", row.household.id)}
                            role="row"
                            className="group/row relative flex min-h-16 scroll-clear-list-head scroll-clear-nav-bottom flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 pt-3 pb-3 last:border-b-0 list-table:static list-table:table-row list-table:min-h-0 list-table:p-0"
                          >
                            <th
                              role="rowheader"
                              scope="row"
                              className="block min-w-0 flex-[1_1_12ch] text-start font-normal list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
                            >
                              {/* The whole card is the link, the chip and the gaps
                          included; the Add button is raised above it. */}
                              <Link
                                href={`/households/${row.household.id}`}
                                className="block after:absolute after:inset-0 list-table:hidden"
                              >
                                {/* At large text the chip drops under the door rather
                            than cut who lives there to a few letters. */}
                                <span className="block text-body font-semibold tabular-nums">
                                  Blk {row.block.name},{" "}
                                  <UnitNumber value={row.household.unitNumber} />
                                </span>
                                <span className="block truncate text-caption text-foreground-muted">
                                  {named} · last visited{" "}
                                  {sinceLabel(daysSince(row.lastVisitedAt, now))}
                                </span>
                                {row.latestVisit.description === "" ? null : (
                                  <span className="mt-0.5 block truncate text-caption text-foreground-muted">
                                    {row.latestVisit.description}
                                  </span>
                                )}
                              </Link>
                              {/* From a table the door opens the household's history
                          beside the list (D-283-23). */}
                              <button
                                type="button"
                                aria-label={`History for ${door}`}
                                onClick={() => {
                                  setViewing(row);
                                }}
                                className="hidden min-h-11 min-w-11 items-center text-body font-semibold whitespace-nowrap btn-text tabular-nums list-table:inline-flex"
                              >
                                {`Blk ${row.block.name}, ${row.household.unitNumber}`}
                              </button>
                            </th>
                            <td
                              role="cell"
                              className="hidden min-w-0 text-body list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
                            >
                              <span className="block wrap-anywhere">{named}</span>
                              {row.latestVisit.description === "" ? null : (
                                <span className="line-clamp-2 block text-caption wrap-anywhere text-foreground-muted">
                                  {row.latestVisit.description}
                                </span>
                              )}
                            </td>
                            {/* Dimmed with the card on a press, which would raise the chip
                        above the link's overlay and swallow the tap; with no
                        pointer events the tap falls through to the link. */}
                            <td
                              role="cell"
                              className="pointer-events-none shrink-0 press-dim-with-row list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
                            >
                              <InterestChip level={row.latestVisit.interestLevel} />
                            </td>
                            <td
                              role="cell"
                              className="hidden text-body whitespace-nowrap list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
                            >
                              {formatDay(row.lastVisitedAt)}
                              <span className="block text-caption text-foreground-muted">
                                {sinceLabel(daysSince(row.lastVisitedAt, now))}
                              </span>
                            </td>
                            <td
                              role="cell"
                              className="hidden text-body tabular-nums list-table:table-cell list-table:px-3 list-table:py-2 list-table:align-middle"
                            >
                              {row.visitCount}
                            </td>
                            {/* Beside the row, never inside its link. */}
                            <AddToListCell
                              said={leftRows.said("attention", row.household.id)}
                              onAdd={() => {
                                // A Show more still out would otherwise win focus over the sentence.
                                forgetMore();
                                leftRows.notePress();
                                leftRows.clear();
                                setAdding({ mode: addMode(row), id: row.household.id, at: index });
                              }}
                            />
                          </tr>
                        );
                      },
                      leftLine,
                    )}
                  </HoldReorder>
                </tbody>
              </table>
            </div>
          ) : !wholeListEmpty(readFiltered, filtered) ? (
            <p className="rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted">
              Nothing here matches those filters.
            </p>
          ) : (
            /* Said only of the whole list: an empty filtered one says nothing
           about the doors outside it. */
            <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
              <p className="text-body font-medium">Nothing is waiting.</p>
              <p className="mt-1 text-body text-foreground-muted">
                Every door that showed interest is on the follow-up list, has a suggestion waiting,
                or has been back to.
              </p>
            </div>
          )}

          {/* The search runs over the rows loaded, so this is how it reaches past
          the first page. */}
          {rows.length >= total && rows.length > PAGE_SIZE ? (
            <p
              ref={endLine}
              tabIndex={-1}
              className="scroll-clear-nav text-body text-foreground-muted"
            >
              All {total} are shown.
            </p>
          ) : null}
          {rows.length < total ? (
            <button
              ref={moreButton}
              type="button"
              disabled={busy}
              onClick={() => {
                notePressMore();
                void load(filters, rows.length, "more");
              }}
              className="min-h-12 w-full btn-secondary rounded-xl text-body font-medium"
            >
              <BusyLabel
                busy={busy}
                label={`Show more (${String(rows.length)} of ${String(total)})`}
                busyLabel="Loading…"
              />
            </button>
          ) : null}
          <PageFailure note={note} control={moreButton} />
        </>
      )}

      <SheetPresence>
        {viewing === null ? null : (
          <HouseholdHistorySheet
            householdId={viewing.household.id}
            door={`Blk ${viewing.block.name} · ${viewing.household.unitNumber}`}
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
        {adding === null ? null : (
          <FollowUpSheet
            mode={adding.mode}
            onClose={() => {
              setAdding(null);
            }}
            onSaved={(message) => {
              leftRows.leave({ list: "attention", id: adding.id, at: adding.at }, message);
              setAdding(null);
              // Listed now, so it leaves this list.
              void load(filters, 0, "reload");
            }}
          />
        )}
      </SheetPresence>
    </div>
  );
}
