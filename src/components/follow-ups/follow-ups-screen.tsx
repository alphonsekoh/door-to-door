"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DeclinedNotice } from "@/components/follow-ups/declined-notice";
import { FollowUpItem } from "@/components/follow-ups/follow-up-item";
import { FollowUpSheet } from "@/components/follow-ups/follow-up-sheet";
import { HintCard } from "@/components/ui/hint-card";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote, PageFailure } from "@/components/ui/list-note";
import type { FollowUp, FollowUpList } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { useActiveSession } from "@/lib/hooks/use-active-session";
import { useAddressFilters } from "@/lib/hooks/use-address-filters";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { answered, failed as failedRead, type Held, pickFailed, type Read } from "@/lib/lists/held";
import { leftRowAttr } from "@/lib/lists/left-row";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useRole } from "@/lib/hooks/use-role";
import { SheetPresence } from "@/components/ui/sheet";

const PAGE_SIZE = 20;

export type FollowUpView = "list" | "review" | "mine";

/* D-29-4: the URL is editable, so anything but a known value is the default. */
export function parseFollowUpView(params: URLSearchParams): FollowUpView {
  const view = params.get("view");
  return view === "review" || view === "mine" ? view : "list";
}

/* As the screen writes it to the address: the list, the default, writes nothing. */
function viewSearch(view: FollowUpView): string {
  return view === "list" ? "" : `view=${view}`;
}

const VIEWS: { value: FollowUpView; label: string }[] = [
  { value: "list", label: "On the list" },
  { value: "review", label: "Waiting for review" },
  { value: "mine", label: "Mine" },
];

const EMPTY: Record<FollowUpView, { title: string; detail: string | null }> = {
  list: {
    title: "Nothing is on the follow-up list.",
    detail: "Admins add households here for follow-up sessions.",
  },
  review: { title: "No suggestions waiting.", detail: null },
  mine: {
    title: "You have no follow-ups or suggestions.",
    detail: "Open a household and tap Suggest a return visit.",
  },
};

/*
 * What each view asks the server for. Only Mine needs the viewer's id, so
 * only Mine waits for the session to name them; the others ask at once
 * (#252). Null until Mine can ask.
 */
function queryFor(view: FollowUpView, userId: string | undefined): string | null {
  switch (view) {
    case "list":
      return new URLSearchParams({ status: "listed", outstanding: "true" }).toString();
    case "review":
      return new URLSearchParams({ status: "suggested" }).toString();
    case "mine":
      return userId === undefined
        ? null
        : new URLSearchParams({ authorId: userId, outstanding: "true" }).toString();
  }
}

/* `view` is what the notes were read for, not what is chosen now (#380). */
type Notes = { notes: FollowUp[]; total: number; view: FollowUpView };

const FAILED = "You seem to be offline, or the list could not be read.";

/*
 * Households worth a return visit, in the server's order: soonest due first,
 * undated last. The list admins decide comes first; suggestions waiting for
 * review are a tap away, so every member sees what is already asked for.
 */
export function FollowUpsScreen() {
  const params = useSearchParams();
  /* Not router.replace: once Next's copy of this route is five minutes old,
     that asks the server again, and with no signal left for Offline. */
  const [search, chooseView] = useAddressFilters(
    "/follow-ups",
    viewSearch(parseFollowUpView(new URLSearchParams(params.toString()))),
  );
  const view = parseFollowUpView(new URLSearchParams(search));
  const { userId } = useRole();
  /* A string, so the session answering does not ask again for a view that
     never needed it. */
  const query = queryFor(view, userId);
  const active = useActiveSession();
  const [now] = useState(() => new Date());
  const [state, setState] = useState<Held<Notes>>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  /* Show more is disabled while it reads, and gets focus back as it is enabled;
     on the last page it is replaced by an end line, which takes focus but
     does not scroll, as the rows just read sit above it (D-300-8). */
  const { notePress, forget, giveBack } = usePressFocus();
  const endLine = useRef<HTMLParagraphElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  /* A note that leaves after a change made from it is replaced by a sentence. */
  const rows = useLeftRow();
  const [editing, setEditing] = useState<FollowUp | null>(null);
  /* Switching views quickly must not let an older answer land last. */
  const generation = useRef(0);

  const { landed, failed, fresh, giveBack: giveBackRow } = rows;
  const load = useCallback(
    async (offset: number, read: Read) => {
      /* Before the wait for the viewer, or the view left behind answers into
         Mine while Mine's own request is still out. */
      const mine = ++generation.current;
      if (query === null) return;
      const params = new URLSearchParams(query);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(offset));
      try {
        const page = await apiFetch<FollowUpList>(`/follow-ups?${params.toString()}`);
        if (mine !== generation.current) return;
        setState((current) =>
          answered(
            current,
            {
              notes:
                offset === 0 || current.status !== "ready"
                  ? page.data
                  : [...current.data.notes, ...page.data],
              total: page.pagination.total,
              view,
            },
            read,
          ),
        );
        if (read !== "more") fresh();
        landed(
          `follow-ups:${view}`,
          page.data.map((note) => note.id),
        );
      } catch {
        if (mine === generation.current) {
          failed(read);
          /* Rows kept from another view make any failure here the pick's: they are not drawn. */
          setState((current) => {
            const other = current.status === "ready" && current.data.view !== view;
            return failedRead(current, other ? "pick" : read, FAILED);
          });
          // A change's own button, dropped to the page while it read.
          if (read === "reload") giveBackRow();
        }
      }
    },
    [query, view, landed, failed, fresh, giveBackRow],
  );

  /* A view reached through the address, Back or Forward as well as a tap,
     leaves no sentence behind to show again when it is returned to. */
  const { clear } = rows;
  useEffect(() => {
    const timer = setTimeout(() => {
      clear();
      /* A view reached by Back or Forward keeps the rows of the one left: a pick. */
      void load(0, "pick");
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load, clear]);

  /* A save still out when the view changed calls back into the render it began in, so the read
     it asks for is taken from the newest one: the view left is never read over the one chosen. */
  const newestLoad = useRef(load);
  const newestView = useRef(view);
  useLayoutEffect(() => {
    newestLoad.current = load;
    newestView.current = view;
  }, [load, view]);
  /* Re-read from the top after a change: a resolved note leaves this list. */
  const reload = () => {
    void newestLoad.current(0, "reload");
  };

  /* The view the held rows were read for may not be the one chosen (D-301-15): they and their
     line are drawn as that view's, but out of sight and reach until the chosen view's read lands
     (#377, #380). They keep their room so the page does not jump. */
  const held = state.status === "ready" ? state.data.view : view;
  const stale = held !== view;
  const hide = stale ? "invisible" : "";
  const empty = EMPTY[held];
  const list = `follow-ups:${held}`;
  const notes = state.status === "ready" ? state.data.notes : [];
  const gone = rows.placed(
    list,
    notes.map((note) => note.id),
  );
  /* A view left draws no sentence, so nothing would end the wait its row's going starts: scroll
     anchoring would stay off in the view reached (D-377-9). */
  const leaves = (note: FollowUp, at: number) => (words: string, tone?: "info") => {
    if (newestView.current === held) rows.leave({ list, id: note.id, at }, words, tone);
  };

  return (
    <div className="space-y-4">
      {/* First, so they are in reach on arrival whatever is said below them.
          Three short labels: they wrap onto two rows at large text rather
          than cut a label (D-111-25). */}
      <div role="group" aria-label="Which follow-ups" className="flex flex-wrap gap-2">
        {VIEWS.map((option) => {
          const on = option.value === view;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                if (on) return;
                /* The address changes after the tap; an answer landing
                   between them is for the view being left. */
                generation.current += 1;
                rows.clear();
                setState({ status: "loading" });
                chooseView(viewSearch(option.value));
              }}
              className={`min-h-11 flex-[1_1_8ch] press rounded-lg border px-2 text-body font-medium ${
                on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {userId === undefined ? null : <DeclinedNotice userId={userId} />}

      {/* Each note's controls and bylines are the viewer's, so an answer that
          lands before the session names them waits: drawn as a member's, an
          admin's buttons would appear under a thumb a moment later. */}
      {state.status === "loading" || userId === undefined ? (
        <p className="text-body text-foreground-muted">Loading…</p>
      ) : state.status === "error" ? (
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
      ) : (
        <>
          <ListNote note={state.note} onRetry={() => load(0, "retry")} />
          {pickFailed(state.note) ? null : state.data.notes.length === 0 ? (
            <>
              {gone === null ? null : <LeftLine rows={rows} left={gone.left} as="div" />}
              <div
                aria-hidden={stale ? true : undefined}
                className={`rounded-xl border border-dashed border-border bg-surface-muted p-5 ${hide}`}
              >
                <p className="text-body font-medium">{empty.title}</p>
                {empty.detail === null ? null : (
                  <p className="mt-1 text-body text-foreground-muted">{empty.detail}</p>
                )}
              </div>
            </>
          ) : (
            <>
              <ul aria-hidden={stale ? true : undefined} className={`space-y-2 ${hide}`}>
                {withLeftLine(
                  state.data.notes,
                  gone,
                  (note) => note.id,
                  (note, index) => (
                    <li {...leftRowAttr(list, note.id)}>
                      <FollowUpItem
                        note={note}
                        now={now}
                        active={active}
                        showUnit
                        onChanged={reload}
                        said={rows.said(list, note.id)}
                        onDone={leaves(note, index)}
                        onPress={() => {
                          /* A Show more still out would give focus back as it lands, over the sentence. */
                          forget();
                          rows.notePress();
                          rows.clear();
                        }}
                        onPromoted={leaves(note, index)}
                        onEdit={setEditing}
                      />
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
                  className={`scroll-clear-nav text-body text-foreground-muted ${hide}`}
                >
                  All {state.data.total} are shown.
                </p>
              ) : null}
              {state.data.notes.length < state.data.total ? (
                <button
                  ref={moreButton}
                  type="button"
                  disabled={loadingMore || stale}
                  aria-hidden={stale ? true : undefined}
                  onClick={() => {
                    notePress();
                    setLoadingMore(true);
                    void load(state.data.notes.length, "more").finally(() => {
                      setLoadingMore(false);
                      giveBack(endLine, { scroll: false });
                    });
                  }}
                  className={`min-h-11 w-full btn-secondary rounded-xl text-body font-medium ${hide}`}
                >
                  <BusyLabel busy={loadingMore} label="Show more" busyLabel="Loading…" />
                </button>
              ) : null}
              <PageFailure note={state.note} control={moreButton} />
            </>
          )}
        </>
      )}

      {/* Under the list, as on the session screen: above it, with a declined
          suggestion, it pushed the tabs under the nav on a first visit. */}
      <HintCard id="follow-ups" title="What are follow-ups?">
        Admins choose which households go on the follow-up list. In a follow-up session you visit
        them and mark each one done. Think another household should be revisited? Tap Suggest a
        return visit on its page, or after you record a visit there.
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
              reload();
            }}
          />
        )}
      </SheetPresence>
    </div>
  );
}
