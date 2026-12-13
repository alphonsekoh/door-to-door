# #215 · Audit the focus tests for jsdom 31's focus fixup

- **Status:** Done on dev (49ab93c, 1f185fe); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #198, #208, #214, #221

## Task

jsdom 31 moves focus off a control that became disabled, once per frame (R-199). Check
the 15 test files in the issue for a focus read after an await with a control disabled,
and every `vi.useFakeTimers()` that can stop frames (R-214). Test files only: no
component, contract or schema change.

## Decisions

- **D-215-1 · The tests that held a button disabled past a frame wait with
  `focusDropped()`, not one `nextFrame()`.** 13 calls in 8 component files, plus 2 direct
  calls and the `frameOrDrop()` helper in `use-press-focus.test.tsx`. _Why:_ D-221-12's
  one convention, wait for the state, not a count of frames. Not a flake fix: in jsdom
  31.0.1 the frame callbacks and the focus fixup run in one interval callback, so
  `nextFrame()` always resumed after the fixup (R-199, D-208-6). Refines D-221-12 and
  D-214-7.
- **D-215-2 · `frameOrDrop()` branches on where focus is.** On Go it waits for the drop;
  elsewhere it waits one frame. Both branches are used: 13 calls on Go, 27 with focus
  already on the page, 1 on a sheet's panel, 1 in a field. _Why:_ `focusDropped()` waits
  for `<body>`, which never comes where focus was never on the button.
- **D-215-3 · The remaining `nextFrame()` calls are not drop-waits and stay.**
  approval-requests 126, 319, 342, 420; admin-records 915; use-press-focus 123, 626.
  _Why:_ none reads focus after a control is disabled across the gap.
- **D-215-4 · `AuthFailureScreen`'s refusal test presses by key and waits for the drop.**
  The jsdom 30 stand-in (focusing an input) and its "jsdom keeps focus on a disabled
  control" comment are gone. _Why:_ the comment is false under jsdom 31 (R-199). Both
  bites hold: removing the refocus fails it, and so does never disabling Sign out.
- **D-215-5 · A fake clock fakes the four timer functions only, and a probe test ends
  each file that needs one.** `session-detail.test.tsx` and `offline-shell.test.tsx` fake
  `setTimeout`, `clearTimeout`, `setInterval` and `clearInterval`; `active-session` and
  `admin-records` already narrowed `toFake`. The last test waits a frame, disables a
  focused button and waits a frame again, so a D-208-6 test added later cannot hang
  unseen. _Why:_ R-214. Extends D-214-10.
- **D-215-6 · `session-detail.test.tsx` advances the clock 20ms in an `afterEach`
  before `vi.useRealTimers()`.** Without it the probe times out; with it all 40 pass.
  `offline-shell.test.tsx` needs no advance (its probe passes either way), so its probe
  guards the file without a bite of its own. _Why:_ the page's poll needs `setInterval`,
  so narrowing `toFake` cannot help there; a frame ticked before the real clock returns
  lets jsdom's interval run out and clear itself.
- **D-215-7 · The 11 `expect(document.body).toHaveFocus()` lines after `focusDropped()`
  are dropped, and the forgotten-press test in `use-press-focus.test.tsx` presses by
  key.** _Why:_ `focusDropped()` already waits for `<body>`; D-221-13: only a key press
  sees the click focus a button.

## Outcome of the 15 files

| File                  | Outcome                                                              |
| --------------------- | -------------------------------------------------------------------- |
| account-screen        | Changed: two `nextFrame()` drop-waits are `focusDropped()` (D-215-1) |
| admin-team-sheet      | Safe: already waits with `focusDropped()`                            |
| block-attach-sheet    | Safe: already waits with `focusDropped()`; narrowed clocks by #221   |
| follow-up-sheet       | Safe: already waits with `focusDropped()`                            |
| household-history     | Safe: already waits with `focusDropped()`                            |
| auth-failure-screen   | Changed: presses by key, waits for the drop (D-215-4)                |
| sync-queue-sheet      | Safe: no control disabled across a gap                               |
| team-sheet            | Safe: already waits with `focusDropped()`                            |
| confirm-dialog        | Safe: no control disabled across a gap                               |
| not-saved-dialog      | Safe: no control disabled across a gap                               |
| sheet                 | Safe: no control disabled across a gap                               |
| amend-visit-sheet     | Changed: `nextFrame()` drop-wait is `focusDropped()` (D-215-1)       |
| record-on-behalf-form | Safe: already waits with `focusDropped()`                            |
| record-visit-form     | Changed: two `nextFrame()` drop-waits are `focusDropped()` (D-215-1) |
| use-modal             | Safe: no control disabled across a gap                               |

Also touched, outside the list: sign-in-form, waiting-screen, approval-requests,
member-list, session-action-button, session-detail, offline-shell, use-press-focus.

## Evidence

- The 9 changed or narrowed files were repeated 20 times: 480 tests each run, 20 of 20
  passed. One earlier loop had a run of 917s with three 5s timeouts, put down to the
  machine pausing.
- The reviewer's 6 of 6 under a concurrent full run; an instant-drop observer (focus
  dropped at once) passed all 2304 component tests.
- Lint, typecheck and format clean; `npm test`: 295 files, 5207 tests.

## Known limits

- The three confirm-path tests (Sign out anyway, End, Deactivate) fail only if both
  `useModal`'s `trigger.focus` and `usePressFocus`'s focus are broken (D-214-7, D-221-14).
  _Answered by D-318-1:_ a shared focus spy ignores calls inside `[inert]`; those tests now
  fail if `useModal`'s return breaks (D-318-4).

## Relies on

D-208-6, D-214-1, D-214-7, D-214-10, D-221-12 to D-221-14, R-199, R-213, R-214.
