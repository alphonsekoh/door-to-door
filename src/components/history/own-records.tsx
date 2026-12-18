"use client";

import Link from "next/link";
import { useState } from "react";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { AmendVisitSheet } from "@/components/visits/amend-visit-sheet";
import { InterestChip } from "@/components/ui/interest-chip";
import { VisitByline } from "@/components/visits/visit-byline";
import type { HistoryEntry } from "@/generated/types.gen";
import { mayAmendVisit } from "@/lib/history/amend";
import { AMENDED_GONE, type Amended } from "@/lib/history/amended";
import { asHouseholdSummary } from "@/lib/history/history";
import { vouchedTeamIds } from "@/lib/teams/team-view";
import type { LeftRows } from "@/lib/hooks/use-left-row";
import { useRole } from "@/lib/hooks/use-role";
import { leftRowAttr } from "@/lib/lists/left-row";
import { formatDay } from "@/lib/history/dates";
import { SheetPresence } from "@/components/ui/sheet";
import { UnitNumber } from "@/components/ui/unit-number";

/* What a team view adds, and its one limit (D-74-1). */
export const TEAM_VIEW_NOTE =
  "Includes records made by teams you are on now. A record still waiting on a teammate's phone appears once it syncs.";

/*
 * A member's records as rows: the row opens the unit's timeline, and Amend
 * opens the sheet where the server will allow it. Members can only amend on a
 * running session, so Amend is not offered on an ended one.
 *
 * An amendment patches the list instead of reading it again, and `onAmended`
 * (given the row's index) says whether the record is no longer on it
 * (D-304-1); a sentence then takes its place and its focus. The list's
 * parent owns `rows`, and clears it when its filters or scope change.
 */
export function OwnRecords({
  entries,
  showOuting = false,
  rows,
  onAmended,
  onPress,
}: {
  entries: HistoryEntry[];
  showOuting?: boolean;
  rows: LeftRows;
  onAmended: (amended: Amended, at: number) => boolean;
  /* An Amend was pressed on `entry`, before its sheet opens. */
  onPress?: (entry: HistoryEntry) => void;
}) {
  const { userId, isAdmin } = useRole();
  /* With where the record was, for the sentence that replaces it. */
  const [amending, setAmending] = useState<{ entry: HistoryEntry; at: number } | null>(null);
  const teamIds = vouchedTeamIds(entries, userId);
  const gone = rows.placed(
    "records",
    entries.map((entry) => entry.visit.id),
  );

  return (
    <>
      <ul className="overflow-hidden rounded-xl border border-border bg-surface">
        {withLeftLine(
          entries,
          gone,
          (entry) => entry.visit.id,
          (entry, index) => {
            const { visit, household, block, session } = entry;
            const own = visit.member.id === userId;
            const amendable =
              session.status === "active" && mayAmendVisit(visit, { userId, isAdmin, teamIds });
            return (
              <li
                {...leftRowAttr("records", visit.id)}
                className="flex flex-wrap items-center gap-x-2 border-b border-border pr-3 last:border-b-0"
              >
                {/* At large text Amend drops under the record, and the chip
                  under the unit, rather than squeeze the record to a sliver
                  that Amend is drawn over. The record's 12ch is past its
                  own padding. */}
                <Link
                  href={`/households/${household.id}`}
                  className="flex min-h-14 min-w-0 flex-[1_1_calc(12ch+--spacing(4))] flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-4"
                >
                  <span className="min-w-0 flex-[1_1_12ch]">
                    <span className="block text-body font-semibold tabular-nums">
                      <UnitNumber value={household.unitNumber} />
                    </span>
                    <span className="block truncate text-caption text-foreground-muted">
                      Blk {block.name}
                      {household.name === null ? "" : ` · ${household.name}`}
                    </span>
                    {showOuting ? (
                      <span className="block text-caption break-words text-foreground-muted">
                        {session.title} · {formatDay(visit.createdAt)}
                      </span>
                    ) : null}
                    {own && visit.team === null ? null : <VisitByline visit={visit} prefix="By " />}
                    {visit.description === "" ? null : (
                      <span className="mt-0.5 block truncate text-caption text-foreground-muted">
                        {visit.description}
                      </span>
                    )}
                  </span>
                  <InterestChip level={visit.interestLevel} />
                </Link>
                {amendable ? (
                  <button
                    type="button"
                    aria-label={`Amend ${household.unitNumber}`}
                    onClick={() => {
                      rows.notePress();
                      rows.clear();
                      onPress?.(entry);
                      setAmending({ entry, at: index });
                    }}
                    className="my-1.5 ml-auto min-h-11 shrink-0 btn-secondary rounded-lg px-3 text-body font-medium"
                  >
                    Amend
                  </button>
                ) : null}
              </li>
            );
          },
          (left) => (
            <LeftLine rows={rows} left={left} />
          ),
        )}
      </ul>

      <SheetPresence>
        {amending === null ? null : (
          <AmendVisitSheet
            entry={asHouseholdSummary(amending.entry)}
            teamIds={teamIds}
            returnFocus={rows.line}
            onClose={() => {
              setAmending(null);
            }}
            onSaved={(amended) => {
              if (onAmended(amended, amending.at)) {
                rows.leave(
                  { list: "records", id: amended.visit.id, at: amending.at },
                  AMENDED_GONE,
                );
              }
              setAmending(null);
            }}
          />
        )}
      </SheetPresence>
    </>
  );
}
