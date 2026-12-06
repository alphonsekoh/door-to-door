"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePressFocus, watchScrolling } from "@/lib/hooks/use-press-focus";
import type { HeldNote } from "@/lib/lists/held";
import { stillAt } from "@/lib/still-at";

const TRY_AGAIN = "min-h-11 text-body font-medium btn-text";

/*
 * What a list says about its last read (D-301-4), at the top of the list's
 * region. A failed pick is today's alert, in the place of the rows: they
 * answer another question. A failed reload is a line above the rows, which
 * stay. Neither takes focus or scrolls: the member is not at it. The one
 * exception is a pick an amendment sent again, whose alert took the list the
 * focused Amend was in: the screen names the message as `alertRef` and gives
 * it focus (D-317-8).
 *
 * A failed pick is brought into view, the whole alert at the nearest edge: the
 * member changed a control that may sit mid-screen, so the alert can fall under
 * the nav or a banner, and a message that wraps at large text must not be cut
 * off at the top. Not if they have scrolled since they last pressed
 * anything, as a late answer must not pull them back.
 *
 * Try again reads again and gives focus back, to itself on a failure and to
 * "Loaded." when the line is replaced by it (D-301-5). It stays outside the
 * keyed line so it keeps focus as the line becomes a new node. With no
 * `onRetry` there is none: the control the member pressed is the retry.
 */
export function ListNote({
  note,
  onRetry,
  words,
  alertRef,
}: {
  note: HeldNote | null;
  onRetry?: () => Promise<void>;
  /* The failed pick's message, for a screen that gives it focus. */
  alertRef?: RefObject<HTMLParagraphElement | null>;
  /* Said in place of a failed reload's own message and its "may be out of
     date": for a panel, whose own content is not what failed. */
  words?: string;
}) {
  const { notePress, giveBack } = usePressFocus();
  const [retrying, setRetrying] = useState(false);
  const loaded = useRef<HTMLParagraphElement>(null);
  const tryAgainButton = useRef<HTMLButtonElement>(null);
  const alertBox = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    const unwatch = watchScrolling(() => {
      scrolled.current = true;
    });
    const pressed = () => {
      scrolled.current = false;
    };
    document.addEventListener("click", pressed, true);
    document.addEventListener("change", pressed, true);
    return () => {
      unwatch();
      document.removeEventListener("click", pressed, true);
      document.removeEventListener("change", pressed, true);
    };
  }, []);
  const pickFailure = note?.kind === "failed" && note.read === "pick" ? note.n : null;
  useLayoutEffect(() => {
    if (pickFailure !== null && !scrolled.current) {
      alertBox.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [pickFailure]);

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
        ref={tryAgainButton}
        disabled={retrying}
        onClick={() => void retry(onRetry)}
        className={
          note?.kind === "failed" && note.read === "pick"
            ? "mt-3 min-h-11 btn-primary scroll-clear-nav rounded-lg px-4 text-body font-medium"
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
        className="scroll-clear-nav px-3 py-2 text-caption text-foreground-muted"
      >
        Loaded.
      </p>
    );
  }

  if (note.read === "pick") {
    return (
      <div
        ref={alertBox}
        role="alert"
        className="scroll-clear-nav rounded-xl border border-border bg-surface-muted p-2"
      >
        <p
          key={note.n}
          ref={alertRef}
          tabIndex={alertRef ? -1 : undefined}
          className="px-3 py-2 text-body"
        >
          {note.message}
        </p>
        {tryAgain}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <p key={note.n} role="status" className="text-caption text-foreground-muted">
        {words ?? `${note.message} What is shown may be out of date.`}
      </p>
      {tryAgain}
    </div>
  );
}

/*
 * The same line at the top of an open panel's body (D-301-4): the panel covers
 * the list's own, or the page is locked with it out of reach. Only what a
 * change made there can bring: a failed reload and its Loaded. A pick or a
 * page is the list's.
 */
export function PanelNote({
  note,
  onRetry,
}: {
  note: HeldNote | null;
  onRetry: () => Promise<void>;
}) {
  const here = note?.kind === "loaded" || (note?.kind === "failed" && note.read === "reload");
  return here ? (
    <div className="mb-3">
      <ListNote
        note={note}
        onRetry={onRetry}
        words="The list behind this panel could not be read again."
      />
    </div>
  ) : null;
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
      className="scroll-clear-nav px-3 py-2 text-caption text-foreground-muted"
    >
      Could not load more.
    </p>
  );
}
