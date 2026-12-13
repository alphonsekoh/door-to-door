import type { ErasureWithdrawReason } from "@/generated/types.gen";

type Reason = { value: ErasureWithdrawReason; label: string; hint: string };

/* A fixed choice, never free text: the request holds no personal data (D-282-2). */
const BY_VALUE: Record<ErasureWithdrawReason, Omit<Reason, "value">> = {
  mistake: {
    label: "Logged by mistake",
    hint: "The wrong unit or account, or they did not ask.",
  },
  changed_mind: {
    label: "They changed their mind",
    hint: "They asked us to keep their data after all.",
  },
};

export const WITHDRAW_REASONS: readonly Reason[] = [
  { value: "mistake", ...BY_VALUE.mistake },
  { value: "changed_mind", ...BY_VALUE.changed_mind },
];

/* The raw value for a reason this build does not know. */
export function withdrawReasonLabel(reason: string): string {
  return (BY_VALUE as Partial<Record<string, { label: string }>>)[reason]?.label ?? reason;
}
