"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { HoldStill } from "@/components/ui/hold-still";
import { OUT_OF_DATE } from "@/components/ui/list-note";
import { stillAt } from "@/lib/still-at";

/*
 * What a row says when its change saved and the list's re-read then failed:
 * "<what was done> What is shown may be out of date.", just above the row's
 * controls, which stay as read. A plain line: no role, no focus, and no
 * control in it, so what lands under a thumb that tapped is never a control
 * (D-300-3). The list's own line stays the announcement (D-196-25).
 *
 * It comes into view, the line and then the controls it pushed down, only
 * while the member is still at the controls (D-315-8): a late answer must not
 * pull them back from where they have gone (D-213-3).
 */
export function SavedLine({
  words,
  controls,
  className,
}: {
  words: string | null;
  /* The row's controls, which the line sits above. */
  controls: RefObject<HTMLElement | null>;
  className?: string | undefined;
}) {
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const control = controls.current;
    if (words !== null && line.current !== null && control !== null && stillAt(control)) {
      line.current.scrollIntoView({ block: "nearest", behavior: "instant" });
      control.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [words, controls]);

  return (
    <HoldStill watch={words} still open={words !== null} className={className}>
      {words === null ? null : (
        <p ref={line} className="scroll-clear-nav notice-info">
          {words} {OUT_OF_DATE}
        </p>
      )}
    </HoldStill>
  );
}
