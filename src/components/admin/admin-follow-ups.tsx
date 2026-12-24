"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FollowUpItem } from "@/components/follow-ups/follow-up-item";
import { FollowUpSheet } from "@/components/follow-ups/follow-up-sheet";
import { HintCard } from "@/components/ui/hint-card";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote, PageFailure } from "@/components/ui/list-note";
import { FollowUpDoor } from "@/components/ui/unit-number";
import type { FollowUp, FollowUpList, SessionList, SessionListEntry } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import {
  type FollowUpTab,
  followUpFilterQuery,
  followUpQuery,
  hasFollowUpFilter,
  NO_FOLLOW_UP_FILTERS,
  parseFollowUpFilters,
  parseFollowUpTab,
  sessionOptions,
  toFollowUpSearch,
} from "@/lib/follow-ups/admin-filters";
import { groupListedByHousehold, loadAllListed } from "@/lib/follow-ups/listed";
import { readFollowUps } from "@/lib/follow-ups/pages";
import { removedByline } from "@/lib/history/follow-ups";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { answered, failed as failedRead, type Held, pickFailed, type Read } from "@/lib/lists/held";
import { wholeListEmpty } from "@/lib/lists/whole-list-empty";
import { leftRowAttr } from "@/lib/lists/left-row";
import { ClearFilters } from "@/components/ui/clear-filters";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { formatDay } from "@/lib/history/dates";
import { displayName } from "@/lib/teams/team-ui";
import { SheetPresence } from "@/components/ui/sheet";

const PAGE_SIZE = 20;

const TAB_LABEL: Record<FollowUpTab, string> = {
  review: "To review",
  list: "On the list",
  dismissed: "Dismissed",
};

const EMPTY: Record<FollowUpTab, { title: string; detail: string | null }> = {
  review: {
    title: "No suggestions to review.",
    detail: "When a member suggests a return visit, it appears here.",
  },
  list: {
    title: "The follow-up list is empty.",
    detail: "Add households from Needs a return visit, or from a household's page.",
  },
  dismissed: { title: "Nothing has been dismissed.", detail: null },
};

/* With any filter set, none of the tabs' own words is true. */
const NO_MATCH = "Nothing here matches those filters.";

/* `tab` and `filtered` are what the notes were read for, not what is chosen now (#371). */
type Notes = { notes: FollowUp[]; total: number; tab: FollowUpTab; filtered: boolean };

/* Another tab's rows, kept across Back or Forward, say nothing for this one (D-301-15): no line
   and no box until its read lands (D-377-2). */
function emptyLine(
  data: Notes,
  tab: FollowUpTab,
  narrowed: boolean,
): { title: string; detail: string | null } | null {
  if (data.tab !== tab) return null;
  return wholeListEmpty(data.filtered, narrowed)
    ? EMPTY[data.tab]
    : { title: NO_MATCH, detail: null };
}

const FAILED = "Could not load the list. Check your connection.";

type Counts = { review: number | null; list: number | null };

/*
 * Where an admin decides what is owed: suggestions to add or dismiss, the
 * list itself, and an audit of everything taken off it. Tabs live in the
 * URL, so Back and a reload keep the place.
 */
export function AdminFollowUps() {
  const params = useSearchParams();
  /* Not router.replace: this page checks the admin on the server, so that
     waited on a round trip, and with no signal left the screen for Offline. */
  const [search, choose] = useAddressFilters(
    "/admin/follow-ups",
    toFollowUpSearch(
      parseFollowUpTab(new URLSearchParams(params.toString())),
      parseFollowUpFilters(new URLSearchParams(params.toString())),
    ),
  );
  const tab = parseFollowUpTab(new URLSearchParams(search));
  const { sessionId, from, to } = parseFollowUpFilters(new URLSearchParams(search));
  const [now] = useState(() => new Date());
  const [state, setState] = useState<Held<Notes>>({ status: "loading" });
  const [counts, setCounts] = useState<Counts>({ review: null, list: null });
  const [loadingMore, setLoadingMore] = useState(false);
  /* A read of the list is out: Show more waits for it (D-246-12). */
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<SessionListEntry[]>([]);
  /* How many rows the list draws, read at the moment a change is made: a sheet's
     callback closes over the render it opened in (D-304-8). */
  const drawn = useRef(0);
  /* The filters the tab counts were read for: a count never shows under others (D-363-9). */
  const counted = useRef(`${sessionId}|${from}|${to}`);
  /* Show more is disabled while it reads, and gets focus back as it is
     enabled; on the last page an end line takes its place and focus, with no
     scroll (D-300-8). */
  const { notePress, forget, giveBack } = usePressFocus();
  const endLine = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  /* A note that leaves after a change made from it is replaced by what was
     done, kept until the next change or tab (D-300-2). */
  const rows = useLeftRow();
  const [editing, setEditing] = useState<FollowUp | null>(null);
  /* Switching tabs quickly must not let an older answer land last. */
  const generation = useRef(0);
  /* Nor an older count: two quick changes on To review each read the whole list. */
  const counting = useRef(0);

  /*
   * The list counts households, as the New session picker does, so the two
   * agree when a household carries two listed notes. To review needs no
   * grouping: a household has at most one suggestion waiting (D-117-7). On
   * the list tab its own read gives the list's count.
   */
  const count = useCallback(async () => {
    const mine = ++counting.current;
    const narrowing = { sessionId, from, to };
    const total = async (query: Record<string, string>) =>
      (
        await apiFetch<FollowUpList>(
          `/follow-ups?${new URLSearchParams({ ...query, limit: "1" }).toString()}`,
        )
      ).pagination.total;
    try {
      const review = followUpQuery("review", narrowing);
      if (tab === "list") {
        const reviewing = await total(review);
        if (mine === counting.current) setCounts((current) => ({ ...current, review: reviewing }));
        return;
      }
      const [reviewing, listed] = await Promise.all([
        total(review),
        loadAllListed({ query: followUpFilterQuery(narrowing) }),
      ]);
      if (mine === counting.current) {
        setCounts({ review: reviewing, list: groupListedByHousehold(listed).length });
      }
    } catch {
      // The tabs read without numbers; the list below still says what failed.
    }
  }, [tab, sessionId, from, to]);

  const { landed, failed, fresh, giveBack: giveBackRow } = rows;
  const load = useCallback(
    async (offset: number, read: Read, upTo = PAGE_SIZE) => {
      const mine = ++generation.current;
      const narrowing = { sessionId, from, to };
      setBusy(true);
      try {
        if (tab === "list") {
          const notes = await loadAllListed({ query: followUpFilterQuery(narrowing) });
          if (mine !== generation.current) return;
          setState((current) =>
            answered(
              current,
              { notes, total: notes.length, tab, filtered: hasFollowUpFilter(narrowing) },
              read,
            ),
          );
          const groups = groupListedByHousehold(notes);
          setCounts((current) => ({ ...current, list: groups.length }));
          fresh();
          landed(
            "list",
            groups.map((group) => group.householdId),
          );
          for (const group of groups) {
            landed(
              `list:${group.householdId}`,
              group.notes.map((note) => note.id),
            );
          }
          return;
        }
        const query = followUpQuery(tab, narrowing);
        /* A page on from what is drawn; anything else is the window from the top, read as one. */
        const result =
          read === "more"
            ? await apiFetch<FollowUpList>(
                `/follow-ups?${new URLSearchParams({
                  ...query,
                  limit: String(PAGE_SIZE),
                  offset: String(offset),
                }).toString()}`,
              ).then((page) => ({ notes: page.data, total: page.pagination.total }))
            : await readFollowUps(query, { upTo, stale: () => mine !== generation.current });
        if (mine !== generation.current) return;
        setState((current) =>
          answered(
            current,
            {
              notes:
                read !== "more" || current.status !== "ready"
                  ? result.notes
                  : [...current.data.notes, ...result.notes],
              total: result.total,
              tab,
              filtered: hasFollowUpFilter(narrowing),
            },
            read,
          ),
        );
        if (read !== "more") fresh();
        landed(
          tab,
          result.notes.map((note) => note.id),
        );
      } catch {
        if (mine === generation.current) {
          failed(read);
          /* Rows kept from another tab make any failure here the pick's: they are not drawn. */
          setState((current) => {
            const other = current.status === "ready" && current.data.tab !== tab;
            return failedRead(current, other ? "pick" : read, FAILED);
          });
          // A change's own button, dropped to the page while it read.
          if (read === "reload") giveBackRow();
        }
      } finally {
        if (mine === generation.current) setBusy(false);
      }
    },
    [tab, sessionId, from, to, landed, failed, fresh, giveBackRow],
  );

  /* The sessions a note can come from do not change with the filters, so they
     are read once; after a failure the next filter asks again (as All records'). */
  const sessionsRead = useRef(false);
  const loadSessions = useCallback(async () => {
    if (sessionsRead.current) return;
    sessionsRead.current = true;
    try {
      setSessions((await apiFetch<SessionList>("/sessions?limit=100")).data);
    } catch {
      sessionsRead.current = false;
    }
  }, []);

  /* A tab reached through Back or Forward leaves no sentence to show again. */
  const { clear } = rows;
  useEffect(() => {
    const timer = setTimeout(() => {
      clear();
      const key = `${sessionId}|${from}|${to}`;
      if (counted.current !== key) {
        counted.current = key;
        setCounts({ review: null, list: null });
      }
      /* A tab reached by Back or Forward keeps the rows of the one left: a pick. */
      void load(0, "pick");
      void count();
      void loadSessions();
    }, 0);
    return () => {
      clearTimeout(timer);
      /* The next pick's read waits a tick; one for the filters just left that
         lands in it must not be drawn (D-246-13). */
      generation.current += 1;
    };
  }, [load, count, clear, loadSessions, sessionId, from, to]);

  /* A promotion or removal moves a note between tabs, so both re-read. */
  const reloadShown = (read: Read) => {
    // Read here, before anything awaits: the rows drawn are the window to keep (D-363-13).
    const kept = drawn.current;
    void count();
    /* A first read, or one after a pick failed, is for filters whose rows are not those drawn. */
    const wanted =
      read === "first" || (state.status === "ready" && pickFailed(state.note))
        ? PAGE_SIZE
        : Math.max(PAGE_SIZE, kept);
    return load(0, read, wanted);
  };
  /* A save still out when the tab or a filter changed calls back into the render it began in, so
     the re-read is the newest one's: what was left is never read over what is chosen. */
  const newestReload = useRef(reloadShown);
  const newestTab = useRef(tab);
  useLayoutEffect(() => {
    newestReload.current = reloadShown;
    newestTab.current = tab;
  });
  const reload = (read: Read = "reload") => newestReload.current(read);

  const tabCount = (value: FollowUpTab): number | null =>
    value === "dismissed" ? null : counts[value];

  const narrowed = hasFollowUpFilter({ sessionId, from, to });
  const notes = state.status === "ready" ? state.data.notes : [];
  const line = state.status === "ready" ? emptyLine(state.data, tab, narrowed) : null;
  /* The tab the held rows were read for, which may not be the one chosen (D-301-15): they are
     drawn as that tab's, with its controls, but out of sight and reach until the chosen tab's
     read lands (#377). */
  const held = state.status === "ready" ? state.data.tab : tab;
  const stale = held !== tab;
  const groups = held === "list" ? groupListedByHousehold(notes) : [];
  const gone = rows.placed(
    held,
    held === "list" ? groups.map((group) => group.householdId) : notes.map((note) => note.id),
  );
  useLayoutEffect(() => {
    drawn.current = held !== "list" && state.status === "ready" ? state.data.notes.length : 0;
  }, [held, state]);
  const press = () => {
    /* A Show more still out would give focus back as it lands, over the sentence. */
    forget();
    rows.notePress();
    rows.clear();
  };
  /* A tab left draws no sentence, so nothing would end the wait its row's going starts: scroll
     anchoring would stay off in the tab reached (D-377-9). */
  const leave: typeof rows.leave = (row, words, tone) => {
    if (newestTab.current === held) rows.leave(row, words, tone);
  };
  const leaves = (note: FollowUp, at: number) => (words: string, tone?: "info") => {
    leave({ list: held, id: note.id, at }, words, tone);
  };

  return (
    <div className="space-y-4">
      {/* The count sits under its label, so no tab wraps mid-word at phone
          width; they still wrap onto rows at large text (D-111-25). */}
      <div role="group" aria-label="Follow-up list views" className="flex flex-wrap gap-2">
        {(["review", "list", "dismissed"] as const).map((value) => {
          const on = value === tab;
          const total = tabCount(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              aria-label={
                total === null ? TAB_LABEL[value] : `${TAB_LABEL[value]}, ${String(total)}`
              }
              onClick={() => {
                if (on) return;
                setState({ status: "loading" });
                rows.clear();
                choose(toFollowUpSearch(value, { sessionId, from, to }));
              }}
              className={`flex min-h-14 flex-[1_1_9ch] press flex-col items-center justify-center rounded-lg border px-2 py-1 text-body leading-tight font-medium ${
                on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong"
              }`}
            >
              <span>{TAB_LABEL[value]}</span>
              {total === null ? null : (
                <span className="text-caption tabular-nums">{String(total)}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <select
          id="follow-ups-session"
          aria-label="Filter by session"
          value={sessionId}
          onChange={(event) => {
            choose(toFollowUpSearch(tab, { sessionId: event.target.value, from, to }));
          }}
          className="h-12 min-h-12 field"
        >
          <option value="">Any session</option>
          <option value="none">Not from a session</option>
          {sessionOptions(sessions).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="follow-ups-from" className="mb-1 block text-body font-medium">
              From
            </label>
            <input
              id="follow-ups-from"
              aria-label="Suggested or added from"
              type="date"
              value={from}
              onChange={(event) => {
                choose(toFollowUpSearch(tab, { sessionId, from: event.target.value, to }));
              }}
              className="min-h-12 field"
            />
          </div>
          <div>
            <label htmlFor="follow-ups-to" className="mb-1 block text-body font-medium">
              To
            </label>
            <input
              id="follow-ups-to"
              aria-label="Suggested or added to"
              type="date"
              value={to}
              onChange={(event) => {
                choose(toFollowUpSearch(tab, { sessionId, from, to: event.target.value }));
              }}
              className="min-h-12 field"
            />
          </div>
        </div>
        <ClearFilters
          filtered={narrowed}
          view={search}
          onClear={() => {
            forget();
            choose(toFollowUpSearch(tab, NO_FOLLOW_UP_FILTERS));
          }}
        />
      </div>

      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading…</p>
      ) : state.status === "error" ? (
        <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
          <p className="text-body">{state.message}</p>
          <button
            type="button"
            onClick={() => void reload("first")}
            className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <ListNote note={state.note} onRetry={() => reload("retry")} />
          {pickFailed(state.note) ? null : state.data.notes.length === 0 ? (
            <>
              {gone === null ? null : <LeftLine rows={rows} left={gone.left} as="div" />}
              {line === null ? null : (
                <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
                  <p className="text-body font-medium">{line.title}</p>
                  {line.detail === null ? null : (
                    <p className="mt-1 text-body text-foreground-muted">{line.detail}</p>
                  )}
                </div>
              )}
            </>
          ) : held === "list" ? (
            <ul
              aria-hidden={stale ? true : undefined}
              className={`space-y-4 ${stale ? "invisible" : ""}`}
            >
              {withLeftLine(
                groups,
                gone,
                (household) => household.householdId,
                (household, at) => {
                  const inGroup = rows.placed(
                    `list:${household.householdId}`,
                    household.notes.map((note) => note.id),
                  );
                  return (
                    <li {...leftRowAttr("list", household.householdId)}>
                      <Link
                        href={`/households/${household.householdId}`}
                        className="inline-flex min-h-11 items-center text-body font-semibold btn-text tabular-nums"
                      >
                        <FollowUpDoor note={household} />
                      </Link>
                      <div className="space-y-2">
                        {withLeftLine(
                          household.notes,
                          inGroup,
                          (note) => note.id,
                          (note, index) => (
                            /* The note's own box, not the household's: its sentence
                           replaces this and the household stays. */
                            <div {...leftRowAttr(`list:${household.householdId}`, note.id)}>
                              <FollowUpItem
                                note={note}
                                now={now}
                                active={null}
                                said={
                                  rows.said(`list:${household.householdId}`, note.id) ??
                                  (household.notes.length === 1
                                    ? rows.said("list", household.householdId)
                                    : null)
                                }
                                onChanged={() => void reload()}
                                onDone={(words, tone) => {
                                  /* Among its household's notes while that keeps one, else among the households. */
                                  if (household.notes.length > 1) {
                                    leave(
                                      {
                                        list: `list:${household.householdId}`,
                                        id: note.id,
                                        at: index,
                                      },
                                      words,
                                      tone,
                                    );
                                  } else {
                                    leave(
                                      { list: "list", id: household.householdId, at },
                                      words,
                                      tone,
                                    );
                                  }
                                }}
                                onPress={press}
                                onEdit={setEditing}
                              />
                            </div>
                          ),
                          (sentence) => (
                            <LeftLine rows={rows} left={sentence} as="div" />
                          ),
                        )}
                      </div>
                    </li>
                  );
                },
                (sentence) => (
                  <LeftLine rows={rows} left={sentence} />
                ),
              )}
            </ul>
          ) : (
            <>
              <ul
                aria-hidden={stale ? true : undefined}
                className={`space-y-2 ${stale ? "invisible" : ""}`}
              >
                {withLeftLine(
                  state.data.notes,
                  gone,
                  (note) => note.id,
                  (note, index) => (
                    <li {...leftRowAttr(held, note.id)}>
                      {held === "dismissed" ? (
                        <RemovedNote note={note} />
                      ) : (
                        <FollowUpItem
                          note={note}
                          now={now}
                          active={null}
                          showUnit
                          said={rows.said(held, note.id)}
                          onChanged={() => void reload()}
                          onDone={leaves(note, index)}
                          onPress={press}
                          onEdit={setEditing}
                          onPromoted={leaves(note, index)}
                        />
                      )}
                    </li>
                  ),
                  (sentence) => (
                    <LeftLine rows={rows} left={sentence} />
                  ),
                )}
              </ul>
              {state.data.notes.length >= state.data.total &&
              state.data.notes.length > PAGE_SIZE ? (
                <p
                  ref={endLine}
                  tabIndex={-1}
                  aria-hidden={stale ? true : undefined}
                  className={`scroll-clear-nav text-body text-foreground-muted ${stale ? "invisible" : ""}`}
                >
                  All {state.data.total} are shown.
                </p>
              ) : null}
              {state.data.notes.length < state.data.total ? (
                <button
                  ref={moreButton}
                  type="button"
                  disabled={loadingMore || busy || stale}
                  aria-hidden={stale ? true : undefined}
                  onClick={() => {
                    notePress();
                    setLoadingMore(true);
                    void load(state.data.notes.length, "more").finally(() => {
                      setLoadingMore(false);
                      giveBack(endLine, { scroll: false });
                    });
                  }}
                  className={`min-h-11 w-full btn-secondary rounded-xl text-body font-medium ${stale ? "invisible" : ""}`}
                >
                  <BusyLabel busy={loadingMore || busy} label="Show more" busyLabel="Loading…" />
                </button>
              ) : null}
              <PageFailure note={state.note} control={moreButton} />
            </>
          )}
        </>
      )}

      {/* Under the list, so the first Add to list or Dismiss is in view on a
          first visit. */}
      <HintCard id="admin-follow-ups" title="How the follow-up list works">
        Members suggest households worth a return visit. You add the good ones to this list. Then
        create a Follow-up session and pick which of them to visit; members can record any unit in
        its blocks, and a visit at a household you pick marks its follow-up done.
      </HintCard>

      <SheetPresence>
        {editing === null ? null : (
          <FollowUpSheet
            mode={{ kind: "edit", note: editing }}
            onClose={() => {
              setEditing(null);
            }}
            onSaved={() => {
              setEditing(null);
              void reload();
            }}
          />
        )}
      </SheetPresence>
    </div>
  );
}

/* Read-only: a removed note is history, kept so nobody wonders where it went. */
function RemovedNote({ note }: { note: FollowUp }) {
  return (
    <div className="rounded-lg border border-border bg-surface-muted p-3">
      <p className="text-body font-semibold tabular-nums">
        <FollowUpDoor note={note} />
      </p>
      <p className="text-body break-words whitespace-pre-wrap">{note.note}</p>
      <p className="mt-1 text-caption text-foreground-muted">
        {note.status === "suggested" ? "Suggested" : "Added"} by {displayName(note.author.name)} ·{" "}
        {formatDay(note.createdAt)}
      </p>
      <p className="text-caption font-medium">{removedByline(note)}</p>
      {note.deleteReason === null ? null : (
        <p className="text-caption break-words">Reason: {note.deleteReason}</p>
      )}
    </div>
  );
}
