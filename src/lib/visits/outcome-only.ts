import type { InterestBreakdown, InterestLevel, Religion } from "@/generated/types.gen";

/*
 * A visit nobody answered, or where the person declined to talk, keeps the
 * outcome only (D-289): the unit, the outcome, the dates and who recorded it.
 * No notes, and it never updates the household's name, contact or religion.
 * This one rule is shared by the server's write paths, the offline queue and
 * the forms, so they cannot disagree about what is kept.
 */
export const OUTCOME_ONLY: readonly InterestLevel[] = ["no_response", "declined"];

export function isOutcomeOnly(level: InterestLevel): boolean {
  return OUTCOME_ONLY.includes(level);
}

type Shaped = {
  description?: string | undefined;
  name?: string | null | undefined;
  contact?: string | null | undefined;
  religion?: Religion | null | undefined;
};

/*
 * Applied, never refused: a record an older phone queued with notes on such a
 * visit is stored without them rather than lost. A replay still reads as unchanged
 * because sync compares updatedAt before it reads any content (judgeItem).
 */
export function keepOutcomeOnly<T extends { interestLevel: InterestLevel } & Shaped>(record: T): T {
  if (!isOutcomeOnly(record.interestLevel)) return record;
  return { ...record, description: "", name: null, contact: null, religion: null };
}

export type InterestOutcome = {
  value: InterestLevel;
  label: string;
  key: keyof InterestBreakdown;
};

/* Best outcome first. Every list, count and filter of levels reads this one. */
export const INTEREST_OUTCOMES: readonly InterestOutcome[] = [
  { value: "high", label: "High", key: "high" },
  { value: "medium", label: "Medium", key: "medium" },
  { value: "low", label: "Low", key: "low" },
  { value: "declined", label: "Declined", key: "declined" },
  { value: "no_response", label: "No answer", key: "noResponse" },
];
