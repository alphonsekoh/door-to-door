# #342 · Changing the sort on Records can jump the page away from where the admin was

- **Status:** Done on dev (branch `fix/342-records-sort-hold`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #301, #315, #317, #331

## Task

A sort press on admin Records re-renders the rows in the new order in its own commit.
`HoldReorder` stands aside for it (D-331-5), so the browser anchors on the row React left in
place and the page follows it: desktop Chromium 672 to 550, iPad WebKit 650 to 528, with the
head unpinned. A sort that moves no row moves nothing, and nothing jumps when the list
starts in view. UI logic and tests only; `openapi.yaml`, schema and server are untouched.

Choices 1 to 3 below were taken as defaults by the orchestrator and are **open to the owner**.

## Decisions

- **D-342-1 · After the admin's own sort change, the new order's first row is brought into
  view, instant and `nearest`; no place is held. Supersedes D-331-11.** On the table the
  first row then sits right under the sticky head, so the head and its pressed button stay
  put. **Open to the owner.** _Why:_ a sort is a pick, a new question whose rows answer it
  (D-301-2); the server-sorted list reads from its first page (D-283-21, D-246-8); D-301-23
  brings a pick's answer into view the same way. Holding the topmost row (the alternative)
  is today's jump: the page follows that row to its new place.
- **D-342-2 · Any change of the order counts, whatever made it and even when no row moved.**
  **Open to the owner.** _Why:_ one predictable rule; a sort that moves no row still leaves
  the admin looking at the same place only by luck of the data.
- **D-342-3 · `HoldReorder` takes `order`; a change takes the shared anchoring hold (D-315-3)
  before the commit and scrolls the first row into view after it. Refines D-331-4.** The
  order branch runs before, and never falls through to, the poll hold. It does not wait for a
  row's keep-still: it relies on `chooseSort` clearing the row sentence (and #317's pending
  re-send) in the sort's own commit (D-342-5). D-331-5 stands: a sort is still never held as
  a poll. _Why:_ one owner for how this list's order moves the page; two classes holding in
  one commit would race.
- **D-342-4 · `firstRowShift` (`src/lib/lists/reorder.ts`) measures what `nearest` would, from
  the row's own scroll-margin and the scroller's top.** _Why:_ engines that ignore
  scroll-margin on a table row cannot be trusted to `scrollIntoView`, and the hold measures
  its clearance the same way.
- **D-342-5 · A sort press clears the row sentence and a pending re-send in its own commit,
  through one `chooseSort`.** `setFilter`'s key type now excludes `"sort"`, so a later sort
  control cannot bypass it (guarded by tsc, TS2345). _Why:_ a sentence leaving a tick later,
  in the pick's timer, would pull the first row up under the head. Same rule as D-300-2 and
  D-317-5, earlier. Clearing `resent` agrees with D-317-5 and D-301-2; `clearLeft()` is safe
  for focus.
- **D-342-6 · The snapshot records the scroll offset; the first row's box is converted into
  the snapshot's frame (`+ moved`), `firstRowShift` runs there, and the page scrolls
  `shift - moved`.** _Why:_ device must-fix on iPad (WebKit, table): with anchoring off on
  `<body>`, WebKit moves the page itself inside the commit, often to y 0 (R-269). Measuring
  "nearest" from there left the page at the top with the head unpinned. Switching anchoring
  only on `<html>` also worked in probes but was rejected: engine sniffing fights D-315-12.
- **D-342-7 · On phone cards, "Newest first" (which removes itself on press) is replaced by
  "Sorted by newest first.", which takes focus by key.** It is a plain span, no role, with
  focus on the span only (D-233-6, D-300-9); it goes with the admin's next filter, search,
  sort or Clear filters and stays through a poll, reload, amendment or Record. **Open to the
  owner** (the words). _Why:_ the control cannot keep its place when it is the reset and
  leaves; D-233-6, D-300-7 and D-300-18 say a button replaced by a sentence hands focus to
  the sentence. Extends D-283-22 (the line, cards only).
- **D-342-8 · Head buttons keep focus; nothing is given back after a click that focused
  nothing.** _Why:_ D-208-3. The `th` and button are not remounted.
- **D-342-9 · Records alone; no E2E.** _Why:_ D-331-12; D-37-6 and D-331-13 (order is DOM
  order, which jsdom sees, and the device check covered layout). `wide-screens.spec.ts`'s
  Records sort runs at the page top, where nothing moves.

## Notes from later tasks

- **D-342-3, refined by D-351-2:** `order` is the order of the rows drawn, not the order asked
  for; a server-sorted list stores it with each answer, so the branch fires at the answer.
- **D-342-4, refined by D-351-9:** the first row's room is `roomOf`, which also counts a sheet
  body's edges and scroll padding.
- **D-342-9, refined by D-351-13:** Needs a return visit and the planner's picker opt in to
  the order branch too (`still={false}`; D-331-12 stands for polls). Records is still the only
  list that polls.

## How existing decisions are handled

| Decision                   | Handling                                                               | By               |
| -------------------------- | ---------------------------------------------------------------------- | ---------------- |
| D-331-11                   | Superseded: the admin's own sort change brings its first row into view | D-342-1          |
| D-331-4                    | Refined: the order branch does not wait for a keep-still               | D-342-3, D-342-5 |
| D-331-5                    | Applied: a sort is never held as a poll                                | D-342-3          |
| D-331-12                   | Applied: Records alone                                                 | D-342-9          |
| D-301-2, D-301-23          | Applied: a sort is a pick; its answer is brought into view             | D-342-1          |
| D-300-2, D-317-5           | Applied, earlier: the sentence and re-send go in the sort's commit     | D-342-5          |
| D-233-6, D-300-7, D-300-18 | Applied: a leaving button gives focus to its sentence                  | D-342-7          |
| D-315-3, D-315-12          | Applied: shared hold; no engine sniffing                               | D-342-3, D-342-6 |

## Evidence

- Gates on the merged head 477c4bd (dev 29091de): 366 files, 7190 tests; lint, typecheck and format clean. Linux container E2E on 477c4bd: 251 passed, 42 skipped, 0 failed.
- Bite proofs, each failing the named tests: the plan's 10, plus the snapshot-offset
  conversion dropped (D-342-6).
- Device check (production builds, dev c80fffe against the branch):
  - desktop 1280, 16px, Door, Member, Interest and Recorded, by click and key: y 672 to 431,
    first row at 43.5 against the head's bottom at 44.5; nothing moves for 3s; focus stays on
    the head button; the same from rows 6, 15 and 30 and after a held poll (dev: Interest
    672 to 306, Recorded 672 to 245, head unpinned);
  - iPad Pro 11 landscape, 16px, after D-342-6: all four sorts land at y 430-431, first row
    44.5 under the pinned head, by key and tap; the same with 36 records from rows 6, 15 and
    30; from row 2 the page stays at 223; WebKit still moves the page inside the commit and
    the fix scrolls it back;
  - the sentence then a sort: the sentence goes in the sort's own commit (dev's went in a
    separate batch about 10ms later), first row at 44.5;
  - phones (Pixel 5, iPhone 13, 16 and 32px, desktop and iPad cards at 24/32px), "Newest
    first": the words replace the line, take focus with a ring by key, stay in view clear of
    the nav and banner; by tap iPhone and iPad focus nothing, Pixel's words take focus without
    a ring;
  - the page can move above the line on cards when the first card would end under the nav or
    the install banner: iPhone +49px at 16px, +150 to +174px at 32px (dev let the first card
    end under the nav at 32px);
  - left alone: polls (#331's hold still 0px), filters, search, amendments (identical to dev),
    Back/Forward;
  - #331's rig: 92 passed. Full E2E on the build: 251 passed, 0 failed. No errors in 296 runs.
- Not checked: real hardware; the table head at 24px (cards there); the Galaxy Fold in the
  rig (its E2E passed).

## Known limits

- Back/Forward never scrolls: sorts use `replaceState` and a mount takes no snapshot.
- A failed sort read: the alert replaces the table (D-301-2, D-301-23) and the hold has already
  been released; offline, the head's focus drops. Pre-existing, not a regression. _Answered by D-352-1 for
  Records: a sort sends no read._
- If a commit ever changed a `HoldStill` line and the order together, `HoldReorder` would undo
  that line's compensation and the final place would follow the first-row rule.
- The sheet body's clearance is 0 and its ceiling ignores docked actions. Unreachable today
  (D-331-12). _Answered by D-351-9: `roomOf` counts a body's edges and padding._
- On cards the clearance counts the table head, which is not drawn there. Reachable from
  "Newest first", harmless: the first card lands up to 44px lower (88px at 32px).
- A record that arrives between the sort and its pick's answer, sorting first, may land under
  the head (the browser anchors as for any pick).

## Relies on

D-300-2, D-300-5, D-300-6, D-300-7, D-300-18, D-301-2, D-301-23, D-315-3, D-315-12, D-317-5,
D-331-4, D-331-5, D-331-12, D-233-6, D-283-21, D-283-22, D-246-8, D-208-3.

## Open items

- **For the owner (defaults taken, work not stopped):**
  1. D-342-1: option (b), the first row of the new order is brought into view, over holding a
     place. Under holding alone the page keeps its `scrollY` and shows rows k onward.
  2. D-342-2: even a sort that moves no row brings the first row into view.
  3. D-342-7: "Sorted by newest first." replaces "Newest first" on cards.
  4. Offered, not filed: Needs a return visit and the planner's picker (`household-picker.tsx`)
     also sort on demand and were not measured or changed (D-283-17, D-283-21).
  5. Offered, not filed: a sort-only change still sends a read, which fails offline; it could
     skip the read. _Done by D-352-1._

## Open questions

None.
