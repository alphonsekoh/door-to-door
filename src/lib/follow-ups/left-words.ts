/* What takes a note's place in a list once the member has changed it (D-300-2). */
export const MARKED_DONE = "Marked done.";
export const REOPENED = "Reopened.";

/* Said for the button that removed it: Withdraw, Dismiss or Remove from list. */
export function removedWords(label: "Withdraw" | "Dismiss" | "Remove from list"): string {
  switch (label) {
    case "Withdraw":
      return "Withdrawn.";
    case "Dismiss":
      return "Dismissed.";
    case "Remove from list":
      return "Removed from the list.";
  }
}
