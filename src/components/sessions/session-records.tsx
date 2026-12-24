"use client";

import { INTEREST_OUTCOMES } from "@/lib/visits/outcome-only";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OwnRecords, TEAM_VIEW_NOTE } from "@/components/history/own-records";
import { EmptyUnderLine, LeftLine } from "@/components/ui/left-line";
import { ListNote } from "@/components/ui/list-note";
import { ScopeToggle } from "@/components/ui/scope-toggle";
import type { Block, HistoryEntry, HistoryList, InterestLevel } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { useRole } from "@/lib/hooks/use-role";
import { afterAmend, leftAfterRead, resentWords, type ResentAmend } from "@/lib/history/amended";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { answered, failed, type Held, patched, pickFailed, type Read } from "@/lib/lists/held";
import { wholeListEmpty } from "@/lib/lists/whole-list-empty";
import {
  ownHistoryRequest,
  parseScope,
  scopeSearch,
  type RecordScope,
} from "@/lib/teams/team-view";

const PAGE_SIZE = 50;

/* `scope` and `filtered` are what the rows were read for, not what is chosen now (#376). */
type Records = { entries: HistoryEntry[]; total: number; scope: RecordScope; filtered: boolean };

const NO_MATCH = "Nothing here matches those filters.";

type Filters = { blockId: string; interestLevel: InterestLevel | "" };

/* One test for "filtered", for what the rows were read for and for what is chosen now, so they cannot drift (#376). */
const narrowedBy = (filters: Filters) => filters.blockId !== "" || filters.interestLevel !== "";

/* Rows kept from the other scope say nothing for this one (#376, as D-371-4): no line is seen or
   read until its read lands. The box stays, hidden, so the page does not shrink and move the
   toggle that was just tapped. */
function emptyLine(
  data: Records,
  scope: RecordScope,
  narrowed: boolean,
): { text: string; hidden: boolean } {
  const hidden = data.scope !== scope;
  if (!wholeListEmpty(data.filtered, narrowed)) return { text: NO_MATCH, hidden };
  return {
    text:
      data.scope === "team"
        ? "Neither you nor your team recorded anything in this session."
        : "You recorded nothing in this session.",
    hidden,
  };
}

/* A record some read has shown, for the block picker. `own` is known from the scope read. */
type Seen = { block: Block; member: string; own: boolean };

/* Derived from the records themselves rather than fetched: the only blocks worth offering are
   the ones worked that evening, by this member under Me. Every read so far counts, so a filter
   does not narrow the picker to its own answer, and a scope toggled with one set offers no block
   of the other scope alone (#377). The block selected stays, whoever's it is. */
function blocksFor(
  seen: ReadonlyMap<string, Seen>,
  scope: RecordScope,
  userId: string | undefined,
  selected: string,
): Block[] {
  const blocks = new Map<string, Block>();
  for (const { block, member, own } of seen.values()) {
    if (scope === "team" || own || member === userId || block.id === selected) {
      blocks.set(block.id, block);
    }
  }
  return [...blocks.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function SessionRecords({ sessionId }: { sessionId: string }) {
  const params = useSearchParams();
  const [search, chooseScope] = useAddressFilters(
    `/history/${sessionId}`,
    scopeSearch(parseScope(new URLSearchParams(params.toString()))),
  );
  const scope = parseScope(new URLSearchParams(search));
  const [state, setState] = useState<Held<Records>>({ status: "loading" });
  /* By visit id. */
  const [seen, setSeen] = useState<ReadonlyMap<string, Seen>>(new Map());
  const { userId } = useRole();
  const [blockId, setBlockId] = useState("");
  const [interestLevel, setInterestLevel] = useState<InterestLevel | "">("");
  /* Filters and the toggle each refetch; on a slow line only the newest
     answer may land. */
  const generation = useRef(0);
  /* A record an amendment takes off the list is replaced by a sentence (D-304-2). */
  const rows = useLeftRow();
  const { clear: clearLeft, leave: leaveRow, giveBack: giveBackRow, failed: failedRead } = rows;
  /* The amendment that sent the read again, for its answer to say where the
     record went (D-317-5). */
  const resent = useRef<ResentAmend | null>(null);
  const pickAlert = useRef<HTMLParagraphElement>(null);
  /* The read still out: an amendment cannot patch rows that are for other
     filters, so it sends that read again (D-304-3). */
  const listRead = useRef<{
    view: RecordScope;
    filters: { blockId: string; interestLevel: InterestLevel | "" };
    read: Read;
  } | null>(null);

  const load = useCallback(
    async (
      view: RecordScope,
      filters: { blockId: string; interestLevel: InterestLevel | "" },
      read: Read,
    ) => {
      const mine = ++generation.current;
      listRead.current = { view, filters, read };
      const query = ownHistoryRequest(
        view,
        { sessionId, ...filters },
        { limit: PAGE_SIZE, offset: 0 },
      );

      try {
        const page = await apiFetch<HistoryList>(`/history/mine?${query}`);
        if (mine !== generation.current) return;
        listRead.current = null;
        const sent = resent.current;
        resent.current = null;
        if (sent !== null) {
          const row = leftAfterRead(page.data, sent);
          if (row === null) giveBackRow();
          else leaveRow({ ...row, replaced: true }, sent.words);
        }
        setState((previous) =>
          answered(
            previous,
            {
              entries: page.data,
              total: page.pagination.total,
              scope: view,
              filtered: narrowedBy(filters),
            },
            read,
          ),
        );
        setSeen((previous) => {
          const next = new Map(previous);
          for (const { visit, block } of page.data) {
            const own = view === "me" || next.get(visit.id)?.own === true;
            next.set(visit.id, { block, member: visit.member.id, own });
          }
          return next;
        });
      } catch (error) {
        if (mine !== generation.current) return;
        listRead.current = null;
        const sent = resent.current;
        resent.current = null;
        if (sent !== null && read === "pick") {
          failedRead();
          giveBackRow(pickAlert, { scroll: false });
        }
        setState((previous) =>
          failed(previous, read, failureLine(error, "Could not load these records.")),
        );
      }
    },
    [sessionId, leaveRow, giveBackRow, failedRead],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      clearLeft();
      resent.current = null;
      void load(scope, { blockId, interestLevel }, "pick");
    }, 0);
    return () => {
      clearTimeout(timer);
      generation.current += 1;
    };
  }, [load, scope, blockId, interestLevel, clearLeft]);

  /* In the URL, so the choice survives opening a unit and coming back.
     Not router.replace: this page is dynamic, so that waited on the server,
     and with no signal left the screen for Offline. */
  const toggle = (
    <ScopeToggle
      scope={scope}
      onChange={(next) => {
        chooseScope(scopeSearch(next));
      }}
    />
  );

  if (state.status === "loading") {
    return (
      <div className="space-y-4">
        {toggle}
        <p className="text-body text-foreground-muted">Loading…</p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="space-y-4">
        {toggle}
        <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
          <p className="text-body">{state.message}</p>
          <button
            type="button"
            onClick={() => void load(scope, { blockId, interestLevel }, "first")}
            className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const { entries, total } = state.data;
  const { note } = state;
  const line = emptyLine(state.data, scope, narrowedBy({ blockId, interestLevel }));
  /* Rows read for the other scope are drawn as that scope's, with its note, but out of sight and
     reach until this scope's read lands; their room stays (#377, D-376-2). */
  const held = state.data.scope;
  const stale = held !== scope;
  /* After a failed pick no rows are drawn, so the note is for the scope chosen. */
  const noted = pickFailed(note) ? scope : held;
  const gone = rows.placed("records", []);

  return (
    <div className="space-y-4">
      {toggle}
      {noted === "team" ? (
        <p
          aria-hidden={noted !== scope ? true : undefined}
          className={`text-caption text-foreground-muted ${noted !== scope ? "invisible" : ""}`}
        >
          {TEAM_VIEW_NOTE}
        </p>
      ) : null}

      <div className="flex gap-2">
        <div className="flex-1">
          <label htmlFor="filter-block" className="sr-only">
            Filter by block
          </label>
          <select
            id="filter-block"
            value={blockId}
            onChange={(event) => {
              setBlockId(event.target.value);
            }}
            className="h-12 min-h-12 field"
          >
            <option value="">All blocks</option>
            {blocksFor(seen, scope, userId, blockId).map((block) => (
              <option key={block.id} value={block.id}>
                Blk {block.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1">
          <label htmlFor="filter-interest" className="sr-only">
            Filter by interest level
          </label>
          <select
            id="filter-interest"
            value={interestLevel}
            onChange={(event) => {
              setInterestLevel(event.target.value as InterestLevel | "");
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

      <ListNote
        note={note}
        onRetry={() => load(scope, { blockId, interestLevel }, "retry")}
        alertRef={pickAlert}
      />
      {pickFailed(note) ? null : (
        <>
          {entries.length === 0 ? (
            /* A list left empty says what happened above its empty line. */
            <EmptyUnderLine>
              {gone === null ? null : <LeftLine rows={rows} left={gone.left} as="div" />}
              <p
                aria-hidden={line.hidden ? true : undefined}
                className={`rounded-xl border border-dashed border-border bg-surface-muted p-5 text-body text-foreground-muted ${line.hidden ? "invisible" : ""}`}
              >
                {line.text}
              </p>
            </EmptyUnderLine>
          ) : (
            <div aria-hidden={stale ? true : undefined} className={stale ? "invisible" : undefined}>
              <OwnRecords
                entries={entries}
                rows={rows}
                onPress={(entry) => {
                  /* A re-sent read for another record must not hand its sentence
                   to this sheet as where focus goes on close (D-300-6). */
                  if (resent.current?.visitId !== entry.visit.id) resent.current = null;
                }}
                onAmended={(amended, at) => {
                  /* The server's answer replaces the record; one the interest
                   filter no longer takes is removed and the total drops. Nothing
                   is read again, and no read sent before may draw it back (D-304-1, D-304-3). */
                  const reading = listRead.current;
                  if (reading !== null) {
                    generation.current += 1;
                    resent.current = {
                      visitId: amended.visit.id,
                      householdId: amended.visit.householdId,
                      at,
                      words: resentWords(reading.read),
                      shown: () => true,
                    };
                    void load(reading.view, reading.filters, reading.read);
                    return false;
                  }
                  const left =
                    interestLevel !== "" &&
                    amended.visit.interestLevel !== interestLevel &&
                    entries.some((entry) => entry.visit.id === amended.visit.id);
                  generation.current += 1;
                  setState((previous) =>
                    patched(previous, (data) => {
                      const { entries: kept, total: remaining } = afterAmend(data, amended, {
                        taken: (entry) => !left || entry.visit.id !== amended.visit.id,
                        shown: () => true,
                      });
                      return { ...data, entries: kept, total: remaining };
                    }),
                  );
                  return left;
                }}
              />
            </div>
          )}

          {total > entries.length ? (
            <p
              aria-hidden={stale ? true : undefined}
              className={`text-caption text-foreground-muted ${stale ? "invisible" : ""}`}
            >
              Showing the first {entries.length} of {total} records.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
