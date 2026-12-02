import { UnitNumber } from "@/components/ui/unit-number";
import { type PlanRow, DEFAULT_PLAN_SORT, groupByBlock, sortPlanRows } from "@/lib/follow-ups/plan";

/*
 * The session being built, beside the list it is built from: how many
 * households are ticked (above Create draft), and which, by block (below it),
 * so an admin sees its shape without scrolling the table. Only where the
 * planner has two panes; otherwise the picker's own count is the one line,
 * and the picker's is the one live region either way.
 */
type Props = { rows: readonly PlanRow[]; ticked: ReadonlySet<string> };

export function PickedCount({ rows, ticked }: Props) {
  const chosen = rows.filter((row) => ticked.has(row.householdId));
  return (
    <p className="mb-2 hidden text-body font-medium tabular-nums planner:block">
      Visiting {chosen.length} of {rows.length} {rows.length === 1 ? "household" : "households"}
    </p>
  );
}

export function PickedList({ rows, ticked }: Props) {
  const chosen = rows.filter((row) => ticked.has(row.householdId));
  const groups = groupByBlock(sortPlanRows(chosen, DEFAULT_PLAN_SORT));
  return (
    <ul
      aria-label="Households ticked, by block"
      tabIndex={0}
      className="mt-3 hidden max-h-[50dvh] overflow-y-auto planner:block"
    >
      {groups.map((group) => (
        <li key={group.blockId} className="py-1 text-caption text-foreground-muted">
          <span className="font-semibold">
            Blk {group.blockName} · {group.street}
          </span>
          <br />
          {group.rows.map((row, index) => (
            <span key={row.householdId}>
              {index === 0 ? "" : ", "}
              <UnitNumber value={row.unitNumber} />
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
