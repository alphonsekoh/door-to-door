# #324 · The household page and the history panel say nothing when their re-read after a change fails

- **Status:** Done on dev (branch `fix/324-household-reread-line`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #301, #315

## Task

Answers #315's open item. After a follow-up change (Add to list, Suggest, Mark done, Reopen,
Remove, Dismiss, Withdraw, Edit, a privacy action) the household page and the history panel
re-read the unit. If that read failed, both kept what they had and said nothing. Now each
shows #301's reload line with Try again, and the row whose change saved says so. UI and
tests only; `openapi.yaml` is untouched. The issue also listed "a visit amended"; neither
screen has Amend and an amendment never re-reads (D-304-1), so it is out.

Choices A, B and C below were the planner's defaults, taken by the orchestrator and **open
to the owner**.

## Decisions

- **D-324-1 · Both screens hold the unit in `Held<HouseholdHistory>`** with reads `first`,
  `reload` and `retry`; no poll, pick or page. Applies D-301-1 and D-301-2; keeps D-35-9
  ("a failed re-read keeps the unit"), which now also says so. _Why:_ Show earlier visits
  stays the panel's own page (D-160-7, D-160-10).
- **D-324-2 · A failed re-read shows ListNote's line "Could not load this unit. What is
  shown may be out of date." with Try again on the same first-page read.** The lead is the
  first read's sentence through `failureLine` (D-194-2). Extends D-301-4 and D-301-10's
  scope; refines D-315-6 and closes #315's open item. _Why:_ D-213-2.
- **D-324-3 · Placement (choice B, orchestrator, open to the owner).** The line sits just
  above the panel's box: on the page under the header and its `sent` notice; in the history
  panel under the list's `PanelNote`, as two lines with two Try agains, one per read. Both
  are always mounted, with `mb-3` in the sheet only while shown (D-315-20). Extends D-301-19.
  _Why:_ D-301-4's "above the rows, under the controls"; a merged sentence would hide which
  read failed.
- **D-324-4 · `HistoryPanelHandle` gains `fresh()` and `failed(read)`,** which the parent's
  `load` calls in the same batch as its own state. A failed reload also gives the pressed
  control back (D-324-9). _Why:_ the line and the row's line then commit together (D-315-2,
  D-315-3); a leaving row's hold is released before `HoldStill` measures (D-300-20, latent
  until now: nothing called `rows.failed()` here); `load` keeps stable deps (D-313-1,
  D-317-6).
- **D-324-5 · Row lines only for D-315-5's row actions in the panel** (Mark done, Reopen,
  Add to list on a suggestion, Remove, Dismiss, Withdraw). Edit (D-315-6) and a 409 refusal
  (D-315-7) get none. _Why:_ their rows stay either way, or nothing saved.
- **D-324-6 · Choice C (orchestrator, open to the owner): no row line for header, visit-row
  or privacy actions.** Their own notice keeps its words and focus (D-300-6, D-300-7); the
  screen line right under it says the rest. _Why:_ the notice already says what saved.
- **D-324-7 · The catch checks the generation first,** so a late failure of an overtaken
  read sets nothing and draws no line. Refines D-74-45, D-301-21. _Why:_ the old catch kept
  `current` for any generation, harmless only while it drew nothing; now a late failure
  would write "out of date" under a fresher answer.
- **D-324-8 · The history sheet's first-read block shows `state.message`** (`failureLine`),
  not a fixed string. Applies D-194-2. A network failure reads as before; a refusal shows
  the server's sentence, as the page does. _Why:_ one words rule across both screens.
- **D-324-9 · The give-back now runs inside a modal.** On a failed reload the pressed row
  control gets focus back if it fell to the page, in the history panel as well. Extends
  D-301-13's "where it is not in a modal". _Why:_ the press is in the panel itself, not in
  a nested confirm whose close would do it. _Narrowed by D-355-1._
- **D-324-10 · Choice A (orchestrator, open to the owner): the words** "Could not load this
  unit. What is shown may be out of date." on both screens, reusing the first read's
  sentence as D-301-4's lead.
- **D-324-11 · `ListNote`'s Try again has `aria-describedby` pointing at its own line**
  (`useId`). Refines D-301-4 and D-301-19. _Why:_ with `PanelNote` and the unit's line in one
  dialog a screen reader's button list shows two "Try again"s; each now says what it retries.
- **D-324-12 · Vitest per screen; no new E2E** (D-37-6, D-301-12, D-315-11). The fix round
  adds a refused first read and a refused re-read in the server's words (D-194-2).
- **D-324-13 · Out of scope:** the recording form's panel (keeps its own `unread`
  handling), and `HouseholdRoute` not keying the screen by id.

## How existing decisions are handled

| Existing          | Handling                                                          | By               |
| ----------------- | ----------------------------------------------------------------- | ---------------- |
| D-35-9            | Extended: a failed re-read keeps the unit, and now says so        | D-324-1          |
| D-194-2           | Applied: the first read's words, the server's for a refusal       | D-324-2, -8      |
| D-283-23          | Kept: no history panel on a phone; the household page is the door | -                |
| D-300-20          | Applied: the row hold is released by `failed()`                   | D-324-4          |
| D-301-4, D-301-19 | Extended to these screens; Try again told apart                   | D-324-2, -3, -11 |
| D-301-13          | Extended into a modal                                             | D-324-9          |
| D-315-6           | Refined: the household page and panel are now in scope            | D-324-2          |
| D-74-45, D-301-21 | Refined: the catch checks the generation                          | D-324-7          |
| #315's open item  | Answered                                                          | D-324-2          |

No decision is superseded.

## Relies on

D-35-9, D-37-6, D-74-45, D-160-7, D-160-10, D-194-2, D-213-2, D-283-23, D-300-6,
D-300-7, D-300-20, D-301-1, D-301-2, D-301-4, D-301-10, D-301-12, D-301-13, D-301-19,
D-301-21, D-304-1, D-313-1, D-315-2, D-315-3, D-315-5 to D-315-7, D-315-13, D-315-20,
D-317-6.

## Evidence

360 files and 6979 tests under coverage; lint, typecheck and format clean. Linux E2E: still
to come.

Bite proofs (build): dropping `panel.current?.failed(read)` fails 4 tests; dropping
`fresh()` fails 1; dropping the generation check in the catch fails 1 on each screen;
dropping `said=` fails 4; moving `{above}` fails the stacking test. Fix round: the sheet's
fixed string instead of `{state.message}`; both `failureLine` swaps; removing
`aria-describedby`; removing ListNote's `giveBack(loaded)` (fails 3); removing the `sent`
notice's `tabIndex`.

Device check (Pixel 5 and iPhone 13, 16 and 32px, by key and by tap; a desktop 1280 panel
and an iPad sheet): passed.

- The pressed button holds 0px; WebKit taps leave +-1px, as #315 round 2 saw. Otherwise only
  D-315-13's designed nudge moves it, the line's top landing at the nav floor (56) or the
  panel body's top.
- One `scrollBy` per line.
- Both panel lines stack in order (PanelNote, then the unit's); both Try agains are
  reachable at 32px.
- The follow-up session planner's panel shows the line too.
- The history panel is not reachable on a phone by design (D-283-23); a phone reaches the
  household page.
- One page error, "reading 'waiting'" from `src/lib/pwa/sw-update.ts`, appears only when
  Playwright blocks the service worker. Not this PR's.

## Known limits

- _Closed by #355 (D-355-1)._ **On the mouse path a stale press can get focus back.** A Dismiss clicked then cancelled,
  then a header Add to list, then a click on blank page, then a failed re-read gives focus
  to the old Dismiss. #301's give-back always had this; this PR applies it to header,
  visit-row and privacy re-reads too.
- **Predates this PR (found by the device check, not filed):** after a failed re-read, the
  next row's successful change whose whole read drops rows above it draws its sentence one
  row too low. With 6 notes: Mark done note 3 with its re-read failing, then Mark done
  note 4 with reads through, and "Marked done." lands between notes 5 and 6. Likely cause:
  `leftPlace` in `src/lib/lists/left-row.ts` places the sentence at the press-time index
  among the new rows. #300's known limit covers only two presses in flight at once.
  _Answered by #328 (D-328-1):_ the sentence goes between the neighbours still drawn.
- Safari does not focus a tapped button (#301's limit), so after a tap on Try again focus may
  stay on the panel. The screen-reader limits of D-196-25 still apply.

## Open items

- **Not filed:** the sentence placed one row too low after a failed re-read (above).
  _Answered by #328._
- **For the owner:** confirm choices A (D-324-10), B (D-324-3) and C (D-324-6).
