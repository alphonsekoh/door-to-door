# #340 · After a tap, a tall row that began in view leaves the next row's control under the thumb

- **Status:** Done on dev (branch `fix/340-in-view-tap`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #330, #332

## Task

D-315-4 kept the sentence's top where the row's top was. A tall row whose button sits lower
than the sentence is tall (a session's households, Follow-ups, the household page) leaves the
next row's text or link under the thumb. UI logic and tests only (`src/lib/hold-still.ts`,
`src/lib/hooks/use-left-row.ts`); `openapi.yaml`, schema and server are untouched.

Choices C1 to C5 below were taken as defaults by the orchestrator and are **open to the
owner**.

## Decisions

- **D-340-1 · The in-view arm, after a kept tap (`inViewShift`).** The sentence's top stays at
  the row's old top when that holds the old tap point with 12px of row either side
  (`rowTop + 12 <= tap <= rowTop + height - 12`). Otherwise its middle goes on the tap.
  Refines D-315-4 and D-300-17's in-view branch. _Why:_ D-315-13 and D-315-15 (the line, never
  another control, under the thumb), the issue, and D-332-4 (half a sentence either side).
- **D-340-2 · No tap kept means top to top, as dev.** A key press, a member's scroll during the
  wait, focus gone to a field, or a tap outside the row (D-332-3). _Why:_ a member who moved on
  keeps their view.
- **D-340-3 · "Held" is judged at the row's old top, not where the sentence was drawn.** _Why:_
  it is about where the sentence lands; a line arriving or going above in the same commit
  (D-315-3) moves only where it is drawn, and both targets are absolute, so `shift` absorbs it.
- **D-340-4 · Rows already held do not move, so the rule steps at the margin (C1).** _Why:_ the
  issue's "rows already covered don't move"; a continuous rule like D-332-5's would move
  Records' covered phone cards.
- **D-340-5 · #332's floor is shared (D-332-10).** `TAP_MARGIN` moves to `hold-still.ts`. In
  this arm it binds only for a tap in a row's top 12px near the view's top (C2).
- **D-340-6 · A ceiling on the sentence the rule moves, the floor winning (C3).** Its foot goes
  no lower than the view's foot less its own `scroll-margin-bottom` (nav, safe area, banner,
  focus room), or a panel body's foot (`ceilingOf`, as `keepShift`, D-315-13). If a sentence
  taller than the band cannot meet both, its first words stay in view. _Why:_ the middle on the
  tap moves the sentence towards the nav. On the page after an iPhone tap `giveFocusBack` falls
  back to `<body>`, or `bringIntoView` runs, so D-300-18's nearest scroll does run; the ceiling
  equals its bound, so that later scroll is a no-op rather than a second jump after paint. The
  device check found no page case where the ceiling changes what the member sees: there it is a
  consistency guard. In a sheet body focus stays on the panel, so the ceiling is the only bound. _(Refined by D-350-1, D-350-3: on WebKit focus now moves from the panel to the sentence, without a scroll.)_
  It applies only to a sentence the rule moves: held and no-tap sentences rely on the nearest
  scroll, as on dev. _(Not true of a panel body on Chromium after #339: D-339-7. Refined by #353: after a kept tap in a sheet's body no nearest scroll runs on either engine, D-353-1, and the ceiling binds a held sentence too, D-353-2.)_
- **D-340-7 · The above arm gets the same ceiling (refines D-332-1, D-332-5).** After a tap,
  when both the foot-kept landing and the middle landing would leave the foot under the nav, the
  foot is lifted to the ceiling; the floor still wins. _Why:_ the same reason as D-340-6. D-332-5
  said the kept foot "moves nothing D-300-17 got right"; a kept foot under the nav now moves.
- **D-340-8 · Under #330's keyboard guard the tap is read in the lowered view (M1).** When a
  field has been focused since the press the browser's lowering is kept (D-330-3), so the tap
  becomes `tap + min(0, scrolled - before.scroll)`, the thumb's screen point in the view the
  member now sees, for both arms. A panel never takes it (`typing` is window-only). A raise while
  typing is ignored, consistent with D-330-3 (untested). _Why:_ on a typed-reason sheet at the
  page end the tap was read against the old scroll: the page scrolled an extra 230px (178 for
  Withdraw) and another row's note was under the thumb; dev was fine. Foot cases are back to
  dev's -244 and -192.
- **D-340-9 · At the page head the sentence lands as close as the page allows (C4).** _Why:_
  D-330-7 at the other end: a scroll cannot pass the start, and reserving space would be a new
  visible behaviour for its own issue. Follow-ups' first row at scrollY 0 is 179px short at 16px,
  the next row's text (not a control) under the tap; a panel top is 91px short, 126px on the
  iPad at 32px (dev 181).
- **D-340-10 · Scope.** Changed: un-noted presses (iPhone, desktop Safari, the iPad panel), in
  the in-view arm with a kept tap, plus the above-arm ceiling and the M1 correction. Unchanged:
  key presses, the below arm, #330's drift and cap, HoldStill, HoldReorder, noted presses,
  callers and `usePressFocus`. _("Noted presses" superseded in scope by #339, D-339-1: a pointer tap on the leaving row's own button is kept still.)_
- **D-340-11 · In a sheet flow the tap is still the opener's (D-332-7).** The confirm's spot is
  not governed.
- **D-340-12 · D-330-10's in-view criterion is refined:** top to top where the tap is held; the
  middle to the tap where it moved; the foot at the ceiling, or the top at the floor, where
  clamped. The above arm's foot-to-foot criterion gains the ceiling (D-340-7).
- **D-340-13 · A pure function beside `aboveShift`; no E2E** (D-37-6, D-330-11, D-332-8). _Why:_
  jsdom sees the arithmetic, the device check the engines.

## How existing decisions are handled

| Decision                             | Handling                                                                                                | By                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| D-315-4                              | Refined: top to top only where the tap is held, or there is no tap                                      | D-340-1, D-340-2          |
| D-300-17 (in-view branch)            | Refined: after a kept tap the sentence lands under the thumb                                            | D-340-1, D-340-6          |
| D-330-10                             | Refined: in-view criterion per D-340-12                                                                 | D-340-12                  |
| D-332-1, D-332-5                     | Refined: the above arm's foot is lifted to the ceiling when under the nav                               | D-340-7                   |
| D-332-6, D-332-12                    | Superseded in scope: "above arm only" and "rows that began in view are identical to dev" no longer hold | D-340-1, D-340-10         |
| D-332-14                             | Answered: the in-view arm's hazard                                                                      | D-340-1                   |
| #330 Known limit 4                   | Answered                                                                                                | D-340-1                   |
| D-330-3, D-330-7                     | Applied: keyboard guard kept (read in the lowered view); shortfall accepted                             | D-340-8, D-340-9          |
| D-315-3, D-300-18, D-332-3, D-332-10 | Applied unchanged                                                                                       | D-340-3, D-340-5, D-340-6 |

## Evidence

- Gates: 363 files, 7159 tests under coverage, `src/lib/**` at 100%; lint, typecheck and format
  clean. One unidentified test failed once on the first run and passed on the rerun. Linux
  container E2E on a28cc8d (dev c80fffe): 251 passed, 42 skipped, 0 failed.
- Native E2E: Pixel 5 106 passed, 0 failed; the iPhone and wide projects had 11 load-spike
  timeouts, which passed 11/0 rerun alone.
- Bite proofs: the plan's 16; 3 for the above-arm ceiling; the M1 correction dropped, or applied
  without the `typing` condition; the two re-geometried floor-wins tests.
- Reviews: should-fix S1 (record the above-arm change, C3's real reason) done here; M1 from the
  device check fixed in a28cc8d.
- Device check, iPhone 13 by tap, dev c80fffe against the head: the sentence is under the old tap
  point on every in-view case.

  | Case                                | dev, under the tap       | head                              |
  | ----------------------------------- | ------------------------ | --------------------------------- |
  | Session households issue case, 16px | Blk 127's household link | +113                              |
  | A block's only household            | link                     | +134                              |
  | Low taps at 32px                    | link                     | +272 to +355, foot at the ceiling |
  | Follow-ups Mark done, 16px          | next row's text          | +178                              |
  | Admin door                          |                          | +156                              |
  | Household page                      |                          | +90 (+430 at 32px, low tap)       |
  | Timeline                            |                          | +49 / +126                        |
  | History panel, iPad and desktop     |                          | +180                              |
  | Records cards, tap near an edge     |                          | ±41, +112 at 32px                 |
  - Held taps move 0px, including mid-card on Records.
  - The ceiling keeps the foot at the nav (or the install banner) with 13-14px of sentence below
    the tap. The panel body's foot is exact; dev was 77-153px short.
  - Gating and regressions identical to dev: a touch scroll during the wait, Pixel 5 and key
    presses, #330's paths, #331's hold, #332's above arm (within 2px), #300, #315 and HoldStill.
    0 errors in 248 records.
  - M1 rechecked: foot cases back to dev's -244 and -192 with the sentence under the tap; mid and
    low cases still land exactly.

## Known limits

- **The page head and foot shortfalls** (D-340-9, D-330-7): the sentence lands as close as the
  page allows.
- **A held tap means no move (C1):** a tap just inside the 12px margin keeps dev's landing, one
  just outside moves up to about half a sentence.
- **A raise while typing is ignored** (D-340-8) and untested.
- **Focus after Withdraw or Remove from list (not this PR, on dev too):** on iPhone focus ends on
  `<body>` rather than the sentence. Records' Amend sheet does return focus to the sentence.
- Not checked: a real keyboard, Safari's toolbar, desktop and iPad Records, real hardware.

## Relies on

D-37-6, D-300-6, D-300-17, D-300-18, D-315-3, D-315-4, D-315-13, D-315-15, D-328-1, D-330-3,
D-330-7, D-330-10, D-332-3, D-332-4, D-332-7, D-332-8, D-332-10.

## Open items

- **For the owner (defaults taken, work not stopped):**
  - C1: a held tap means no move, so the rule jumps at the 12px line (D-340-4).
  - C2: the 12px margin at the row's top too (D-340-5).
  - C3: a ceiling, with the floor winning (D-340-6, D-340-7).
  - C4: the shortfall near the page top is accepted (D-340-9).
  - C5: the visible moves, about 113px on a session's households and 178px on Follow-ups at
    16px, and up to 430px at 32px (D-340-1).
- **Possible new issue, not filed:** on iPhone, after Withdraw or Remove from list, focus ends on
  `<body>` rather than the sentence (dev too).

## Open questions

None.

## Notes from later issues

- _#348, D-348-9:_ D-340-1, -5 and -6 are refined for in-view landings that are not held: the floor's scroll margin binds wherever the top lands above the clearance, and the nearest scroll honours it (D-348-1).
- _#353, D-353-2:_ D-340-4's "rows already held do not move" is refined in a sheet's body: a held sentence cut off by the body's foot is lifted to it.
