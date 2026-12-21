"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { useRef, useState } from "react";
import { PromoteSheet } from "@/components/follow-ups/promote-sheet";
import { RemoveFollowUpSheet } from "@/components/follow-ups/remove-follow-up-sheet";
import type { ActiveSession, FollowUp } from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { MARKED_DONE, REOPENED, removedWords } from "@/lib/follow-ups/left-words";
import { followUpRights, marksDoneOnSave, waitingCaption } from "@/lib/follow-ups/rights";
import {
  FOLLOW_UP_OFFLINE_NOTE,
  addedByline,
  describeFollowUpFailure,
  doneByline,
  isOverdue,
  listedByline,
} from "@/lib/history/follow-ups";
import { useOnline } from "@/lib/hooks/use-online";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useRole } from "@/lib/hooks/use-role";
import { formatDay } from "@/lib/history/dates";
import { SavedLine } from "@/components/ui/saved-line";
import { SheetPresence } from "@/components/ui/sheet";
import { FollowUpDoor } from "@/components/ui/unit-number";

/* Words as well as colour: colour alone is lost in sunlight and to some eyes. */
export function OverdueBadge() {
  return (
    <span className="shrink-0 rounded-full border border-danger bg-danger/15 px-2 py-0.5 text-caption font-semibold">
      Overdue
    </span>
  );
}

export function followUpTone(note: FollowUp, now: Date): string {
  if (note.status === "suggested") return "border-dashed border-border-strong bg-surface";
  return isOverdue(note, now) ? "border-danger/60 bg-danger/10" : "border-border bg-surface";
}

/*
 * One note: the door (when the list spans doors), the words, when it is due,
 * who wrote, listed and closed it, and the controls the viewer has. A
 * suggestion is drawn with a dashed edge: it is a request, not yet owed.
 */
export function FollowUpItem({
  note,
  now,
  active,
  atDoor = false,
  onSessionList = false,
  showUnit = false,
  onChanged,
  onDone,
  onPress,
  onCancel,
  onEdit,
  onPromoted,
  said = null,
}: {
  note: FollowUp;
  now: Date;
  /* The running session, which decides what a member may change. */
  active: ActiveSession | null;
  /* On the recording form, where saving the visit may mark it done. */
  atDoor?: boolean;
  /* The running follow-up session's list holds this household, though
     `active` is not known (the offline shell's thread). */
  onSessionList?: boolean;
  showUnit?: boolean;
  onChanged?: () => void;
  /* Beside `onChanged`, once a change succeeded: what takes this note's
     place if the list drops it (D-300-2). */
  onDone?: (words: string, tone?: "info") => void;
  /* As a change starts or its sheet opens, before anything is disabled: the
     list notes the button that has focus (D-300-5). */
  onPress?: () => void;
  /* A sheet its press opened was cancelled: the press has nothing to answer (#355). */
  onCancel?: () => void;
  onEdit?: (note: FollowUp) => void;
  /* What to say once a suggestion is on the list, and maybe in a session. */
  onPromoted?: (message: string) => void;
  /* What this note's saved change says once the list's re-read failed (D-315-5). */
  said?: string | null;
}) {
  const { userId } = useRole();
  const overdue = isOverdue(note, now);
  const resolved = doneByline(note, userId);
  const listed = listedByline(note, userId);

  return (
    <div className={`rounded-lg border p-3 ${followUpTone(note, now)}`}>
      {showUnit || overdue ? (
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          {showUnit ? (
            <Link
              href={`/households/${note.householdId}`}
              className="inline-flex min-h-11 items-center text-body font-semibold btn-text tabular-nums"
            >
              <FollowUpDoor note={note} />
            </Link>
          ) : (
            <span />
          )}
          {overdue ? <OverdueBadge /> : null}
        </div>
      ) : null}

      <p className="text-body break-words whitespace-pre-wrap">{note.note}</p>
      {note.dueDate === null ? null : (
        <p className="text-caption text-foreground-muted">
          {note.status === "suggested" ? "Go back by" : "Due"} {formatDay(note.dueDate)}
        </p>
      )}
      <p className="mt-1 text-caption break-words text-foreground-muted">
        {addedByline(note, userId)}
      </p>
      {listed === null ? null : (
        <p className="text-caption break-words text-foreground-muted">{listed}</p>
      )}
      {resolved === null ? null : (
        <p className="text-caption break-words text-foreground-muted">{resolved}</p>
      )}

      <FollowUpControls
        note={note}
        active={active}
        atDoor={atDoor}
        onSessionList={onSessionList}
        onChanged={onChanged}
        onDone={onDone}
        onPress={onPress}
        onCancel={onCancel}
        onEdit={onEdit}
        onPromoted={onPromoted}
        said={said}
      />
    </div>
  );
}

function FollowUpControls({
  note,
  active,
  atDoor,
  onSessionList,
  onChanged,
  onDone,
  onPress,
  onCancel,
  onEdit,
  onPromoted,
  said,
}: {
  note: FollowUp;
  active: ActiveSession | null;
  atDoor: boolean;
  onSessionList: boolean;
  onChanged: (() => void) | undefined;
  onDone: ((words: string, tone?: "info") => void) | undefined;
  onPress: (() => void) | undefined;
  onCancel: (() => void) | undefined;
  onEdit: ((note: FollowUp) => void) | undefined;
  onPromoted: ((message: string) => void) | undefined;
  said: string | null;
}) {
  const online = useOnline();
  const { userId, isAdmin } = useRole();
  const rights = followUpRights(note, { userId, isAdmin }, active);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [promoting, setPromoting] = useState(false);
  /* Synchronous, so two taps in one frame send one request (D-74-44). */
  const sending = useRef(false);
  const { notePress, giveBack } = usePressFocus();
  const controls = useRef<HTMLDivElement>(null);
  const done = note.doneAt !== null;

  async function change(body: { done: boolean }): Promise<void> {
    if (sending.current) return;
    notePress();
    onPress?.();
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch(`/follow-ups/${note.id}`, { method: "PATCH", body: JSON.stringify(body) });
      onDone?.(body.done ? MARKED_DONE : REOPENED);
      onChanged?.();
    } catch (error) {
      const message = describeFollowUpFailure(error, body.done ? "save" : "reopen");
      setFailure(message);
      giveBack();
      /* A 409 means the note's door changed under this screen: read it again,
         so what is offered matches what the server would now allow. If that
         drops the note, its words are said in its place. */
      if (error instanceof ApiRequestError && error.status === 409) {
        onDone?.(message, "info");
        onChanged?.();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  /* At the door, saving the visit marks it done: the owner's one way, so
     a second button there would only ask the member to choose. */
  const savesIt =
    atDoor &&
    (marksDoneOnSave(note, active) ||
      (onSessionList && note.status === "listed" && note.doneAt === null));
  const resolvable = rights.canResolve && !savesIt;
  const editable = onEdit !== undefined && rights.canEditText;
  const offers = resolvable || rights.canPromote || editable || rights.canRemove;
  const removeLabel = !isAdmin
    ? "Withdraw"
    : note.status === "suggested"
      ? "Dismiss"
      : "Remove from list";

  return (
    <>
      <SavedLine words={said} controls={controls} className="mt-2" />
      {failure === null ? null : (
        <p role="alert" className="mt-2 notice-danger">
          {failure}
        </p>
      )}
      {offers ? (
        <div ref={controls} className="mt-2 flex scroll-clear-nav flex-wrap gap-2">
          {rights.canPromote ? (
            <button
              type="button"
              disabled={busy || !online}
              onClick={() => {
                onPress?.();
                setPromoting(true);
              }}
              className="min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
            >
              Add to list
            </button>
          ) : null}
          {resolvable ? (
            /* `done` alone, so it counts as a resolution any member may make. */
            <button
              type="button"
              disabled={busy || !online}
              onClick={() => void change({ done: !done })}
              className="min-h-11 btn-secondary rounded-lg bg-background px-4 text-body font-medium"
            >
              <BusyLabel busy={busy} label={done ? "Reopen" : "Mark done"} busyLabel="Saving…" />
            </button>
          ) : null}
          {editable ? (
            <button
              type="button"
              disabled={!online}
              onClick={() => {
                onEdit(note);
              }}
              className="min-h-11 rounded-lg px-4 text-body font-medium btn-text"
            >
              Edit
            </button>
          ) : null}
          {rights.canRemove ? (
            <button
              type="button"
              disabled={busy || !online}
              onClick={() => {
                onPress?.();
                setRemoving(true);
              }}
              className="min-h-11 rounded-lg px-4 text-body font-medium text-danger disabled:opacity-60"
            >
              {removeLabel}
            </button>
          ) : null}
        </div>
      ) : null}
      {/* A note resolved before a session starts is never on its list, so
          no session will let a member reopen it. */}
      {rights.locked && !savesIt ? (
        <p className="mt-1 text-caption text-foreground-muted">
          {done
            ? "Ask an admin if it needs reopening."
            : "You can mark this done during a follow-up session that includes this household."}
        </p>
      ) : null}
      {/* Said where Reopen would meet a suggestion waiting at the door. */}
      {rights.waitingSuggestion === null ? null : (
        <p className="mt-1 text-caption break-words text-foreground-muted">
          {waitingCaption(rights.waitingSuggestion, isAdmin)}
        </p>
      )}
      {offers && !online ? (
        <p className="mt-1 text-caption text-foreground-muted">{FOLLOW_UP_OFFLINE_NOTE}</p>
      ) : null}

      <SheetPresence>
        {promoting ? (
          <PromoteSheet
            suggestion={note}
            onClose={() => {
              setPromoting(false);
              onCancel?.();
            }}
            onPromoted={(message) => {
              setPromoting(false);
              onChanged?.();
              onPromoted?.(message);
            }}
          />
        ) : null}
      </SheetPresence>
      <SheetPresence>
        {removing ? (
          <RemoveFollowUpSheet
            note={note}
            isAdmin={isAdmin}
            viewerId={userId}
            onClose={() => {
              setRemoving(false);
              onCancel?.();
            }}
            onRemoved={() => {
              setRemoving(false);
              onDone?.(removedWords(removeLabel));
              onChanged?.();
            }}
          />
        ) : null}
      </SheetPresence>
    </>
  );
}
