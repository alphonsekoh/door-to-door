"use client";

import { type RefObject, useState } from "react";
import { PromoteSheet } from "@/components/follow-ups/promote-sheet";
import { SheetPresence } from "@/components/ui/sheet";
import { WholeWords } from "@/components/ui/unit-number";
import type { FollowUp } from "@/generated/types.gen";
import { ADD_TO_LIST } from "@/lib/follow-ups/rights";
import { useOnline } from "@/lib/hooks/use-online";

/*
 * An admin listing a household a member has already suggested: the
 * suggestion goes on the list, in its author's words, rather than a second
 * note beside it that would leave the suggestion waiting and, once
 * dismissed, tell its author it was declined. It opens the sheet that shows
 * the suggestion first.
 */
export function PromoteButton({
  suggestion,
  onPromoted,
  onOpen,
  returnFocus,
  className,
}: {
  suggestion: FollowUp;
  onPromoted: (message: string) => void;
  /* As it opens, so the page can clear what it said before (D-300-6). */
  onOpen?: () => void;
  returnFocus?: RefObject<HTMLElement | null> | undefined;
  className: string;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        disabled={!online}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
        className={className}
      >
        <WholeWords text={ADD_TO_LIST} />
      </button>
      <SheetPresence>
        {open ? (
          <PromoteSheet
            suggestion={suggestion}
            returnFocus={returnFocus}
            onClose={() => {
              setOpen(false);
            }}
            onPromoted={(message) => {
              setOpen(false);
              onPromoted(message);
            }}
          />
        ) : null}
      </SheetPresence>
    </>
  );
}
