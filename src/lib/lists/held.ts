/*
 * What a list keeps when a read of it fails (D-301-1). The screen's first read
 * replaces it with an error; every later read keeps what is shown and says so
 * in a note, by the kind of read (D-301-2).
 */
export type Read = "first" | "pick" | "reload" | "retry" | "poll" | "more";

/* The reads that can leave a failure behind: a poll fails silently. */
type Failing = "pick" | "reload" | "more";

export type HeldNote =
  /* `n` counts the notes, so each failure is a new node and is read out again. */
  { kind: "failed"; read: Failing; message: string; n: number } | { kind: "loaded"; n: number };

export type Held<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T; note: HeldNote | null };

export function answered<T>(held: Held<T>, data: T, read: Read): Held<T> {
  const before = held.status === "ready" ? held.note : null;
  const n = (before?.n ?? 0) + 1;
  if (read === "retry") return { status: "ready", data, note: { kind: "loaded", n } };
  /* Only a poll or a page leaves "Loaded." standing (D-301-5), and a reload's
     failure outlives a page that came. */
  const kept =
    (before?.kind === "loaded" && (read === "poll" || read === "more")) ||
    (read === "more" && before?.kind === "failed" && before.read === "reload");
  return { status: "ready", data, note: kept ? before : null };
}

export function failed<T>(held: Held<T>, read: Read, message: string): Held<T> {
  if (held.status !== "ready") return { status: "error", message };
  if (read === "poll") return held;
  const before = held.note;
  const n = (before?.n ?? 0) + 1;
  const was = before?.kind === "failed" ? before.read : null;
  /* Try again re-reads what failed, and a reload that fails under a pick's
     failure is still the pick's: the rows are for other filters. */
  const kind: Failing =
    read === "pick" || read === "more" ? read : was === "pick" ? "pick" : "reload";
  return { status: "ready", data: held.data, note: { kind: "failed", read: kind, message, n } };
}

/* A change to what is shown, made where it stands (D-304-1): not a read, so a
   failed read's line stays, but "Loaded." does not outlive a change (D-301-5).
   Nothing is shown before a first answer to change. */
export function patched<T>(held: Held<T>, change: (data: T) => T): Held<T> {
  if (held.status !== "ready") return held;
  const note = held.note?.kind === "loaded" ? null : held.note;
  return { ...held, data: change(held.data), note };
}

/* The rows are for other filters than the ones chosen: the list's place is the failure's. */
export function pickFailed(note: HeldNote | null): boolean {
  return note?.kind === "failed" && note.read === "pick";
}
