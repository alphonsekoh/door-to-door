import type { SessionKind } from "@/generated/types.gen";

/*
 * Picking which households on the follow-up list a follow-up session goes
 * back to: what is said beside the pick, and when it cannot be made. The
 * rows themselves are in plan.ts.
 */

export function pickSummary(ticked: number, total: number): string {
  return `${String(ticked)} of ${String(total)} ${total === 1 ? "household" : "households"} ticked`;
}

export type ListLoad = "loading" | "error" | "ready";

/* The contract's cap on the households one request may pick. */
export const MAX_PICK = 200;

/*
 * Why Create draft cannot be pressed yet, said beside it, or null when it
 * can. A door-to-door session needs no households. Everything on the list
 * starts ticked, so a long list can start over the cap.
 */
export function createBlocker(
  kind: SessionKind,
  load: ListLoad,
  available: number,
  ticked: number,
): string | null {
  if (kind === "regular") return null;
  if (load === "loading") return "Loading the follow-up list…";
  if (load === "error") return "Could not load the follow-up list.";
  // The Follow-up card above already says to add households first.
  if (available === 0) return "Nothing on the follow-up list yet.";
  if (ticked === 0) return "Tick at least one household to visit.";
  if (ticked > MAX_PICK) {
    return `Tick ${String(MAX_PICK)} households or fewer. You can add more once it is created.`;
  }
  return null;
}

/* Why Add households cannot be pressed yet, or null when it can. */
export function addBlocker(ticked: number): string | null {
  if (ticked === 0) return "Tick the households to add.";
  if (ticked > MAX_PICK) return `Tick ${String(MAX_PICK)} households or fewer at a time.`;
  return null;
}
