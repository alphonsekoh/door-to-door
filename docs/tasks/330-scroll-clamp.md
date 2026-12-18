# #330 · Keep-still reads the browser's scroll clamp as the member scrolling

- **Status:** Done on dev (branch `fix/330-scroll-clamp`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #328

## Task

When a row leaves and the press noted no button (an iPhone tap), the sentence landed 87 to
169px low. A page that got shorter lowered its own scroll (a clamp), and `arrived()` kept that
lowering as the member's. UI logic and tests only (`src/lib/hooks/use-left-row.ts`,
`src/lib/still-at.ts`); `openapi.yaml`, schema and server are untouched.

## Decisions

- **D-330-1 · The clamp was never read by `moved()`.** `moved()` listens for member input only
  (D-300-21), and a clamp sends none. The cause is `arrived()`: D-300-17 measures the row in
  content coordinates and works its shift against the scroll _now_, so any lowering since
  `leave()` was kept. This corrects the diagnosis in the issue. _Why:_ #328's log shows
  `scrollY` already clamped (1274 to 1145) when `scrollBy(-474)` ran, a sentence 129px low.
- **D-330-2 · With no member scroll since the press, a lowering of the scroll during the wait
  is the browser's and is undone.** `leave()` also records the scroll the member was looking
  at; every arm of `arrived()` reads the row against that view (`drift`, `view`, `toContent`).
  Refines D-300-17 and D-315-4. _Why:_ both engines clamp at layout with no input event, and a
  fling latches `moved()` by its first touchmove.
- **D-330-3 · Only a lowering is undone.** A raise with no member input is kept as before.
  _Why:_ a clamp only lowers; a raise (toolbar, keyboard) keeps its measured handling.
- **D-330-4 · The undo is off when a field had focus at any time between the list's press and
  `leave()`.** Remove, Withdraw or Dismiss with a reason, and Add to list with a note, keep
  dev's behaviour. The press starts a `focusin` listener, `leave()` also reads focus, and a
  panel's body never counts. _Why:_ on a phone the keyboard goes around the tap and lowers the
  scroll; that is not a clamp. A tap on the sheet's button moves focus to the sheet's
  container first, so reading focus only at `leave()` never fired (found on the device).
  Refines D-315-21.
- **D-330-5 · No press-time baseline.** _Why:_ rejected as unsound: rows are measured at
  `leave()`, so a scroll the app made between the press and `leave()` would count twice, and
  a raise could hide a clamp.
- **D-330-6 · A shift down is capped at the scroller's remaining range, read fresh.** _Why:_
  WebKit honoured `scrollBy(+132)` past the end 4 of 17 times, leaving a blank band until the
  next scroll; with the cap, 18 of 18 runs never went past the end, with no later jump.
  Consequence: at a real clamp the page is at its end, so the undo never scrolls down;
  `drift` acts by choosing the arm and by shrinking a negative shift.
- **D-330-7 · At the page foot the sentence lands as close as the page allows (C1).** _Why:_
  scrolling cannot pass the end; what followed the row stays put, which is D-300-17's aim.
  **Open to the owner (reserving blank space at the foot instead, a visible new behaviour that
  needs its own issue).**
- **D-330-8 · `HoldStill`'s clamp is its own issue (C2).** See Known limits 1. _Why:_ two
  holds share one scroller in one commit (D-324-4, D-315-7), so a fix needs per-commit
  accounting; the naive "change less drift" would make the second hold read the first's own
  `scrollBy` as drift. **Open to the owner. Not yet filed.**
- **D-330-9 · An unseen scroll up during the wait is now taken back (C3).** Amends #300's
  known limit that such scrolls "never cause a jump". That covers VoiceOver's three-finger
  scroll, Switch and Voice Control, Firefox's scrollbar, a tap on the iOS status bar, a drag
  on a panel body's scrollbar and a Tab focus scroll. Any touch or wheel scroll inside the
  open sheet counts as the member's, which turns the fix off for that press. _Why:_ it cannot
  be told from a clamp without a witness; it was already pulled toward the sentence by a
  nearest scroll. A real touch or wheel scroll is never pulled back. **Open to the owner.**
- **D-330-10 · The device criterion is measured against what `leave()` measured** (the block
  for a block's only household), per arm: top to top in view, foot to foot above. _Why:_ #328
  measured the block path against the household row, so its numbers mixed in the design's
  offsets.
- **D-330-11 · No E2E.** _Why:_ D-37-6, D-300-15, D-315-11, D-328-7; Vitest owns the
  branches and the device check measured the real engines.

## How existing decisions are handled

| Decision                 | Handling                                                                 | By                  |
| ------------------------ | ------------------------------------------------------------------------ | ------------------- |
| D-300-17                 | Refined: measured against the view when the row left, not the scroll now | D-330-2             |
| D-315-4                  | Refined: the same arms, read against that view                           | D-330-2             |
| D-315-21                 | Refined: a field focused since the press turns the undo off              | D-330-4             |
| #300 unseen-scroll limit | Amended: such a scroll up is now taken back                              | D-330-9             |
| #328 Known limit 2       | Answered by #330, with the corrected cause                               | D-330-1, -2, -6, -7 |
| D-300-20, D-300-21       | Unchanged                                                                |                     |
| D-315-3, D-328-\*        | Unchanged                                                                |                     |

## Evidence

- Gates: 361 files, about 7045 tests under coverage, `src/lib/**` at 100%; lint, typecheck
  and format clean. Native E2E: 251 passed, 0 failed. Linux container E2E on 40f4756 (dev c711b99): 251 passed, 42 skipped, 0 failed.
- Device (iPhone 13 by tap, 16px; dev f0ec1eb against this branch):

  | Path                                      | dev | this branch                        |
  | ----------------------------------------- | --- | ---------------------------------- |
  | Session households                        | 129 | 0                                  |
  | The household timeline sequence           | 169 | 77, at the page's end              |
  | A block's only household at the page foot | 226 | 132, at the page's end, none asked |
  - Desktop Safari (a click focuses no button) had the same bug and is fixed: session
    households 186 to 0, timeline single 30 to 0.
  - A member's real touch or wheel scroll during the wait is never pulled back.
  - At 32px no clamp is in play, so nothing changes. Pixel 5 (noted presses) is unchanged in
    all 20 cases. #328's 100 measuring specs match, apart from the intended fix.

- Bite proofs, first round: `drift = 0`; ignoring `scrolledOn`; dropping `Math.min(0, ...)`;
  `scrolled` for above; `scrolled` for below (needed the near-foot test); `+ drift` in
  `toContent`; drift in one arm only; `scroll` as a constant.
- Bite proofs, fix rounds: dropping `typing`; reading focus at arrival; `activeElement !==
body`; dropping `scroller === null &&`; `toContent = view`; dropping the cap; dropping
  `fieldWasFocused`; never resetting it; the scroller room as `Infinity` or without `scrollTop`.
- Reviewed: no must-fixes. Should-fixes, all done: the panel test with a non-zero body top,
  the keyboard guard, the panel-scroller cap test.

## Known limits

1. **`HoldStill`'s clamp (D-330-8), pre-existing, not fixed.** A failed reload's line at the
   top with the page at its foot, then a poll clears it: WebKit moves the last row 84px. On
   Chromium, 28s later the sentence takes focus with a nearest scroll and the page jumps
   549px, because watching stops at the failure. Dev is the same.
2. **The two foot paths cannot reach 0px by scrolling** (D-330-7): the timeline sequence
   lands 77px low and a block's only household at the foot 132px, both at the page's end.
3. **Keyboard paths keep dev's behaviour** (D-330-4): Remove, Withdraw or Dismiss with a
   reason, and Add to list with a note, can still land low after a clamp.
4. **Session households sequence, pre-existing.** The sentence now sits exactly at the row's
   top, so the next block's household link sits under the old Remove button's spot (a 66px
   sentence against a 176px row, D-315-4). The last tap in the check was on the dialog's
   confirm, not on that spot. _(Answered by #340, D-340-1.)_
5. **A -19px foot-to-foot residual on the 32px timeline**, on both builds; probably a
   measuring artefact.
6. **Not checked:** iOS's on-screen keyboard in a sheet with a reason field, a real iPhone,
   and Safari's toolbar coming back on a tap near the foot.

## Relies on

D-37-6, D-300-15, D-300-17, D-300-20, D-300-21, D-315-3, D-315-4, D-315-7, D-315-11,
D-315-21, D-324-4, D-328-7.

## Open items

- **For the owner (defaults taken, work not stopped):**
  1. C1 (D-330-7): accept the shortfall at the page foot rather than reserving blank space;
  2. C2 (D-330-8): `HoldStill`'s clamp as its own issue;
  3. C3 (D-330-9): an unseen scroll up during the wait is taken back.
- **Not filed:** `HoldStill`'s clamp (Known limit 1).
- #332 will replace the `above` arm only; `drift`, `view` and `toContent` sit outside the
  arms for it.

## Open questions

None beyond the three choices above.

## Notes from later issues

- _#338, D-338-2, D-338-10:_ D-330-8 is answered by `hold-commit.ts`'s per-commit accounting. Known limit 1 is answered in both parts: the 84px was HoldStill adding its own change to the browser's clamp, and the 549px was `failed()` stopping the member-scroll watch.
