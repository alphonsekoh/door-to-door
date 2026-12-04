"use client";

import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import type { HeldNote } from "@/lib/lists/held";
import { stillAt } from "@/lib/still-at";

const TRY_AGAIN = "min-h-11 text-body font-medium btn-text";

/*
 * What a list says about its last read (D-301-4), at the top of the list's
 * region. A failed pick is today's alert, in the place of the rows: they
 * answer another question. A failed reload is a line above the rows, which
 * stay. Neither takes focus or scrolls: the member is not at it.
 *
 * Try again reads again and gives focus back, to itself on a failure and to
 * "Loaded." when the line is replaced by it (D-301-5). It stays outside the
 * keyed line so it keeps focus as the line becomes a new node. With no
 * `onRetry` there is none: the control the member pressed is the retry.
 */
export function ListNote({
  note,
  onRetry,
}: {
  note: HeldNote | null;
  onRetry?: () => Promise<void>;
}) {
  const { notePress, giveBack } = usePressFocus();
  const [retrying, setRetrying] = useState(false);
  const loaded = useRef<HTMLParagraphElement>(null);

  async function retry(read: () => Promise<void>): Promise<void> {
    notePress();
    setRetrying(true);
    try {
      await read();
    } finally {
      setRetrying(false);
      giveBack(loaded);
    }
  }

  const tryAgain =
    onRetry === undefined ? null : (
      <button
        type="button"
        disabled={retrying}
        onClick={() => void retry(onRetry)}
        className={
          note?.kind === "failed" && note.read === "pick"
            ? "mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
            : TRY_AGAIN
        }
      >
        {retrying ? "Loading…" : "Try again"}
      </button>
    );

  if (note === null || (note.kind === "failed" && note.read === "more")) return null;

  if (note.kind === "loaded") {
    return (
      <p
        ref={loaded}
        tabIndex={-1}
        role="status"
        className="scroll-clear-nav text-caption text-foreground-muted"
      >
        Loaded.
      </p>
    );
  }

  if (note.read === "pick") {
    return (
      <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-body">{note.message}</p>
        {tryAgain}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <p key={note.n} role="status" className="text-caption text-foreground-muted">
        {note.message} What is shown may be out of date.
      </p>
      {tryAgain}
    </div>
  );
}

/*
 * A page that failed, under Show more, which stays as the retry (D-301-6):
 * D-160-10's line. Brought into view only while the member is still at the
 * button, as a late answer must not carry them away from where they are.
 */
export function PageFailure({
  note,
  control,
}: {
  note: HeldNote | null;
  control: RefObject<HTMLElement | null>;
}) {
  const n = note?.kind === "failed" && note.read === "more" ? note.n : null;
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const button = control.current;
    if (n !== null && button !== null && stillAt(button)) {
      line.current?.scrollIntoView({ block: "nearest" });
    }
  }, [n, control]);
  if (n === null) return null;
  return (
    <p
      key={n}
      ref={line}
      role="status"
      className="scroll-clear-nav text-caption text-foreground-muted"
    >
      Could not load more.
    </p>
  );
}
