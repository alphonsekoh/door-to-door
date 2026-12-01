"use client";

import { useState } from "react";
import { type FollowUpRule, RecordVisitForm } from "@/components/visits/record-visit-form";
import { useSyncQueue } from "@/components/sync/sync-provider";
import { UnitList } from "@/components/ui/unit-list";
import type { ActiveSession, HouseholdHistory, HouseholdSummary } from "@/generated/types.gen";
import type { LocalThread } from "@/lib/offline/local-copy";
import type { OutingAnswer } from "@/lib/sync/outing";
import type { UnitRow } from "@/lib/sync/unit-overlay";

type Tab = "record" | "units";

type Props = {
  blockId: string;
  known: HouseholdSummary[];
  rows: UnitRow[];
  sessionId: string | null;
  loadSession: () => Promise<OutingAnswer>;
  /* After a save straight to the server, or an amend. */
  onRecorded: () => void;
  teamIds: readonly string[];
  /* The offline shell: nothing that needs the server's row is offered, and
     the form has no history line. */
  offline?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /* A follow-up session's list rule; null for door-to-door. */
  followUp?: FollowUpRule | null;
  active?: ActiveSession | null;
  initialUnit?: string;
  guessNext?: boolean;
  /* Said above the units, where they are not all of the block's. */
  unitsNote?: string | null;
  /* What the units list says when it has no rows, where "none yet" would claim more than the phone knows. */
  emptyText?: string;
  /* A follow-up session's stored unit threads, and where one the form read goes. */
  threads?: readonly LocalThread[];
  onThreadRead?: (history: HouseholdHistory) => void;
};

/* A block's two views, the form and its units, for the block screen and the
   offline shell alike. */
export function BlockViews({
  blockId,
  known,
  rows,
  sessionId,
  loadSession,
  onRecorded,
  teamIds,
  offline = false,
  onDirtyChange,
  followUp = null,
  active = null,
  initialUnit = "",
  guessNext = true,
  unitsNote = null,
  emptyText,
  threads,
  onThreadRead,
}: Props) {
  const { inFlight } = useSyncQueue();
  const [tab, setTab] = useState<Tab>("record");

  return (
    <>
      {/*
        Two views, one tap apart. The list must not push the recording form
        down the page: at a door the form is the whole job, and the list is
        what you check between floors. On a short screen they are compact,
        so the form's unit number is in view as the screen opens.
      */}
      <div role="tablist" aria-label="Block views" className="space-under-tabs flex gap-2">
        <button
          type="button"
          role="tab"
          id="tab-record"
          aria-selected={tab === "record"}
          aria-controls="panel-record"
          onClick={() => {
            setTab("record");
          }}
          className={`control-compact min-w-0 flex-1 press rounded-lg border px-1 font-medium ${
            tab === "record"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border-strong"
          }`}
        >
          Record
        </button>
        <button
          type="button"
          role="tab"
          id="tab-units"
          aria-selected={tab === "units"}
          aria-controls="panel-units"
          onClick={() => {
            setTab("units");
          }}
          className={`control-compact min-w-0 flex-1 press rounded-lg border px-1 font-medium ${
            tab === "units"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border-strong"
          }`}
        >
          All units ({rows.length})
        </button>
      </div>

      {tab === "record" ? (
        <div role="tabpanel" id="panel-record" aria-labelledby="tab-record">
          <RecordVisitForm
            blockId={blockId}
            known={known}
            followUp={followUp}
            active={active}
            initialUnit={initialUnit}
            guessNext={guessNext}
            sessionId={sessionId}
            loadSession={loadSession}
            onRecorded={onRecorded}
            showHistoryLine={!offline}
            {...(onDirtyChange === undefined ? {} : { onDirtyChange })}
            {...(threads === undefined ? {} : { threads })}
            {...(onThreadRead === undefined ? {} : { onThreadRead })}
          />
        </div>
      ) : (
        <div role="tabpanel" id="panel-units" aria-labelledby="tab-units">
          {unitsNote === null ? null : (
            <p className="mb-2 text-caption text-foreground-muted">{unitsNote}</p>
          )}
          <UnitList
            rows={rows}
            inFlight={inFlight}
            sessionId={sessionId}
            teamIds={teamIds}
            amendable={!offline}
            {...(emptyText === undefined ? {} : { emptyText })}
            onAmended={onRecorded}
          />
        </div>
      )}
    </>
  );
}
