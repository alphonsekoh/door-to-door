# #317 · A filter change caught by an amendment takes the record off with nothing said

- **Status:** Done on dev (branch `fix/317-filter-amend-sentence`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #304, #300, #301

## Task

#304 (D-304-11) sends a first-page read again when one is still out as an amendment saves.
If the new answer did not draw the record, its row and Amend went with no sentence and focus
fell to `<body>` (10 of 10 cases, verify-304-r2 N1). Two siblings failed the same way: a
failed re-sent pick (its alert takes the list's place) and a kept row the landing moves. UI
and tests only; `openapi.yaml` is untouched. Applies on Records, All records and a session's
records; Team records has no first-page filters and the patch path was already covered.

## Decisions

- **D-317-1 · A re-sent first page that lands without the amended record replaces it with a
  sentence, which takes focus.** Records, All records, a session's records. Amends D-304-11
  ("no sentence"); closes #304's known limit. _Why:_ D-300-2 gives every row a change takes
  off a list one rule, and N1 measured the failure.
- **D-317-2 · The words depend on the read that was sent again (owner, 2026-12-06, Q1 (a)).**
  A pick says "Amended. It is not among these records." (`AMENDED_NOT_AMONG`, chosen by
  `resentWords`); a reload or retry keeps D-304-2's "Amended. It no longer matches these
  filters." Extends D-304-2. _Why:_ under a pick the record may never have matched, or may
  match and sit past the first page (100 rows, 50 on a session's records), so D-304-2's words
  would be false or would blame the amendment.
- **D-317-3 · Focus goes to the sentence**, never to the filter control that changed, a
  heading or a count. It takes focus as drawn, only if focus fell to the page; if the read
  lands before the sheet closes, the sheet's `returnFocus` already names it (D-300-6,
  D-304-4). _Why:_ D-300-3 says targets are lines, never controls; a second Enter on a focused
  `<select>` opens the picker; no screen has a list heading; counts go stale (D-300-10).
- **D-317-4 · The sentence's place is D-300-4's.** The row's index at the press among the rows
  now drawn, else the end, else above the empty line. On All records among its household's
  records while one is drawn, else among the households at `groupAt`. _Why:_ a sentence above
  the list sits off screen (D-213-2, #282).
- **D-317-5 · A `resent` ref per screen detects it.** The amendment that sends the read sets
  it (`visitId`, `householdId`, `at`, `groupAt?`, `words`, `shown`); the first first-page
  answer of the current generation consumes it, **including a newer panel reload or Try
  again's**, still with the re-sent read's words. `leftAfterRead` checks it. A pick (in the
  effect's timer), a search change, Clear filters, Record for a member and the read's failure
  drop it; a second save replaces it. _Why:_ scoped to the amendment, no extra request, and a
  later pick or search would clear its sentence anyway (D-300-2). The Amend press rule is
  D-317-13.
- **D-317-6 · `load` gains only stable `useLeftRow` callbacks** (`leave`, `giveBack`,
  `failed`), destructured and listed in its dependencies, never an inline closure. _Why:_
  D-313-1: a changing dependency re-runs the pick effect, which clears the sentence and reads
  again.
- **D-317-7 · A kept record gets its Amend's focus back** if the landing dropped it:
  `giveBack()` with no fallback, no scroll (D-208-3, D-208-4, D-301-8). _Why:_ Records sorted
  by interest moves the row as the read lands.
- **D-317-8 · A re-sent pick that fails gives its alert's message focus.** `failed()` then
  `giveBack(pickAlert, { scroll: false })`; D-301-23 still brings the alert into view.
  `ListNote` takes an optional `alertRef`, and `tabIndex={-1}` is set **only where a screen
  passes it** (not on every alert). Extends D-300-7 (a line that replaced a departed opener
  takes its focus); refines D-301-4 (`ListNote` takes no focus itself, except here). _Why:_
  the focused Amend left with the list; the target is the message, not Try again (D-300-3).
- **D-317-9 · The sentence takes focus over "Loaded." when a retry was sent again.** "Loaded."
  still shows. No code: Try again's `giveBack(loaded)` is a no-op unless focus is on `<body>`;
  a test pins it. Refines D-301-22. _Why:_ focus answers the last press, and the Amend press
  came after Try again.
- **D-317-10 · `OwnRecords`' `onAmended(amended, at)` carries the row's index.** The re-send
  path still returns `false`; Team records ignores `at`. _Why:_ a session's records places its
  own sentence (D-304-9).
- **D-317-11 · An iPhone tap** draws the sentence and brings it into view (D-300-18); focus
  stays where WebKit left it (D-90-9's tap limit).
- **D-317-12 · Vitest per screen in the D-208-6 shape, no new E2E** (D-37-6, D-304-6). _Why:_
  the sheet-to-sentence path is `useModal`'s `returnFocus`, which the `teams.spec` line guards
  (D-300-15). Beyond the plan, the kept tests end with a panel reload and extra cases were
  added.

Fix round (eaf4170), from the device check and review:

- **D-317-13 · An Amend press on another record drops the pending re-send; on the same record
  it keeps it.** `dropOtherResent` on Records and All records; `OwnRecords` takes an optional
  `onPress(entry)` for a session's records. Refines D-300-6; keeps D-304-4. _Why:_ a sentence
  for the first record would otherwise appear while a second record's sheet is open or saved.
- **D-317-14 · `leave()` accepts `replaced: true`: a re-sent landing keeps nothing still.** It
  takes no measurement, does no keep-still compensation and leaves anchoring alone. Refines
  D-300-17. _Why:_ the list was replaced, not patched, so the old row's place means nothing in
  the new rows (device F1: an extra -184 to -476px on iPhone; now 0px). A browser can still
  clamp the scroll when the new list is shorter.
- **D-317-15 · The sentence's focus ring has room.** A `--focus-room` token (4px) and the
  `scroll-clear-sentence` and `scroll-clear-sentence-bottom` utilities, which add it to
  `scroll-clear-nav`'s bottom margin. _Why:_ flush with the nav or banner, the 3px ring sat
  1-3px under it (device F2, 26 cases).
- **D-317-16 · The failed pick's message has `px-3 py-2`, and the alert box went from `p-4` to
  `p-2`** so the text stays where it was. _Why:_ the ring hugged the text (device F3).
- **D-317-17 · Test limit: the Records "kept and moved" test runs without a blur stand-in.**
  In this flow jsdom keeps focus on the moved row (React moves other nodes), so "drop the kept
  `giveBack()`" cannot be shown red in jsdom. This corrects the earlier claim, both ways: the
  first said jsdom drops focus, and the round-1 review said jsdom 31 does and the stand-in was
  removed. Neither holds for this flow. The device check proved it (check 6): Chromium fires a
  `blur` with no related target as the read lands, and Amend gets focus back in the same frame
  with 0px scroll; WebKit fires no blur but ends the same. _Why recorded:_ the prover's bite is
  device-proved, not unit-proved.

## How existing decisions are handled

| Decision                                                    | Handling                                                                | By       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------- | -------- |
| D-304-11                                                    | Amended: a re-sent read that lands without the record leaves a sentence | D-317-1  |
| D-304-2                                                     | Extended: a re-sent pick's words                                        | D-317-2  |
| D-301-22                                                    | Refined: the sentence takes focus over "Loaded." after a re-sent retry  | D-317-9  |
| D-301-4, D-300-7                                            | Refined, extended: the failed pick's message takes focus                | D-317-8  |
| D-300-6                                                     | Refined: another record's Amend press drops the pending re-send         | D-317-13 |
| D-300-17                                                    | Refined: a replaced list keeps nothing still                            | D-317-14 |
| D-304-4                                                     | Kept                                                                    | D-317-13 |
| D-300-2, -3, -4, D-304-2, D-90-9, D-208-3, D-208-4, D-208-7 | Applied unchanged                                                       |          |

## Evidence

- Device check round 1 (verify-317-r1.md, at 5712c37) passed, with three findings fixed in
  eaf4170 (F1 to D-317-14, F2 to D-317-15, F3 to D-317-16). 96 slow-pick cases on both phones
  at 16 and 32px, by key and tap: one sentence at the record's place, one PATCH, one re-sent
  read; focus by key and Pixel tap 60/60; iPhone tap draws it whole 36/36; a second Enter
  does nothing 48/48.
- Re-sent reload or Try again: #304's words, focused; after a retry "Loaded." shows, not
  focused (24 cases). Shrink: the sentence lands at the end or above the empty line, clear
  (64). Desktop table row spans six columns, clear of the sticky head at 1280 and 1024 (12).
  A failed re-sent pick: focus on the message, whole at 32px (52). Kept and moved: 12/12.
  Regressions: #304's cases, #300 by key 109/109, Cancel 44/44. E2E 82 passed, 0 failed.
- The fix round has no separate device pass beyond the 0px probe on the shift (F1): 0px where it was -184 to -476px.

## Known limits

- Records: a re-sent read that finds the session ended (404) shows the no-session card, and
  focus falls to `<body>` (a screen replaced whole, older behaviour).
- A kept row the landing moves is focused with no scroll (D-208-4), possibly far off screen
  (5,000-16,000px in the probe); the patch path scrolls it into view.
- A failed re-sent pick that lands before the sheet's close falls to `<body>`.
- An iPhone tap leaves focus unmoved (D-90-9's tap limit).
- A browser can still clamp the scroll when a replaced list is shorter (D-317-14).

## Relies on

D-90-9, D-208-3, D-208-4, D-208-6, D-208-7, D-213-3, D-300-2, D-300-3, D-300-4, D-300-6,
D-300-15, D-301-23, D-304-2, D-304-4, D-304-9, D-304-11, D-313-1.

## Open questions

None. Q1's words were chosen by the owner (2026-12-06), D-317-2.
