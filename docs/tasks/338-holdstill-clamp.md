# #338 · HoldStill keeps a browser clamp as if the member scrolled

- **Status:** Done on dev (branch `fix/338-holdstill-clamp`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #301, #315, #330, #339, #342

## Task

At the page foot, a poll cleared a failed re-read's line (and a row's sentence) above the view and the
last row moved 84px; on Chromium a nearest scroll then moved the page 549px. Two separate causes
fire in **one commit** (the issue's "about 28s later" was the rig waiting for the 30s poll):

1. The browser's clamp already holds the last row at the foot, and `holdShift` added its own -84.
2. The 549px is `usePressFocus`'s nearest scroll for a press that focused its button. `failed()`
   stopped the member-scroll watch (D-300-21), so `moved()` read false when the next read drew the
   sentence, whatever the member did since.

UI logic and tests only; `openapi.yaml`, schema and server are untouched. Choices C1 to C3 were
taken as defaults by the orchestrator and are **open to the owner**.

## Decisions

- **D-338-1 · The 84px is HoldStill scrolling its own change from a scroll the browser had
  already clamped at the page's end.** _Why:_ the rig's traces (WebKit 1907 to 1614, then -84).
- **D-338-2 · A commit's line holds on one scroller share one frame** (`src/lib/hold-commit.ts`):
  `joinCommit(el, scroll)` gives `base` (the scroll before the commit), `add`, `put` and `leave`,
  in a WeakMap; the last member to leave deletes it. Each hold moves a shared target by its own
  change and scrolls to `min(target, max(end, now))` (`commitShift`, `scrollEndOf` in
  `hold-still.ts`); the cap never adds movement. Refines D-315-1, answers D-330-8. _Why:_ the
  per-commit accounting D-330-8 asked for; a clamp is never kept as the member's scroll and a
  second hold never reads the first's `scrollBy` as one. _Refined by D-349-4:_ a row's sentence
  can join too, and the record lasts until the microtask queue runs.
- **D-338-3 · Any move the browser makes inside the commit is undone, a raise as well as a
  lowering, by a hold that scrolls (C1, open to the owner).** _Why:_ follows D-342-6; D-330-3
  (lowering only) is about a wait of seconds, which has member input and toolbars; a synchronous
  commit has neither. WebKit's own move on Records is now undone here (dev left it to
  HoldReorder); the final position is identical.
- **D-338-4 · A hold scrolls only when its own line asks for a change.** A line in view scrolls
  nothing, even if the browser moved the page in that commit. _Why:_ scope; D-315-1's rule for a
  line in view is unchanged.
- **D-338-5 · A later hold judges above or in view against the commit's `base`, the view the
  member left.** Refines D-315-1's measure. _Why:_ WebKit can move the page between two
  snapshots once anchoring goes off on `<body>` (D-342-6, R-269).
- **D-338-6 · The target is capped at the scroller's end, read fresh; a page already past its end
  (iOS keyboard) is not scrolled back by the overshoot.** Applies D-330-6. _Why:_ WebKit honoured
  scrolls past the end; the overshoot is the keyboard's, not a clamp to keep.
- **D-338-7 · A kept control's hold (D-315-13) measures the control on screen in the commit's
  frame (`+ toBase`, from the review) and records where it left the page with `put`.** _Why:_ it
  already sees the clamp, and a later hold must build on it, not undo it.
- **D-338-8 · Holds that stand aside (`heldForRow`, D-315-3) join no commit; `joinCommit` is
  called last in the snapshot and the commit is left in a `finally`.** _Why:_ a leaked record
  gives the next commit a stale base.
- **D-338-9 · Rejected:** subtracting drift (D-330-8: two holds read each other's scroll);
  #342's `shift - moved` used alone (right only for one hold per commit); a viewport frame for
  lines (it composes only if React runs holds top-down, and a slot with nothing after it has
  nothing to hold).
- **D-338-10 · The 549px is fixed in the same change (C2, open to the owner): `failed()` no longer
  stops the member-scroll watch.** It still ends the keep-still wait. The watch ends at the
  give-back, the arrival, `landed()`, the next press or unmount. Refines D-300-17, D-300-21 and
  D-301-22: a member who scrolled after a failed re-read keeps their place, by key or by tap.
  _Why:_ a member who moved on keeps their place; one removed call, as D-331-9 folded one in.
- **D-338-11 · After a scroll the app cannot see (VoiceOver, Switch or Voice Control, a
  programmatic scroll), a press's sentence is still pulled into view after a failed re-read (C3,
  open to the owner).** D-301-22 is kept. _Why:_ #300's known limit for unseen scrolls; the
  issue's 0px holds only for a scroll the app sees (the rig's `scrollTo` is not one).
- **D-338-12 · `HoldReorder`, `arrived()`, `usePressFocus` and the shift functions are
  unchanged.** _Why:_ #342 rewrites `hold-reorder.tsx`, #339 changes `leave`/`arrived`, and
  none shares a commit's frame with HoldStill in a way that breaks. _Refined by D-349-1:_
  `arrived()` now joins the frame after a failed re-read.
- **D-338-13 · No E2E.** _Why:_ D-37-6, D-315-11, D-330-11; jsdom sees the arithmetic and the
  device check covered layout.
- **D-338-14 · Near the foot the view moves to the foot.** Within about 42-293px of the foot at
  16px, when a line and an unheld row-to-sentence change go above the view in one commit, the
  page ends at its foot as intended, so the rows in view move by the distance to it (an iPhone
  tap 150px above moves -150; dev moved -66 by counting the clamp twice). _Why:_ root cause is
  #315's known limit (an unheld row replaced by its sentence in a commit where a line changes);
  see Open items. _Root cause answered by D-349-1 for a row with a sentence;_ the near-foot case
  has not been reported as measured since.

## How existing decisions are handled

| Decision                   | Handling                                                                         | By                 |
| -------------------------- | -------------------------------------------------------------------------------- | ------------------ |
| D-315-1                    | Refined: line holds share a frame per commit; judged against `base`              | D-338-2, D-338-5   |
| D-315-13                   | Applied: the kept control measures on screen, now in the commit's frame          | D-338-7            |
| D-330-8                    | Answered: the per-commit accounting it asked for                                 | D-338-2            |
| D-330-3                    | Refined for a synchronous commit: a raise is undone too (C1)                     | D-338-3            |
| D-300-21                   | Refined: `failed()` is no longer among the stops                                 | D-338-10           |
| D-300-17, D-301-22         | Refined: a member who scrolled after a failed re-read keeps their place; C3 kept | D-338-10, D-338-11 |
| D-339 C3                   | Refined the same way (a Chromium tap that kept its button, then a scroll)        | D-338-10           |
| #315 limit 2, #330 limit 1 | Clamp part answered; the unheld-row part stands                                  | D-338-2, D-338-14  |
| D-342-6                    | Applied: WebKit's in-commit move is undone by HoldStill's holds too              | D-338-3            |

## Evidence

- Gates: 367 files, 7237 tests under coverage, `src/lib/**` at 100%; lint, typecheck and format
  clean. Linux container E2E on 1a00482 (dev 2ef3719): 251 passed, 42 skipped, 0 failed.
- Bite proofs: the plan's 10 groups, plus `toBase` dropped, the old `Math.min(target, end)`, and
  `stop()` back in `failed()` (fails 3 tests).
- Review passed: S1 (kept control in the commit frame) and N1 to N6 done. The #339 interplay is
  tested: a tap that focused its button, then a scroll after a failure, gives no nearest scroll.
- Device check (production builds, dev 85f1acb against the branch; Pixel 5, iPhone 13, desktop
  and iPad panels; 396 records, no errors):
  - the issue's case (a session's households, two lines, a seen scroll to the foot, the poll
    clears them): last row 0px in all 20 runs, by touch, wheel and End, at 16/32px, tap and key,
    no blank band. Dev: iPhone tap +84/+200; Pixel 5 633/2741; iPhone key 777/3198;
  - Home's revisit list, three lines in one commit at the foot: 0px (dev 236px at 16px, 692 at
    32px, Join this session under the nav); mid-page identical to dev;
  - the 549px: after a failed re-read and a seen scroll, nothing scrolls to the sentence, which
    takes focus (dev 355-633px Pixel 5; 355/777 iPhone by key). A programmatic scroll still gets
    D-301-22's nearest scroll (633px Pixel 5), by design;
  - identical to dev: #315 SavedLine (24 rows) and the pressed button at the foot (0px); #324's
    two lines (household page 32 rows; history panel and PanelNote 24/24); #331's Records holds;
    #330 and #340 arrival on WebKit. On Chromium two failed-then-second-press paths differ by 11
    and 74-76px (the clamp no longer double-counted);
  - WebKit's in-commit move on Records (434-2590px) is undone; final position identical;
  - an E2E subset of 23 passed; the merged tree (with #339) measured identical.
- Not checked: real devices, momentum, Safari's toolbar against `innerHeight` in `scrollEndOf`,
  VoiceOver.

## Known limits

- **HoldReorder is outside the frame.** Under the in-commit-move premise its snapshot is taken
  in the moved frame, as on dev; no case was reached.
- **A kept control after a line that runs later in tree order would be counted twice.**
  Unreachable today, same as dev. Do not read D-338-2 as "works in any order" for kept controls.
- **Near the foot** the view moves to the foot (D-338-14; root cause answered by D-349-1).
- **On iOS with the keyboard up** `now` may read past the end; the cap no longer scrolls back
  by the overshoot (D-338-6).
- **Unseen scrolls** keep D-301-22's nearest scroll (D-338-11).

## Relies on

D-37-6, D-300-5, D-300-17, D-300-20, D-300-21, D-301-13, D-301-22, D-315-1, D-315-3, D-315-7,
D-315-11, D-315-13, D-324-4, D-330-3, D-330-6, D-330-8, D-330-11, D-331-9, D-339-1, D-342-6.

## Open items

- **For the owner (defaults taken, work not stopped):**
  - C1: any move inside a commit is undone, not only a lowering (D-338-3).
  - C2: the 549px fix goes in here, not its own issue (D-338-10).
  - C3: D-301-22 is kept, so after a scroll the app cannot see, a press's sentence is pulled into
    view after a failed re-read (D-338-11).
- **Filed as #349, fixed there (D-349-1):** a row replaced by its sentence above the view is not held
  in a commit where a line changes (about 209px mid-page at 16px; #315 Known limits 1 and 2).
  Fixing it would remove D-338-14's move to the foot.

## Open questions

None beyond C1 to C3.
