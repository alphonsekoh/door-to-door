# #371 · An emptied filtered list does not say nothing is recorded while its read is out

- **Status:** In progress (branch `fix/371-empty-line-held`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #74, #246, #301, #363, #365

## Task

While a pick's read is out, Records, All records, Needs a return visit and the Follow-up list
keep the rows they hold but chose the empty line from the filters chosen now. Pressing Clear
filters, or choosing a filter's "any" option, on an empty filtered list said the whole list was
empty for as long as the read was out (about 3 s on a throttled line), even with records. The
line now follows what the held rows were read for. UI and tests only; no contract, schema or
server change.

## Decisions

- **D-371-1 - A list says its whole-list empty line only when the rows held were read
  unfiltered and no filter is chosen now; otherwise "Nothing here matches those filters."**
  The rule is `wholeListEmpty(readFiltered, filteredNow)` in `src/lib/lists/whole-list-empty.ts`.
  **Refines D-74-57, D-246-7 and D-363-11.** _Why:_ a filtered read says nothing about the
  whole list, while an unfiltered empty read makes any filter empty, so setting a filter on a
  truly empty list still says "Nothing matches" at once, as before.
  - **Rejected:** showing no line until the rows land (the issue's alternative). It moves the
    list twice (the box goes, then the rows come), against D-365-5's "the press moves nothing".
  - **Trade-off** _(owner default)_: "Filters cleared." sits above "Nothing here matches those
    filters." while every filter reads "any", until the read lands. Clearing a filter on a truly
    empty list shows the matches line until the read lands, then the whole-list line (on To
    review the box grows 66 to 118px as it lands).
  - _Applied to a member's session records by D-376-1._
- **D-371-2 - What the rows were read for is stored in the same state update as the rows.**
  _Why:_ the two cannot disagree. Per screen:
  - Records: `hasServerFilter`.
  - All records: `toHistorySearch(...) !== ""`; a Show more page and `patched` keep it.
  - Needs a return visit: `hasAttentionFilter(current, "")`; the Include medium toggle widens
    the list and is not a filter (D-246-7).
  - Follow-up list: the `tab` and `filtered` the rows were read for.
  - The current side uses the same predicate.
- **D-371-3 - Client-side search terms** (Records' and Needs a return visit's `q`) **keep using
  the current term.** _Why:_ they run over the held rows at once, so the current term is already
  true of them.
- **D-371-4 - Follow-up list, Back or Forward: while the held rows' tab differs from the tab
  shown, no empty line is drawn until that tab's read lands.** Sits next to D-301-15 (the tab is
  a pick and keeps the old tab's rows). _Why:_ neither the left tab's line nor the matches line
  is true of the tab shown, and a tab click already shows "Loading...". The first build showed
  the left tab's line (e.g. "Nothing has been dismissed." under To review), found in the device
  check.
  - _Applied to a member's session records by D-376-2, which keeps the hidden line's room
    (`invisible`, `aria-hidden`) instead of removing the box._
  - _Narrowed by D-377-2:_ this list now keeps the hidden line's room too (owner not yet asked).
- **D-371-5 - Unchanged:** the `ClearFilters` button's `filtered` (current filters),
  "Filters cleared." (D-365-10), what each screen clears (D-365-8), the rows-held behaviour
  (D-246-8, D-301), and the `pickFailed` path, which still hides the list's place.
- **D-371-6 - Vitest only, no new E2E spec.** _Why:_ D-365-9; the check is the line shown while
  a read is out, which the component tests hold with a pending read.

## Relies on

D-74-57 (refined), D-246-7 (refined), D-246-8, D-301-15, D-363-11 (refined), D-365-5, D-365-8,
D-365-9, D-365-10.

## Device results

Production builds, branch vs dev; Pixel 5, iPhone 13, desktop 1280, planner 1024, iPad
landscape; reads delayed 3 s.

- Dev showed the whole-list line for about 3 s on all four screens. The branch never did.
- Empty box heights held at 66px on the branch, where dev grew to 90, 118 and 142px.
- At 32px text on Pixel, All records scrolled to the bottom: dev clamped scrollY 783 to 735 and
  "Filters cleared." dropped 48px on screen; the branch moved nothing.
- The planner-width clamps #365 saw with a session filter set still happen on both builds. They
  come from the team select leaving, not from the line.

## Known limits

Same on dev, not in this PR:

- A member's Session records (`src/components/sessions/session-records.tsx`) has the same
  pattern: "You recorded nothing in this session." shows while an "Any interest" read is out.
  Fixed by #376.
- On the Follow-up list, Back or Forward draws the old tab's notes with the new tab's controls
  until the read lands. Fixed by #377 (D-377-1).
- `/history`'s address is normalised before the screen reads it, so a raw dropped date cannot
  make All records' two predicates differ (reviewer's note).

## Open questions

None.
