/* null: nothing said. { view: null }: just pressed, the view it moved to not yet seen. */
export type Cleared = { view: string | null } | null;

/*
 * What "Filters cleared." does at a render (D-365-4): it goes when the view
 * the screen shows is no longer the one the press left, and never returns.
 */
export function clearedNow(cleared: Cleared, filtered: boolean, view: string): Cleared {
  if (cleared === null || filtered) return null;
  if (cleared.view === null) return { view };
  return cleared.view === view ? cleared : null;
}
