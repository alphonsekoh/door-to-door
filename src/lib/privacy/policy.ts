/*
 * What the privacy policy quotes and its tests check (#273): the date, the
 * sections, the periods and the response times. The prose is in
 * src/components/privacy/privacy-policy.tsx. A compliance review that changes
 * a number changes it here, once.
 */

/* The operator as config.yaml names them: a person or a body. */
export type PrivacyContact = { organisation: string; dpoEmail: string };

/* Noon UTC, so no time zone moves the day it names. Change it with the text. */
export const POLICY_UPDATED = "2026-12-03T12:00:00Z";

export const POLICY_SECTION_IDS = [
  "who",
  "collected",
  "purposes",
  "consent",
  "access",
  "erasure",
  "retention",
  "protection",
  "transfers",
  "breach",
  "dnc",
  "contact",
  "changes",
] as const;

export type SectionId = (typeof POLICY_SECTION_IDS)[number];

export const POLICY_SECTIONS: readonly { id: SectionId; heading: string }[] = [
  { id: "who", heading: "Who we are" },
  { id: "collected", heading: "What we record" },
  { id: "purposes", heading: "Why we record it" },
  { id: "consent", heading: "Your consent" },
  { id: "access", heading: "Seeing or correcting your data" },
  { id: "erasure", heading: "Withdrawing consent or asking us to delete your data" },
  { id: "retention", heading: "How long we keep it" },
  { id: "protection", heading: "Keeping it accurate and safe" },
  { id: "transfers", heading: "Where it is processed" },
  { id: "breach", heading: "If something goes wrong" },
  { id: "dnc", heading: "Phone calls and messages" },
  { id: "contact", heading: "Contact us" },
  { id: "changes", heading: "Changes to this policy" },
];

/*
 * How far back Neon can restore the database, in hours: 6, the owner's figure
 * for the free tier's maximum (2026-11-23). Not read from the Neon console, so
 * recheck it if the plan changes. The policy quotes it as "up to" this long.
 */
export const RESTORE_WINDOW_HOURS = 6;

/*
 * The periods the retention job and the phone's purge apply (#279), as numbers
 * so the code and the policy's words below cannot drift: a test ties them.
 */
export const RETENTION_PERIODS = {
  householdMonths: 24,
  accountMonths: 12,
  signInDays: 30,
  unsentRecordDays: 30,
} as const;

/* A household's request is acted on within this many weekdays (the stricter of the two response times). */
export const ERASE_WITHIN_WEEKDAYS = 10;

/* The phone's units copy, which LOCAL_COPY_TTL_MS counts in milliseconds; a test ties them. */
export const LOCAL_COPY_HOURS = 12;

export const hours = (count: number): string =>
  `${String(count)} ${count === 1 ? "hour" : "hours"}`;

export const RETENTION: readonly { id: string; what: string; keep: string }[] = [
  {
    id: "households",
    what: "A household's name, contact, religion, the visits where someone talked with us and their notes, and follow-up notes (including removal reasons)",
    keep: "24 months after the last visit where someone talked with us, or the last follow-up activity, at that household, then erased. A visit nobody answered, or one declined, does not extend this",
  },
  {
    id: "unanswered",
    what: "A visit where nobody answered, or the person declined: the unit, that outcome, the date and who recorded it",
    keep: "24 months after it was recorded, or when the household's other records are erased if that is later, then deleted",
  },
  {
    id: "accounts",
    what: "A member's account",
    keep: "12 months after the member leaves, then erased: the name, email, Google link, password and sign-ins are deleted, and the visits they recorded stay, under no name",
  },
  {
    id: "requests",
    what: "A sign-up request that was turned down, or never answered",
    keep: "12 months after it was turned down, or after it was made if nobody answered (or after it was last put back to waiting, if turned down and then reopened), then erased",
  },
  {
    id: "sign-ins",
    what: "Sign-in records and logs",
    keep: "30 days after the sign-in was last used",
  },
  {
    id: "erasures",
    what: "The record of a request to erase data: when it was asked, who passed it on and when, when and by whom it was carried out or withdrawn, and why it was withdrawn",
    keep: "Kept: it holds no personal data beyond the unit",
  },
  {
    id: "attempts",
    what: "Counts of failed sign-in attempts",
    keep: "A few minutes, in memory only",
  },
  {
    id: "phones",
    what: "Copies on a member's phone",
    keep: "Records not yet sent, until they are sent, or 30 days at most; sent records for 24 hours or until that member signs out; the session's units, with their earlier visits and follow-up notes, for 12 hours or until sign-out. Signing out does not drop a record not yet sent. Anything past its time is deleted the next time the app is opened",
  },
];

export const RESPONSE_TIMES = {
  access: "30 days",
  withdrawal: "10 business days",
  erasure: "30 days",
  breachAssessment: "30 days",
  breachReport: "3 calendar days",
} as const;
