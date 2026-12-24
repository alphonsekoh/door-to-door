# #353 · In a panel body, a desktop Chrome click lands the sentence a few px off from Safari's

- **Status:** In progress (PR #386, branch `fix/panel-tap-arms-margins`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #300, #332, #339, #340, #348, #350

## Task

After a tap in a sheet's body, the tap rule's arms place the row's sentence against the body's own
edges. A desktop Chrome click focuses its button, so D-300-18's nearest scroll then ran too and
moved the sentence by its scroll margins; in Safari focus stayed on the panel and it did not. UI
logic and tests only (`src/lib/hold-still.ts`, `src/lib/hooks/use-left-row.ts`).

The PR takes the issue's second option, skipping the nearest scroll. The owner has ruled only on
D-353-3.

## Decisions

- **D-353-1 · After a kept tap in a sheet's body, no nearest scroll follows; the arms alone place
  the sentence.** `useLeftRow` passes `scroll: false` to the give-back when the row scrolls in a
  `[data-sheet-body]` and its tap was kept (`alone`). Supersedes D-339-7 in part; refines D-300-18,
  D-339-3 and D-350-4. _Why:_ the scroll ran on one engine only, and its margins could move the
  sentence off the tap.
- **D-353-2 · `alone`, a held sentence whose foot is past the body's foot is lifted to it, the
  floor winning (`inViewShift`).** Refines D-340-4 and D-340-6, which left held sentences to the
  nearest scroll. _Why:_ no scroll is left to do it. The tap stays in the sentence.
- **D-353-3 · `alone`, the above arm never lifts the sentence's top past the floor
  (`aboveShift`) (owner, 2026-12-24: accepted).** The row's old foot no longer wins there, so
  what followed the row can sit lower than it did. Refines D-300-17, D-332-1 and D-332-5. _Why:_
  no scroll is left to bring the top back.
- **D-353-4 · D-353-1 to D-353-3 apply on every engine.** So Safari's landing in a panel changes
  too, in the two cases of D-353-2 and D-353-3. _Why:_ `alone` reads the scroller and the tap, not
  what had focus.
- **D-353-5 · Unchanged:** the page; key presses, and presses with no kept tap, in a sheet's body;
  focus still goes to the sentence (D-300-5, D-350-1); a panel still gets no scroll margin and no
  pinned bound (D-348-6).
- **D-353-6 · Rejected: matching the arms to the sentence's scroll margins,** the issue's first
  option, built first on this branch and removed. _Why:_ it moved Safari's landing off the tap near
  the panel's top and foot.

## How existing decisions are handled

| Decision                   | Handling                                                                              | By               |
| -------------------------- | ------------------------------------------------------------------------------------- | ---------------- |
| D-339-7                    | Superseded in part: no nearest scroll after a kept tap; it still runs for key presses | D-353-1          |
| D-300-18, D-339-3, D-350-4 | Refined: the nearest scroll is skipped after a kept tap in a sheet's body             | D-353-1          |
| D-340-6                    | Refined: the ceiling is the only bound again, on both engines, and binds held ones    | D-353-1, D-353-2 |
| D-340-4                    | Refined: a held sentence cut off by the body's foot moves                             | D-353-2          |
| D-300-17, D-332-1, D-332-5 | Refined: in a sheet's body the kept foot no longer wins past the floor                | D-353-3          |
| D-348-6                    | Kept: no margin and no pinned bound; what it left to #353 is answered                 | D-353-1, D-353-5 |
| D-348-10                   | Kept for the page; its reason (the held sentence's foot) is met here by the lift      | D-353-1, D-353-2 |

## Evidence

As the PR reports it:

- Full Vitest suite (6080 tests), lint, format and typecheck passed locally.
- Playwright rigs outside the repo ran the history panel in Chromium and WebKit; every WebKit tap in
  the edge rig landed on the sentence.
- Not run: E2E, coverage thresholds, a real iPhone or iPad.

## Known limits

Tradeoffs the PR states, not approved by the owner:

- **Desktop Chrome no longer scrolls a cut-off panel sentence further into view** once the arms have
  placed it. For a tap in the body's top 12px, up to 12px of the sentence stays above the body
  (D-332-10's floor).
- **The engines can still differ by a few px.** In Chrome, focusing a half-hidden button scrolls the
  body before the click.

Also on `dev`, not this PR: desktop Chrome often ignores a click on a button half hidden at a
panel's edge.

## Relies on

D-300-5, D-300-17, D-300-18, D-332-1, D-332-3, D-332-10, D-339-1, D-340-1, D-340-6, D-340-7,
D-348-6, D-350-1, D-350-3.

## Open questions

- For the owner: are the tradeoffs under Known limits accepted? Not asked yet. D-353-3's narrowing
  of D-300-17 is accepted (2026-12-24).
