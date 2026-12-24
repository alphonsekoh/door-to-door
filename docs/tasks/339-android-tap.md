# #339 · On Android, a tap on a row that began above the screen can still leave another note's button under the thumb

- **Status:** Done on dev (branch `fix/339-android-tap`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #330, #332, #340

## Task

On Pixel 5 at 32px a tap on note 3's row moved the page -696px with no app scroll: Chromium's
own scroll anchoring did the old foot rule and left note 3's Edit under the thumb. For a row in
view it moved nothing. Chromium got the rules from before #332 and #340 because its tap focuses
the button, so the press was "noted" and kept nothing still. UI logic and tests only
(`src/lib/hooks/use-left-row.ts` and its callers' tests); `openapi.yaml`, schema and server are
untouched.

Choices C1 to C3 below were taken as defaults by the orchestrator and are **open to the owner**.

## Decisions

- **D-339-1 · A press is kept still when it focused no button, or when its pointer tap
  (`detail` > 0) landed on the leaving row's own button.** Decided once in `leave()` as
  `still = !noted || inRow !== null`. Refines D-300-17: "a noted press needs none" now holds only
  for key presses (`detail` 0). _Why:_ Chromium's tap focuses the button, so the old gate sent it
  to the browser's anchoring, which does not land the sentence under the thumb. TalkBack's
  activation is a simulated click with `detail` 0, so it takes the key path.
- **D-339-2 · A kept press gets anchoring off during the wait.** Both arms, #330's handling and
  #340's correction apply; HoldStill and HoldReorder stand aside. Widens D-300-20 to kept pointer
  presses on every engine. _Why:_ no Chromium anchoring between `leave()` and the app's scroll
  (`none` on `<html>` and `<body>`, released after).
- **D-339-3 · `usePressFocus` is unchanged.** The sentence still takes focus (D-300-5) with
  `preventScroll`, and D-300-18's nearest scroll follows in the same flush. _Why:_ no new
  focus rule; one `scrollBy`, `focus({preventScroll})`, nearest scroll, in one frame.
- **D-339-4 · Key presses and pointer presses outside the leaving row are unchanged.**
  _Why:_ a member who pressed a key, or tapped elsewhere (D-332-3), keeps their view.
- **D-339-5 · The nearest scroll after the tap rule is "mostly" a no-op, not always.** It moves
  0px in the normal cases, but in the top band and for Records rows above the view at 32px (the
  arm -10, then nearest -137) it moves the page too. _Why:_ both run in the same frame, so
  there is still one visible move. Corrects the plan's "a no-op".
- **D-339-6 · Answers D-332-13.** Chromium taps on the leaving row's own button take #332's
  and #340's arms. _Why:_ D-332-13 left them out to keep D-300-17's noted branch; the measured
  Android failure above is the reason to take them in.
- **D-339-7 · Panel bodies on Chromium: the nearest scroll is not a no-op (S1).** The arms use
  clearance 0 and the body's foot as the ceiling; the nearest scroll uses the sentence's
  scroll-margin (about 64px at the top, about 20px at the foot). A desktop Chrome or Galaxy Fold
  click focuses the button, so the nearest scroll runs. D-340-6's "in a sheet body focus stays on
  the panel, so the ceiling is the only bound" no longer holds for Chromium clicks. Accepted: no
  worse than dev. _(Superseded in part by D-353-1: after a kept tap in a sheet's body the nearest scroll no longer runs; it still does for key presses.)_
- **D-339-8 · Bite proofs.** The plan's seven (some in a changed form), plus N1's row and N3's
  focused opener-tap, which fail with the gate back to `!noted`. _Why:_ the gate is the fix.

## How existing decisions are handled

| Decision                                  | Handling                                                                   | By               |
| ----------------------------------------- | -------------------------------------------------------------------------- | ---------------- |
| D-300-17 (noted-press branch)             | Refined: "a noted press needs none" holds only for key presses             | D-339-1          |
| D-300-20                                  | Scope widened to kept pointer presses on every engine                      | D-339-2          |
| D-332-13                                  | Answered: Chromium taps are in scope                                       | D-339-6          |
| D-332-6, D-340-10 ("noted presses")       | Superseded in scope: a noted pointer tap on the row's button is kept still | D-339-1          |
| D-340-6 (sheet body "ceiling only bound") | Refined: not true for Chromium clicks in a panel body                      | D-339-7          |
| D-300-5, D-300-18, D-332-3                | Applied unchanged                                                          | D-339-3, D-339-4 |
| D-301-22                                  | Unchanged for Chromium taps that kept their button after a failed re-read  | C3               |

## Evidence

- Gates: 366 files, 7182 tests under coverage; lint, typecheck and format clean. Linux container E2E
  on 618a825 (dev 29091de): 251 passed, 42 skipped, 0 failed.
- Device check, production builds, dev a55522d against this branch:
  - **Pixel 5 by tap, 16/32px, 28 cases:** the sentence is under the old tap point in all but
    three expected page-edge shortfalls (page head, scroller end, page foot), none with a control
    under the tap. Dev at 32px left note 4's case and Follow-ups with Edit under the tap, and at
    16px Remove from list. Note 4 at 32px now moves -457, sentence at 324-406, tap at 366.
  - **One visible move:** one `scrollBy`, `focus({preventScroll})`, then the nearest scroll, in
    one frame; the nearest moved 0px in these cases. Focus is on the sentence after every tap,
    with no ring drawn, as on dev.
  - **Anchoring:** `none` on `<html>` and `<body>` during the wait, released after.
  - **Sheet flows** (Withdraw and Remove with a reason, mid, low, foot; Records Amend; 24
    cases): the sentence is under the tap. In-view Records cases move -40 to +110px where dev was
    40-110px off.
  - **Desktop Chrome by mouse:** the sentence lands under the pointer in all 6 cases; the History
    panel scrolls by its own body, the page does not move. Galaxy Fold exact.
  - **Unchanged:** Pixel 5 keys (24), iPhone keys (14) and taps (14); #331's hold, #342-like
    sorts, filters, #315 with a reorder; HoldStill at the foot.
  - **Scroll during the wait** on Pixel 5 now matches iPhone: up keeps the view; down at 16px
    applies the foot rule (-156) instead of dev's top-to-top.
  - `record-visit` and `follow-up-session` E2E on Pixel 5: 28 passed, offline save included. No
    errors in 178 records.

## Known limits

- **A panel body on Chromium** (D-339-7, review S1): desktop Chrome and desktop Safari can land a
  few px differently for the same click in the panel.
- **Page edges** (D-330-7, D-340-9): three Pixel 5 cases fall short at the page head, scroller
  end and page foot; no control is under the tap.
- **The nearest scroll can move the page too** (D-339-5), in the same frame.

## Relies on

D-300-5, D-300-17, D-300-18, D-300-20, D-301-22, D-315-13, D-330-3, D-330-7, D-332-1, D-332-3,
D-332-10, D-332-13, D-340-1, D-340-6, D-340-9.

## Open items

- **For the owner (defaults taken, work not stopped):**
  - C1: both arms apply on Chromium, not only rows that began above (D-339-1).
  - C2: every Chromium pointer press takes the rule, desktop Chrome and the Galaxy Fold included
    (D-339-1).
  - C3: D-301-22 is unchanged for Chromium taps that kept their button after a failed re-read.
- **Candidate new issue, not filed: #332's top band, confirmed on both engines.** For a tap within
  about 25-50px of the top, D-332-10's floor lifts the sentence into the band and D-300-18's
  nearest scroll pulls its top back to the 56px clearance in the same frame. Pixel 5 16px tap
  27.7: 28px gap, note 3's Remove from list under the tap. iPhone 16px tap 24.6: 31px gap, Remove
  from list under it. At 32px: gaps of 28-49px, text under the tap. From a tap about 73-81px down
  the sentence covers it. iPhone is identical on dev; on dev Pixel the same taps left Remove from
  list or Edit 44-207px from the sentence, so #339 is never worse on Android.
- **Possible follow-up:** derive the panel's floor and ceiling from the sentence's scroll margins
  plus the body's scroll padding (D-339-7).

## Open questions

None beyond C1 to C3.

## Notes from later issues

- _#338, D-338-10:_ C3 (D-301-22 unchanged for a Chromium tap that kept its button after a failed re-read) is refined: if the member scrolled after the failure, no nearest scroll; an unseen scroll still gets it.
- _#348, D-348-12:_ D-339-5's nearest scroll is a no-op in the top band now: the sentence carries the floor as its scroll margin (D-348-1).
- _#353, D-353-1:_ D-339-7's nearest scroll, and D-339-3's "nearest scroll follows", no longer apply after a kept tap in a sheet's body. The follow-up above (deriving the panel's bounds from the margins) was tried and rejected (D-353-6).
