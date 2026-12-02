# #216 · A dismissed hint hides in the tap's own render

- **Status:** Done (PR pending)
- **Phase:** 7 - Hardening
- **Depends on:** #192, #208, #211, #117

## Task

"a follow-up session > explains how it works once, until dismissed on this phone" failed
once under full-suite load: the hint was still there after Got it. The cause is real but
narrow, and `useHint` now hides the hint itself. Built in 6a066d9 and 768b691; only
`src/lib/hooks/use-hint.ts` and its tests changed.

## Cause

Shown, not assumed. The hint was drawn by a commit outside `act`, during `findBy`. Under
load its passive effects were still pending at the click: `useSyncExternalStore`'s
`subscribe` and React's store re-check (`updateStoreInstance`, R-264). `dismissHint`
dispatched `HINTS_CHANGED` with no listener, and the test asserted before React's
re-check would have hidden the hint. Evidence: 1 failure in 32 runs under parallel load,
with the subscription count one short at the click.

React re-checks `getSnapshot` in the passive phase, so a dismissal before subscribe is
drawn late, not lost. A real member would see the hint hide a moment late at worst; it
never stays.

## Decisions

- **D-216-1 · `useHint` keeps local state: `dismiss` calls `dismissHint(id)`, then
  `setHidHere(true)`; show = `!dismissed && !hidHere`.** _Why:_ the tap's own render hides
  the hint, so the three screen tests (`active-session`, `admin-follow-ups`,
  `follow-ups-screen`) stay unchanged. A failed storage write (`QuotaExceededError`,
  R-81) also hides it now, and it shows again on the next mount, so `hints.ts`'s "Shown
  again next time" stays true. _Research:_ R-264, R-81.
- **D-216-2 · This departs from the issue's proposal and from D-192-3.** The issue
  proposed a test wait first, and D-192-3 left the app unchanged when only tests read too
  soon. _Why:_ a test wait would pass while the hint's hide still depended on a store
  re-check that a late subscribe delays, and a storage failure left the hint up until
  remount. The hook is the one place that fixes both.
- **D-216-3 · The deterministic test stubs `window.addEventListener` so the
  `HINTS_CHANGED` and `storage` listeners never attach, standing in for pending passive
  effects, and asserts its premise (the spy was called with `HINTS_CHANGED`).** A second
  test covers a failing storage write. No retries, sleeps or longer timeouts (D-192-1).
  _Why:_ as D-208-6: without the premise the test could pass for the wrong reason.
- **D-216-4 · Proof.** Removing `setHidHere` fails both new tests; `dismissHint` writing
  `"0"` fails all three screen tests. 24 of 24 under parallel load, then the three screen
  files 10 times each, 91 of 91 every time. `npm test`: 263 files, 4490 tests; coverage:
  312 files, 5760 tests.

## Relies on

D-192-1, D-208-6, D-117-29, R-80, R-81.
