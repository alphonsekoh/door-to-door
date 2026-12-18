"use client";

import { useRef, useState } from "react";
import { BusyLabel } from "@/components/ui/busy-label";
import { ConfirmDialog, SheetPresence } from "@/components/ui/sheet";
import type { SessionListEntry } from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import type { LeftRows } from "@/lib/hooks/use-left-row";
import {
  DELETE_FAILED,
  DRAFT_ALREADY_GONE,
  DRAFT_DELETED,
  deletable,
  deleteDraftConfirm,
} from "@/lib/session/sessions";

/*
 * Delete a draft, after asking (D-382-9). Mounted in every row and keyed by
 * nothing that changes with the status, so a refusal's line outlives the
 * re-read that turns the row's action into End or Reopen (as D-226-2).
 *
 * Success and a 404 (deleted elsewhere) end with the row's sentence in its
 * place (D-382-10, D-382-11). A 409 says the server's sentence where the
 * button was, and focus goes to it as the dialog closes (D-382-12). Any other
 * failure, offline included, is said under the button and nothing is queued
 * (D-382-13).
 */
export function DeleteDraftButton({
  session,
  read,
  at,
  left,
  onDeleted,
  onStale,
}: {
  session: Pick<SessionListEntry, "id" | "title" | "kind" | "status">;
  /* Bumped by the list each time it draws a read. */
  read: number;
  /* The row's index among the list's rows. */
  at: number;
  left: LeftRows;
  onDeleted: () => void;
  onStale: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /* A 409's sentence, with the reads drawn since: it stays through the next
     one, which shows the state it names, and goes at the one after. */
  const [refused, setRefused] = useState<{ message: string; reads: number } | null>(null);
  const refusedAt = useRef<HTMLParagraphElement>(null);
  const said = useFailureInView<HTMLParagraphElement>(failure);
  /* Synchronous: state is not updated between two taps in one frame (D-74-44). */
  const inFlight = useRef(false);
  const pressedAt = useRef(at);

  /* What was said for a draft does not outlive its becoming another status,
     and a refusal counts the reads drawn since it (D-226-9). */
  const [seen, setSeen] = useState({ status: session.status, read });
  if (seen.status !== session.status || seen.read !== read) {
    setSeen({ status: session.status, read });
    if (seen.status !== session.status) setFailure(null);
    if (seen.read !== read && refused !== null)
      setRefused({ ...refused, reads: refused.reads + 1 });
  }

  const refusal = refused !== null && refused.reads < 2 ? refused.message : null;

  async function run(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const row = { list: "sessions", id: session.id, at: pressedAt.current };
    try {
      await apiFetch(`/sessions/${session.id}`, { method: "DELETE" });
      left.leave(row, DRAFT_DELETED);
      setConfirming(false);
      onDeleted();
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        left.leave(row, DRAFT_ALREADY_GONE, "info");
        setConfirming(false);
        onDeleted();
      } else if (error instanceof ApiRequestError && error.status === 409) {
        setRefused({ message: error.message, reads: 0 });
        setConfirming(false);
        onStale();
      } else {
        setFailure(failureLine(error, DELETE_FAILED));
        setConfirming(false);
        left.giveBack();
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const words = deleteDraftConfirm(session);
  return (
    <>
      {deletable(session.status) && refusal === null ? (
        <button
          type="button"
          aria-label={`Delete draft ${session.title}`}
          onClick={() => {
            left.notePress();
            left.clear();
            pressedAt.current = at;
            setFailure(null);
            setConfirming(true);
          }}
          className="min-h-11 btn-danger-outline scroll-clear-nav rounded-lg px-3 text-body font-medium"
        >
          <BusyLabel busy={busy && !confirming} label="Delete draft" busyLabel="Working…" />
        </button>
      ) : null}
      {refusal === null ? null : (
        <p ref={refusedAt} role="alert" tabIndex={-1} className="scroll-clear-nav notice-danger">
          {refusal}
        </p>
      )}
      {failure === null ? null : (
        <p ref={said} role="alert" className="scroll-clear-nav notice-danger">
          {failure}
        </p>
      )}

      <SheetPresence>
        {confirming ? (
          <ConfirmDialog
            title={words.title}
            detail={words.detail}
            confirmLabel="Delete draft"
            cancelLabel="Keep it"
            busy={busy}
            returnFocus={refusedAt}
            onConfirm={() => void run()}
            onCancel={() => {
              setConfirming(false);
            }}
          />
        ) : null}
      </SheetPresence>
    </>
  );
}
