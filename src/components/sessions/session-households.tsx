"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { HouseholdPicker } from "@/components/sessions/household-picker";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote } from "@/components/ui/list-note";
import { SavedLine } from "@/components/ui/saved-line";
import { ConfirmDialog, Sheet, SheetActions, SheetPresence } from "@/components/ui/sheet";
import { UnitNumber } from "@/components/ui/unit-number";
import type {
  OutingSession,
  SessionBlock,
  SessionHousehold,
  SessionHouseholdList,
} from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import { loadAllListedHouseholds } from "@/lib/follow-ups/listed";
import { addBlocker } from "@/lib/follow-ups/pick";
import { type PlanRow, toPlanRows } from "@/lib/follow-ups/plan";
import { groupByBlock } from "@/lib/follow-ups/revisits";
import {
  REMOVE_BLOCKED,
  householdState,
  membersSee,
  pickNote,
  removeBlocker,
  stateLabel,
} from "@/lib/follow-ups/session-households";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { answered, failed as failedRead, type Held, type Read } from "@/lib/lists/held";
import { leftRowAttr } from "@/lib/lists/left-row";
import { usePressFocus } from "@/lib/hooks/use-press-focus";

const FAILED = "Could not load this session's households.";

/*
 * What a follow-up session goes back to: the households its admin picked,
 * where each stands, and the way to add or take one out. Its blocks follow
 * these, so the detail screen re-reads them after every change. An ended
 * session's picks are its record and do not change.
 */
export function SessionHouseholds({
  session,
  blocks,
  tick,
  onChanged,
  onCounted,
}: {
  session: OutingSession;
  /* The session's blocks as the detail screen read them, with this
     session's visits in each: a block holding some keeps its last pick. */
  blocks: readonly SessionBlock[];
  /* Bumped by the detail screen's poll, so the list re-reads with it. */
  tick: number;
  /* Blocks follow households, so the screen re-reads them too. */
  onChanged: () => Promise<void>;
  /* How many are on members' list, after each read: Start waits on it. */
  onCounted: (onList: number) => void;
}) {
  const [state, setState] = useState<Held<SessionHousehold[]>>({ status: "loading" });
  const [adding, setAdding] = useState(false);
  /* With where the row was: among its block's, or among the blocks if it was
     the block's last (D-300-4). */
  const [removing, setRemoving] = useState<{
    entry: SessionHousehold;
    row: { list: string; id: string; at: number };
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  /* An interval poll waits while another read is out: it would be the
     newest, and drop that read's answer or its failure line. */
  const out = useRef(0);
  /* Synchronous, so two taps in one frame send one request (D-74-44). */
  const removingNow = useRef(false);
  /* Noted on the row's Remove, never on its confirm: a refusal ends there,
     where D-90-9 returns focus too. */
  const left = useLeftRow();
  const { notePress, giveBack } = left;
  const sessionId = session.id;
  const ended = session.status === "ended";

  const { failed, fresh } = left;
  const load = useCallback(
    async (read: Read) => {
      if (read === "poll" && out.current > 0) return;
      out.current += 1;
      const mine = ++generation.current;
      try {
        const list = await apiFetch<SessionHouseholdList>(`/sessions/${sessionId}/households`);
        if (mine !== generation.current) return;
        setState((previous) => answered(previous, list.data, read));
        onCounted(list.data.filter((entry) => entry.onList).length);
        fresh();
      } catch {
        if (mine === generation.current) {
          failed(read);
          setState((previous) => failedRead(previous, read, FAILED));
        }
      } finally {
        out.current -= 1;
      }
    },
    [sessionId, onCounted, failed, fresh],
  );

  useEffect(() => {
    /* The screen's own poll: a failure says nothing here (D-301-3). */
    const timer = setTimeout(() => void load("poll"), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load, tick]);

  async function remove(open: NonNullable<typeof removing>): Promise<void> {
    const { entry } = open;
    if (removingNow.current) return;
    removingNow.current = true;
    setBusy(true);
    setFailure(null);
    setNotice(null);
    try {
      await apiFetch(`/sessions/${sessionId}/households/${entry.household.id}`, {
        method: "DELETE",
      });
      left.leave(open.row, "Removed from this session. It is still on the follow-up list.");
    } catch (error) {
      setFailure(failureLine(error, "Could not remove that household."));
      giveBack();
    } finally {
      removingNow.current = false;
      setRemoving(null);
      setBusy(false);
    }
    await Promise.all([load("reload"), onChanged()]);
  }

  const entries = state.status === "ready" ? state.data : [];
  const seen = state.status === "ready" ? membersSee(entries, session.status) : null;
  const groups = groupByBlock(entries);
  const goneBlock = left.placed(
    "blocks",
    groups.map((group) => group.block.id),
  );

  return (
    <section aria-labelledby="session-households" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
        <h2 id="session-households" className="text-title font-semibold tabular-nums">
          Households to revisit
          {state.status === "ready" ? ` (${String(entries.length)})` : ""}
        </h2>
        {ended || state.status !== "ready" ? null : (
          <button
            type="button"
            onClick={() => {
              left.clear();
              setNotice(null);
              setFailure(null);
              setAdding(true);
            }}
            className="min-h-11 shrink-0 btn-secondary rounded-lg px-3 text-body font-medium"
          >
            Add households
          </button>
        )}
      </div>
      {ended ? (
        <p className="text-caption text-foreground-muted">
          This session has ended. These are the households it was set up to revisit, as they stand
          today.
        </p>
      ) : null}
      {seen === null ? null : <p className="text-caption text-foreground-muted">{seen}</p>}

      {state.status === "ready" ? (
        <ListNote note={state.note} onRetry={() => load("retry")} />
      ) : null}

      {notice === null ? null : (
        <p role="status" className="text-body text-foreground-muted">
          {notice}
        </p>
      )}
      {failure === null ? null : (
        <p role="alert" className="notice-danger">
          {failure}
        </p>
      )}

      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading the households…</p>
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
      ) : (
        withLeftLine(
          groups,
          goneBlock,
          (group) => group.block.id,
          (group, groupIndex) => {
            const goneEntry = left.placed(
              `block:${group.block.id}`,
              group.entries.map((entry) => entry.household.id),
            );
            return (
              <div {...leftRowAttr("blocks", group.block.id)}>
                <p className="mb-1 text-caption font-semibold whitespace-nowrap text-foreground-muted">
                  Blk {group.block.name}
                </p>
                <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                  {withLeftLine(
                    group.entries,
                    goneEntry,
                    (entry) => entry.household.id,
                    (entry, index) => (
                      <HouseholdRow
                        list={`block:${group.block.id}`}
                        entry={entry}
                        entries={entries}
                        session={session}
                        blocks={blocks}
                        said={
                          left.said(`block:${group.block.id}`, entry.household.id) ??
                          (group.entries.length === 1 ? left.said("blocks", group.block.id) : null)
                        }
                        onRemove={() => {
                          notePress();
                          left.clear();
                          setRemoving({
                            entry,
                            row:
                              group.entries.length > 1
                                ? {
                                    list: `block:${group.block.id}`,
                                    id: entry.household.id,
                                    at: index,
                                  }
                                : { list: "blocks", id: group.block.id, at: groupIndex },
                          });
                        }}
                      />
                    ),
                    (sentence) => (
                      <LeftLine rows={left} left={sentence} />
                    ),
                  )}
                </ul>
              </div>
            );
          },
          (sentence) => <LeftLine rows={left} left={sentence} as="div" />,
        )
      )}

      <SheetPresence>
        {adding ? (
          <AddHouseholdsSheet
            session={session}
            pickedIds={entries.map((entry) => entry.household.id)}
            onClose={() => {
              setAdding(false);
            }}
            onAdded={async (message) => {
              setAdding(false);
              setNotice(message);
              await Promise.all([load("reload"), onChanged()]);
            }}
          />
        ) : null}
      </SheetPresence>

      <SheetPresence>
        {removing === null ? null : (
          <ConfirmDialog
            title={`Remove ${removing.entry.household.unitNumber} from this session?`}
            detail="It stays on the follow-up list for a later session. Members will stop seeing it in this one."
            confirmLabel="Remove from session"
            cancelLabel="Keep it"
            busy={busy}
            returnFocus={left.line}
            onConfirm={() => void remove(removing)}
            onCancel={() => {
              setRemoving(null);
            }}
          />
        )}
      </SheetPresence>
    </section>
  );
}

function HouseholdRow({
  list,
  entry,
  entries,
  session,
  blocks,
  said,
  onRemove,
}: {
  list: string;
  entry: SessionHousehold;
  entries: readonly SessionHousehold[];
  session: OutingSession;
  blocks: readonly SessionBlock[];
  /* What a Remove that saved says once the re-read failed (D-315-5). */
  said: string | null;
  onRemove: () => void;
}) {
  const controls = useRef<HTMLDivElement>(null);
  const state = householdState(entry);
  const label = stateLabel(state, session.status);
  const note = pickNote(entry);
  const blocker = removeBlocker(entry, entries, session.status, blocks);
  const door = `Blk ${entry.block.name} · ${entry.household.unitNumber}`;

  return (
    <li
      {...leftRowAttr(list, entry.household.id)}
      className="border-b border-border last:border-b-0"
    >
      {/* At large text the state drops under the unit rather than squeeze it. */}
      <Link
        href={`/households/${entry.household.id}`}
        className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 press-row px-4 pt-2 pb-1"
      >
        <span className="min-w-0 flex-[1_1_12ch]">
          <span className="block text-body font-semibold tabular-nums">
            <UnitNumber value={entry.household.unitNumber} />
          </span>
          <span className="block truncate text-caption text-foreground-muted">
            {entry.household.name ?? "Name not known"}
          </span>
          {/* What the visit is for, as the picker said, and still once it
              is done; never an old note resolved before the pick. */}
          {note === null ? null : (
            <span className="line-clamp-2 block text-body break-words">{note.note}</span>
          )}
        </span>
        {label === null ? null : (
          <span className="shrink-0 rounded-md border border-border-strong px-2 py-0.5 text-caption font-medium">
            {label}
          </span>
        )}
      </Link>
      <SavedLine words={said} controls={controls} className="px-4 pt-2" />
      {/* Beside the row, never inside its link. */}
      <div
        ref={controls}
        className="flex scroll-clear-nav flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pb-2"
      >
        {state === "off_list" ? (
          <p className="text-caption text-foreground-muted">Members don&apos;t see it.</p>
        ) : null}
        {blocker === null ? (
          <button
            type="button"
            aria-label={`Remove ${door} from this session`}
            onClick={onRemove}
            className="ml-auto min-h-11 shrink-0 rounded-lg px-3 text-body font-medium text-danger"
          >
            Remove
          </button>
        ) : blocker === "ended" ? null : (
          <p className="text-caption text-foreground-muted">{REMOVE_BLOCKED[blocker]}</p>
        )}
      </div>
    </li>
  );
}

type Listed = { status: "loading" } | { status: "ready"; rows: PlanRow[] } | { status: "error" };

/*
 * Households on the follow-up list that this session has not picked, none
 * ticked: adding to a session already set up is a deliberate choice.
 */
function AddHouseholdsSheet({
  session,
  pickedIds,
  onClose,
  onAdded,
}: {
  session: OutingSession;
  pickedIds: readonly string[];
  onClose: () => void;
  onAdded: (message: string) => Promise<void>;
}) {
  const [listed, setListed] = useState<Listed>({ status: "loading" });
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  /* Synchronous, so two taps in one frame send one request (D-74-44). */
  const sending = useRef(false);
  /* Back on Add, inside the sheet, from the page it fell to. */
  const { notePress, giveBack } = usePressFocus();
  /* Counts the lists read again after a failure, as each is drawn: one that
     empties the pick puts its note in Add's bar, which grows over the kept
     failure, so it is brought into view again, as on Create draft (D-226-4). */
  const [reread, setReread] = useState(0);
  const said = useFailureInView<HTMLParagraphElement>(failure, reread);

  const load = useCallback(async ({ afterRefusal = false } = {}) => {
    const mine = ++generation.current;
    let answer: Listed;
    try {
      answer = { status: "ready", rows: toPlanRows(await loadAllListedHouseholds(), new Date()) };
    } catch {
      answer = { status: "error" };
    }
    if (mine !== generation.current) return;
    setListed(answer);
    if (afterRefusal) setReread((count) => count + 1);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load]);

  const rows =
    listed.status === "ready"
      ? listed.rows.filter((row) => !pickedIds.includes(row.householdId))
      : [];
  const chosen = rows.map((row) => row.householdId).filter((id) => ticked.has(id));
  const blocker = addBlocker(chosen.length);

  async function add(): Promise<void> {
    if (sending.current) return;
    notePress();
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch(`/sessions/${session.id}/households`, {
        method: "POST",
        body: JSON.stringify({ householdIds: chosen }),
      });
      await onAdded(
        session.status === "active"
          ? "Added. Members will see them the next time they refresh."
          : "Added.",
      );
    } catch (error) {
      setFailure(failureLine(error, "Could not add those households."));
      giveBack();
      // One may have left the list since it was read.
      void load({ afterRefusal: true });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const title = "Add households";

  return (
    <Sheet label={title} title={title} onClose={onClose}>
      <p className="mt-1 text-body text-foreground-muted">
        On the follow-up list, not in this session yet.
      </p>

      <div className="mt-3">
        {listed.status === "loading" ? (
          <p className="text-body text-foreground-muted">Loading the follow-up list…</p>
        ) : listed.status === "error" ? (
          <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
            <p className="text-body">Could not load the follow-up list.</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
            >
              Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
            <p className="text-body">
              Every household on the follow-up list is already in this session.
            </p>
            <Link
              href="/admin/follow-ups?tab=list"
              className="mt-1 inline-flex min-h-11 items-center text-body font-medium btn-text"
            >
              Open the follow-up list
            </Link>
          </div>
        ) : (
          <HouseholdPicker rows={rows} ticked={ticked} onChange={setTicked} />
        )}
      </div>

      {/* Beside Add, out of its bar (D-225-1): said atop the list, it was
          scrolled away from where Add is pressed (#232). */}
      {failure === null ? null : (
        <p ref={said} role="alert" className="mt-3 notice-danger">
          {failure}
        </p>
      )}

      <SheetActions note={blocker} noteId="add-households-note">
        <button
          type="button"
          disabled={busy || blocker !== null}
          aria-describedby={blocker === null ? undefined : "add-households-note"}
          onClick={() => void add()}
          className="min-h-14 w-full btn-primary rounded-xl text-title font-semibold"
        >
          <BusyLabel
            busy={busy}
            label={`Add ${String(chosen.length)} ${chosen.length === 1 ? "household" : "households"}`}
            busyLabel="Adding…"
          />
        </button>
      </SheetActions>
    </Sheet>
  );
}
