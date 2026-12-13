# #316 · Home's Refresh reads quietly on a poll

- **Status:** Done on dev (branch `fix/316-refresh-poll-quiet`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #301, #233

## Task

Found in #301's device checks. On Home, the 30-second poll used Refresh's path, so the
button turned into a disabled "Refreshing…" on every poll, failed ones included, and a
member's keyboard focus on it was lost. UI and tests only.

## Decisions

- **D-316-1 · Only a press on Refresh disables it and shows "Refreshing…".** The interval
  poll and the visibility catch-up (read `"poll"`), the first read and Try again (read
  `"first"`) leave it alone. _Why:_ a disabled control drops focus (R-199), and the
  flicker reads as a press.
- **D-316-2 · A Refresh pressed while a poll is out reads at once.** D-301-20 skips only
  polls. The press becomes the newest read (D-301-21), the poll's answer or failure is
  dropped, and Refresh stays disabled until its own read lands, then gives focus back.
  _Why:_ the press must not be lost or re-enabled early. This interleaving is new.
  Supersedes D-233-8 in part (its poll-re-enables clause).
- **D-316-3 · Vitest only, no E2E.** _Why:_ D-233-10, D-37-6. Bites: with the old
  `read !== "first"`, the failed-poll test, the "enabled and focused while a poll is out"
  test and the Refresh-during-a-poll test fail alone; with `giveBack()` moved outside the
  newest-read guard, the Refresh-during-a-poll test fails. `apiFetch.mockReset()` was
  added to the file's `beforeEach`.

## Handling of earlier decisions

| Decision                             | Handling                                            | By      |
| ------------------------------------ | --------------------------------------------------- | ------- |
| D-233-8                              | Superseded in part: the poll-re-enables clause only | D-316-2 |
| D-301-3, D-301-6, D-301-20, D-301-21 | Kept                                                | D-316-1 |

## Known limits

- `apiFetch` has no timeout. A hung poll keeps `out` above 0, so later polls are skipped
  until it settles (D-301-20). Refresh still reads in that window; before, it stayed stuck
  on "Refreshing…".

## Evidence

`npm test` 298 files, 5294 tests; coverage 354 files, 6732 tests; `active-session.test.tsx`
20 of 20 runs (47 tests); session-lifecycle and record-visit 28 passed on mobile-chromium;
reviewed with one fix round.
