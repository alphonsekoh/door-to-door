# #376 · A member's session records do not say nothing was recorded while a read is out

- **Status:** In progress (branch `fix/376-session-records-empty-line`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #74, #304, #317, #371

## Task

A member's session records (`/history/<session>`) keep the old pick's rows while a new read
(`/api/history/mine`) is out, but chose the empty line from the filters and scope chosen now.
Choosing Any interest or All blocks after a filter emptied the list said "You recorded nothing in
this session." until the read landed, even with records (16 in the device check). The own/team
toggle, which is in the address so Back and Forward reach it, did the same with "Neither you nor
your team recorded anything in this session.". On dev, a toggle from an own list filtered to High
to team also said "Nothing here matches those filters." though the team had a High record.
Extends #371 to this screen. UI and tests only; no contract, schema or server change.

## Decisions

- **D-376-1 - Filters follow D-371-1: a whole-list line shows only when the held rows were read
  unfiltered and no filter is chosen now; otherwise "Nothing here matches those filters.".** It
  uses `wholeListEmpty`. One local `narrowedBy(filters)` serves the stored side, the chosen-now
  side and the blocks picker's unfiltered check. _Why:_ D-371-2's same-predicate rule: the sides
  cannot drift. _Refined by D-377-6:_ the picker no longer has an unfiltered check.
- **D-376-2 - Scope follows D-371-4: while the held rows were read for the other scope, no line
  is seen or read until that read lands; the box keeps its room.** The box still draws the held
  rows' own line, `invisible` and `aria-hidden="true"`. _Why:_ a scope is another list, like a
  Follow-up list tab, and neither scope's line is true of the other. Removing the box shrank the
  page at the largest text: on Pixel 5 at 32px, toggling from a scrolled team view moved the
  toggle just tapped 335px for the length of the read, then snapped back (dev moved it 109px
  once).
  - **Refines D-371-4 for this screen.** The admin Follow-up list still removes its line on Back
    or Forward, so the two differ. **Flagged for the owner:** should the Follow-up list keep its
    room too? Not changed here. _Answered by the owner, 2026-12-24: no, it removes
    the box (D-377-2)._
- **D-376-3 - What the rows were read for (`scope`, `filtered`) is stored in the same
  `answered()` update as the rows.** An amendment's patch spreads the data, so both survive. A
  re-send stores the re-sent read's own values. _Why:_ D-371-2; the two cannot disagree.
- **D-376-4 - Unchanged:** the rows-held behaviour, ~~the blocks picker,~~ the toggle, `pickFailed`
  and the left-row sentences (D-304-2, D-317-5). _The blocks picker: Superseded by D-377-6. The
  rows held: refined by D-377-1, hidden while they are the other scope's._
- **D-376-5 - Vitest only, no new E2E spec.** _Why:_ D-371-6; the check is the line shown while
  a read is out, which the component tests hold with a pending read.

## Relies on

D-74-57 (refined), D-304-2, D-317-5, D-371-1 (applied), D-371-2, D-371-4 (refined), D-371-6.

## Device results

Production builds, branch vs dev; Pixel 5, iPhone 13, desktop 1280; the read delayed 3 s.

- Every false line above was replaced by the matches line or no line.
- Box heights held at 66px for filters.
- Amend, toggle, 44px targets, no sideways overflow at 320px with 32px text and no console errors
  all passed. Nearby E2E specs: 65 passed.
- A re-check of the jump after the room-keeping change (D-376-2) was running at writing; its
  numbers are in the PR.

## Known limits

Same on dev, not in this PR. **All addressed by #377** (D-377-1, D-377-2, D-377-6, D-377-7):

- While the other scope's read is out, its rows stay under the new label, e.g. alice's team rows
  under "Me".
- The team note follows the scope chosen now.
- After a toggle with a block filter set, the picker keeps the other scope's blocks.
- These mirror #377 on the admin Follow-up list.
- The member's Follow-ups screen (`src/components/follow-ups/follow-ups-screen.tsx`, ~line 174)
  picks its empty line from the current view on Back or Forward (builder's sweep). Not fixed.

## Open questions

None. Whether the admin Follow-up list keeps its box's room on Back or Forward, as this screen
does (D-376-2), was answered by the owner on 2026-12-24: it does not (D-377-2).
