# #332 · After a tap, the sentence of a row that began above the view lands under the thumb

- **Status:** Done on dev (branch `fix/332-tap-32-above`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #328, #330

## Task

At the largest text on an iPhone, a tap on a row that began above the screen left another
note's button under the thumb. D-300-17's "above" arm kept the sentence's foot at the row's
old foot; a tall row's controls sit far above its foot, so the row before's Edit moved into
the tap (single Mark done on a household-page note: the page moved 682px). UI logic and tests
only (`src/lib/hold-still.ts`, `src/lib/hooks/use-left-row.ts`); `openapi.yaml`, schema and
server are untouched.

Choices C1 to C5 below were taken as defaults by the orchestrator and are **open to the
owner**.

## Decisions

- **D-332-1 · The above arm, after a tap, puts the sentence under the thumb (C1).** The
  sentence's foot stays at the row's old foot only if the old tap point is already in the
  sentence's lower half; otherwise its middle goes on the old tap point
  (`aboveShift`: `Math.max(foot, middle)`), and its top is never above the floor (D-332-10).
  _Why:_ what lands under the thumb is the line, never another control (D-315-13, D-315-15),
  and #328's device criterion. Refines D-300-17. _(Refined by #340: the foot is lifted to the ceiling, D-340-7.)_
- **D-332-2 · The old tap point is read from the click, in the capture phase (D-315-13).** A
  passive capture `click` listener on `document` in `useLeftRow` keeps the newest click.
  `notePress` takes the pressed button and the pointer's offset into it (`tapOf`), only for a
  pointer click (`detail` > 0) still being dispatched (`eventPhase`). `leave()` turns it into
  content coordinates from where that button then sits, if the leaving row contains it. No
  press-time scroll is recorded (D-330-5 holds). _Why:_ an iPhone tap focuses nothing, so
  `document.activeElement` cannot name the button; `window.event` is deprecated
  (`no-deprecated`). The offset, not the button's box, also serves Records' row-wide Amend (a 1px
  button whose `::after` covers the row).
- **D-332-3 · "Still at it" gates it (D-315-13, D-315-21).** A member's scroll during the wait,
  or focus moved to a field outside a dialog, drops the tap and the foot rule applies.
  _Why:_ a member who moved on keeps their view.
- **D-332-4 · The middle goes on the tap, not the pressed button's top.** _Why:_ half a
  sentence of margin either side of the thumb; a one-line 32px sentence (82px) is shorter
  than Mark done (98px), so top-aligning left the button's foot uncovered. It also needs no
  box for a target that has none.
- **D-332-5 · The foot is kept when it already holds the tap in the lower half.** _Why:_ it
  moves nothing D-300-17 already got right, and `Math.max` keeps the rule continuous. The
  foot rule can therefore win with the top above the floor; the comment says so. _(Refined by #340: a kept foot under the nav now moves, D-340-7.)_
- **D-332-6 · Scope.** Changed: un-noted presses (iPhone, desktop Safari, the iPad panel), the
  above arm only. Unchanged: the in-view and below arms, #330's drift, cap and keyboard
  guard, HoldStill (D-315-3), noted presses, callers and `usePressFocus`. _(Superseded in
  scope by #340: the in-view arm changed too, D-340-1 and D-340-10; and noted pointer presses by #339, D-339-1.)_
- **D-332-7 · In a sheet flow the tap is the row's own button that opened the sheet, not the
  sheet's confirm (C5).** _Why:_ D-233-6, "where the press was". A Withdraw with a typed
  reason measures from the row's Withdraw.
- **D-332-8 · The rule is a pure function beside `keepShift` and `holdShift`; no E2E.** _Why:_
  D-37-6, D-330-11; jsdom sees the arithmetic, the device check the engines.
- **D-332-9 · D-330-10's above-arm criterion becomes "middle to the tap".** Foot to foot where
  the foot is kept, top at the floor where clamped.
- **D-332-10 · The floor is `Math.min(view + clearance, tap - 12)` when a tap is kept
  (`TAP_MARGIN`).** A click that reached the row's button proves that point was under no
  pinned chrome, so the sentence may rise into the band the clearance sets aside, but always
  keeps 12px of sentence above the tap. _Why:_ a fingertip is about 40 CSS px and Safari
  moves a touch to a nearby clickable element (Records' previous record is a row-wide Amend);
  12 also keeps the top clear of a pinned sync row, which ends 12px above the clearance.
  `tap - half` was rejected: the floor would never apply, which is C1's rejected alternative.
- **D-332-11 · `notePress` must run synchronously inside the press's click.** Otherwise the
  click is over, the tap is dropped and the foot rule applies. _Why:_ the `eventPhase` check
  (D-332-2) is what keeps a stale click from naming a tap.
- **D-332-12 · 16px moves too (C2).** What followed a tapped row that began above moves up
  (about 66px on a household-page note). _Why:_ the thumb outranks "the next row stays", as
  ruled in #315. Rows that began in view are identical to dev. _(Superseded in scope by #340:
  rows that began in view now move too, D-340-1 and D-340-10.)_
- **D-332-13 · Pixel 5 and other Chromium taps are out of scope (C3).** A Chromium tap focuses
  the button, so the press is noted and this arm never runs. _Why:_ folding it in would take
  pointer presses through keep-still on every engine, changing D-300-17's "a noted press needs
  none", which #300 to #330 device-checked on Pixel 5. _(Answered by #339, D-339-1: Chromium taps on the leaving row's own button are now kept still, and this arm runs for them.)_
- **D-332-14 · The in-view arm's same hazard is left alone (C4).** _Why:_ the issue asks to keep
  that arm; a tall row whose button sits lower than the sentence is tall can still put the next
  row under the tap (#328's 16px page sequence, #330 Known limit 4). _(Answered by #340, D-340-1.)_

## How existing decisions are handled

| Decision                    | Handling                                                            | By                |
| --------------------------- | ------------------------------------------------------------------- | ----------------- |
| D-300-17 (above branch)     | Refined: after a tap, the sentence lands under the thumb            | D-332-1, D-332-10 |
| D-330-10 (device criterion) | Refined: above arm is "middle to the tap" where the tap is moved to | D-332-9           |
| D-330-5                     | Applied: no press-time scroll baseline                              | D-332-2           |
| D-315-13, D-315-21          | Applied: the capture click, and "still at it"                       | D-332-2, D-332-3  |
| D-315-3, D-300-18, D-330-6  | Applied unchanged: HoldStill, the nearest scroll, the cap           | D-332-6           |
| #328 Known limit 1          | Answered by #332                                                    | D-332-1           |

## Evidence

- Gates: 363 files, 7129 tests under coverage, `src/lib/**` at 100%; lint, typecheck and
  format clean. Linux container E2E on d96305c (dev 5f0d1cd): 251 passed, 42 skipped, 0 failed.
- Bite proofs: the plan's 15, plus the floor without the tap, the cap dropped, and the margin
  dropped.
- Reviews: round 1 passed with S1 (the top band), S2 (the page foot and a cap test), S3 (docs)
  and nits, all done; round 2 passed with the 12px margin, done.
- Device check, production builds, dev 5f0d1cd against the branch, iPhone 13 by tap:
  - the issue's case (32px, note 4, row -168..620, tap at 330): dev moved -682 and left note
    3's Edit under the tap; now -457, the sentence under the tap, its middle 1.2px from it.
    #328's sequence -1960 to -1735;
  - Follow-ups' 7 neighbour cases, Admin follow-ups' door and the household timeline: dev had
    Edit or visit text under the tap; now the sentence, middle within 1.1 to 1.3px;
  - a session's households and Records unchanged (on a phone Records' sentence is taller than
    the card, so the foot rule applies and the bring-into-view covers the tap);
  - 16px: 66px less on a note that began above, sentence under the tap; rows that began in
    view identical to dev;
  - gating: a touch scroll during the wait keeps the foot rule, as dev; Withdraw with a typed
    reason measures from its own button; #330's keyboard guard still applies;
  - no regressions: Pixel 5 and key presses, #330's paths, #331's Records hold, #300, #315
    and #328 identical; no errors in 375 cases; native E2E 251 passed;
  - the iPad panel and desktop Safari take the new rule: the sentence was under the tap and
    still is, 14 to 28px higher.

## Known limits

- **The page foot.** With the page at its end there is no room to raise the sentence
  (D-330-7's shortfall); the previous note's control can be under the tap, as on dev.
- **"Saving..." shrinks the last row before `leave()`.** At 16px at the page end on Follow-ups
  the busy label is narrower, the controls fit on one line and the row shrinks 52px first.
  WebKit pulls the scroll back and the row above's Remove from list ends under the thumb, as on
  dev. Possible fixes: keep the busy button's width, or measure from the press.
  _Answered by #341 (D-341-1): the busy button keeps the larger footprint._
- Pixel 5 taps (D-332-13) and the in-view arm (D-332-14), as above.
- Not checked: the "went to a field" gate on a device (no list has such a field), real iOS touch
  adjustment, VoiceOver.

## Relies on

D-300-17, D-300-18, D-315-3, D-315-13, D-315-15, D-315-21, D-328-1, D-330-5, D-330-6, D-330-7,
D-330-10.

## Open items

- **For the owner (defaults taken, work not stopped):** C1 (D-332-1, 4, 5: the rule; the
  alternatives were the button's top always, or the middle always with no foot kept), C2
  (D-332-12: 16px moves), C3 (D-332-13), C4 (D-332-14), C5 (D-332-7).
- **Proposed new issues, not filed:** (a) Pixel 5 and other Chromium taps (C3); (b) the in-view
  arm's same hazard (C4); (c) the busy "Saving..." label shrinking the last row before
  `leave()`.

## Open questions

None.

## Notes from later issues

- _#348, D-348-5:_ D-332-10's floor is refined: never above the pinned banner, sync row or stuck table head, nor the view's top; its _Why_ that 12px keeps the top clear of a pinned sync row is wrong. The floor is also written as the sentence's scroll margin (D-348-1).
- _#353, D-353-3:_ in a sheet's body the kept foot (D-332-1, D-332-5) no longer wins with the sentence's top above the floor.
