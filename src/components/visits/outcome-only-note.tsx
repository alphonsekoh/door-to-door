/*
 * What an outcome-only visit keeps, said where the details would be (D-289-6).
 * Always mounted, so a screen reader hears it appear when a no-answer or
 * declined level is picked; out of the layout while it has nothing to say.
 */
export const OUTCOME_ONLY_SAYS = "Only the unit, the outcome and the date are saved.";
export const TYPED_NOT_SAVED = "The details you typed are not saved.";
export const NOTES_NOT_SAVED = "The notes you typed are not saved.";
export const NOTES_REMOVED = "Saving removes this visit's notes.";

export function OutcomeOnlyNote({
  show,
  typed = false,
  notesOnly = false,
  removesNotes = false,
}: {
  show: boolean;
  /* Something is typed that a visit with this outcome does not keep. */
  typed?: boolean;
  /* The form has no name, contact or religion to type, only notes. */
  notesOnly?: boolean;
  /* An amend that would empty notes the stored visit has. */
  removesNotes?: boolean;
}) {
  const words = [
    OUTCOME_ONLY_SAYS,
    ...(typed ? [notesOnly ? NOTES_NOT_SAVED : TYPED_NOT_SAVED] : []),
    ...(removesNotes ? [NOTES_REMOVED] : []),
  ].join(" ");
  return (
    <p aria-live="polite" className={show ? "text-caption text-foreground-muted" : "sr-only"}>
      {show ? words : ""}
    </p>
  );
}
