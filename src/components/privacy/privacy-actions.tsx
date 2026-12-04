"use client";

import { useRef, useState } from "react";
import { EraseSheet, type EraseMode } from "@/components/privacy/erase-sheet";
import { SheetPresence } from "@/components/ui/sheet";
import type { Household } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { useRole } from "@/lib/hooks/use-role";

const NO_ANSWER = "Could not save that. Check your connection and try again.";

/*
 * What to do when a household says "delete what you have on us" or "don't call
 * me" (#279), on the unit's panel, at the door and on its page.
 *
 * A member passes a request on; an admin erases (on the unit's page, where
 * the whole unit is in front of them) or, at the door, passes it on like a
 * member. Either may mark a withdrawn agreement, since it only ever stops the
 * team using the contact; only an admin allows it again. Hidden when the unit
 * holds nothing. Which buttons show is affordance: each call is checked by
 * the server for the caller's role.
 */
export function PrivacyActions({
  household,
  holdsData,
  atDoor,
  onChanged,
}: {
  household: Household;
  holdsData: boolean;
  atDoor: boolean;
  onChanged: () => void;
}) {
  const { isAdmin } = useRole();
  const [sheet, setSheet] = useState<EraseMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* A member's mark has no successor: the button goes as the notice comes
     (an admin's turns into Allow, which waits for the re-read), so the
     notice, which takes focus, is not behind a re-read (D-233-6, D-233-9). */
  const [marked, setMarked] = useState(false);
  /* Both buttons are one slot. Either outcome gives focus back to it, or to
     the notice where it has gone. */
  const { notePress, giveBack } = usePressFocus();
  const noticeLine = useRef<HTMLParagraphElement>(null);

  /* The notice outlives the data it reports erased. */
  if (!holdsData && notice === null) return null;

  const eraseHere = isAdmin && !atDoor;
  const withdrawn = household.contactWithdrawnAt != null;

  async function withdrawal(method: "POST" | "DELETE", done: string): Promise<void> {
    notePress();
    setBusy(true);
    setFailure(null);
    setNotice(null);
    try {
      await apiFetch(`/households/${household.id}/contact-withdrawal`, { method });
      setNotice(done);
      if (method === "POST" && !isAdmin) setMarked(true);
      onChanged();
    } catch (error) {
      setFailure(failureLine(error, NO_ANSWER));
    } finally {
      setBusy(false);
      giveBack(noticeLine);
    }
  }

  const button = "min-h-11 w-full btn-secondary rounded-lg px-3 text-body font-medium";

  return (
    <div className="mt-4 space-y-2">
      {notice === null ? null : (
        <p ref={noticeLine} tabIndex={-1} role="status" className="scroll-clear-nav notice-success">
          {notice}
        </p>
      )}
      {failure === null ? null : (
        <p role="alert" className="notice-danger">
          {failure}
        </p>
      )}
      {holdsData && (withdrawn ? isAdmin : household.contact !== null && !marked) ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void (withdrawn
              ? withdrawal("DELETE", "They can be called or messaged again.")
              : withdrawal("POST", "Marked. The team will not call or message them."))
          }
          className={button}
        >
          {withdrawn ? "Allow calls or messages again" : "Withdrew agreement to calls or messages"}
        </button>
      ) : null}
      {!holdsData ? null : eraseHere ? (
        <button
          type="button"
          onClick={() => {
            /* Its notice is what takes focus when the button goes (D-300-6);
               one from before must not be named for a Cancel. */
            setNotice(null);
            setSheet("erase");
          }}
          className="min-h-11 w-full btn-danger-outline rounded-lg px-3 text-body font-medium"
        >
          Erase this unit&apos;s data…
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setSheet("pass_on");
          }}
          className={button}
        >
          They asked us to delete their data
        </button>
      )}

      <SheetPresence>
        {sheet === null ? null : (
          <EraseSheet
            subject={{
              kind: "household",
              id: household.id,
              label: household.name ?? household.unitNumber,
            }}
            mode={sheet}
            returnFocus={sheet === "erase" ? noticeLine : undefined}
            onClose={() => {
              setSheet(null);
            }}
            onDone={(message) => {
              setSheet(null);
              setNotice(message);
              onChanged();
            }}
          />
        )}
      </SheetPresence>
    </div>
  );
}
