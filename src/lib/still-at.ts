/*
 * Whether the member is still at a control when its answer lands: the control
 * on screen, and focus not moved on to anything else. On poor signal an
 * answer can land long after the tap, once the member has scrolled down to
 * the interest picker or is typing a note, and bringing it into view then
 * pulls the page away from where they are working (#160).
 */
export function stillAt(control: Element): boolean {
  const focused = document.activeElement;
  /* A tapped button takes focus on Android but not on iOS, and a control
     disabled while it reads may hand focus back to the page. */
  const focusStayed = focused === document.body || control.contains(focused);
  return onScreen(control) && focusStayed;
}

/* Whether any of a control is in the viewport. */
export function onScreen(control: Element): boolean {
  const { top, bottom } = control.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

export const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
/* A field has focus: on a phone its keyboard is up, and goes when the field does. */
export function fieldFocused(): boolean {
  return document.activeElement?.matches(EDITABLE) === true;
}

/* Where focus belongs to a sheet or a page behind one, not to the member's own going elsewhere. */
const HELD = "[role='dialog'], [role='alertdialog'], [inert]";

/*
 * Whether focus has gone into a field since `since`: the member tapped
 * somewhere to type, which is moving on (D-213-3) though a tap leaves focus
 * where it was. Not a field in a dialog, a sheet or an inert subtree: a sheet
 * that is closing keeps its own textarea focused for a moment.
 */
export function movedToField(since: Element | null): boolean {
  const focused = document.activeElement;
  return focused !== since && focused?.matches(EDITABLE) === true && focused.closest(HELD) === null;
}
