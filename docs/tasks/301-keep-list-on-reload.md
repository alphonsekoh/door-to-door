# #301 · A failed re-read keeps the list, its open panel and its sheets

- **Status:** In progress (branch `fix/301-keep-list-on-reload`, PR pending). Slice 1 of the
  #301/#304 plan; slice 2 (#304, an amendment keeps its place, D-304-*) is recorded in
  [304-amend-keeps-place.md](304-amend-keeps-place.md).
- **Phase:** 7 - Hardening
- **Depends on:** #283, #300

## Task

On Needs a return visit, Records and All records a failed reload dropped the whole screen to
its error block, unmounting the open history panel and any sheet in it: a note being typed
was lost. Every list that holds a panel, sheet or poll now keeps what it shows when a later
read fails and says so in a line. UI and tests only: no contract, schema or server change.

## Decisions

Slice 1 of the plan, as built (D-301-1 to D-301-12), then what the build and its two
reviews and two device checks added (D-301-13 on).

- **D-301-1 · A failed re-read keeps what the screen shows:** rows, controls, every open
  panel and sheet, and what is typed in them. Only a screen's first read replaces it. One
  state (`Held`, `src/lib/lists/held.ts`) and one line (`ListNote`, `PanelNote`,
  `PageFailure` in `src/components/ui/list-note.tsx`). Extends D-35-9, D-74-45 and D-283-18
  to the lists; closes #283 slice 3's "A failed re-read unmounts the panel" and D-226's
  known limit on a session's page. _Why:_ the issue; a failed poll also dropped a Record
  for a member form being typed.
- **D-301-2 · Reads by kind** (`Read`). first: replaces. pick (a filter, sort or scope
  change): keeps controls and sheets, and the alert takes the list's place, because the
  rows answer another question. reload (a change's re-read, Refresh): keeps the rows, a
  line above them. poll: silent. more (Show more, Show earlier): keeps rows and button, a
  line under it. retry (Try again) re-reads what failed.
- **D-301-3 · A failed poll says nothing** _(orchestrator's choice; the owner can
  override)_. The next poll, Refresh or change reads again. _Why:_ D-74-45's team card
  already does; a line appearing unasked shifts rows under a thumb, and WebKit has no
  scroll anchoring; the shell says sign-in failures (#85). _Refined by D-382-15:_ a 404 on a session's page, poll included, says the session is gone.
- **D-301-4 · The reload line.** Above the rows, under the controls: `role="status"`,
  caption, "<the screen's sentence> What is shown may be out of date.", then Try again. It
  does not scroll and takes no focus _(except a failed pick's message that an amendment sent
  again, D-317-8)_. A new node per failure (D-282-9). Home has no Try
  again: Refresh is the retry. Words open to the owner: "What is shown may be out of
  date.", "Loaded.", "Could not load more.", and each screen's lead sentence.
- **D-301-5 · Try again gives focus back on failure (D-214-2); on success "Loaded." takes
  its place and its focus (D-233-6, D-300-7).** "Loaded." stays until the next pick, change
  or failure; only a poll or a page keeps it. _Refined by D-304-7:_ an amend clears it too. _Refined by D-352-4:_ a Records sort leaves it.
- **D-301-6 · A failed page keeps the rows and Show more, with "Could not load more."
  under it (D-160-10 applied).** Show more or Show earlier is the retry and gets focus
  back. The line is scrolled into view with `nearest` only while the member is still at
  the button (`stillAt`). **Supersedes D-221-2 in part:** Refresh and Show more or Show
  earlier no longer take the button away, so D-214-2 applies to them. Its `ConfirmDialog`
  part and session detail's Remove the block (which still replaces the page) are kept.
  D-233-8's "their failure still takes the button away" is superseded. D-297-3's "like
  Refresh" aside no longer holds; its rule (the error state leaves with its screen) is kept.
- **D-301-7 · A pick failure keeps the filters; its alert's `role` and words are
  unchanged** (D-246-17's spec holds). Refines D-246-8: still only the newest read lands.
- **D-301-8 · After a change whose re-read fails, the row stays as read and the pressed
  control gets focus back if it fell to the page** (D-208-3). #300's sentence is drawn when
  a later read drops the row. Refines D-300-14's known limit; see D-301-13, D-301-22.
- **D-301-9 · Home's offline copy is written only from an answer** (`noteOuting` keyed on
  the data, not the state). _Why:_ a failure says nothing about the session (D-279). _Extended by D-313-1:_ the revisit list
  and the block screen write from an effect keyed on their data, not from a read.
- **D-301-10 · Scope: the twelve places that hold a panel across a re-read, a poll or a
  page:** Needs a return visit, Records, All records, Team records, My history, a session's
  records, Follow-ups, Admin follow-ups, Home with its revisit list, a session's page with
  its households. Out, as a proposed follow-up sweep onto `held.ts`: the Sessions list,
  erasure requests, approvals, Team, the member page, Overdue. Kept: a session page's
  failed Remove the block (D-221-2, D-234). _Refined by D-304-1, D-304-10:_ an amend no
  longer reloads, so Team records and a session's records have no amend reload line.
- **D-301-11 · A session's records (member) offers Try again on its first failure** and
  keeps its toggle and filters outside the list region.
- **D-301-12 · Vitest per screen; no new E2E (D-37-6).** `attention-filters.spec` (D-246-17)
  covers a pick failure in a browser.
- **D-301-13 · The failure path gives focus back to the row's control** where it is not in
  a modal: Follow-ups, Admin follow-ups, Needs a return visit. Not on a session's
  households, where the confirm's close does it. _Why:_ D-208-3. Builder's decision.
- **D-301-14 · A failed poll while still loading gives the error.** `failed()` on a state
  that is not ready is the whole-screen block whatever the read. Builder's decision.
- **D-301-15 · A view or tab reached by Back or Forward is a pick.** Builder's decision.
  _Empty line refined by D-371-4._
- **D-301-16 · Try again on Admin follow-ups also re-reads the counts.** Builder's decision.
- **D-301-17 · One note slot.** A failed page replaces a reload's line; a retry's answer
  leaves "Loaded."; a poll or page keeps "Loaded." and a page also keeps a reload's failure
  line (`answered()` in `held.ts`); any other answer clears the slot. Builder's decision.
- **D-301-18 · The typed text in the panel tests is an input standing in for a nested
  sheet.** Builder's decision; the nested sheets share the panel's mount, which is what
  is under test.
- **D-301-19 · `PanelNote`: the reload line and "Loaded.", with Try again on the same
  read, at the top of an open history panel** on Needs a return visit, Records and All
  records. _Why:_ the panel covers the list's own line, or locks the page with it out of
  reach. Says "The list behind this panel could not be read again." Extends D-301-4 and
  D-283-23. Words open to the owner.
- **D-301-20 · An interval poll is skipped while a read is out** (an `out` counter beside
  the newest-read guard) on Home, Records, a session's page, its households and the revisit
  list. _Why:_ a poll would otherwise be the newest read and drop Refresh's or Try again's
  answer or its line. _Refined by D-313-1:_ a changed callback re-running a read is not
  reliable under this skip; what writes the copy runs from an effect, not a read.
- **D-301-21 · Home has a newest-read guard.** Each read takes a generation; a slow read
  that is overtaken sets nothing and does not end Refresh's wait. Extends D-28-7 and
  D-246-8 to Home. _Why:_ a failed Refresh would show its line under fresh data, or an older
  poll would clear it.
- **D-301-22 · "Loaded." takes focus over a row sentence drawn by the same read** _(refined by D-317-9: not when a retry was sent again by an Amend)_
  _(orchestrator's choice; the owner can override)_. It answers the last press and sits
  where Try again was; the sentence is drawn without focus and, after a tap, without a
  scroll. Once a failed re-read has given its press back (or a tap focused nothing), a
  sentence a later read draws is drawn with no scroll: the press is spent. A keyed press
  that kept its button (session households' Remove, where the confirm returns focus)
  still has its sentence take focus with the nearest scroll, even when a poll draws it.
  Refines D-300-2, D-300-5 and D-300-18 and replaces #300's known limit about a failed
  re-read; applies on the screens outside this slice that call `failed()` (erasure,
  approvals, teams). _Why:_ round-1 device check: on an iPhone Try again's tap carried
  the page down to the sentence (+1,231 to +26,686px).
- **D-301-23 · A failed pick brings its alert into view** with an instant `nearest` scroll,
  unless the member scrolled since their last click or change _(orchestrator's choice; the
  owner can override)_. `ListNote` watches scrolling itself (`watchScrolling` exported); the
  alert box carries `scroll-clear-nav`. Applies D-213-3 to picks; refines D-301-4's and
  D-301-7's "no scroll". _Why:_ round-1 device check: at 32px the alert was below the nav,
  and under the install banner at 16px on an iPhone.

## How existing decisions are handled

| Decision                          | Handling                                                                                                                                                           | By                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| D-221-2                           | Superseded in part: Refresh and Show more/earlier keep their button; confirm and Remove the block kept                                                             | D-301-6           |
| D-233-8                           | "Their failure still takes the button away" superseded                                                                                                             | D-301-6           |
| D-246-15                          | Rule stands, new reason: Try again re-reads the failed read from the top; Add to list shifts every offset; a failed page is retried by Show more at its own offset | D-301-6           |
| D-246-8                           | Refined: still the newest read only; extended to Home                                                                                                              | D-301-7, D-301-21 |
| D-28-7                            | Extended to Home                                                                                                                                                   | D-301-21          |
| D-300-2, D-300-5, D-300-18        | Refined: the spent rule after a failed re-read                                                                                                                     | D-301-22          |
| D-300-14                          | Its "a re-read that fails after a success" limit is answered                                                                                                       | D-301-8           |
| D-213-3                           | Applied to picks                                                                                                                                                   | D-301-23          |
| D-283-23                          | Extended: `PanelNote` in the panel                                                                                                                                 | D-301-19          |
| D-35-9, D-74-45, D-283-18         | Extended to the lists                                                                                                                                              | D-301-1           |
| D-160-10, D-214-2                 | Applied                                                                                                                                                            | D-301-5, D-301-6  |
| D-297-3                           | Aside "like Refresh" no longer holds; rule kept                                                                                                                    | D-301-6           |
| D-234, D-221-2 (Remove the block) | Kept                                                                                                                                                               | D-301-10          |

## Evidence

- Coverage run 353 files, 6722 tests; `npm test` 5286 after merging `dev`.
- Two reviews (round 2 passed at 50b13ae) and two device checks. Round 1 (793e32e) found
  the iPhone Try again jump, the pick alert off screen, and that "Loaded." won over the
  sentence; fixed by D-301-22 and D-301-23. Round 2 (50b13ae) passed: Try again by iPhone
  tap with page delta 0 in 10 of 10; pick alert in view 12 of 12; panel line 18 of 18 on
  Chrome at 1280 and 1024 (17px scrollbar) and Safari 1280; regression passes.
- E2E `attention-filters`, `erasure` and `teams`: 12 of 12 on both phones.
- The last round (57b066b) is unit-tested only; see the limits.

## Known limits

- ~~On an iPhone (no scroll anchoring) a reload line appearing above the rows moves every row
  in view by the line plus its gap (92px at 16px, 216px at 32px), and the line can sit far
  above the view after a row action, so a sighted member sees no message there. Pressing
  the action again is harmless. #300's keep-still does not cover this. Measured with
  anchoring forced off; not on a real iPhone.~~ Answered by #315 (D-315-1, D-315-5).
- ~~Home's Refresh shows "Refreshing…" on every poll (older than this; D-233-8).~~ Closed by #316.
- A status line inserted with its text may go unread (D-196-25); not checked with a real
  screen reader.
- The last round's tweaks (the panel's words, the alert box's nav gap, Home's slow Refresh
  across a poll) are unit-tested but were not re-measured on a device. Round 2 saw the
  pick alert's Try again flush (0px) against the nav or banner.
- Safari does not focus a clicked button, so after a click Try again in a panel leaves focus
  on the panel; "Loaded." is still shown.

## Relies on

D-37-6, D-90-9, D-160-10, D-196-25, D-208-3, D-208-4, D-213-3, D-213-4, D-214-2, D-221-2,
D-233-6, D-233-8, D-246-8, D-246-13, D-246-17, D-282-9, D-283-18, D-283-23, D-300-2,
D-300-5, D-300-18.

## Open questions

Owner, wording and choices marked above: D-301-3, D-301-4's words, D-301-19's words,
D-301-22 and D-301-23.

## Notes from later issues

- _#338, D-338-10, D-338-11:_ D-301-22's "keyed press that kept its button still has its sentence take focus with the nearest scroll" now holds only if the member has not scrolled since the press, including after the failure; after a scroll the app cannot see, it still holds.
- _#349, D-349-1:_ D-301-22's "drawn with no scroll" means no scroll to the sentence. If the row was above the view and a line changes in the same commit, the page is scrolled by the height lost, so what is in view stays put.
