# #350 · On an iPhone, focus ends on the page after Withdraw or Remove from list, though Amend gives it to the sentence

- **Status:** Done on dev (branch `fix/350-sheet-focus`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #340

## Task

After a sheet or confirmation opened from a row closed and the row left, an iPhone tap left
focus on `<body>` (the panel, in a history panel), while Amend and Android landed on the
sentence. Logic and tests only (`src/lib/hooks/**`, one attribute on `LeftLine`, one line in
`Sheet`); `openapi.yaml`, schema and server are untouched.

Cause: an iPhone tap focuses nothing, so the sheet's trigger is `<body>` and the sentence is
drawn only after the close; `usePressFocus` scrolled but gave no focus. In a panel a WebKit tap
focused the panel, and the give-back returned early. Amend worked because its sentence is drawn
in the close's own commit, where `returnFocus` finds it.

Choices C1 to C5 below were taken as defaults by the orchestrator and are **open to the
owner**.

## Decisions

- **D-350-1 · After a sheet or confirmation opened from a row closes on success and the row then
  leaves, the row's sentence takes focus when it is drawn, tap or key.** A press that opened a
  modal always had focus, because the modal took it (D-90-2) and owes it back (D-90-9,
  D-111-14). Refines D-300-5's "when the press had it" and D-208-3; extends D-300-6 to a
  sentence drawn after the close. _Why:_ one outcome for one kind of action; VoiceOver keeps its
  place. A plain tap that opened nothing (Mark done, Reopen, Try again) is unchanged (C1).
- **D-350-2 · A list tells a sheet flow by modal opens.** `modalsOpened()` (`use-modal.ts`) counts
  opens. `useLeftRow` latches, just after the press's own commit, whether a modal opened since
  the press; `leave()` owes focus when the row was pressed and the latch is set. _Why:_ no prop
  threading into `FollowUpItem`'s sheets, and it covers a sentence from a re-read. The latch came
  from review: a bare global count wrongly owed focus when an unrelated sheet opened during the
  wait.
- **D-350-3 · `giveBack(fallback, { owed })` focuses the fallback with `preventScroll`, from the
  page or from whatever holds the fallback (the panel a WebKit tap focused), never from a field
  or another control** (D-208-7). The scroll decision is unchanged. Refines D-233-4's "only when
  a button was noted". _Why:_ the panel case, and a generic option #354 can use.
- **D-350-4 · Focus adds no scroll.** The scroll decision is taken from where focus was before
  the owed focus, so D-300-18's nearest scroll runs as before and placement (#330 to #340) is
  untouched. The sheet body's own `onFocus` nearest scroll skips a row's sentence
  (`data-left-line`); otherwise in a panel the owed focus pulled the sentence about 56px and
  undid a member's scroll (D-111-31 scopes that handler to a focused field). _Why:_ review.
- **D-350-5 · A failed re-read spends the owed focus** (`failed()` clears it), as D-301-22
  spends a tap. _Why:_ "Loaded." answers the last press.
- **D-350-6 · A closing modal with nothing to give focus back to blurs what it holds as its exit
  starts.** Extends D-90-9 to when there is nothing to return to (C5). _Why:_ WebKit keeps
  focus in a closing sheet (D-315-13), which blocked the give-back.
- **D-350-7 · `owed` lives with the press.** Set at `leave` only when the row was pressed; cleared
  by `clear()`, `landed()`, `failed()`, the next press and the arrival. A cancelled sheet owes
  nothing. The stale cancelled press stays #355's.
- **D-350-8 · Logic and tests only; no E2E** (D-37-6, D-90-11, D-300-15). _Why:_ Playwright's
  WebKit is not iOS for mouse focus.

## How existing decisions are handled

| Decision                                             | Handling                                                                    | By               |
| ---------------------------------------------------- | --------------------------------------------------------------------------- | ---------------- |
| D-300-5 ("when the press had it")                    | Refined: a press that opened a modal had focus; the modal owes it back      | D-350-1          |
| D-208-3                                              | Refined: the app took the focus here, not the browser; plain taps unchanged | D-350-1          |
| D-233-4 ("only when a button was noted")             | Refined: an `owed` fallback takes focus with none noted                     | D-350-3          |
| D-300-6                                              | Extended to a sentence drawn after the close                                | D-350-1          |
| D-90-9, D-111-14                                     | Extended: a modal with nothing to return to blurs at the exit's start       | D-350-6          |
| D-340-6 ("in a sheet body focus stays on the panel") | Refined: focus moves from the panel to the sentence on WebKit               | D-350-1, D-350-3 |
| D-111-31                                             | Applied: the body's focus scroll stays for fields, skips a sentence         | D-350-4          |
| D-300-18, D-301-22, D-208-7, D-315-13                | Applied unchanged                                                           | D-350-4, D-350-5 |

## Evidence

- Gates: 367 files, 7265 tests under coverage, `src/lib/**` at 100%; lint, typecheck and format
  clean. Linux container E2E: _(pending; not yet run)_.
- Expected test flips, each tagged D-350-1: session-households tap Remove, attention-list tap,
  erasure-requests Withdraw tap, admin-records, consolidated-history and session-records "after
  a tap".
- Bite proofs: the plan's 10 mutations (mutation 2, `owed = wasPressed`, fails 7 tests across 4
  files), plus the `data-left-line` early return and the latch.
- Device check (production builds, dev d639c75 against this branch; iPhone 13 and Pixel 5, 16 and
  32px; 466 records, 0 errors):
  - Focus: nine flows by tap, key and tap-with-the-field-kept (Follow-ups Withdraw, Dismiss,
    Remove from list; Admin follow-ups Remove; the household page's Remove and Withdraw; a
    session's Remove; Add to list; Records Amend). All 99 records end on the sentence, no ring
    after a tap, a ring after a key. Dev on an iPhone tap: all 32 non-Amend records ended on
    `<body>`. Pixel 5 identical.
  - Scroll identical to dev: 54/54 at 16px; at 32px every case with matching row heights,
    including #340's typed-reason foot cases. A member who scrolled during the wait is not pulled
    back.
  - Panel (iPad, desktop Safari, desktop Chrome, 16px): scroll identical to dev at every frame,
    no pull-down at the top, a member's scroll kept; focus moves from the panel to the sentence
    on WebKit. The panel is unreachable on a phone and at 32px (below 64rem).
  - Plain taps unchanged: Mark done, Reopen, Try again, a failed-then-landed re-read, a cancelled
    sheet then a plain tap. An unrelated Edit opened during Mark done's wait does not make
    "Marked done." take focus.
  - A re-read landing during the exit: focus on the sentence, no errors.
  - Regressions: #331, #342 and #330 to #340 identical. Other modals' close is identical by key;
    by iPhone tap focus goes straight to `<body>`, a frame earlier than dev, scroll identical.
    Erasure Withdraw by tap now focuses "Withdrawn. Nothing was erased."

## Known limits

- By iPhone tap, other modals now drop focus to `<body>` at the exit's start rather than at
  unmount (same end state).
- The latch reads at the press's commit, so a modal opened later by the same press (none today)
  would not count.
- Not checked: VoiceOver, the real iOS keyboard, the iPhone history sheet (unreachable), real
  devices; a suggestion's Add to list, approvals' Reject, teams, Approve and Unblock.
- Status plus focus may read twice (D-300-9, kept). Rings are engine-defined (`:focus-visible`).
- Non-row openers whose line comes from `giveBack(line)` after a re-read (Sign out everywhere,
  D-300-7) are unchanged after a tap.

## Relies on

D-37-6, D-90-2, D-90-9, D-111-14, D-111-31, D-208-3, D-208-7, D-233-4, D-300-5, D-300-6,
D-300-18, D-301-22, D-315-13, D-340-6.

## Open items

- **For the owner (defaults taken, work not stopped):**
  - C1: plain WebKit taps that opened nothing keep focus on the page (Mark done, Reopen, Try
    again). Alternative: `owed = wasPressed`, one line.
  - C2: a member who scrolled during the wait still gets focus on the sentence, with no scroll.
  - C3: in a panel, focus moves from the panel to the sentence.
  - C4: one rule for every `useLeftRow` list, not only the issue's six flows.
  - C5: a closing modal with nothing to give back blurs what it holds as its exit starts
    (D-350-6).
- #354 (filed) can pass `{ owed: true }` to the same mechanism if the owner extends C1.

## Open questions

None.

## Notes from later issues

- _#353, D-353-1:_ D-350-4's "D-300-18's nearest scroll runs as before" no longer holds after a kept tap in a sheet's body; the focus is unchanged.
