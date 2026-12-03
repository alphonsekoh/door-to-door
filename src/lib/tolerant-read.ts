import type { z } from "zod";
import { zErrorCode, zInterestLevel, zReligion } from "@/generated/zod.gen";

/*
 * Reading what a newer server sent (#297). The enums the app only ever draws
 * or passes through, a visit's interest level, a household's religion and an
 * error code, may hold a value this build does not know: drawing the raw word
 * beats losing a whole thread, list, local copy or record, and an unknown
 * code is held by the sync default (D-74-23). Every other mismatch still
 * refuses, and so does every other enum: they decide what the app offers or
 * does (D-297-6).
 *
 * Latent: an object's own `.refine` is skipped when something inside it
 * fails, so a refinement on such an object would not run for a tolerated value.
 */

/* What a new enum value looks like; "" or prose is not one. */
const TOKEN = /^[a-z][a-z0-9_]{0,31}$/;

const sameSet = (values: ReadonlySet<unknown>, options: readonly string[]) =>
  values.size === options.length && options.every((option) => values.has(option));

type Issue = z.core.$ZodIssue;

function tolerable(issue: Issue): boolean {
  if (issue.code === "invalid_value") {
    const values = new Set<unknown>(issue.values);
    // A number in an enum field is also invalid_value: only a string is "a newer value".
    return (
      typeof issue.input === "string" &&
      TOKEN.test(issue.input) &&
      (sameSet(values, zInterestLevel.options) ||
        sameSet(values, zReligion.options) ||
        sameSet(values, zErrorCode.options))
    );
  }
  if (issue.code === "invalid_union") {
    return issue.errors.some((branch) => branch.every(tolerable));
  }
  return false;
}

/* Whether `raw` fits `schema`, but for a value of one of the open enums. */
export function fitsContract(schema: z.ZodType, raw: unknown): boolean {
  const result = schema.safeParse(raw, { reportInput: true });
  return result.success || result.error.issues.every(tolerable);
}
