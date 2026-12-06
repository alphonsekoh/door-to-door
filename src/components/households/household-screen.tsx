"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FollowUpSheet } from "@/components/follow-ups/follow-up-sheet";
import { PromoteButton } from "@/components/follow-ups/promote-button";
import { BackLink } from "@/components/ui/back-link";
import {
  type HistoryPanelHandle,
  HouseholdHistoryPanel,
} from "@/components/households/household-history";
import { ListNote } from "@/components/ui/list-note";
import { VisitByline } from "@/components/visits/visit-byline";
import type { HouseholdHistory } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import {
  ADD_TO_LIST,
  ON_THE_LIST,
  SUGGEST,
  householdAction,
  waitingLabel,
} from "@/lib/follow-ups/rights";
import { historyPath } from "@/lib/households/history-pages";
import { answered, failed, type Held, type Read } from "@/lib/lists/held";
import { useActiveSession } from "@/lib/hooks/use-active-session";
import { useRole } from "@/lib/hooks/use-role";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber, WholeWords } from "@/components/ui/unit-number";

/*
 * A unit's timeline, reached from a history record or a follow-up note: the
 * newest page of visits, and older ones a tap away in the panel (#160).
 *
 * Deliberately not scoped to the caller: the whole point of the household/visit
 * split is that you arrive knowing what everyone before you learned. A member's
 * own history is what is private; a door's history is shared.
 */
export function HouseholdScreen({ householdId }: { householdId: string }) {
  const [state, setState] = useState<Held<HouseholdHistory>>({ status: "loading" });
  const [adding, setAdding] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const sentLine = useRef<HTMLParagraphElement>(null);
  const { userId, isAdmin } = useRole();
  const active = useActiveSession();
  /* Two quick changes re-read twice; only the newest answer may land. */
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

  const reload = () => {
    void load("reload");
  };

  /* Reached from history, follow-ups and the admin lists alike, so back goes
     the way the member came, in every state: a failed load is no trap. */
  const back = <BackLink href="/follow-ups" label="Back" retrace />;

  if (state.status === "loading") {
    return (
      <>
        {back}
        <p className="text-body text-foreground-muted">Loading…</p>
      </>
    );
  }

  if (state.status === "error") {
    return (
      <>
        {back}
        <p
          role="alert"
          className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-body"
        >
          {state.message}
        </p>
      </>
    );
  }

  const history = state.data;
  const { household, block, visits, followUps } = history;
  /* Newest first, so the first is the latest knock. */
  const latest = visits[0];
  const action = householdAction(followUps, { userId, isAdmin });

  return (
    <div className="space-y-4">
      <div>
        {back}
        {/* At large text the action drops under the unit rather than push
            past the edge, and the unit number never breaks at its hyphen. */}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <h1 className="text-heading font-semibold tabular-nums">
            <UnitNumber value={household.unitNumber} />
          </h1>
          {action.kind === "add_to_list" || action.kind === "suggest" ? (
            <button
              type="button"
              onClick={() => {
                setSent(null);
                setAdding(true);
              }}
              className="min-h-11 btn-secondary rounded-lg px-3 text-body font-medium text-primary"
            >
              <WholeWords text={action.kind === "add_to_list" ? ADD_TO_LIST : SUGGEST} />
            </button>
          ) : action.kind === "promote" ? (
            /* The same as Add to list on the suggestion below: one door, one
               note on the list, and its author is not told it was declined. */
            <PromoteButton
              suggestion={action.suggestion}
              onOpen={() => {
                setSent(null);
              }}
              returnFocus={sentLine}
              onPromoted={(message) => {
                setSent(message);
                reload();
              }}
              className="min-h-11 btn-secondary rounded-lg px-3 text-body font-medium text-primary"
            />
          ) : (
            /* Said instead of offered: the server would refuse a second one. */
            <p className="inline-flex min-h-11 items-center rounded-lg bg-primary/10 px-3 text-caption font-medium">
              {/* One element, so the flex row keeps the spaces between the
                  words; a member's name breaks as typed. */}
              {action.kind === "listed" ? (
                <span>
                  <WholeWords text={ON_THE_LIST} />
                </span>
              ) : (
                waitingLabel(action.by)
              )}
            </p>
          )}
        </div>
        <p className="text-body text-foreground-muted">
          Blk {block.name}, {block.street}
        </p>
        {latest === undefined ? null : (
          <div className="mt-1">
            <VisitByline visit={latest} prefix="Last visit by " />
          </div>
        )}
      </div>

      {sent === null ? null : (
        <p ref={sentLine} tabIndex={-1} role="status" className="scroll-clear-nav notice-success">
          {sent}
        </p>
      )}

      <ListNote note={state.note} onRetry={() => load("retry")} />

      <HouseholdHistoryPanel
        ref={panel}
        key={household.id}
        history={history}
        active={active}
        onChanged={reload}
        anchorVisits
      />

      <SheetPresence>
        {adding ? (
          <FollowUpSheet
            mode={{
              kind: "create",
              householdId: household.id,
              visitId: null,
              unitNumber: household.unitNumber,
            }}
            returnFocus={sentLine}
            onClose={() => {
              setAdding(false);
            }}
            onSaved={(message) => {
              setAdding(false);
              setSent(message);
              reload();
            }}
          />
        ) : null}
      </SheetPresence>
    </div>
  );
}
