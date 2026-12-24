# #348 · A tap in the top band: the nearest scroll undoes the tap rule's floor

- **Status:** Done on dev (branch `fix/348-top-band`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #332, #339, #340

## Task

A tap in the view's top ~25-50px still left the previous row's control (note 3's Remove from
list) under the thumb, on both engines. D-332-10 lets the sentence rise into the top band after
a kept tap (`floor = min(view + C, tap - 12)`). Then D-300-18's nearest scroll, and a sheet's
return-focus `bringIntoView` (`useModal`), use the sentence's own `scroll-margin-top`, the full
clearance, and pulled it back down. UI logic and tests only (`src/lib/hold-still.ts`,
`src/lib/hooks/use-left-row.ts`, one attribute in `sync-status-bar.tsx`); `openapi.yaml`,
schema and server are untouched.

Choices C1 to C4 below were taken as defaults by the orchestrator and are **open to the
owner**.

## Decisions

- **D-348-1 · The sentence carries the tap rule's floor as its scroll margin.** After a kept tap
  on the page, `arrived()` writes the floor as an inline `scroll-margin-top` on
  `scrollTarget(sentence)`, in view px rounded down, before `giveBackPress`. Every later nearest
  scroll stops at the floor: D-300-18's (both branches) and a sheet's return focus (D-300-6).
  _Why:_ one source of truth for where the top may go, and it covers the return-focus path.
  Refines D-300-18, D-332-10, D-339-5, D-340-6.
- **D-348-2 · The margin is measured to the sentence's own top.** A `<p>` inside a `tr` sits 8-12px
  below the row, so the offset is added. _Why:_ the nearest scroll aligns the sentence's edge, not
  the row's (review N1).
- **D-348-3 · The margin is written on every arrival; `""` when unused.** Key presses, no kept
  tap and panels write nothing, which resets it. _Why:_ an emptied list scrolls the
  `EmptyUnderLine` pair, which outlives a sentence; D-300-18 stays as dev for those arrivals.
- **D-348-4 · Rounded down to a whole px.** _Why:_ Chromium lands the arm's scroll fractionally
  (DPR 2.75); a margin above the landing would draw a sub-pixel nearest move.
- **D-348-5 · The floor is `min(view + C, max(tap - 12, view + pinnedFoot(sentence)))`
  (`tapFloor`).** `pinnedFoot` is the larger of the update banner (`--banner-top`), the pinned
  sync row (`SYNC_PINNED`) and a stuck table head (the sentence's table's `th`; 0 in card
  layout), measured at arrival. Refines D-332-10 and **corrects its _Why_**: 12px does not keep
  the top clear of a pinned sync row; a tap within 12px of the bar's foot tucked the top under
  it. The click proves only the tap point at the press, and chrome can arrive during the wait. The
  banner's `|| 0` is the floor at the view's top, so there is no `max(0, ...)`. Pinned chrome
  wins over the 12px margin (C1); the top is never above the view's top (C2). The table head
  was added from review; an orchestrator default.
- **D-348-6 · Page only; panel bodies get no margin and no pinned bound (C4).** The panel passes
  `-Infinity`, so it is byte-identical. _Why:_ #353 owns D-339-7. _(#353 keeps the no margin and no pinned bound, D-353-5, but the panel is no longer unchanged: it skips the nearest scroll after a kept tap, D-353-1.)_
- **D-348-7 · `SYNC_PINNED` is exported from `hold-still.ts` and used by the sync bar.** Precedent:
  SCROLL_TOGETHER and `holdAnchoring`'s inline `overflow-anchor`: runtime geometry, not a token
  (D-111-5 does not apply).
- **D-348-8 · The margin stays on the sentence for its life (C3).** _Why:_ a sheet's return focus
  runs later (Records' Amend, session households' Remove) and must honour it too.
- **D-348-9 · It also applies to in-view landings that are not held.** Refines D-340-1, D-340-5
  and D-340-6 for those: the floor's margin binds wherever the landing's top is above the
  clearance, not only in the row's top 12px (D-340-5). _Why:_ one rule on the page; review S1
  tested the in-view arm.
- **D-348-10 · Rejected: skipping D-300-18 after a kept tap.** _Why:_ D-340-6 relies on that scroll
  to bring a held sentence's foot clear of the nav, and a sheet's return focus would still pull
  the sentence down.
- **D-348-11 · Rejected: a `floor` option on `giveBack`.** _Why:_ it misses the return-focus path
  and changes `usePressFocus` (D-339-3 holds).
- **D-348-12 · D-339-5's nearest scroll is a no-op in the band.** The Records foot-wins case at
  32px (arm -10, nearest -137) was not re-measured. _Why:_ the top now sits on the margin, which
  is the nearest's own bound.
- **D-348-13 · No E2E** (D-37-6, D-332-8, D-340-13). _Why:_ jsdom sees the arithmetic; the device
  check, the engines.

## How existing decisions are handled

| Decision                  | Handling                                                                                   | By                |
| ------------------------- | ------------------------------------------------------------------------------------------ | ----------------- |
| D-332-10                  | Refined: bounded by what is pinned; its _Why_ (12px clears a pinned sync row) is corrected | D-348-5           |
| D-300-18                  | Refined: after a kept tap its nearest scroll stops at the floor, not the clearance         | D-348-1           |
| D-339-5                   | Refined: a no-op in the band now                                                           | D-348-12          |
| D-340-1, D-340-5, D-340-6 | Refined: the margin applies to in-view landings that are not held                          | D-348-9           |
| D-300-6                   | Applied: a sheet's return focus honours the margin                                         | D-348-1, D-348-8  |
| D-339-3, D-339-7          | Applied unchanged: `usePressFocus`; panels left to #353                                    | D-348-6, D-348-11 |

## Evidence

- Gates: 367 files, 7270 tests under coverage, `src/lib/**` at 100%; lint, typecheck and format
  clean. Linux container E2E on d43e073 (dev d639c75): 251 passed, 42 skipped, 0 failed; again after merging dev a4d10b7 (#351) in (071d4c5): gates clean (367 files, 7298 tests) and 251 passed, 0 failed.
- Offline and PWA specs: 20 passed.
- Bite proofs: the plan's 11 (the `max(0)` one dead, so dropped), plus the above-arm-only write,
  the `<p>` offset and the table head.
- Review passed. S1 (a test of the margin on the in-view arm) and N1 to N3 (the `<p>` offset, the
  sticky table head as pinned, a real return-focus test through `useModal`) done.
- Device check, production builds, dev d639c75 against the branch, Pixel 5 and iPhone 13, 16 and
  32px. Taps at 2-55% down the household page's note 4:

  | Tap           | dev                                         | this branch                          |
  | ------------- | ------------------------------------------- | ------------------------------------ |
  | 2% / 4%, 16px | top 56, note 3's Remove from list under tap | top 0 / 12-14, the sentence under it |
  | 8%, 16px      | top 56                                      | top 36-41                            |
  | 32px          | top 56                                      | same pattern                         |
  | 12% and 55%   |                                             | identical to dev                     |
  - The nearest scroll moved 0px in every case, with 12-13.7px of sentence above the tap.
  - Follow-ups the same. Session households through ConfirmDialog at 32px: the top stops at the
    floor (dev 56, "Remove Blk..." under the thumb).
  - Pinned sync row ("1 waiting to send"): the top never above the bar's foot (44). With it
    pinned, a tap at 48 leaves 4px of sentence between the thumb and the bar's "View" (C1).
  - Update banner, a 68px stand-in: the top at 68 or more; dev left Remove from list under taps
    at 72-100. Chrome arriving during the wait is honoured.
  - Records Amend's return focus: the sentence lands under the tap; dev left another card's Amend
    under the thumb. Withdraw with a typed reason fixed too.
  - The margin resets after a key press and on an emptied list.
  - Identical to dev: key presses, lower taps, the panel, #338's cases and Records holds.
  - Both engines honour an inline `scroll-margin-top` in `scrollIntoView({block:"nearest"})`, with
    no sub-pixel moves. 0 errors and 0 overflow in 385 rows.

## Known limits

- **A sync bar that wraps taller than 44px** keeps the floor at the clearance, as dev.
- **The real update banner was not checked**, only a stand-in.
- **The foot shortfall** (D-340-9, D-330-7) still leaves Remove from list under the thumb at the
  foot at 16px.
- Not checked: real devices, TalkBack, VoiceOver.

## Relies on

D-37-6, D-300-6, D-300-18, D-330-7, D-332-8, D-332-10, D-339-3, D-339-5, D-339-7, D-340-5,
D-340-6, D-340-9.

## Open items

- **For the owner (defaults taken, work not stopped):**
  - C1: pinned chrome wins over the 12px margin (D-348-5): a tap just under a bar gets less than
    12px of sentence above it. The alternative is D-332-10 verbatim.
  - C2: the sentence's top is never above the view's top (D-348-5).
  - C3: the margin stays on the sentence for its life (D-348-8).
  - C4: panels are left to #353 (D-348-6).

## Open questions

None.

## Notes from later issues

- _#353, D-353-1:_ D-348-10's rejection stands for the page only. In a sheet's body the scroll is skipped after a kept tap, and the arms lift a held sentence's foot themselves (D-353-2).
