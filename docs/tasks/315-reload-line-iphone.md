# #315 · A failed re-read's line holds the screen still, and the row says what happened

- **Status:** Done on dev (branch `fix/315-reload-line-iphone`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #301, #304, #313

## Task

Found in #301's device checks. On an iPhone, which does not anchor the page to what the
member is looking at, a reload line appearing above the rows moved every row in view (92px at
16px, 216px at 32px), and after a row action whose re-read failed the member saw no message
at all. Now a line that changes above the view holds the screen, and the row that was
pressed says what happened, just above the button that was pressed. UI and tests only: no
contract, schema or server change.

## Owner rulings (2026-12-06)

1. **Q1, the pressed row shows a line.** After a row action (Mark done, Remove, Add to list)
   whose re-read fails, the row shows a plain line, such as "Marked done. What is shown may
   be out of date.", until the list is next read whole. The row and its controls stay as
   read (D-315-5).
2. **The pressed button stays where it was.** The line appears just above it, the rows above
   shift up, and thumb or keyboard focus stays on the same button; a line that would land
   above the screen is nudged into view (D-315-13).
3. **The line goes directly above the pressed button,** between the row's buttons when a
   later one was pressed. Whatever the nudge, what lands under the thumb is the line, never
   another button of the row (D-315-15).

## Decisions

- **D-315-1 · A line that appears, changes or goes above what the member can see holds the
  screen still.** Covers ListNote's slot (the reload line, "Loaded.", PanelNote) and the
  saved line. If the slot's top is above the scroller's top plus its clearance, the scroller
  moves by the slot's own change in extent, instantly; otherwise nothing moves. Uses
  D-300-17's content coordinates. A pick failure is D-301-23's. Refines D-301-4: the line
  still never brings itself into view and takes no focus. _Why:_ #301 round 1, finding 3.
  _Research:_ R-269.
- **D-315-2 · The hold is a class component using `getSnapshotBeforeUpdate`** (`HoldStill`),
  the only React lifecycle that runs before the DOM changes. _Why not #300's mechanism:_ a
  reload line has no `leave()` to measure from (Refresh, a panel change, a sheet save). _Why
  not a layout effect:_ a list line and a panel line change in one commit on two scrollers;
  the first effect forces layout before the second can switch anchoring off, so Chromium
  anchors the panel and the hold doubles it.
- **D-315-3 · One ref-counted anchoring hold, shared by rows and lines** (`anchoring.ts`). A
  line does not hold while a row's keep-still holds the scroller; the sentence's arrival
  accounts for everything above it. Refines D-300-20. _Why:_ two holds would scroll twice
  for one line.
- **D-315-4 · A sentence whose row did not begin above the view is kept where the row's top
  was,** unless the row began below the view, which gets no pin. Refines D-300-17's "none"
  branch. _Why:_ D-315-3 leaves a commit where a line goes to the arrival. _(Refined by #340: top to top only where the tap is held, or there is no tap, D-340-1.)_
- **D-315-5 · Owner ruling 1.** After a change made from a row saves and the re-read fails,
  the row says "<what was done> What is shown may be out of date." It is a plain line in the
  info tone, with no role, no focus and no control (D-300-3, D-300-9); the words are
  D-300-16's or the sheet's own, plus D-301-4's clause. The top line stays the announcement.
  Applies D-213-2; keeps D-301-8 and D-301-13.
- **D-315-6 · Scope:** Follow-ups, Admin follow-ups, Needs a return visit, a session's
  households, Home's revisit list. Out: the household page and the history panel (their own
  re-read fails silently, see Open items); erasure, approvals and teams (D-301-10's sweep);
  Records and the other record lists (an amend does not re-read, D-304-1); an Edit follow-up
  save (its row stays either way).
- **D-315-7 · A saved line stays until the list is next read whole** (any successful read
  except a page), whatever is pressed meanwhile; every row saved before a failure keeps its
  own. A failed poll shows none (D-301-3); a refusal never does. _Why:_ clearing at the next
  press would move that press's row under the thumb, and the list stays stale until read.
- **D-315-8 · ~~The saved line's controls are brought into view with an instant nearest
  scroll, only while the member is still at them.~~** Superseded by D-315-13.
- **D-315-9 · Saved rows are pure state** in `src/lib/lists/saved-rows.ts`. `useLeftRow`
  holds them for its lists and RevisitList directly. A row whose leave named its group
  looks the group up.
- **D-315-10 · In a table, the saved line's inline size is contained,** so it never widens
  its column.
- **D-315-11 · Vitest per screen and per piece; no new E2E** (D-37-6, D-301-12).
- **D-315-12 · Anchoring is switched off on both `<html>` and `<body>`.** _Why:_ device
  check round 1: Chromium ignores `overflow-anchor: none` on `<html>` on some pages and
  honours it on `<body>`. _Research:_ R-269.
- **D-315-13 · Owner ruling 2. Supersedes D-315-8.** The pressed button keeps its place.
  The page scrolls by how far the button moved down; only if the line's top would then land
  above the view's top plus the banner clearance is it nudged in, leaving the button lower
  by exactly that, and the nudge is capped so the button never ends under the nav. "Still at
  it" means no member scroll since a press recorded in the capture phase, and the control on
  screen; a key press (click detail 0) also needs focus on `<body>` or in the control; a tap
  ignores focus (an iPhone focuses nothing and a closing sheet keeps focus). Kept: the
  pressed button, else the row's first button, else the controls; a control the change
  replaced is not kept. _Why:_ the first fix moved every row in view and put the thumb on a
  button; the rest follows the ruling.
- **D-315-14 · A line in view on an inert page behind a panel holds the page too.** _Why:_
  nobody can scroll it, so the line's change moves what is under the panel's scrim.
- **D-315-15 · Owner ruling 3. Refines D-315-13.** The line goes before the first button on
  the pressed button's visual line, so the pressed button keeps both its top and its
  horizontal place; if that is the row's first button, the line draws in place. Built as a
  `display: contents` host (`data-slot-host`) inserted before that button, with the line
  portalled into it; the host is walked back while button tops match within 1px. The host
  moves only while no line shows and is removed on re-placement, cleanup and unmount. React
  never uses it as a reference node (`getHostSibling` skips portals) and the controls hold
  no text nodes. Only FollowUpControls has later saving buttons (Dismiss, Remove from list,
  Withdraw, Edit); Add to list, Mark done and Reopen come first. Whatever the nudge, the
  line, never another button, lands under the thumb. _Why:_ ruling 3; above the whole block
  a 32px nudge put Mark done, Edit or Add to list under the old tap point (round 2).
- **D-315-16 · Builder: a second save on a row whose line shows keeps it shown with the new
  words.** Refines D-315-7. _Why:_ the row is still stale.
- **D-315-17 · Builder: a slot is measured, not assumed.** A hidden slot starts where the
  next drawn sibling does (else after the previous drawn sibling, else the parent's content
  top); a shown slot with nothing after it measures its own height; a slot opens with the
  gap the next element had above it, as margin, not padding (FollowUpControls' line is
  `mt-2`). The slot is hidden with the `hidden` attribute. _Why:_ padding would count the
  gap twice; a hidden `display: none` box has nothing to measure.
- **D-315-18 · Builder: a failed page also reveals the saved rows.** _Why:_ a reload that
  Show more overtook never landed, so its rows were never read.
- **D-315-19 · Builder: no failed-poll test on the households or revisit screens.** _Why:_
  D-301-20 skips polls while the reload is out and the generation guard drops an older one,
  so no saved-but-unshown row exists when a poll fails; the hook test covers the guard.
- **D-315-20 · Builder: PanelNote is always mounted, with `mb-3` only while it says
  something; `OUT_OF_DATE` is exported; AddToListCell is extracted.** _Why:_ the hold must
  be mounted before the line arrives; the cell is shared by two layouts.
- **D-315-21 · Builder: after a tap, focus moving into an editable field outside a dialog or
  inert subtree counts as moving on** (`movedToField`). Refines D-213-3. _Why:_ round 2
  found the page jumping the focused search box off screen; a closing sheet's own textarea
  is excluded because it keeps focus for a moment.
- **D-315-22 · Builder: only the latest press is kept.** Module-level; a new press stops the
  previous row's scroll watch. _Why:_ two held rows would fight; the row pressed last is
  the one under the thumb.

## How existing decisions are handled

| Existing           | Handling                                                                  | By           |
| ------------------ | ------------------------------------------------------------------------- | ------------ |
| D-301-4            | Refined: held still, still no self-scroll or focus                        | D-315-1      |
| D-300-17           | Refined: a row that began in view keeps the sentence at its top           | D-315-4      |
| D-300-20           | Refined: the anchoring hold is shared and ref-counted                     | D-315-3, -12 |
| D-196-25           | Applied: the top line stays the only live region; the saved line is plain | D-315-5      |
| D-213-2            | Applied to a saved change's failed re-read                                | D-315-5      |
| D-213-3            | Refined: a field focused after a tap is moving on                         | D-315-21     |
| D-300-3, D-300-18  | Kept                                                                      | -            |
| D-301-8, D-301-13  | Kept: the row stays as read; the pressed control gets focus back          | D-315-5      |
| D-301-22, D-301-23 | Kept: "Loaded." still wins focus; the pick alert is not held              | -            |
| D-313-1, D-304-2   | Kept                                                                      | -            |
| #301's known limit | Answered: the iPhone shift (92px at 16px, 216px at 32px)                  | D-315-1      |
| #300's limit       | Stale: "anchoring off until the next press"; `failed()` re-anchors        | -            |

## Relies on

D-37-6, D-196-25, D-213-2, D-213-3, D-300-3, D-300-9, D-300-16, D-300-17, D-300-20,
D-301-3, D-301-4, D-301-8, D-301-12, D-301-13, D-301-20, D-301-23, D-304-1.

## Evidence

5519 tests; the merge of dev 3c2092e brought #320 and #321 (one conflict, in
`list-note.tsx`, resolved with both sides intact). Reviewed in three rounds, device-checked
in three (iPhone 13 and Pixel 5, 16 and 32px, by key and by tap).

- **Round 1:** four of five screens passed at 16px; "Loaded." going 16 of 16; the Needs a
  return visit table's widths unchanged within 0.0px; D-301-23 12 of 12; #300's cases 38 of
  38; #304's sentences in view; offline specs 8 of 8. Findings: Chromium's anchoring (D-315-12)
  and the 32px controls left off screen (owner ruling 2).
- **Round 2:** Home on the Pixel 16 of 16; five screens 0px unless nudged; history panel 12
  of 12; #300 by tap 38 of 38; #304's sentences 52 of 52. Findings: a tap then a field
  (D-315-21), and a nudge landing another button under the thumb (owner ruling 3). The 12px
  WebKit residual at 32px is the designed nudge (286 - 242 - 56 = -12): the 56px floor is
  reserved even when no sync row is pinned.
- **Round 3 (f82bb75):** the inserted host raised no React or DOM errors through a second
  press, offline and back, a read that kept the row with different buttons, a read that
  dropped the rows, Try again, the session ending, navigating away and back, a cancelled
  sheet, Dismiss, and Withdraw then a reload. Later buttons at 32px 24 of 24 with the old
  tap point on the same button; a tap then a field scrolls nothing; two rows pressed close:
  only the last holds; the tall line at 32px is first under the thumb; #317's failed
  re-sent pick 24 of 24; D-301-23 12 of 12; E2E trio 12 of 12.
- **Last round (59eb088):** the host goes before the first button on the pressed button's
  visual line. The pressed button holds 0px in x and y on both phones at 16 and 32px,
  except the designed 20px nudge on the iPhone at 32px; the host's refs are reset on
  cleanup; `j-robust` showed no React DOM errors.

## Known limits

- Rows saved earlier that a later read drops vanish with no sentence and are not held
  (D-300-14's class of change). A page failure while a row's hold is out is not held.
- On Chromium anchoring is off for any commit in which a line changes, so other changes
  above the view in that commit are not anchored either.
- A line on another list sharing the scroller that changes while a row's keep-still is out
  is not held if that row then stays or its read fails.
- A saved row whose reload was overtaken by a successful page stays unsaid until the next
  read.
- A tap followed by focusing a field elsewhere still holds the control when the field is in
  a dialog or inert subtree; a key press whose focus is still in a closing sheet is not
  kept.
- A button inserted between the host and the pressed button carries the line; if the
  pressed button is removed the line sits before the next button; if the controls are
  re-created while a line shows, the line is hidden until it goes.
- A Withdraw or Dismiss that shared a visual line with Edit can drop below the line and
  shift left; its top holds but the old tap point lands on row padding (round 3 nit).
- The table line wraps to the button's width on desktop.
- The screen-reader limits of D-196-25 still apply.
- A real-iPhone fling was not checked; a programmatic scroll during momentum may be dropped.

## Open items

- **Follow-up (not filed):** the household page and the history panel fail their own
  re-read silently; `HouseholdHistorySheet` keeps the history and says nothing. Saying so is
  a separate change. **Answered by #324** (D-324-2): both screens now show the reload line,
  and the pressed row says what saved.

## Notes from later issues

- _#338, D-338-2, D-338-5:_ D-315-1's measure is refined: a commit's line holds on one scroller share a frame (the scroll before the commit plus their own changes), capped at the scroller's end. Known limit 2's clamp part is answered; the unheld row-to-sentence change above the view stays (D-338-14).
- _#349, D-349-1:_ the row-to-sentence change left open by D-338-14 is now held when a line changes in the same commit. Known limit 1 stands (a row saved earlier has no sentence and is not held); limit 2 stands for any other change above the view.
