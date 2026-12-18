# #318 · Component tests ignore focus() inside an inert subtree

- **Status:** Done on dev (branch `test/318-inert-focus-spy`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #215, #221, #214

## Task

jsdom lets an element inside `[inert]` take focus; a browser does nothing. Seven confirm-path
tests passed even if `useModal`'s return to the opener broke, because the give-back landed
while the page was still inert. A shared spy now drops `focus()` there. Test-only: no source,
spec or schema change.

## Decisions

- **D-318-1 · One spy, installed per test.** `ignoreFocusWhileInert()` in `test/inert-focus.ts`
  is installed in a root `beforeEach` of `test/vitest.setup.components.ts` and restored in
  `afterEach`. _Why:_ 17 files restore all mocks in `afterEach`, which would remove a single
  install.
- **D-318-2 · It models `focus()` only.** The inert element and its DOM descendants are judged
  by DOM position, so portals are covered. This matches how `useModal` makes the page inert
  (`setAttribute("inert")` on the overlay's ancestors' siblings, and `inert` on an exiting
  sheet's overlay). Known limits: no focus fix-up when a focused element becomes inert (a
  browser moves focus to `<body>`); clicks on inert elements still fire; `user.tab()` into
  inert is dropped, not skipped.
- **D-318-3 · Convention for focus assertions.** Per-element assertions use `focusCallsOn` and
  `clearFocusCalls`; dropped calls count too, so pair them with `toHaveFocus`. Never
  `vi.spyOn(el, "focus")`: Vitest 5.1.1 returns the shared mock found through the prototype
  chain. A `vi.restoreAllMocks()` or `vi.resetAllMocks()` in a file's `beforeEach`, or
  mid-test, turns the inert check off for that test. _Why:_ both break the shared spy
  silently.
- **D-318-4 · Bites, run by the orchestrator and the reviewer.**
  - `use-modal.ts:153` (`useModal`'s return to the opener) broken alone: 62 component tests
    fail, 7 more than without the spy. The 7 are the confirm-path tests: the issue's three
    (Sign out anyway, End, Deactivate) and D-221-14's four (Remove from team, Delete team, the
    follow-up session's Remove, the Team card's Leave).
  - `use-press-focus.ts:148` broken alone: 87 fail, the same set with or without the spy. On
    confirm paths the give-back is a browser no-op (it runs while the page is inert), so no
    give-back bite applies there.
- **D-318-5 · household-screen's notice tests wait for the notice's focus.** The two tests
  now wait for the notice's focus before the member's next move, instead of the dialog's
  going, which passed on its first check and only drained a timer. _Why:_ the sibling test
  had the same race and failed 4 in 32 runs on dev under load; waiting for the notice's focus
  in both gives 0 in 52 (reviewer) and 20 of 20 alone (orchestrator).
- **D-318-6 · The three private focus spies go.** `amend-visit-sheet`, `offline-shell` and
  `create-session-form` use the shared spy. `offline-shell` now checks the outcome rather
  than the recorded call. _Why:_ one model of inert, not four.

- **D-318-7 · A test that moves focus while a confirmation is open moves it after the
  confirmation goes.** #315's "moves nothing once focus has moved on" focused a link while
  the Remove confirmation still made the page inert, so under the spy the move was dropped
  and the held press nudged the page. It now waits for the confirmation to go, focuses the
  link, checks it has focus, and only then lets the re-read fail. _Why:_ a member can move
  focus only once the page is no longer inert. It still bites: with `saved-line.tsx`'s
  `stillAt` check broken, it fails.

## Refines

- **D-214-7 and D-221-14:** the seven confirm-path tests now fail if `useModal`'s return to
  the opener (D-90-9) breaks. They still do not test the give-back, which does nothing there
  in a browser. The device pass is no longer the only guard of that return.
- **D-287-1's test:** the hand-rolled recorder is replaced by the outcome under the shared spy.
- **D-90-11 and D-300-15's "jsdom enforces no inert":** component tests now enforce it for
  `focus()`. The E2E still owns clicks, Tab order and focus moving off an element that
  becomes inert.
- **#215's known limits:** answered (see its file).

## Evidence

`npm test` after the rebase onto dev 5d33e4a: 304 files, 5525 tests; lint and typecheck clean; household-screen 20 of 20;
reviewed with one fix.

## Known limits

The setup's restore removes user-event's focus patch after each file's first test. It only
matters while the document is faked hidden (four files fake it, and all pass).

## Relies on

D-90-9, D-90-11, D-208-6, D-214-7, D-215-1, D-221-14, D-287-1, D-300-15.
