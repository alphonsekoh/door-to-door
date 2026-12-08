# #331 · A poll that reorders Records' rows moves the page

- **Status:** Done on dev (branch `fix/331-poll-reorder-focus`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #301, #315, #317, #328

## Task

The issue said a poll that moves a row above the focused sentence on admin Records leaves
the sentence blurred and off screen in Chromium. Measured on dev f0ec1eb, **both title
claims were wrong** (D-331-1): focus is never lost, and the jump has nothing to do with the
sentence. It happens with no sentence at all (Pixel 5 `scrollY` 553 to 0, iPhone 625 to 0)
and predates #328. Only Records sorted by Interest or Member reorders on a poll (its sort is
client-side); every other polling list keeps a static order, so a poll only adds or drops
rows. UI and tests only; `openapi.yaml`, schema and server are untouched.

Choices 1 to 4 below were taken as defaults by the orchestrator and are **open to the owner**.

## Decisions

- **D-331-1 · Cause.** When a poll moves a row up, React leaves that row in place and moves
  the rows it passed. The browser re-anchors on the row React left in place and the page
  follows it. React's commit then restores focus, so focus is lost only for a moment inside
  one commit. _Why:_ measured: sentence focused 553 to 189, nothing focused 553 to 0.
  Corrects the issue's title and #328's known limit 3.
- **D-331-2 · Hold the reader's place across the commit; do not stop React moving nodes.**
  The sentence stays in the flat keyed list (D-300-5). _Why:_ keys could fix only rows that
  cross the sentence; the jump comes from any row in view moving.
- **D-331-3 · What is held, in order:**
  1. a focused sentence, always, when in view;
  2. else a focused control in a staying row, when in view;
  3. else the first staying row wholly in view, or failing that partly in view, when the
     list starts above the view;
  4. else nothing.

  _Why:_ extends keep-still (D-300-17, D-315-1) to a poll's reorder. A focused control whose
  row the poll moved is not held (D-331-8).

- **D-331-4 · `HoldReorder` is a class using `getSnapshotBeforeUpdate`, a sibling of
  `HoldStill` (D-315-2).** It acts only when the kept rows' order, sentence included, changes
  and the data changed. It takes the shared anchoring hold (D-315-3), scrolls by the held
  element's move, and releases. It stands aside while a row's keep-still is out (D-315-3,
  D-315-4). It never calls `focus()`. _Why:_ React already restores focus, and a safeguard
  line could not be tested.
- **D-331-5 · Only a poll's answer is held.** Records keeps the answer a poll drew
  (`polled`); a sort, filter, search, pick, amendment, reload or #317's re-send is never
  held. A failed poll changes no state, so it holds nothing (D-301-3). _Why:_ the member
  asked for those changes; a poll is the unasked one.
- **D-331-6 · "Staying" is a longest increasing subsequence of the new indices in the old
  order** (`staying()` in `src/lib/lists/reorder.ts`); a tie goes to the later row in the old
  order. Only a staying row is a candidate. _Why:_ round 1 held the row the poll moved, so
  the page followed it (Pixel 5 -1321px at 32px, dev -237). Checked against 3000 random
  reorders.
- **D-331-7 · A whole staying row is preferred to a sliver.** _Why:_ round 2: a 2px sliver
  under the sticky head was held and the row being read moved (desktop, dev +183).
- **D-331-8 · A focused control whose row the poll moved is not held** (for example Amend
  after its sheet closed without saving). The admin's reading place wins and focus stays on
  the now off-screen control. **Open to the owner.** _Why:_ holding it would scroll the page
  away from what is being read. Nothing jumps, and Enter or Space still acts on the same
  record; the next Tab or swipe goes to the control beside the record's new place and the
  browser scrolls there. Not a WCAG 2.4.7 or 2.4.11 failure. On the device Chromium's next
  Tab went to the bottom nav, as the control is now the list's last row.
- **D-331-9 · The jump with no sentence is folded in** (commit 3a3340c). **Open to the
  owner.** _Why:_ same cause, larger jump. It is separate and can move to its own issue; if
  declined, `still` also requires a sentence to be drawn.
- **D-331-10 · With nothing focused, the first staying row in view is held.** **Open to the
  owner.** _Why:_ D-300-17's "the next row stays where it was"; the alternative is to hold
  only the sentence.
- **D-331-11 · The admin's own sort change is left alone.** **Open to the owner.** _Why:_
  scope. It can jump the same way from the sticky head while scrolled into the table;
  offered to file. _Superseded by D-342-1._
- **D-331-12 · Records alone opts in.** _Why:_ it is the only list whose order can change on
  a poll (Reach, Task).
- **D-331-13 · Vitest per piece and on Records; no E2E** (D-37-6, D-328-7). _Why:_ order is
  DOM order, which jsdom sees; the device check covered layout.

## How existing decisions are handled

| Decision                   | Handling                                                          | By      |
| -------------------------- | ----------------------------------------------------------------- | ------- |
| D-300-17, D-315-1          | Refined: keep-still extends to a poll's reorder                   | D-331-3 |
| D-300-5, D-328-1           | Applied unchanged: the sentence keeps its node and its neighbours | D-331-2 |
| D-315-2, D-315-3, D-315-4  | Applied: same class shape, shared hold, stands aside for a row    | D-331-4 |
| D-301-3                    | Applied: a failed poll holds nothing                              | D-331-5 |
| D-317-4, D-317-14, D-328-5 | Applied: a re-sent read is never held                             | D-331-5 |
| #328 known limit 3         | Answered by #331, with the corrected cause                        | D-331-1 |

## Evidence

- Gates: 363 files, 7075 tests under coverage, `src/lib/**` at 100%; lint, typecheck and
  format clean. Linux container E2E on 672886f (dev c711b99): 251 passed, 42 skipped, 0 failed.
- Bite proofs, each failing the named tests: the plan's 11, plus `staying` returning every
  key; the fallback ignoring `staying`; the focused sentence not required to be staying; a
  focused moved control held anyway; `inStayingRow = false`; `still={polled !== null}`; the
  panel origin taken as 0; dropping the whole-row preference; no partial fallback.
- Device check, Pixel 5 and iPhone 13 at 16 and 32px, desktop 1280, iPad sideways:
  - the issue's case, Interest and Member: the sentence moved 0px at every sample to about
    2.5s, the focus ring was kept, no late jump (dev: 320 to 775 at 16px, 281 to 1466 at
    32px);
  - the topmost row moving to the end: the row being read moves 0px (dev -91 / -237);
  - the topmost row moving up: 0px (dev up to 948px);
  - the desktop row with 2px under the head moving: 0px (dev +183), rechecked after 672886f;
  - as expected, no errors: adds and drops only, the admin's own sort, filter, search, an
    amendment that drops its row, a failed poll (aborted or offline), #315's line followed
    by a reordering poll, the History panel open.
- Review: round 1 must-fix (D-331-6), round 2 should-fix (D-331-7). Tests added: the focused
  button, an amendment after a poll, the panel origin, exact shifts.

## Known limits

- React still moves the sentence's node, so Chromium fires a blur and focus on it; nothing
  in the app listens. A screen reader may read it again (D-300-9).
- WebKit still shifts rows when a poll adds a row above the view.
- On phones the clearance includes the 2.75rem table head, which is not drawn there. A list
  within 44px (88px at 32px) of the top counts as starting above the view. The sentence's
  keep-still reads the same, so this is not new.
- A tie in `staying` on an adjacent swap holds the first of the pair, so the rows below can
  shift one row (as dev). A block move with no staying row in view holds nothing (as dev).
- Group-level reorders are not held; no grouped list reorders today.
- Not checked: momentum scrolling on real phones; TalkBack or VoiceOver after the blur and
  refocus.

## Relies on

D-300-5, D-300-6, D-300-17, D-300-20, D-301-3, D-315-2, D-315-3, D-315-4, D-315-14, D-317-4,
D-317-14, D-328-1, D-328-5.

## Open items

- **For the owner (defaults taken, work not stopped):** D-331-8 (a moved focused control is
  not held), D-331-9 (the no-sentence jump folded in), D-331-10 (hold the first staying row
  when nothing is focused), D-331-11 (the admin's own sort change; offer to file).
- **For #330:** `HoldReorder` scrolls programmatically, only in a reorder commit and never
  while a row's keep-still is out; `moved()` already ignores programmatic scrolls (D-300-21).

## Open questions

None.
