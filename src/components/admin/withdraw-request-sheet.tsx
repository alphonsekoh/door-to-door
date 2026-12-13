"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import { type RefObject, useId, useRef, useState } from "react";
import { Sheet, SheetActions } from "@/components/ui/sheet";
import type { ErasureRequest, ErasureWithdrawReason } from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { WITHDRAW_REASONS } from "@/lib/privacy/withdraw-reasons";

const NO_ANSWER = "Could not send that. Check your connection and try again.";

/*
 * Takes an open request back (#282). A sheet rather than a confirmation: it
 * holds a choice, the reason, with no default so a tap is never a guess, and
 * one docked button that waits on it. A failure stays here, and a conflict
 * also has the list re-read, since the request has moved on.
 */
export function WithdrawRequestSheet({
  request,
  subject,
  onClose,
  onDone,
  onConflict,
  returnFocus,
}: {
  request: ErasureRequest;
  subject: string;
  onClose: () => void;
  onDone: () => void;
  /* Told what the 409 said, for the row's place. */
  onConflict: (message: string) => void;
  /* Where Cancel goes once the request's row has left (D-300-11). */
  returnFocus?: RefObject<HTMLElement | null> | undefined;
}) {
  const [reason, setReason] = useState<ErasureWithdrawReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const sending = useRef(false);
  const { notePress, giveBack } = usePressFocus();
  const failureSaid = useFailureInView<HTMLParagraphElement>(failure);
  const noteId = useId();

  async function submit(): Promise<void> {
    if (sending.current || reason === null) return;
    notePress();
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await apiFetch(`/erasure-requests/${request.id}/withdraw`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      onDone();
    } catch (error) {
      const message = failureLine(error, NO_ANSWER);
      setFailure(message);
      giveBack();
      if (error instanceof ApiRequestError && error.status === 409) onConflict(message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet
      label={`Withdraw the request for ${subject}`}
      title="Withdraw this request?"
      returnFocus={returnFocus}
      onClose={onClose}
    >
      <p className="mt-2 text-body font-medium">{subject}</p>
      <p className="mt-2 text-body text-foreground-muted">
        Nothing is erased. The request stays on record as withdrawn, with your name, today&apos;s
        date and the reason. If they ask again, log a new request.
      </p>

      <fieldset className="mt-3">
        <legend className="mb-1 text-body font-medium">Why?</legend>
        <div className="space-y-2">
          {WITHDRAW_REASONS.map((option) => {
            const on = option.value === reason;
            return (
              <label
                key={option.value}
                className={`flex min-h-11 cursor-pointer flex-wrap gap-x-3 gap-y-1 rounded-lg border p-3 ${
                  on ? "border-primary bg-primary/10" : "border-border-strong"
                }`}
              >
                <input
                  type="radio"
                  name="withdraw-reason"
                  value={option.value}
                  checked={on}
                  onChange={() => {
                    setReason(option.value);
                  }}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-[1_1_12ch]">
                  <span className="block text-body font-semibold">{option.label}</span>
                  <span className="block text-caption text-foreground-muted">{option.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {failure === null ? null : (
        <p ref={failureSaid} role="alert" className="mt-3 notice-danger">
          {failure}
        </p>
      )}

      <SheetActions note={reason === null ? "Choose a reason to continue." : null} noteId={noteId}>
        <button
          type="button"
          disabled={busy || reason === null}
          aria-describedby={reason === null ? noteId : undefined}
          onClick={() => void submit()}
          className="min-h-14 w-full btn-primary rounded-xl text-title font-semibold"
        >
          <BusyLabel busy={busy} label="Withdraw request" busyLabel="Working…" />
        </button>
      </SheetActions>
    </Sheet>
  );
}
