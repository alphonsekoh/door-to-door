"use client";

import { type KeyboardEvent, useState } from "react";
import { OverdueBadge } from "@/components/follow-ups/follow-up-item";
import { InterestChip } from "@/components/ui/interest-chip";
import { UnitNumber } from "@/components/ui/unit-number";
import { pickSummary } from "@/lib/follow-ups/pick";
import {
  DEFAULT_PLAN_SORT,
  FIRST_DIRECTION,
  NO_FILTERS,
  type PlanFilters,
  type PlanRow,
  type PlanSort,
  type PlanSortKey,
  blocksOf,
  filterPlanRows,
  filtersSet,
  groupByBlock,
  moreNotes,
  sortPlanRows,
  tickShown,
} from "@/lib/follow-ups/plan";
import { formatDay } from "@/lib/history/dates";
import { ariaSort, nextSort } from "@/lib/tables/sort";

/*
 * Households on the follow-up list as tickable rows. Each says what the visit
 * is for, so an admin picks from the notes, not from unit numbers alone.
 *
 * One tree at every width, and CSS decides what it is (D-283-2). Below lg, and
 * wherever the table has under 36rem of its own (`tabular`, D-283-14), it is
 * the grouped list of cards a phone has always had: by block, as members will
 * meet them. From there it is a table an admin sorts by its headers and
 * filters by the bar above it, all on the device (D-283-17), and a household's
 * History opens beside it. Filters hide rows a phone has no bar to show them
 * on, so a line there says so.
 */

const COLUMNS: { key: PlanSortKey; label: string }[] = [
  { key: "interest", label: "Interest" },
  { key: "lastVisit", label: "Last visit" },
  { key: "due", label: "Due" },
];

/* A column new to the phone's list: absent there, a line in a card at lg, a cell in a table. */
const EXTRA_CELL =
  "hidden basis-full px-4 pb-2 pl-12 text-caption lg:block tabular:table-cell tabular:px-3 tabular:py-2 tabular:text-body tabular:align-middle";

const HEAD_CELL =
  "tabular:table-cell tabular:sticky tabular:sticky-below-sync tabular:z-10 tabular:border-b tabular:border-border tabular:bg-surface tabular:px-3 tabular:text-start tabular:text-caption tabular:font-semibold tabular:text-foreground-muted";

/* Enter in any field of the picker (a search box, a select, a checkbox) would
   submit the form it sits in, and create a draft nobody asked for. Buttons are
   left to activate. */
const keepEnterFromSubmitting = (event: KeyboardEvent<HTMLElement>) => {
  if (
    event.key === "Enter" &&
    (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
  ) {
    event.preventDefault();
  }
};

function interestFilter(value: string): PlanFilters["interest"] {
  return value === "high" || value === "medium" ? value : "any";
}

export function HouseholdPicker({
  rows,
  ticked,
  onChange,
  onHistory,
}: {
  rows: readonly PlanRow[];
  ticked: ReadonlySet<string>;
  onChange: (ticked: Set<string>) => void;
  /* Without it there is no History column: Add households has no panel. */
  onHistory?: (row: PlanRow) => void;
}) {
  const [sort, setSort] = useState(DEFAULT_PLAN_SORT);
  const [chosen, setFilters] = useState<PlanFilters>(NO_FILTERS);
  /* A block that has left the list (read again) filters nothing. */
  const blocks = blocksOf(rows);
  const filters = blocks.some((block) => block.blockId === chosen.blockId)
    ? chosen
    : { ...chosen, blockId: "" };
  const shown = sortPlanRows(filterPlanRows(rows, filters), sort);
  const hidden = rows.length - shown.length;
  const count = rows.filter((row) => ticked.has(row.householdId)).length;
  const everything = shown.length > 0 && shown.every((row) => ticked.has(row.householdId));
  const shownIds = new Set(shown.map((row) => row.householdId));
  const hiddenTicked = rows.filter(
    (row) => ticked.has(row.householdId) && !shownIds.has(row.householdId),
  ).length;
  const narrowed = filtersSet(filters);
  /* Sorted by block, the table is grouped as the cards are; any other sort is one run of rows. */
  const grouped = sort.key === "block";
  const groups = grouped
    ? groupByBlock(shown)
    : [{ blockId: "", blockName: "", street: "", rows: shown }];
  const columns = onHistory === undefined ? 5 : 6;
  const set = (change: Partial<PlanFilters>) => {
    setFilters((current) => ({ ...current, ...change }));
  };
  const showAll = () => {
    setFilters(NO_FILTERS);
    /* A sort chosen at lg has no headers to undo it where they are folded away. */
    setSort(DEFAULT_PLAN_SORT);
  };
  const sortBy = (key: PlanSortKey) => {
    setSort((current) => nextSort(current, key, FIRST_DIRECTION[key]));
  };

  return (
    <div className="space-y-3" onKeyDown={keepEnterFromSubmitting}>
      {/* At large text the count drops under the toggle rather than squeeze it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p role="status" className="text-caption text-foreground-muted tabular-nums">
          {pickSummary(count, rows.length)}
        </p>
        <button
          type="button"
          onClick={() => {
            onChange(tickShown(ticked, shown, !everything));
          }}
          className="min-h-11 shrink-0 text-body font-medium btn-text"
        >
          {everything ? "Untick" : "Tick"} {narrowed ? "shown" : "all"}
        </button>
      </div>

      <div className="hidden flex-wrap items-center gap-2 lg:flex">
        <input
          type="search"
          value={filters.q}
          onChange={(event) => {
            set({ q: event.target.value });
          }}
          aria-label="Search households"
          placeholder="Search a unit, name or number"
          className="min-h-11 field min-w-[12ch] flex-[2_1_12ch]"
        />
        <select
          value={filters.blockId}
          onChange={(event) => {
            set({ blockId: event.target.value });
          }}
          aria-label="Block"
          className="h-12 min-h-12 field flex-[1_1_8ch]"
        >
          <option value="">Every block</option>
          {blocks.map((block) => (
            <option key={block.blockId} value={block.blockId}>
              Blk {block.blockName} · {block.street}
            </option>
          ))}
        </select>
        <select
          value={filters.interest}
          onChange={(event) => {
            set({ interest: interestFilter(event.target.value) });
          }}
          aria-label="Interest"
          className="h-12 min-h-12 field flex-[1_1_8ch]"
        >
          <option value="any">Any interest</option>
          <option value="high">High</option>
          <option value="medium">Medium or higher</option>
        </select>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body">
          <input
            type="checkbox"
            checked={filters.overdueOnly}
            onChange={(event) => {
              set({ overdueOnly: event.target.checked });
            }}
            className="size-5 accent-primary"
          />
          Overdue only
        </label>
      </div>

      {/* Ticks a filter hides still count, and are still sent. */}
      {hiddenTicked === 0 ? null : (
        <p
          className={`text-caption text-foreground-muted ${shown.length === 0 ? "lg:hidden" : ""}`}
        >
          {hiddenTicked} ticked {hiddenTicked === 1 ? "household is" : "households are"} hidden by
          filters.{" "}
          <button type="button" onClick={showAll} className="min-h-11 font-medium btn-text">
            Show all
          </button>
        </p>
      )}
      {/* Filters set at lg are still set at phone width, where nothing shows them. */}
      {hidden === 0 || hiddenTicked > 0 ? null : (
        <p className="text-caption text-foreground-muted lg:hidden">
          {hidden} {hidden === 1 ? "household" : "households"} hidden by filters.{" "}
          <button type="button" onClick={showAll} className="min-h-11 font-medium btn-text">
            Show all
          </button>
        </p>
      )}
      {shown.length > 0 ? null : (
        <p className="hidden text-body text-foreground-muted lg:block">
          No household matches those filters.{" "}
          <button type="button" onClick={showAll} className="min-h-11 font-medium btn-text">
            Show all
          </button>
        </p>
      )}

      {/* A real table, with its roles said outright: WebKit drops a table's
          semantics once its display changes (D-283-14). */}
      <div className="@container/data-table">
        <table
          role="table"
          aria-label="Households on the follow-up list"
          className="block w-full tabular:table tabular:border-collapse"
        >
          <thead role="rowgroup" className="hidden tabular:table-header-group">
            <tr role="row" className="tabular:table-row">
              <th role="columnheader" scope="col" className={`tabular:w-14 ${HEAD_CELL}`}>
                <span className="sr-only">Visit</span>
              </th>
              <SortHeader label="Door" sortKey="block" sort={sort} onSort={sortBy} />
              {COLUMNS.map((column) => (
                <SortHeader
                  key={column.key}
                  label={column.label}
                  sortKey={column.key}
                  sort={sort}
                  onSort={sortBy}
                />
              ))}
              {onHistory === undefined ? null : (
                <th role="columnheader" scope="col" className={HEAD_CELL}>
                  <span className="sr-only">History</span>
                </th>
              )}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody
              key={grouped ? group.blockId : "all"}
              role="rowgroup"
              className="mb-3 block tabular:mb-0 tabular:table-row-group"
            >
              {grouped ? (
                <tr role="row" className="mb-1 block tabular:table-row">
                  <th
                    role="rowheader"
                    scope="rowgroup"
                    colSpan={columns}
                    className="block text-start text-caption font-semibold whitespace-nowrap text-foreground-muted tabular:table-cell tabular:bg-surface-muted tabular:px-3 tabular:py-1"
                  >
                    Blk {group.blockName}
                    <span className="hidden lg:inline"> · {group.street}</span>
                  </th>
                </tr>
              ) : null}
              {group.rows.map((row, index) => (
                <PickRow
                  key={row.householdId}
                  row={row}
                  first={index === 0}
                  last={index === group.rows.length - 1}
                  showBlock={!grouped}
                  ticked={ticked.has(row.householdId)}
                  onTick={(on) => {
                    const next = new Set(ticked);
                    if (on) next.add(row.householdId);
                    else next.delete(row.householdId);
                    onChange(next);
                  }}
                  onHistory={onHistory}
                />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: PlanSortKey;
  sort: PlanSort;
  onSort: (key: PlanSortKey) => void;
}) {
  const direction = ariaSort(sort, sortKey);
  return (
    <th role="columnheader" scope="col" aria-sort={direction} className={HEAD_CELL}>
      <button
        type="button"
        onClick={() => {
          onSort(sortKey);
        }}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 font-semibold"
      >
        {label}
        <span aria-hidden="true">
          {direction === "ascending" ? "▲" : direction === "descending" ? "▼" : ""}
        </span>
      </button>
    </th>
  );
}

function PickRow({
  row,
  first,
  last,
  showBlock,
  ticked,
  onTick,
  onHistory,
}: {
  row: PlanRow;
  first: boolean;
  last: boolean;
  showBlock: boolean;
  ticked: boolean;
  onTick: (on: boolean) => void;
  onHistory: ((row: PlanRow) => void) | undefined;
}) {
  const more = moreNotes(row);
  const boxId = `pick-${row.householdId}`;
  const noteId = `pick-note-${row.householdId}`;
  const door = `Blk ${row.blockName} · ${row.unitNumber}`;
  /* Cards: one bordered list a block, its corners on its first and last row. */
  const corners = `${first ? "rounded-t-xl border-t" : ""} ${last ? "rounded-b-xl" : ""}`;

  return (
    <tr
      role="row"
      className={`flex scroll-clear-table-head flex-wrap overflow-hidden border-x border-b border-border bg-surface press-row-within tabular:table-row tabular:overflow-visible tabular:rounded-none tabular:border-x-0 tabular:border-t-0 ${corners}`}
    >
      <td
        role="cell"
        className="flex shrink-0 tabular:table-cell tabular:w-14 tabular:pl-3 tabular:align-middle"
      >
        {/* Fills its cell, so a tap beside or under the box toggles it too. */}
        <label
          htmlFor={boxId}
          className="flex flex-1 cursor-pointer items-start pt-3 pl-4 tabular:size-11 tabular:flex-none tabular:items-center tabular:justify-center tabular:p-0"
        >
          <input
            id={boxId}
            type="checkbox"
            checked={ticked}
            onChange={(event) => {
              onTick(event.target.checked);
            }}
            aria-label={door}
            aria-describedby={noteId}
            className="size-5 shrink-0 accent-primary"
          />
        </label>
      </td>
      <th
        role="rowheader"
        scope="row"
        className="block min-w-0 flex-[1_1_12ch] text-start font-normal tabular:table-cell tabular:align-middle"
      >
        <label
          htmlFor={boxId}
          className="block min-h-14 cursor-pointer py-2 pr-4 pl-3 tabular:min-h-11 tabular:px-3 tabular:py-1"
        >
          {showBlock ? (
            <span className="block text-caption text-foreground-muted">Blk {row.blockName}</span>
          ) : null}
          <span className="block text-body font-semibold tabular-nums">
            <UnitNumber value={row.unitNumber} />
          </span>
          <span
            id={noteId}
            className="line-clamp-2 text-caption font-normal break-words text-foreground-muted"
          >
            {row.first.note}
          </span>
          {more === null ? null : (
            <span className="block text-caption font-normal text-foreground-muted">{more}</span>
          )}
        </label>
      </th>
      <td role="cell" className={EXTRA_CELL}>
        <span className="tabular:hidden">Interest: </span>
        {row.interest === null ? (
          <span className="text-foreground-muted">No visits</span>
        ) : (
          <InterestChip level={row.interest} />
        )}
      </td>
      <td role="cell" className={`${EXTRA_CELL} tabular:whitespace-nowrap`}>
        <span className="tabular:hidden">Last visit: </span>
        {row.lastVisitAt === null ? (
          <span className="text-foreground-muted">Not visited</span>
        ) : (
          formatDay(row.lastVisitAt)
        )}
      </td>
      <td role="cell" className={EXTRA_CELL}>
        <span className="tabular:hidden">Due: </span>
        <span className="inline-flex flex-wrap items-center gap-2">
          {row.due === null ? (
            <span className="text-foreground-muted">No date</span>
          ) : (
            <span className="tabular:whitespace-nowrap">{formatDay(row.due)}</span>
          )}
          {row.overdue ? <OverdueBadge /> : null}
        </span>
      </td>
      {onHistory === undefined ? null : (
        <td role="cell" className={EXTRA_CELL}>
          <button
            type="button"
            aria-label={`History for ${door}`}
            onClick={() => {
              onHistory(row);
            }}
            className="min-h-11 btn-secondary rounded-lg px-3 text-body font-medium"
          >
            History
          </button>
        </td>
      )}
    </tr>
  );
}
