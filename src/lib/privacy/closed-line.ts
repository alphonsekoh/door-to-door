import type { ErasureRequest } from "@/generated/types.gen";
import { formatDay } from "@/lib/history/dates";
import { withdrawReasonLabel } from "@/lib/privacy/withdraw-reasons";
import { displayName } from "@/lib/teams/team-ui";

/* How a request that is no longer waiting ended: carried out, or withdrawn and why. Null while it is open. */
export function closedLine(request: ErasureRequest): string | null {
  if (request.withdrawnAt !== null && request.withdrawReason !== null) {
    return `Withdrawn ${formatDay(request.withdrawnAt)} by ${displayName(request.withdrawnBy?.name ?? null)} · ${withdrawReasonLabel(request.withdrawReason)}`;
  }
  if (request.erasedAt !== null) {
    return `Erased ${formatDay(request.erasedAt)} ${
      request.erasedBy === null
        ? "by the retention job"
        : `by ${displayName(request.erasedBy.name)}`
    }`;
  }
  return null;
}
