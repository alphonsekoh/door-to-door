# #300 · Focus when a row or its opener leaves the list after a successful press

- **Status:** In progress (branch `fix/300-focus-rows-leave`, PR pending)
- **Phase:** 7 - Hardening
- **Depends on:** #233, #282, #283

## Task

#233 gives focus back to a button that stays. A button that leaves, because its row leaves
the list on the re-read or its opener is drawn away, still ends on `<body>`. Say what
happened where the row was, move focus there, and keep the screen still. UI and tests only:
no contract, schema or server change.

## Decisions

- **D-300-1 · Taken as measured.** Every case ended on `<body>`: #233 measured the class
  (R-268), the device checks of #282 and #283 measured withdraw, the 409 close, Add to
  list and the panel cases, and the rest share one of two paths: the focused control is
  removed by a re-read, or D-90-9's opener has gone when its modal closes. The verifier
  re-measured all 29 cases, by key and tap, on both phones (109 readings per engine). _Why:_
  the issue's step 1.
- **D-300-2 · A row that leaves after a change made from it is replaced, in its place, by a
  sentence saying what happened, which takes focus (owner, 2026-12-03, Q1).** It is
  `role="status"`, a new node each time, `tabIndex -1`, `scroll-clear-nav`. It goes at the
  next change in its list and on a tab, view, filter, search or sort change, and a poll
  keeps it. The approvals section stays with "(0)" while its sentence shows, and an
  emptied list draws it above whichever empty message shows. _Why:_ D-233-6 says it where
  the press was; D-213-2 and #282's device check found a sentence above the list sits off
  screen. Refines D-282-9 (where its notice shows). _Refined by D-301-22:_ after a failed re-read, "Loaded." takes focus over a sentence the same read draws. _Extended by D-304-2:_ an amended record the filters no longer take leaves this way.
- **D-300-3 · Targets are lines, never controls.** _Why:_ a second Enter or Space acts on
  nothing (issue Q2); nothing ever lands on the next row's button.
- **D-300-4 · Its place is the row's index at the press, among its list's rows now drawn.**
  At the end if fewer remain; above the empty line if none remain, and the section is kept;
  in a grouped list, among the group's rows while the group keeps a row, otherwise among
  the groups. _Why:_ robust to re-reads from the first page and to grouped lists.
  _Superseded in part by D-328-1:_ the first sentence's "row's index at the press" is now
  the fallback; the place is between the row's neighbours still drawn. _Refined by D-328-6:_
  the group rule is decided at placement, by the group's neighbours.
- **D-300-5 · `useLeftRow` + `LeftLine` + `leftPlace`; focus moves as the line is first
  drawn.** One `useLeftRow` per list composes its `usePressFocus` and serves its refusals;
  a list notes a press made in a child row (`FollowUpItem onPress`, `onDone(words)`). _Extended by D-382-14:_ `LeftLine table="wide"`.
  `placed(list, ids)` returns `{ at, left } | null`, `LeftLine` takes `rows` and `left`
  (`li`, `tr` or `div`), and `giveBack(fallback, { scroll })` takes the fallback from
  `rows.arrived(n, held)`. Show more has its own instance. List ids are namespaced
  (`list:id`) because eslint-config-next's react-hooks rules forbid the alternatives; React
  Compiler is not enabled at runtime. Refines D-233-3. _Refined by D-301-22 (the spent press)._ _Refined by D-350-1: "when the press had it" - a press that opened a modal always had focus, so a sheet's row sentence takes it, tap or key._ _Why:_ one rule whatever the order
  of close and re-read; the row's own hook unmounts with it.
- **D-300-6 · A modal that closes after its opener left names the sentence as
  `returnFocus`.** _(Refined by D-317-13: another record's Amend press drops a pending re-send.)_ Each target exists only while it says this outcome, and each opener
  clears it, so Cancel keeps D-90-9. Named by: `ConfirmDialog` (Remove from team, Delete
  team, Leave team, a session household's Remove), `TeamSheet` (create), `EraseSheet`
  (unit and account, and the erasure list's Erase confirm), `FollowUpSheet` (household
  page, panel anchors, the Saved line), `PromoteSheet` through `PromoteButton` (household
  page, the Saved line), `WithdrawRequestSheet` and, _by D-304-4,_ `AmendVisitSheet` (Records, All records, `OwnRecords`). The prop is one stable ref for the
  modal's life. Extends D-90-9 and D-119-15's "only Not saved is". _Why:_ the page is inert
  until the modal's cleanup, so focus given in the close's own commit lands nowhere (R-213).
- **D-300-7 · An opener that leaves without being a row gives focus to the sentence that
  replaced it.** _(Extended by D-317-8: a failed re-sent pick's alert message.)_ Leave, Pair up, Erase on a unit or account, Add to follow-up list on the
  household page, the Saved line's offer, Sign out everywhere. Erase…, Reject and Sign out
  everywhere end on `<body>` until the re-read (their openers are disabled while busy),
  then on the sentence. Applies D-233-6.
- **D-300-8 · The last Show more or Show earlier is replaced by an end line, which takes
  focus with no scroll.** `giveBack(endLine, { scroll: false })`. _Why:_ the rows just read
  sit above it. Refines D-233-4; keeps D-233-8.
- **D-300-9 · Announcement.** The row sentence is polite `role="status"` and also takes
  focus; end lines and replaced-opener lines are plain, as D-233-6's. Known limits: a
  region inserted with its text may go unread (D-196-25); focus plus status may read it
  twice; a sentence drawn while the page is inert is not announced. Not checked with a real
  screen reader.
- **D-300-10 · No counts in the sentence ("3 left").** _Why:_ tabs and headings count; a
  count goes stale with a poll; D-282-9 has none.
- **D-300-11 · Erasure's 409s are said in the row's place.** A 409 on Withdraw (then
  Cancel) ends on its sentence. On Erase, the row leaves, the re-read is awaited, and the
  alert shows only if the row stayed (the sentence is cleared first), then `giveBack()` to
  Erase…. A 409 that leaves the request open (own account, last admin) still says why in
  its row. Approvals' stale 409 is unchanged (D-213-4). A refusal that takes a row away
  uses the info tone (D-300-19). _Why:_ #282's comment; the Erase 409's in-row failure
  vanished with its row.
- **D-300-12 · Corrects D-233-11.** Reopen on a note is reachable: the unit panel's
  timeline draws done listed notes with Reopen, for an admin or a member whose follow-up
  session lists the door, though not at the door. "Decline" is Reject. Covered here; closes
  D-233's matching known limit.
- **D-300-13 · D-283-26 kept for panels.** Closing a panel whose household left focuses
  the search field. _Why:_ a panel's row can leave for many causes (its own change, a poll,
  a re-read from the first page).
- **D-300-14 · Out of scope.** Amendments that drop their row (proposed follow-up: Records
  on a filter change, All records and Team records on a first-page re-read); a poll or
  another admin dropping a row; local dismissals (Got it, hint cards); approvals' stale
  409; a re-read that fails after a success (as D-221-2; _answered by D-301-8_). _Amendments that drop their row answered by D-304-2._
- **D-300-15 · Vitest per place; one E2E line in `teams.spec.ts`, no new spec.** After
  Leave, "You are not on a team yet." is focused, on both engines. `test/at.ts` gives
  `at` and `methodOf` to the new tests. _Refined by D-318-2:_ component tests now enforce inert for `focus()`. _Why:_ D-90-11 (jsdom enforces no inert), D-37-6.
- **D-300-16 · Words** (owner can override). _Extended by D-382-9:_ Delete draft's words and "Draft deleted.".
  - Notes: "Marked done.", "Reopened.", "Withdrawn.", "Dismissed.", "Removed from the
    list.", and the promote sheet's message.
  - Erasure: "Erased.", "Withdrawn. Nothing was erased.", and the 409s.
  - People and teams: "Signed out.", "Signed out everywhere." / "Signed out of the other
    devices.", "Removed from the team.", "Team deleted.", and Approve ("Approved. They can
    use the app now."), Reject ("Rejected. They are under Not approved."), Unblock
    ("Unblocked. They are waiting for approval.").
  - Sessions: "Removed from this session. It is still on the follow-up list."
  - End lines: "All N are shown.", "No earlier sessions.", "No earlier records.", "No
    earlier visits."
- **D-300-17 · Keep the screen still (owner, 2026-12-04).** _(Refined by D-317-14: not when a re-sent read replaced the list.)_ _(Refined by #332, D-332-1: after a tap, the "above" branch lands the sentence under the thumb, not always at the row's old foot.)_ _(Refined by #339, D-339-1: "a noted press needs none" now holds only for key presses; a pointer tap on the leaving row's own button is kept still too.)_ _(Refined by #349, D-349-1: after `failed()`, a row above the view is still held if a line changes in the commit that replaces it.)_ When a row leaves and the press
  noted no button (an iPhone tap focuses nothing), the page holds the content in view by
  the height the row lost, so the next row stays where it was and the sentence sits in the
  tapped row's place. Rows are named `data-left-row="${list}:${id}"` and measured at
  `leave()` in the scroller's content coordinates (the page, or a panel's body), so a
  scroll since changes nothing. Whether the row began above the view is decided when the
  sentence is drawn, against the present scroll plus the top clearance: a member who read
  on keeps their view; one who scrolled up past it gets none. The scroll is instant and the
  sentence's foot lands at the row's old foot. A noted press needs none: its focus scrolls
  the sentence into view. `landed(list, ids)` ends the wait when a refusal kept its row, and
  `failed()` when the re-read fails. _Why:_ measured on an iPhone at 32px: the sentence was
  drawn above the screen and the list jumped 400 to 576px under the thumb, with the next
  row's Withdraw or Mark done where the thumb was. _Research:_ R-269.
- **D-300-18 · After a tap, a fallback that is drawn is scrolled into view with an instant
  nearest scroll, if neither the page nor a panel body has scrolled since the press**
  _(orchestrator's choice; the owner can override)_. Extends D-233-4 to taps, which said a
  tap "still moves nothing"; refines D-208-7 and D-213-3 for fallbacks. Covers Sign out
  everywhere. _Why:_ a sighted member who tapped must see what happened (#282's finding);
  a member who has scrolled on keeps their view. _Refined by D-301-22:_ not once a failed re-read has given the press back.
- **D-300-19 · All erasure sentences, and refusals that take a row away, use the info
  tone** _(orchestrator's choice; the owner can override)_. `LeftRow.tone`. _Why:_ they
  say a plain fact, not a success, and D-282-9's notice was already info.
- **D-300-20 · Scroll anchoring is off from `leave()` until the sentence is drawn**
  _(orchestrator's choice; the owner can override)_. `overflow-anchor: none` on `<html>` or
  the panel body; restored on arrival, `clear()`, `landed()`, `failed()`, the next press and
  unmount. _Why:_ WebKit anchors some of the time, which would add to D-300-17's scroll
  (R-269). _(Scope widened by #339, D-339-2: also during every kept pointer press, on every engine.)_
- **D-300-21 · `moved()` means the member scrolled, and counts only member-made scrolls.**
  `notePress` listens on the document, passive and capturing, for `wheel`; `touchmove` past
  about 10px from its `touchstart` (a tap's jitter does not count); scroll keys (PageUp,
  PageDown, Home, End, Space, ArrowUp, ArrowDown) outside text fields and not on buttons
  (Space on a link counts); and `pointerdown` on `<html>` itself (a scrollbar drag). The
  listeners stop on the outcome, `forget()`, the next press, unmount, `stop()`, `failed()`
  and `landed()`, and deliberately not on `clear()`, since press sites call `clear()` right
  after `notePress()`. _Why:_ WebKit moves the page itself as a row is removed (-602px for
  Mark done), which comparing scroll positions read as the member scrolling: the focused
  sentence ended off screen on 7 of 109 key measurements at 32px. _Research:_ R-269.
- **D-300-22 · `forget()` at the press.** Add to list forgets a pending Show more press, on
  Needs a return visit, Follow-ups and Admin follow-ups. _Why:_ the row's press, not the
  older Show more, is the one that gives focus back.
- **D-300-23 · Panel list names are prefixed with the household id.** _Why:_ one
  household's panel cannot then match another's row.

## How existing decisions are handled

| Decision                                                                          | Effect                                                                     | By                          |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------- |
| D-233-11                                                                          | Corrected (Reopen is reachable, Decline is Reject) and closed              | D-300-12                    |
| D-282-9                                                                           | Refined: the notice moves into the row's place, info tone, 409s said there | D-300-2, D-300-11, D-300-19 |
| D-233-3                                                                           | Refined: a list notes a child's press; one `useLeftRow` per list           | D-300-5                     |
| D-233-4                                                                           | Refined: no scroll for end lines; after a tap a drawn fallback scrolls     | D-300-8, D-300-18           |
| D-90-9, D-119-15                                                                  | Extended: more modals name `returnFocus`                                   | D-300-6                     |
| D-208-7, D-213-3                                                                  | Refined for fallbacks                                                      | D-300-18                    |
| D-196-25                                                                          | Limit applied to the sentences                                             | D-300-9                     |
| D-283-26, D-233-6, D-233-8, D-233-12, D-213-4, D-221-2, D-208-3, D-119-15, D-37-6 | Kept                                                                       |                             |

## Evidence

- Coverage: 351 files and 6642 tests at b11ab28; `npm test` 5205 after merging dev.
- Device checks, rounds 1 to 5 (verifier, R-213's method, Pixel 5 and iPhone 13, 16px and
  32px). Round 5 passed with one nit, fixed in b11ab28 (a table sentence on a phone clears
  the nav). Teams, erasure and attention-filters: 12 of 12 on both phones; wide-screens: 19
  on desktop. Six reviews.
- Bite: 7b653d1 proves the leaving-row tests fail when each shared piece is broken.

## Known limits

- The index-based place drifts after concurrent changes: two Mark dones in flight at once
  place the second one row low. _Closed by #328 (D-328-1) as far as placement goes._
- The "(0)" approvals section stays until another approval action or a remount.
- A failed re-read leaves the sentence pending and anchoring off until the next press (the
  unit panel's parent re-read, until the next press in the panel or its unmount); two lists
  sharing `<html>` share that. ~~Focus stays on the page, as D-221-2.~~ _Replaced by D-301-8 and
  D-301-22:_ the pressed control gets focus back, and a sentence a later read draws is
  drawn with no focus and no scroll.
- Scrolling that sends no events (VoiceOver's three-finger scroll, Switch Control and
  Voice Control, Firefox's scrollbar, middle-click autoscroll) goes unseen, so the sentence
  can be pulled into view with a nearest scroll; never a jump. _Amended by D-330-9: such a
  scroll up during the wait is now taken back to the row's place._ Scrolling inside a sheet
  counts as the member scrolling. `pointerdown` on `<html>` also catches a click outside a
  short body (rare).
- A scrollbar drag was not tested in a real desktop browser; the probe's member scroll on
  mobile WebKit was a synthetic `touchmove`.
- In a sheet, if iOS moves `scrollY` for the keyboard while the member types the reason,
  only the nav-clearing nearest scroll is lost; the compensation holds.
- End lines take focus with no scroll, so one can end below the screen (D-233-8's limit).
- Screen readers: see D-300-9.

## Relies on

D-37-6, D-90-9, D-90-11, D-119-15, D-196-25, D-208-3, D-208-7, D-213-2, D-213-3, D-213-4,
D-221-2, D-233-2 to D-233-8, D-233-12, D-282-9, D-283-26.

## Open questions

None. The owner ruled Q1 (2026-12-03) and "keep the screen still" (2026-12-04). D-300-18 to
D-300-20 are the orchestrator's choices and stand until the owner overrides them.

## Notes from later issues

- _#338, D-338-10:_ D-300-21's stops no longer include `failed()`; the member-scroll watch ends at the give-back, the arrival, `landed()`, the next press or unmount. D-300-17 and D-301-22 are refined: a member who scrolled after a failed re-read keeps their place, by key or by tap.
- _#349, D-349-1:_ after a failed re-read, D-300-17's wait still ends, but a row above the view is held as its sentence replaces it when a line changes in the same commit.
