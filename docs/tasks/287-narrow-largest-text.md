# #287 · The block screen at 320px and the largest text; the shell reads out its block

- **Status:** In progress (branch `fix/287-narrow-largest-text`)
- **Phase:** 5 - Polish
- **Depends on:** #278, #181, #196

## Task

Older than #278 and found there: at 320px and 32px the block header cut the street short
and the block tabs set a word a line, so the unit field opened under Save; and opening a
block in the offline shell announced nothing to a screen reader.

## Decisions

- **D-287-1 · The offline shell focuses its heading when the screen changes.** Opening a
  block focuses the block's h1; "The list" or Leave focuses the home's "Offline" h1;
  never on first mount. `PageHeader` takes `titleRef`, which makes the h1 `tabIndex -1`
  with no ring. The focus is a passive effect keyed on the open block, so it runs after
  `useModal`'s clean-up lifts `inert` (Leave from the confirm lands on the heading). The
  scroll stays in the layout effect (D-278-13). Online is unchanged: Next's route
  announcer reads the title. _Test refined by D-318-6:_ the outcome under the shared inert spy. Follows D-90-2 and D-196-24. _Why:_ the title stays
  "Offline", so nothing else tells a screen reader the screen changed. Relies on React
  running passive clean-ups before mounts, and `AnimatePresence` marking the exit during
  render. _Not taken:_ a polite live region (a second thing to keep in step with the
  heading); returning focus to the opened row (conflicts with D-278-13's scroll to top).
- **D-287-2 · Block tabs take `px-1` and `min-w-0`, so they are equal widths.** Refines
  D-111-49: "All units (N)" is one line at 390 and 393 at 32px in Apple's fonts, and two
  lines at 320 at 32px, where one line cannot hold. CI's DejaVu fonts may wrap at
  390/32, so the checks allow two lines. _Why:_ no side padding put the label against the
  border. `px-3` was tried and set a word a line, which pushed the unit field under Save.
- **D-287-3 · The inline header holds the street to one line and stacks it when narrow.**
  The street is one line in every inline header, so the stand-in and the street take the
  same height (D-181-6 kept and extended). Under 13 reader-em wide (a container query in
  em; the container's font size is the reader-rem) the street takes its own full-width
  row, and while stacked the way back is held to a 44px-tall target (D-111-54) centred on
  the title; side by side it keeps dev's 2.75 reader-rem. The header is a named container
  (`@container/head`) and every 13em query names `/head`, because the way-back cell is a
  container of its own and an unnamed query asked the cell's width. The way-back cell is
  `flex`, so the chevron sits on the title's centre, not on a text line. The header is
  then 88px at 32px at every width (measured 44/66/88 at 16/24/32px, 360 to 430px; 320px
  is 66/67/68 at 22/23/24px). `row-span-2` only with a subtitle. _Why:_ a street wrapping
  for one and not the other moved the form under a press (#199), and the stacked street
  must not cost the form height at 320px. _Rejected:_ `break-words` (the form jumped 28px
  as the session answered, a #199 regression); the stacked row with the 2.75rem way back
  (header 120px at 32px; the shell at 320x568 showed 14px of the unit field); a 10rem
  threshold (nothing for 320, cut long streets at 390 to 430).
- **D-287-4 · Measured: the offline shell at 320x568 and 32px shows 58px of the unit
  field above Save.** Dev showed about 46 to 64px depending on the session kind; online
  shows 98px. _Why:_ the figure D-287-3 was held to. Verifier round 3 matched dev's
  numbers on both engines (320x568 32px online 86px of the 96px field above the bar;
  393x727 32px "No response" 79px with its label whole) and found the unnamed container
  query and the chevron's text-line offset, fixed in faecbd8.
- **D-287-5 · No new E2E spec; `e2e/large-text.spec.ts` is extended** (D-111-37,
  D-111-65). `expectBlockHeaderAndTabs` at 320px checks the tab label lines (by Range),
  room to the edges, equal widths, a 44px row at 16px, `screenFaults`, and that the unit
  field's first line is in view above Save, online and in the shell. A header-height test
  renames the seeded street through the admin API for three streets and holds back
  `/api/sessions/active`, restoring the state in `finally` before `unroute`. D-181-8: the
  member-screens test's race is intact; the 320px step runs on a fresh load after the
  amend sheet. _Why:_ the layout cannot be seen by jsdom; one existing file already owns
  the largest text.
- **D-287-6 · On a short screen the offline shell's stack closes its gaps
  (`space-y-compact`).** A new utility in `globals.css` sets the gap between the shell's
  parts to the same clamp as `space-under-tabs`: 0.5 reader-rem on a short screen, otherwise
  `space-y-5`. `DockHost`'s stack uses it. _Why:_ CI's Linux run (DejaVu Sans) failed
  D-287-5's first-line check at 320x568 and 32px: the banner "Offline. Records save on this
  phone." sets on three lines there (two in Apple's fonts), so the field's top sat at 474px
  and its first line under the docked Save at 488px. `origin/dev` measured the same in the
  container (an older fault the stricter check exposed, not a regression of this branch).
  Compacting only the banner's gap left the first line about 10px under Save; the whole
  stack clears it. The check is unchanged. Refines D-287-4: the shell's figure at 320x568
  and 32px is now higher than 58px (not re-measured). At normal heights nothing changes.

## Relies on

D-278-13, D-181-6, D-181-8, D-111-37, D-111-49, D-111-54, D-111-65, D-90-2, D-196-24.

## Known limits

- Streets longer than about 19 characters at 320px and 32px (about 25 at 393/32) are cut
  with an ellipsis; the API allows 120.
- Older and out of scope: the "Waiting for review" and "My team" scope toggles set a word
  a line at 320px.
