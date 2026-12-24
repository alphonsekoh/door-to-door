# #349 · A row replaced by its sentence above the view is held when a line changes in the same commit

- **Status:** In progress (PR #389)
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #328, #338

## Task

A row whose change saved but whose re-read failed stays drawn under a reload line. A later read
then swaps the row for its sentence and clears the line in one commit. The line's change was held
(#338); the row's was not, so with the row above the view the page moved by the difference (about
209px at 16px). UI logic and tests only: `use-left-row.ts`, `hold-commit.ts`
and `use-press-focus.ts`.

The decisions below are the builder's, read from the code. The owner has ruled only on D-349-1
and D-349-7.

## Decisions

- **D-349-1 · After a failed re-read, a row that began above the view is held as its sentence
  replaces it, if a line hold ran on the same scroller in that commit (owner,
  2026-12-24: keep it).** The scroller moves by the sentence's height less the row's, instantly, by key press or tap; a row that began in view moves
  nothing. Refines D-300-17 (`failed()` used to end all keeping still), D-301-22 (its "no scroll"
  now means none to bring the sentence into view) and D-338-12 (`arrived()` now joins the frame);
  answers D-338-14 and part of #315's second known limit. _Why:_ the line's hold turns anchoring
  off, so the browser no longer covers the row.
- **D-349-2 · What the sentence replaces is measured in `placed`, during the render that drops
  it,** once per sentence, in the scroller's content coordinates. _Why:_ `failed()` discards the
  measurement made at the press, and this is the last moment the row is still drawn.
- **D-349-3 · If the row's group leaves in the same read, the whole group is measured.** Applies
  D-328-6. _Why:_ the sentence stands where the group was, so the group's height is what went.
- **D-349-4 · The sentence joins the commit's frame through `rejoinCommit`, whether or not other
  holds are still out.** The commit's record now lasts until the microtask queue runs, not until its
  last member leaves. Refines D-338-2. _Why:_ the sentence runs between the holds of the lines above
  and below it; one shared, capped target answers all of them, and a later commit never finds it.
- **D-349-5 · With no line hold in the commit, nothing is scrolled.** _Why:_ anchoring is still on,
  and scrolling as well would count the change twice where the browser anchors.
- **D-349-6 · A row whose re-read did not fail keeps D-300-17's path from the press.** _Why:_ it is
  already held; two holds would move the page twice.
- **D-349-7 · When a Try again's focus scrolls the page to "Loaded.", the row is not held (owner,
  2026-12-23: behave as `dev` does).** The scroll marks the commit's record (`viewTaken`), and
  `rejoinCommit` then gives the sentence nothing to join. A focus that scrolled nothing, or an iPhone
  tap after which the member scrolled, marks nothing, and the row is held as in D-349-1. Applies to
  a panel's body too, which scrolls on the focus itself. _Why:_ the
  hold scrolls to an absolute target worked out from before the commit, so it carried the page back
  and left focus on "Loaded." off screen (D-301-5, D-233-4). Below "Loaded." the row is no longer
  above the view, so there is nothing to hold.

## How existing decisions are handled

| Decision            | Handling                                                                       | By               |
| ------------------- | ------------------------------------------------------------------------------ | ---------------- |
| D-300-17            | Refined: a failed re-read no longer rules out holding the row                  | D-349-1          |
| D-301-22            | Refined: still no scroll to the sentence, but the page may be held             | D-349-1          |
| D-338-2             | Refined: a sentence can join; the record outlives its last member              | D-349-4          |
| D-338-12            | Refined: `arrived()` shares the frame; the rest of it stands                   | D-349-1, D-349-4 |
| D-338-14            | Its root cause is answered for a row with a sentence; near the foot, see below | D-349-1          |
| #315, known limit 1 | Stands: an earlier saved row leaves with no sentence and is not held           | -                |
| #315, known limit 2 | Answered for the row and its sentence only                                     | D-349-1          |
| D-328-6             | Applied: the group is what is measured                                         | D-349-3          |
| D-301-5, D-233-4    | Kept: "Loaded." takes focus and is brought into view                           | D-349-7          |

## Known tradeoffs

Not owner-approved; the 2026-12-24 ruling on D-349-1 did not cover them. The PR
suggests a follow-up issue for each of the first two; none is filed.

1. **Two rows leaving a block that stays:** the earlier one has no sentence and its height is not
   held (227px in the PR's rig, 388px on `dev`).
2. **A row whose own controls grow as its saved line clears** still moves the page (52px in the rig).
   `dev` moves the same without any row leaving.
3. **With no line change in the commit** (D-349-5) the page relies on the browser's anchoring, which
   WebKit applies only some of the time (R-269). From the code; not measured.
4. **A saved line in a row that stays, cleared by the same Try again,** still scrolls the page back
   from "Loaded.": its `HoldStill` runs after the focus. `dev` does the same (a jsdom test, not a
   browser); left as it was.

## Evidence

From the PR: Vitest (6084 tests), lint, typecheck and format pass. Rigs outside the repo, on Chromium
and WebKit, measured 0px for the issue's case and for a whole block leaving.

For D-349-7, a rig on Chromium and WebKit at 16 and 32px, on `dev`, the PR before the change and
the PR after it. After Try again and a scroll on, the page returns to "Loaded." by the same distance
as on `dev` (383px on a phone at 16px mid-page, 438px in the desktop panel; 0px before the change).
The same press by an iPhone or iPad tap, and a poll landing with the row above the view (mid-page and
60, 150 and 280px from the foot), stay at 0px. The follow-up list, the admin list with one and two notes a household, and the unit's
notes were measured too. The coverage thresholds pass.

Not measured with this code: All records, and a real device. Not run: E2E.

## Relies on

D-300-17, D-300-20, D-301-22, D-315-1, D-315-3, D-328-6, D-338-2, D-338-5, D-338-6.

## Open questions

- Whether tradeoffs 1 and 2 are accepted or get their own issues.
