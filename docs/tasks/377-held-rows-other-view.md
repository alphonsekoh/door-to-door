# #377, #380 · Held rows are not shown as the tab, view or scope just chosen

- **Status:** In progress (PR #388, branch `fix/377-380-stale-rows-held-view`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #301, #371, #376

## Task

While another tab, view or scope was being read, the rows of the one left showed under the new
label, with its controls: the admin Follow-up list and the member's Follow-ups screen on Back or
Forward, a member's session records on a plain tap of Me / My team. The Follow-ups screen also
said the reached view's empty line over the left view's answer (#380). UI and tests only; no
contract, schema or server change. One file for both issues; the IDs take #377.

## Decisions

All are the builder's, not put to the owner, except the admin list's part of D-377-2.

- **D-377-1 · While the held rows were read for another tab, view or scope, they are drawn as
  that one's but `invisible` and `aria-hidden`, until the chosen one's read lands.** So are the
  "All N are shown." and "Showing the first N" lines and Show more, which is also disabled.
  Refines D-301-15 and D-301-2: a pick still holds the rows, but these are out of sight and
  reach. A filter change still shows the old rows (D-246-8, D-363-12). _Why:_ they are not the
  chosen list's rows, and their buttons must not be pressed as if they were; keeping their room
  stops the page jumping (D-376-2).
- **D-377-2 · While another tab's, view's or scope's read is out, the old empty line is never
  seen or read. The admin Follow-up list removes its box and keeps no blank space** _(owner,
  2026-12-24)_**; the member's Follow-ups screen and session records hide it with its room kept.**
  The admin list follows D-371-4 unchanged, which answers the question D-376-2 left to the owner.
  The Follow-ups screen extends D-376-2. This PR first kept the admin box's room too; the owner
  ruled against it. Rows held on the admin list still keep their room (D-377-1).
- **D-377-3 · The Follow-ups screen stores the `view` its rows were read for in the same
  `answered()` update as the rows.** _Why:_ D-371-2.
- **D-377-4 · On both follow-up screens, a change that saves after the tab, view or filter
  changed re-reads what is chosen now,** through a ref to the newest reload set in a layout
  effect. Applies D-304-8's pattern. _Why:_ the save calls back into the render it began in, so
  it read the list left, and under D-377-1 that answer would stay hidden.
- **D-377-5 · On both follow-up screens, any failed read while the held rows are another tab's
  or view's counts as a failed pick,** so the alert takes the list's place. Refines D-301-2's
  reload rule. _Why:_ a reload's failure keeps the rows, and here they are hidden: the list
  would be blank.
- **D-377-6 · Session records' block picker is built from every record read since the screen
  opened, filtered or not.** My team offers all of those blocks; Me offers those of records read
  under Me or recorded by the viewer, plus the block selected. **Supersedes D-376-4 in part**
  (the blocks picker) and drops the picker's unfiltered check in D-376-1. _Why:_ only an
  unfiltered read used to set it, so a toggle with a filter set kept the other scope's blocks.
- **D-377-7 · The team note goes with the rows held, and is hidden with its room kept when they
  are the team's under Me; after a failed pick it follows the scope chosen.** _Why:_ the note
  describes the rows; after a failed pick none are drawn.
- **D-377-8 · Vitest only, no new E2E spec.** _Why:_ D-371-6.
- **D-377-9 · On both follow-up screens, a change that saves once another tab or view is chosen
  records no sentence for its row.** Refines D-300-2. _Why:_ the sentence is never drawn there,
  but under D-377-1 the held row is still found, so its keep-still (D-300-20) switched scroll
  anchoring off and nothing switched it back on. No wording a user sees changes.

## Relies on

D-246-8, D-300-2 (refined), D-300-20, D-301-2 (refined), D-301-15 (refined), D-304-3, D-304-8,
D-363-11, D-363-13, D-371-2, D-371-4 (applied), D-371-6, D-376-1 (refined), D-376-2 (extended),
D-376-4 (superseded in part).

## Known tradeoffs

The PR's, not owner-approved:

- The block picker only grows while the screen is open.
- With a filter set, a block only a teammate worked can be missing from My team's picker until a
  read includes it.

Read from the code, not measured:

- Toggling from Me to My team reserves no room for the team note, so it pushes the list down when
  the read lands.
- D-377-5 compares the tab or view only. If a save lands after a filter change and its re-read
  fails before the filter's own read lands, the old filter's rows stay under "What is shown may
  be out of date.".

## Verification

From the PR: Vitest, lint, typecheck and format pass. Not run: the E2E suite, coverage thresholds,
and a real browser except for D-377-9 below; the blank list and the picker are tested in jsdom only.

D-377-9, in the production build on Playwright's Chromium (Pixel 5) and WebKit (iPhone 13), with
a throwaway spec: before the fix `overflow-anchor` stayed `none` on both screens after the
reached list loaded; after it, it is unset throughout.

## Open questions

None. Whether the admin Follow-up list keeps its empty box's room on Back or Forward (asked in
D-376-2) was answered by the owner on 2026-12-24: it does not (D-377-2).
