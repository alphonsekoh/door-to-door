"use client";

import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  type HistoryPanelHandle,
  HouseholdHistoryPanel,
} from "@/components/households/household-history";
import { ListNote } from "@/components/ui/list-note";
import { Sheet } from "@/components/ui/sheet";
import type { HouseholdHistory } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { historyPath } from "@/lib/households/history-pages";
import { answered, failed, type Held, type Read } from "@/lib/lists/held";
import { useActiveSession } from "@/lib/hooks/use-active-session";

/*
 * A household's history beside the screen it was opened from: a right-hand
 * panel from lg, a sheet below it (D-283-18). It is read here, so the screen
 * under it keeps its place; what is changed in it is read again here, and the
 * screen under it is told, to read its own list again.
 */
export function HouseholdHistorySheet({
  householdId,
  door,
  onClose,
  onChanged,
  returnFocus,
  above,
}: {
  householdId: string;
  /* "Blk 123 · #05-12", what the panel is named for. */
  door: string;
  onClose: () => void;
  onChanged: () => void;
  /* Where focus goes on close, if that is still on the page. */
  returnFocus?: RefObject<HTMLElement | null> | undefined;
  /* The screen's own note about its list, which the panel covers or locks out of reach. */
  above?: ReactNode;
}) {
  const [state, setState] = useState<Held<HouseholdHistory>>({ status: "loading" });
  const active = useActiveSession();
  /* Two quick changes read twice; only the newest answer may land. */
  const generation = useRef(0);

  const panel = useRef<HistoryPanelHandle>(null);

  const load = useCallback(
    async (read: Read) => {
      const mine = ++generation.current;
      try {
        const history = await apiFetch<HouseholdHistory>(historyPath(householdId));
        if (mine !== generation.current) return;
        panel.current?.fresh();
        setState((current) => answered(current, history, read));
      } catch (error) {
        /* A late failure must not say a fresher answer is out of date. */
        if (mine !== generation.current) return;
        panel.current?.failed(read);
        setState((current) =>
          failed(current, read, failureLine(error, "Could not load this unit.")),
        );
      }
    },
    [householdId],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load("first"), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load]);

  return (
    <Sheet
      label={`History of ${door}`}
      title={door}
      closeLabel="Close"
      presentation="panel"
      returnFocus={returnFocus}
      onClose={onClose}
    >
      <div className="mt-3">
        {above}
        {state.status === "loading" ? (
          <p className="text-body text-foreground-muted">Loading…</p>
        ) : state.status === "error" ? (
          <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
            <p className="text-body">{state.message}</p>
            <button
              type="button"
              onClick={() => {
                setState({ status: "loading" });
                void load("first");
              }}
              className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <ListNote
              note={state.note}
              onRetry={() => load("retry")}
              className={state.note === null ? undefined : "mb-3"}
            />
            <HouseholdHistoryPanel
              ref={panel}
              key={state.data.household.id}
              history={state.data}
              active={active}
              onChanged={() => {
                void load("reload");
                onChanged();
              }}
              anchorVisits
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
