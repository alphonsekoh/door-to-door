# #233 · A successful press on a busy-disabled button gives focus back

- **Status:** In progress (PR pending; built in ef062ef, 8f4be48, 8c7c7c1, ab3606b, ac16604)
- **Phase:** 7 - Hardening
- **Depends on:** #214, #221, #226

## Task

#214 and #221 give focus back after a refused press on a busy-disabled button. A press
that succeeds drops focus to the page the same way (D-214-8, out of scope there). Measure
it, give the rule to success too, and decide where focus goes when the button leaves with
its form or is replaced. UI and tests only: no contract, schema or server change.

## Decisions

- **D-233-1 · Measured before fixing.** Every successful slow press that focused its
  busy-disabled button ended on `<body>` on both phones (Pixel 5 key and tap, iPhone 13
  key); an iPhone tap focuses no button, so there is nothing to give back. Save and next,
  unheld, dropped focus on 6 of 6 on a Pixel 5 and 1 of 6 on an iPhone: the IndexedDB
  enqueue outlasts the drop on Chromium every time, on WebKit sometimes. _Why:_ the
  issue's step 1; the drop is the browser's whatever the answer. _Research:_ R-268.
- **D-233-2 · Giving focus back is the rule on success too.** A press on a busy-disabled
  button that leaves it on screen gives focus back to it once enabled, if the browser
  dropped it to the page, with no scroll. Supersedes D-214-8. Extends D-214-2. _Why:_ the
  cause is the browser (R-213), not the answer. _Narrowed by D-355-1 for a list's failed re-read
  after another control was pressed._
- **D-233-3 · One hook, renamed `usePressFocus` (`src/lib/hooks/use-press-focus.ts`),
  with `giveBack()`, called on every outcome beside the update that re-enables the
  button.** Was `useRefusalFocus` with `refused()` (D-214-3); every caller renamed. The
  same-tick rules of D-221-5 and D-221-6 apply unchanged; never after I/O. _Why:_ a hook
  named for refusals, called on success, would mislead each caller; one call in `finally`
  covers both outcomes. _Refined by #300:_ a list notes a press made in a child row, and
  one `useLeftRow` per list composes the hook and serves its refusals (D-300-5).
- **D-233-4 · `giveBack(fallback?)`: where the pressed button has left, or cannot take
  focus (it is still disabled), focus goes to a named element that took its place, then
  `scrollIntoView({ block: "nearest" })`.** Only when a button was noted and focus is on
  `<body>`; a gone fallback moves nothing. Refines D-213-3 and D-164-2 for this case only:
  a control focus moves to is brought into view. _Refined by #300:_ `{ scroll: false }`
  for end lines (D-300-8); after a tap, a drawn fallback is scrolled too (D-300-18). Narrows #221's known limit for Undo: an
  Undo with no answer offline now ends on its words, not the page. _Why:_ focus moved
  off-screen is lost to a sighted keyboard user; a tap that focused nothing still moves
  nothing (D-208-3).
- **D-233-5 · A form that closes on success gives focus to the control that opened it
  (owner, 2026-12-03).** Create draft goes to New session, Add to the registry to Block
  not listed?, Add to the team to Add someone. _Why:_ the opener is drawn in the form's
  place in the same render, as a closing sheet returns focus to its opener (D-90-9); the
  new row arrives a read later and can fail.
- **D-233-6 · A button replaced by a sentence gives focus to that sentence (owner,
  2026-12-03).** `tabIndex={-1}` on the line's words only, never a container: Join (to
  "You've joined this session"), Undo on the record form's Saved line and on Admin
  Records, and a member's Withdrew agreement (to its "Marked..." notice). Undo's refusal
  lands there too, in both callers: "Not undone. <reason>" now takes focus where D-221
  left it on the page. Refines D-221-9 (still only the newest Undo gives focus back). Both
  `it.each` cases test it. _Why:_ it says what happened where the press was; D-196-24
  focuses a line the same way; a focusable container would take a WebKit tap's focus
  (R-207).
- **D-233-7 · Save and next gives focus back to Save, not the unit field.** _Why:_ the
  rule; focusing a field raises the phone's keyboard unasked (D-90-2's reason). D-111-69
  unchanged.
- **D-233-8 · Refresh and the paged lists join the hook for success; ~~their failure still
  takes the button away (D-221-2 unchanged)~~ Superseded by D-301-6.** Refresh notes the press and gives focus
  back in `load()`'s `finally`, ~~so a poll that lands before Refresh's own read also
  re-enables it and gives focus back~~ (a poll alone noted nothing, so it moves nothing).
  _Superseded in part by D-316-1/-2:_ that clause was already unreachable under D-301-20
  and D-301-21; a poll no longer disables Refresh at all.
  Show more keeps focus on its button with no scroll, even when the rows read in push it
  down. _Why:_ the rule; moving the page to the button would skip the rows just read.
- **D-233-9 · #276's privacy toggle is one slot and on the hook.** "Withdrew agreement"
  and "Allow calls or messages again" are one ternary, so the admin's toggle keeps its
  element across the change. On success a member's Withdrew hides its button at once (a
  new `marked` state), not after the re-read, so the notice that takes focus is not behind
  one. _Why:_ D-214-2 covers its refusal too; one slot keeps the element (D-226-2, R-220).
- **D-233-10 · Vitest only, no E2E.** _Why:_ D-37-6, D-221-14; jsdom 31 draws the drop
  (R-199); the device pass covers scrolls and engines.
- **D-233-11 · Rows and openers that leave the list go to #300 (owner, 2026-12-03).** _Closed by #300 (D-300-2, D-300-7), which also corrects the Reopen sentence below (D-300-12)._
  Mark done on a note (unit panel, Follow-ups, admin list), Approve, Decline, Unblock,
  Sign out on a sign-in, the last page of Show earlier or Show more, and confirm or sheet
  paths whose opener leaves (Leave, Pair up, Remove, Delete team, promote, Remove,
  Dismiss, Withdraw, Erase). They are renamed only here. ~~"Reopen on a note" is
  unreachable: no screen draws a done note as an item.~~ _Corrected by D-300-12: it is
  reachable on the unit panel. "Decline" is Reject._ _Why:_ measured, the row leaves on
  the re-read everywhere; the next target is a design question, and several are confirm
  paths where D-90-9 decides.
- **D-233-12 · Sentence targets carry scroll clearance.** `scroll-clear-chrome` on the
  record form's Undo words, `scroll-clear-nav` on Admin Records' Undo words, the privacy
  notice, the joined line and the three openers, so the fallback's `nearest` scroll ends
  clear of the bar and the nav. _Why:_ D-233-4 brings the target into view; without it
  the nav covers it (reviewer nits round).

## How existing decisions are handled

| Decision                     | Effect                                                                         | By                |
| ---------------------------- | ------------------------------------------------------------------------------ | ----------------- |
| D-214-8                      | Superseded: success gives focus back too                                       | D-233-2           |
| D-214-3                      | Refined: renamed, and called on every outcome                                  | D-233-3           |
| D-213-3, D-164-2             | Refined for a fallback only: it is scrolled into view                          | D-233-4           |
| D-221-9                      | Refined: the refused Undo's words take focus; still only the newest Undo       | D-233-6           |
| D-221-2                      | ~~Kept: a failure still replaces Refresh and Show more~~ Superseded by D-301-6 | D-233-8           |
| D-221-5, D-221-6             | Kept: same tick, inside the transition that re-enables the button              | D-233-3           |
| D-226 known limit            | Closed: "after a successful Reopen by key focus falls to the page"             | D-233-2           |
| D-221 follow-up              | Closed: "success presses" (the places in #300 excepted)                        | D-233-2, D-233-11 |
| D-208-3, -4, -7, D-214-4, -5 | Kept: `<body>` check, `preventScroll`, press noted at its own control          | D-233-3           |
| D-90-9, D-111-69             | Kept: a closing sheet returns focus; Save and next's scroll unmoved            | D-233-5, D-233-7  |

## Evidence

- Measured with R-213's method on a production build, 180 readings in two runs, every
  reading the same in both (R-268).
- Gates: `npm test` 285 files, 4892 tests; coverage 341 files, 6302 tests, run with
  `--testTimeout=60000 --hookTimeout=60000` after a load timeout in an untouched
  integration file.
- Bite (orchestrator, 2026-12-03): the poll-race test in `active-session.test.tsx`,
  "gives focus back to Refresh when a poll lands before the Refresh read does", fails
  with the give-back moved from `load()`'s `finally` to Refresh's own read, and the other
  8 refresh tests pass.

## Known limits

- The poll tests in `active-session.test.tsx` and `admin-records.test.tsx` still fake
  `setInterval` because they need it, so R-214's hazard remains for any focus test added
  after them.
- Show more and the unit thread's Show earlier: the rows read in land above the button, so
  with `preventScroll` it can end below the screen (D-233-8).
- A button also disabled by `!online` that loses signal mid-request stays disabled and
  nothing is given back (#221's limit), except Undo (D-233-4).
- ~~Rows and openers that leave (D-233-11) still drop focus to the page, until #300.~~
  Closed by #300 (D-300-2, D-300-7).

## Relies on

D-37-6, D-90-9, D-111-69, D-164-2, D-196-24, D-208-3, D-208-4, D-208-7, D-213-3, D-214-2
to D-214-5, D-221-2, D-221-5, D-221-6, D-221-9, D-226-2, D-283-18.

## Open questions

None. The owner ruled the openers (D-233-5), the sentences (D-233-6) and the scope
(D-233-11) on 2026-12-03.
