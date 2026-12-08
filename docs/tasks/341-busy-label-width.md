# #341 · A busy label narrower than its idle one reflows the row before it leaves

- **Status:** Done on dev (branch `fix/341-busy-label-width`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #136, #196, #214, #233, #330, #332

## Task

Pressing a button whose busy words are narrower than its idle ones (Mark done to "Saving…")
shrank the button, so its row reflowed before `leave()` read the tap (#332). On Follow-ups at
the page end the row lost 52px and the row above's Remove from list ended under the thumb.
UI logic and tests only (`src/components/ui/busy-label.tsx`, 40 call sites,
`src/components/busy-labels.test.ts`); `openapi.yaml`, schema and server are untouched.

Choices C1 to C4 below were taken as defaults by the orchestrator and are **open to the
owner**.

## Decisions

- **D-341-1 · A busy button keeps one footprint: the larger of its idle and busy words, in
  width and line count, from its first render.** _Why:_ a press must move nothing. #332 reads
  the tap at `leave()` and D-330-5 rejects a press-time baseline, so the fix is that nothing
  moves before it. Refines D-136-4 from height to width; answers #332's Known limit
  "Saving... shrinks the last row".
- **D-341-2 · `BusyLabel({ busy, label, busyLabel, children, className })` does it on the
  existing `hold-text` utility; no new CSS (D-111-5, D-111-10).** The held cell takes the
  larger width and line count of the two labels, with `items-center` so the words shown are
  centred vertically. _Why:_ `hold-text` already draws the other words in a hidden `::after`
  (D-136-4, D-196-22). Its CSS comment now says "As wide and as tall as...".
- **D-341-3 · One accessible name, the words shown; `children` are sr-only words after the idle
  words and are never held.** _Why:_ the held copy is CSS only (`visibility: hidden`), so
  no `textContent` or screen reader reads it; Undo's "marking the follow-up done" belongs to
  the idle name only.
- **D-341-4 · The same elements in both states.** _Why:_ a remounted button loses focus
  (#214, #233, D-233-9).
- **D-341-5 · Undo passes `justify-items-start text-start`.** "Undo" hugs its sentence and
  "Undoing..." grows to the right. _Why:_ centred in the wider cell, the idle word floated
  away from the sentence it ends (owner's call after the device check).
- **D-341-6 · The two "Add to {title}" retry buttons use `wrap-anywhere`, not `break-words`.**
  _Why:_ a long word does not break inside the grid's auto column under `break-words`.
  The half-added alert above them (`partialSaid` in both sheets), which names the same title,
  takes `wrap-anywhere` too. It had no wrapping class since #239, so a long one-word title ran
  out of its box and widened the sheet by 190-262px at 32px; found by the fix round's recheck.
- **D-341-7 · A source guard, `src/components/busy-labels.test.ts`, fails on any bare busy
  ternary whose branch is a string ending in "..." (backticks included).** Two non-buttons
  are allowed: create-session-form's blocker note and unit-list's chip. It also checks
  `hold-text` keeps `content: attr(data-hold)` and `visibility: hidden`. _Why:_ jsdom loads
  no CSS, and a new inline swap would bring the bug back. Blind spots: a second-branch busy
  word, a template built elsewhere, a busy word in a constant.
- **D-341-8 · C1: the larger footprint at rest is accepted.** Refresh is about 28px wider at
  16px (71.5 to 99.9) and 50px at 32px; Undo 44 to 76 at 16px and 88 to 141 at 32px; member
  detail's per-sign-in Sign out 88 to 98 tall at 32px on 320 wide. On Home at 320 wide with a
  short title Refresh no longer fits beside it, so the page grows 29px at rest, which dev did
  on the press. _Why:_ the alternative, measuring from the press, is what D-330-5 rejected.
- **D-341-9 · C2: all 40 sites in one PR.** _Why:_ one rule, one guard; a partial swap would
  leave the guard an allow-list of bugs.
- **D-341-10 · C3: no E2E (D-37-6, D-233-10, D-332-8).** _Why:_ jsdom sees the tree and the
  guard sees the source; the device check measured the engines.
- **D-341-11 · C4: the page-end cap stays as D-330-7 has it.** _Why:_ this issue removes the
  early reflow only; reserving blank space at the foot is D-330-7's own open choice.

## How existing decisions are handled

| Decision                  | Handling                                                        | By               |
| ------------------------- | --------------------------------------------------------------- | ---------------- |
| D-136-4, D-196-22         | Refined: `hold-text` holds width and lines too, not only height | D-341-1, D-341-2 |
| D-330-5                   | Applied: no press-time baseline; nothing moves before `leave()` | D-341-1          |
| D-330-7                   | Applied unchanged: the page-foot shortfall remains              | D-341-11         |
| D-214-3, D-233-3, D-233-9 | Applied: focus and the same elements across the swap            | D-341-4          |
| #332 Known limit "Saving" | Answered by #341                                                | D-341-1          |
| D-111-5, D-111-10         | Applied: no new CSS                                             | D-341-2          |

## Evidence

- Gates: 366 files, 7141 tests under coverage; lint, typecheck and format clean. Linux E2E on
  57ef8b7 (dev c80fffe): 251 passed, 42 skipped, 0 failed; rerun after dev a55522d was merged
  in, with the alert class: 251 passed, 42 skipped, 0 failed on 251c130 (gates: 366 files, 7171 tests).
- Review: passed. All 40 sites' words and flags match the old ternaries; no three-state
  button lost. Should-fixes (`wrap-anywhere`, `items-center`) and nits (Undo's start
  alignment, the guard's backticks, the CSS comment) done.
- Bite proofs: the plan's 8 (holding its own words; dropping `hold-text`; a real hidden span;
  different trees across the swap; children while busy; reverting a site; the guard regex;
  `visibility: hidden` dropped), plus dropping `items-center`, Undo's start alignment and the
  guard's backticks.
- Device check, production builds, dev c80fffe against the branch, Pixel 5 and iPhone 13,
  16/32px, 320/375/390 wide:
  - no busy press moved its button, row or sheet bar: 0px on every press checked (Mark done on
    Follow-ups and Home, Remove from list, Withdraw, Add to list, session households' Remove,
    Add 1 household, Amend's Save changes, Records' Save, Undo on the record form and Records,
    Refresh, Sign out other devices, Sign in, Google). On dev: Follow-ups' Mark done 113 to
    97px wide and its row -52px tall; Refresh 71.5 to 100; Undo 44 to 76; Google's G shifted
    4.7px;
  - the k-foot repro: the row keeps 286px through the press, the scroll is kept, and #332
    reads the true tap (162.7; dev's misread was 214.6);
  - one name, the words shown, on both engines (Playwright aria snapshot, Chromium AX tree);
  - focus by key identical to dev, 16 of 16; no overflow in 176 screen visits; 173 E2E specs
    passed on both phones;
  - the fix round's recheck (57ef8b7, both phones, 32px, 320 and device width): "Working..."
    in a wrapping ConfirmDialog 0 to 0.5px from centre (was 26.5 above); member detail's Sign
    out centred at rest; Undo starts at its button's left edge (0px inset; Records at 32px on
    the text column, x 57); "Add to TampinesCentralFollowUpsDecember" breaks inside the button
    at 320 wide (3 lines, ends at 284 of 288) with no sideways scroll; Mark done, Refresh and
    Google unchanged in size and through a press.

## Known limits

- **The page foot (D-330-7).** At 16px at the page end the row above's Remove from list is
  still under the thumb, as on dev.
- Not checked: VoiceOver or TalkBack, real hardware, `prefers-contrast: more`, and Show more
  (n of m), which needs more than 50 rows.
- A Chromium 32px/320 ConfirmDialog confirm tap scrolls its body 25px, as on dev.
- The guard's blind spots (D-341-7).

## Relies on

D-111-5, D-111-10, D-136-4, D-196-22, D-214-3, D-233-3, D-233-9, D-330-5, D-330-7, D-332-2.

## Open items

- **For the owner (defaults taken, work not stopped):** C1 (D-341-8: the larger footprint at
  rest), C2 (D-341-9), C3 (D-341-10), C4 (D-341-11).

## Open questions

None.
