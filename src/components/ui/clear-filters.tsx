"use client";

import { useRef, useState } from "react";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { type Cleared, clearedNow } from "@/lib/lists/cleared-line";

/*
 * A button that hides itself when pressed must hand focus to the words that
 * replace it, or it falls to the page (D-233-6, D-365-1). The words keep the
 * button's footprint, so the press moves nothing (D-365-5).
 *
 * `view` leaves the sort out: its control sits below this slot, and removing
 * the words at a sort press would move the table under it (#342).
 */
export function ClearFilters({
  filtered,
  view,
  onClear,
  className = "",
}: {
  /* A filter is set: the button shows (D-246-6). */
  filtered: boolean;
  /* The filters, term, toggle and tab shown. */
  view: string;
  /* Clears, and makes `filtered` false in the same commit: a clear a render later erases the words and drops focus to the page. */
  onClear: () => void;
  /* The slot's layout, shared by the button and the words. */
  className?: string;
}) {
  const [cleared, setCleared] = useState<Cleared>(null);
  const next = clearedNow(cleared, filtered, view);
  if (next !== cleared) setCleared(next);
  const { notePress, giveBack } = usePressFocus();
  const words = useRef<HTMLSpanElement>(null);

  if (filtered) {
    return (
      <button
        type="button"
        onClick={() => {
          notePress();
          onClear();
          setCleared({ view: null });
          giveBack(words);
        }}
        className={`min-h-11 text-body font-medium btn-text ${className}`}
      >
        <span className="hold-text" data-hold="Filters cleared.">
          <span>Clear filters</span>
        </span>
      </button>
    );
  }
  if (next === null) return null;
  return (
    <p
      className={`flex min-h-11 items-center text-body font-medium text-foreground-muted ${className}`}
    >
      <span
        ref={words}
        tabIndex={-1}
        data-hold="Clear filters"
        className="hold-text scroll-clear-nav"
      >
        <span>Filters cleared.</span>
      </span>
    </p>
  );
}
