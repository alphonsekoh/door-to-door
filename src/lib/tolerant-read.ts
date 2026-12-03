import type { z } from "zod";
import { zInterestLevel, zReligion } from "@/generated/zod.gen";

/*
 * Reading what a newer server sent (#297). The two enums the app only ever
 * draws, a visit's interest level and a household's religion, may hold a
 * value this build does not know: drawing the raw word beats losing a whole
 * thread, list, local copy or record. Every other mismatch still refuses, and
 * so does every other enum: they decide what the app offers or does (D-297-6).
 */

const sameSet = (values: ReadonlySet<unknown>, options: readonly string[]) =>
  values.size === options.length && options.every((option) => values.has(option));

type Issue = z.core.$ZodIssue;

function tolerable(issue: Issue): boolean {
  if (issue.code === "invalid_value") {
    const values = new Set<unknown>(issue.values);
    // A number in an enum field is also invalid_value: only a string is "a newer value".
    return (
      typeof issue.input === "string" &&
      (sameSet(values, zInterestLevel.options) || sameSet(values, zReligion.options))
    );
  }
  if (issue.code === "invalid_union") {
    return issue.errors.some((branch) => branch.every(tolerable));
  }
  return false;
}

/* Whether `raw` fits `schema`, but for a value of one of the two open enums. */
export function fitsContract(schema: z.ZodType, raw: unknown): boolean {
  const result = schema.safeParse(raw, { reportInput: true });
  return result.success || result.error.issues.every(tolerable);
}
