# #351 · Needs a return visit and the planner's picker: a sort change jumped the page too

- **Status:** Done on dev (branch `fix/351-other-sorts`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #342, #331, #283, #246

## Task

#342 brought Records' new first row into view after a sort. Needs a return visit (sorted on
the server) and the planner's household picker (sorted on the device) sort on demand too and
jumped: to the page's top, by thousands of pixels, or left the first row under the head. On
phones, Needs a return visit's "Longest waiting first" removes itself on press and focus
falls to `<body>`. UI and `src/lib` only; `openapi.yaml`, schema and server are untouched,
and Records is not (its sort-only read is #352).

Measured on dev d639c75:

- Needs a return visit: the new order arrives 40-200ms after the press. Desktop stays on a
  stale slice or goes to the top (568 to 0; 1239 to 1605 with 80 rows); iPad moves on every
  sort. On phones the cards rise 60px (152 at 32px).
- Picker, sorted on the device: Last visit sends the page to the top (839 to 0 on desktop);
  iPad at 20px, Door down/up jumped +2860px; in Add households 938 to 0. Phones have no
  picker sort control (D-283-17).

Choices 1 to 4 under Open items were taken as defaults by the orchestrator and are **open to
the owner**.

## Decisions

- **D-351-1 · Both lists jump, so both get #342's rule: a change of the order brings the new
  first row into view.** _Why:_ measured jumps of 0 to 2860px, to the top, or the first row
  left under the head; "stays" is the outcome D-342-1 rejected.
- **D-351-2 · A list sorted on the server brings its first row into view when the answer
  lands, not at the press. Refines D-342-3.** `HoldReorder`'s `order` is the order of the
  rows drawn, stored with each answer (`Page.sort`), not the address's. Until the answer the
  old rows stay (D-246-8), the heads show the new sort, Show more reads "Loading..."
  (D-246-12) and anchoring stays on. The row is brought into view from the snapshot's scroll
  (D-342-6). _Why:_ at the press the rows have not moved; holding there would scroll to the
  old first row.
- **D-351-3 · A sort undone before its answer moves nothing; of two quick sorts only the
  newest answer scrolls.** _Why:_ D-246-8; the drawn order is what counts. A failed read
  scrolls nothing (the alert replaces the table, D-301-2).
- **D-351-4 · The answer brings the first row into view even if the admin scrolled while it
  was out.** **Open to the owner.** _Why:_ D-342-2, "whatever made it"; the wait is short.
  The alternative is D-301-23's "unless the member scrolled since the press".
- **D-351-5 · Needs a return visit's row sentence already goes in the press's commit
  (`show()` clears it); no change, pinned by a test.** _Applies D-342-5, D-300-2._
- **D-351-6 · On cards, "Longest waiting first" is replaced by "Sorted by longest waiting.",
  which takes focus by key.** A plain span, no role; it goes with the next block, toggle,
  search, sort or Clear filters and stays through the answer, Show more, Add to list's
  reload, Try again and the panel's re-read. **Open to the owner** (the words). _Why:_
  measured, focus fell to `<body>`. _Applies D-342-7, D-233-6, D-300-9._
- **D-351-7 · Needs a return visit's row carries `scroll-clear-nav-bottom`.** _Why:_ the
  first card brought into view ends clear of the nav. _Applies D-304-14._
- **D-351-8 · The picker opts in with `still={false}`; its rows, and in Door order its block
  headings, are marked, and the first heading is what comes into view.** **Open to the
  owner.** _Why:_ the first household under the sticky head with its heading hidden is not
  the order's first row. The `thead` is never remounted, so head buttons keep focus
  (D-283-14, D-342-8).
- **D-351-9 · The order branch measures what `nearest` would in a sheet's body too (`roomOf`
  in `src/lib/hold-still.ts`): the row's scroll margins plus the body's edges and scroll
  padding. Refines D-342-4.** On the page it equals the old numbers. _Why:_ Add households
  puts the picker in a sheet whose head sticks and whose actions are docked; it resolves
  #342's sheet-body known limit. The poll branch and `HoldStill` keep `clearanceOf`.
- **D-351-10 · An order change from an empty list scrolls nothing.** _Why:_ no first row to
  find a scroller from; the picker's Show all from "No household matches" reaches it.
- **D-351-11 · The picker's Show all, which resets the sort (D-283-17), brings the first row
  into view.** **Open to the owner.** _Applies D-342-2._
- **D-351-12 · Heads keep focus; nothing is given back after a tap.** _Applies D-342-8,
  D-208-3._
- **D-351-13 · No E2E; Records out of scope.** _Why:_ D-342-9, D-331-13, D-37-6 (order is DOM
  order, which jsdom sees; the device check covered layout); Records is #352.

## How existing decisions are handled

| Decision                  | Handling                                                                         | By                |
| ------------------------- | -------------------------------------------------------------------------------- | ----------------- |
| D-342-3                   | Refined: `order` is the order drawn, so a server-sorted list fires at the answer | D-351-2           |
| D-342-4                   | Refined: `roomOf` also counts a sheet body's edges and padding                   | D-351-9           |
| D-342-1, D-342-2          | Applied to two more lists                                                        | D-351-1, D-351-11 |
| D-342-5, D-342-7, D-342-8 | Applied                                                                          | D-351-5, -6, -12  |
| D-331-12                  | Stands for polls: neither list polls (`still={false}`)                           | D-351-8           |
| D-246-8, D-246-12         | Applied: old rows stay until the answer                                          | D-351-2, D-351-3  |
| D-301-23                  | Alternative not taken (open to the owner)                                        | D-351-4           |
| D-304-14                  | Applied                                                                          | D-351-7           |

## Evidence

- Gates: 367 files, 7265 tests under coverage; lint, typecheck and format clean. Linux
  container E2E on e76b7d5 (dev d639c75): 251 passed, 42 skipped, 0 failed.
- Review passed; should-fix done (the `order` prop's comment: "the order the rows are drawn
  in"); test nits done.
- Bite proofs: the builder's 8, plus the `said` reset and `order={filters.sort}` from the fix
  round.
- Device check (production builds against the planner's dev numbers; desktop 1280, iPad
  sideways, Pixel 5, iPhone 13):
  - Needs a return visit: desktop 16px every sort 568 to 367, first row -1px under the pinned
    head (dev stayed or jumped to 0); 20px 794 to 444; 80 rows 1239 to 367 (dev +366); iPad
    WebKit's in-commit move undone (586 to 366, then a 1px settle as on Records); iPad 20px
    835 to 444 (dev +209).
  - A slow answer (1.5s): nothing moves at the press; the first row comes into view when the
    answer lands. A second sort inside 400ms gives one scroll; an undone sort gives none.
  - A failed read: no sort scroll (the shorter alert page snaps up). Back/Forward and a deep
    link are fine.
  - Phones: the words shown, focus and a ring by key; an iPhone tap gives no focus; a Pixel
    tap focuses without a ring; the first card clears the nav or banner; cards rise 28px
    instead of 60.
  - Picker: every sort on the page and in the sheet lands the first row or heading under the
    head; iPad 20px Door 1507 to 794 (dev +2860); the sheet's docked bar covers nothing; Show
    all fine.
  - Regressions: #342's Records numbers and #331's hold identical; no errors.

## Known limits

- On a slow network an admin can save Add to list while a sort is pending. Its reload
  supersedes the pick and lands the new order together with a row sentence placed at its old
  index, and the parent's keep-still wins. Not a regression.
- A failed sort read drops the head's focus offline, as in #342. Pre-existing.
- Phones have no picker sort (D-283-17); only Needs a return visit's card line applies there.
- Not checked: real hardware.

## Relies on

D-342-1, D-342-2, D-342-4, D-342-5, D-342-6, D-342-7, D-342-8, D-342-9, D-331-5, D-331-12,
D-246-8, D-246-12, D-283-14, D-283-17, D-283-18, D-283-19, D-283-21, D-304-14, D-301-2,
D-301-23, D-233-6, D-300-2, D-300-9, D-208-3.

## Open items

- **For the owner (defaults taken, work not stopped):**
  1. D-351-4: the answer brings the first row into view even if the admin scrolled during the
     wait (D-342-2), not D-301-23's "unless scrolled since the press".
  2. D-351-6: the words "Sorted by longest waiting." on cards.
  3. D-351-11: the picker's Show all brings the first row into view.
  4. D-351-8: in Door order, the first block's heading comes into view.
- Offered, not filed: the picker's Show all removes its own line, so focus falls to the page;
  an iPad tap on a planner head focuses the `tabIndex=-1` fieldset. Both happen on dev today.

## Open questions

None.
