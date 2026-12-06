# #304 · An amendment keeps its place

- **Status:** In progress (branch `fix/304-amend-keeps-place`, PR pending). Slice 2 of the
  #301/#304 plan, on top of #301 (slice 1) and #300.
- **Phase:** 7 - Hardening
- **Depends on:** #301, #300

## Task

Saving an amendment re-read the list it was made from: on All records a request per 250
loaded rows, a race with Show more, and a list that could restart at page 1. The server's
`PATCH /visits/{id}` answer now replaces the record where it stands. UI and tests only: no
contract, schema or server change.

## Decisions

- **D-304-1 · An amendment does not re-read its list.** The `PATCH` answer replaces the
  record, and the identity sent goes onto every loaded record of that household. Pages,
  order and place are kept. Applies to Records, All records, Team records and a session's
  records; the block screen still re-reads its block. Refines D-257-6 and D-257-7. _Why:_ a
  re-read of the loaded window costs a request per 250 rows and races Show more (D-257-5).
- **D-304-2 · A record its list's filters no longer take leaves, with "Amended. It no
  longer matches these filters." in its place, taking its focus (owner, 2026-12-04, Q1
  (a)).** _(Extended by D-317-2: a re-sent pick says "Amended. It is not among these records.")_ Only the fields an amend changes count: interest, religion, and the search over
  name and contact. A server filter's drop lowers `total` (D-257-6 offsets); a search's
  does not, as the server still has the record. _Why:_ one rule for every row a change takes
  off a list (D-300-2); the list keeps meaning what its filters say.
- **D-304-3 · The patch is newer than any read out.** It bumps the generation and ends the
  busy state. A first-page read still out at the save (pick, reload or retry) is not patched
  over: it is sent again, see D-304-11. Extends D-257-7 and D-246-8.
- **D-304-4 · Focus.** Amend notes its press and clears the sentence (D-300-5). The sheet
  names the sentence as `returnFocus` (D-300-6). A kept row gets D-90-9's return to Amend,
  also when Records' sort moves it, and is brought clear of the nav (D-304-13).
- **D-304-5 · `onSaved(amended)` carries `{ visit, identity }`.** The identity is what
  `diffVisit` sent, merged only where set (D-07-1; none for outcome-only, D-289-5).
  `OwnRecords` takes its parent's `useLeftRow` and returns `gone` from `onAmended`.
- **D-304-6 · Vitest per screen; no new E2E (D-37-6).** The sheet's close-to-sentence path
  is `useModal`'s `returnFocus`, which #300's `teams.spec` line guards (D-300-15).

Builder's decisions:

- **D-304-7 · `patched(held, change)` in `held.ts`.** Applies a change to ready data. It
  clears "Loaded." (D-301-5) and keeps a failed reload's line: an amend is not a read, so
  it does not prove the failure over. On a state that is not ready it does nothing.
- **D-304-8 · Records and All records read the current list from a ref set in a layout
  effect.** _Why:_ the sheet's save closes over the render the sheet opened in. The poll
  test sits at the end of `admin-records.test.tsx` (R-214, D-221-3).
- **D-304-9 · A session's records work out `gone` themselves,** and only for a record that
  was in the loaded list; the household comes from `visit.householdId`. _Why:_ a record on
  a page the filters never loaded has no row to replace.
- **D-304-10 · `ListNote` is removed from Team records.** An amend was its only reload, and
  a page failure keeps `PageFailure`.
- **D-304-11 · A first-page read in flight at the save is sent again, not patched over.** It
  goes out with its own stored filters (and view) and its own read kind; no patch, no
  sentence _(amended by D-317-1: one if it lands without the record)_; its failure gets that read's note. Records: every read but a poll (a poll out is
  dropped; the next one reads again). All records: offset 0, and Show more stays "Loading…"
  until it lands. Session records: every read. Team records has no first-page filters. _Why:_
  rows patched under another filter's answer would be thrown away, or draw the wrong
  records. Fixes device check r1's F1. Amends D-304-3.
- **D-304-12 · A Show more page in flight at the save is sent again at the patched
  length,** and the stale page is dropped (All records, `pageOut`). Team records drops the
  page and re-enables Show earlier, as nothing leaves that list. Keeps D-257-5.
- **D-304-13 · `useModal`'s return to the opener counts the bottom scroll margin of its
  scroll target.** The scroll target is `scrollTarget(opener)`: the nearest
  `[data-scroll-together]` ancestor, else the opener. It is out of view when its box passes
  `innerHeight` minus its computed `scroll-margin-bottom`, so a target with `scroll-clear-*`
  is brought clear of the nav, and a nearest scroll moves it, not the opener. Only the
  bottom: the top margin is a constant the sync row needs even when it is not pinned, so
  counting it would jump the page. An opener with no such ancestor behaves as before.
  Refines D-90-9.
- **D-304-14 · Records' phone row is the scroll target; its Amend stays a 1px stretched
  link.** The `tr` carries `data-scroll-together` and `scroll-clear-nav-bottom` beside its
  `scroll-clear-list-head`, so a moved row comes clear of the nav as a whole. Amend stays
  `size-px` with its `::after` covering the row: a `size-full` button put its box over the
  row's text, which the large-text layout check reads as a fault (it accepts only the
  stretched-link pattern). Replaces the `size-full scroll-clear-nav` Amend of 89abb30,
  which broke `large-text.spec`'s admin screens. Fixes device check r1's F2.
- **D-304-15 · `EmptyUnderLine`: a sentence drawn above an empty line is scrolled to with
  it.** Records, with its one record gone, draws the sentence over "no records". Both sit
  in one wrapper (`data-scroll-together`, `scroll-clear-nav`), and the sentence's focus
  scroll, or a tapped press's, brings that wrapper into view with a nearest scroll, so the
  empty line is in view at any text size. This replaces the fixed-height
  `scroll-clear-nav-empty` (5 chrome-rem), which fell short of the card at 32px (R3).

## How existing decisions are handled

| Decision          | Handling                                                                                | By                |
| ----------------- | --------------------------------------------------------------------------------------- | ----------------- |
| D-257-6, D-257-7  | Refined: no reload after an amend; the patch is the newest "read"                       | D-304-1, D-304-3  |
| D-246-8           | Refined: a first-page read out at an amend is sent again                                | D-304-3, D-304-11 |
| D-301-5           | Refined: "Loaded." clears on an amend                                                   | D-304-7           |
| D-301-10          | Team records and a session's records have no amend reload line any more                 | D-304-1, D-304-10 |
| D-300-14          | Answered: amendments that drop their row leave with a sentence                          | D-304-2           |
| D-300-2, D-300-6  | Extended: `AmendVisitSheet` on Records, All records and `OwnRecords` names the sentence | D-304-4           |
| D-90-9            | Refined: the return counts the opener's bottom scroll margin                            | D-304-13          |
| D-304-11, D-304-2 | Amended and extended: a re-sent read's missing record leaves a sentence; a pick's words | D-317-1, D-317-2  |

## Evidence

- Coverage run 354 files, 6768 tests. E2E 59 passed on both phones, and 19 wide-screens on
  desktop.
- Two reviews and two device checks. Round 1 found a filter change caught by an amend (F1)
  and the moved row's Amend under the nav on phones (F2). Round 2 passed: F1 fixed on both
  phones (5 cases each); F2 flush with the nav; 38 Cancel readings with return focus by key
  regressed nowhere; a Show more in flight across an amend re-sent at the right offset, 8 of 8. Round 1 also passed page 2 of All records 12/12, Team records 8/8, a religion change
  16/16, identity 4/4 and an offline save.
- The last round (d4753de: D-304-13's bottom-only margin, a test for a failed re-issued read
  on Records, D-304-15) has its device check **pending**.

## Known limits

- All records: after a religion change the displayed total is high by the household's
  unloaded records until the next page answers. The offset stays right.
- A Records search hides every row of a household while one sentence is said.
- On All records, when the interest filter takes a household's newest loaded record, the
  group moves to where its next record falls, and the sentence moves with it.
- A poll answer set in the same frame as the patch can be lost until the next poll.
- ~~After a filter change, if the re-sent read no longer has the amended record, it leaves with
  no sentence and focus falls to `<body>` (filter-driven; dev did the same).~~ Closed by
  D-317-1 (#317).
- Desktop at 1024 with a scrollbar: a moved row's foot is clipped 9px at the bottom edge.
  An opener under the sticky table head stays as before.
- iPhone All records on interest: the list shrank from 100 to 32 rows and the page moved
  +296px (a filter change, not the amend).
- After an iPhone tap a kept amend leaves focus on `<body>` (D-90-9's tap limit, older).
- Show more's count can run one high after a religion change until the next page.

## Relies on

D-07-1, D-37-6, D-90-9, D-221-3, D-246-8, D-257-5, D-257-6, D-257-7, D-289-5, D-300-2,
D-300-5, D-300-6, D-300-15, D-301-5.

## Open questions

None. D-304-2's words, "Amended. It no longer matches these filters.", are the ones the owner chose with the ruling (2026-12-04).
