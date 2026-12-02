# #283 · Wide screens: the website layout, foldables and iPads

- **Status:** In progress; slices 1 (the app frame) and 2 (the desktop session planner, `feat/283-desktop-planner`) built, slice 3 not yet
- **Phase:** 7 - Hardening
- **Depends on:** #111, #117, #77, #32, #37

## Task

The app was a phone column at every width. Owner ruling (2026-12-01): under 640px the
phone, 640-1023px a roomier phone, from 1024px the website; a sideways iPad or an
unfolded Fold gets the website layout and stays touch-safe. Three stacked slices:
1 the app frame (this file's decisions so far), 2 the desktop session planner, 3 desktop
tables for the admin lists.

## Decisions

Slice 1 (D-283-1 to D-283-11). The code cites D-283-1, 2, 3, 5, 6, 7, 9 and 11.

- **D-283-1 · Layout by width only (owner).** Tailwind's `sm` (40rem) and `lg` (64rem):
  640 and 1024px at the browser's default text size, later where a browser's default text
  is larger (media queries read the initial size, not Dynamic Type). No user agent or
  device check. _Why:_ owner ruling; iPads report a Mac UA (R-21).
- **D-283-2 · One component tree; JS reads the band only for a sheet's motion and drag**
  (`useWideScreen`, `src/lib/hooks/use-wide-screen.ts`, server snapshot `false`). Nothing
  mounts or unmounts on a media query. `WIDE_QUERY` is `(min-width: 64rem)`, not the range
  form, to match the compiled CSS: Safari 15.4 to 16.3 has `:has()` (the rail offset) but
  not range queries, and the two must agree (R-265). A test ties it to `--breakpoint-lg`.
  _Why:_ folding mid-visit must not unmount a form.
- **D-283-3 · Width tokens in `globals.css`, in reader-rems:** column 48, page 80, sheet
  40, dialog 28, panel 32 (`max-w-column` and the rest); the rail is 5 chrome-rems
  (`--rail-width`, 80px at every text size). `--breakpoint-sm` and `--breakpoint-lg` are
  stated in `@theme`. `--shadow-sheet`, `--shadow-dialog` and `--shadow-panel` replace the
  sheet's one-off shadow literal (same values as before). `screen-(sm|md|lg|xl)` and
  `max-w-screen-sm` leave `src` (`widths.test.ts` scans for them). `--container-plan-pane`
  (`w-plan-pane`) comes with slice 2, at 16 reader-rems (D-283-16). Extends D-111-5, D-111-10. _Why:_ columns keep their measure
  as text grows; Tailwind's own `screen-sm` is 640px of nothing in particular.
- **D-283-4 · 640-1023px keeps the bottom tab bar.** The `ul` is capped at `max-w-column`.
  _Why:_ unfolded phones are used one-handed at the door, and one nav switch point keeps
  the Save pairing simple.
- **D-283-5 · From lg the nav is an 80px left rail: the same element and tabs, icon over
  label, 64px tabs at every text size, the badge, Account at the foot.** `nav` carries
  `data-primary-nav`; content and the fixed install and update banners clear it by
  `--rail-offset`, set with `:root:has(nav[data-primary-nav])` only while the nav is drawn,
  so sign-in, waiting and the offline shell get none. `--rail-offset` and `--rail-width`
  live in `:root`, not `@theme`, so `var()` resolves inside the `:has()` rule. The rail
  divides with `border-r`. _Tab order:_ main, then the rail, as the DOM already has it;
  this meets WCAG 2.4.1 without a skip link and leaves phones as they were. The plan's
  device-risk line said rail first; the orchestrator chose to keep DOM order (not an owner
  ruling), so a keyboard user at lg reaches the rail after the page. Refines D-111-60
  (its sizes hold; "bottom" only below lg) and D-111-19. _Why:_ a rail leaves 160px more
  than a labelled sidebar for the planner at 1024.
- **D-283-6 · `--nav-height` is 0 from lg; the docked Save sits on the bottom edge with
  its own lit edge.** Where no bottom nav is drawn (the rail from lg, the offline shell)
  `--nav-inset` is 0, and the docked Save and the floating install banner fill the home
  indicator's inset with their own padding (`dock-pb`, in reader-rem so the banner's top
  and bottom padding match; inside `chrome-size` it stays 12px). Under lg `--nav-inset`
  is the safe-area inset the nav's own padding covers, as before. Refines D-111-20 (edge
  to edge with the nav only where there is a bottom nav), D-111-46, D-77-12; keeps D-25-4
  and D-77-12's offline shell.
- **D-283-7 · Sheets by band.** Bottom sheet under sm; capped at 40 reader-rems and
  centred from sm; from lg a form sheet or confirmation is a centred dialog (28
  reader-rems for confirmations) and `presentation="panel"` a full-height right panel
  taking the top safe-area inset (centred dialogs drop the bottom-inset padding); nothing
  drags from lg. Motion is `travelFor` in `sheet-motion.ts`: the rise below lg, scale and
  fade for a dialog, a slide for a panel, a cross-fade for the scrim from lg and for
  reduced motion at every band. _Motion band:_ a sheet latches its band for each opening
  (a resize across lg mid-flight would swap the animation under it); the drag and the
  exit read the live width, since a throw or a dialog's fade is judged by the screen as
  it is now. Every moving band names x, y, scale and opacity, because Motion stops values
  dropped from `animate` and left a sheet stuck partway (verifier round 1, finding 1); a
  narrow thrown exit scopes the throw spring to `y` (R-266). Extends D-111-13; refines
  D-111-16, D-111-17, D-111-31 (the panel is full height). D-90-1 to D-90-11, D-111-18
  and D-111-41 to D-111-45 unchanged.
- **D-283-8 · Touch-safe at every band.** 44px targets, nothing by hover or right-click
  only; hover extras only under `(hover: hover)`. Extends D-30-8.
- **D-283-9 · The manifest has no `orientation`.** No decision covered "portrait". It is
  gone because a fold or an iPad is used sideways. _Known limit, now reachable:_ an
  installed phone held sideways takes D-111-48's short layout, and there the unit field
  opens under "Save and next" at 750x342 and 16px (iPhone 13, Safari) and at 844x390 and
  32px, in both engines (verifier round 1, finding 3). Not fixed here.
- **D-283-10 · Fold posture and viewport segments are out of scope.** _Why:_ the target
  phones show the browser one seamless screen.
- **D-283-11 · E2E: three wide projects (`foldable-chromium`, Galaxy Z Fold 7 984x1016;
  `desktop-chromium`, 1280x720; `tablet-webkit`, iPad Pro 11 landscape 1194x834) run only
  tests whose title ends `@wide`.** The phone projects ignore `wide-screens.spec.ts`.
  Five existing tests are tagged: the two largest-text sweeps and `pwa.spec.ts`' no
  sideways scroll, filter height and nav tap targets. Refines D-37-6 (still thin), extends
  D-32-18 and D-111-37 (the sweep runs in every band). Choices made building it:
  `@wide` in the title, not Playwright's `tag` option; wide-only tests skip by project name
  (`onlyOn`) and seed after that check (`withSession`); the desktop test asserts the
  shell's 80px `padding-left` (at 1280 the column clears the rail anyway); focus return
  opens End by Enter, because WebKit does not focus a clicked button; `chromeShare`
  ignores a side rail and `footTop` handles both layouts. New tests: the fold and unfold
  mid-visit (360, 984, 1040, 360, values kept); End's confirmation narrower than the screen
  with the bottom nav; rail geometry and a centred confirmation on desktop and iPad (Tab
  stays inside, the rail is inert, Escape returns focus); sheets crossing 1024px
  mid-motion (desktop and iPad); the docked Save over a home indicator (iPad; the phone
  check sets the offline shell's custom properties directly, the shell setting them is
  unit-tested).

Slice 2 (D-283-12 to D-283-19). The code cites D-283-14 to D-283-18.

- **D-283-12 · `GET /sessions` rows carry `blockCount` and `visitCount`** (`SessionListEntry`
  over `SessionFields`, as `Visit` over `VisitFields`; additive). Both come from grouped
  subqueries joined on, with distinct aliases (a correlated count hit a 42702 ambiguity),
  so the page and its total still run together: depth 1, two statements, pinned per
  D-252-3. Follows D-20-3, D-252-1. _Known limit:_ `listSessions` aggregates every visit on
  each call; fine at today's size, later a lateral join or subqueries limited to the page's
  ids.
- **D-283-13 · `GET /households/listed`: the follow-up list by household, for the
  planner (admin).** One predicate, `owedOnList`, in `list-rule.ts` beside `onRevisitList`,
  shared with the pick check (D-117-38) and proved by an agreement test: every id it
  returns is accepted by `POST /sessions`, and an unreturned household with a note is
  `409`. `GET /follow-ups` unchanged (D-22-1); counts households (D-117-56). The server
  orders by block name as text; the device re-sorts numerically. An entry whose notes
  vanished between the page and the notes read (a resolving visit, an erasure) is dropped,
  not answered as `500` for breaking `minItems`: a page may come back one short and
  `hasMore` may be true before an empty page. _Why dropped, not REPEATABLE READ:_ it keeps
  the two parallel reads and the pinned round trips (D-252-3). _To do:_ after #276 lands,
  add an erased household to the agreement test's `OFF_LIST`. _Why the endpoint:_ interest
  and last visit without a read per household (D-252).
- **D-283-14 · Tables are one semantic `<table>` per list, a table only where `lg` and its
  container are at least 36rem (`tabular`), otherwise today's cards.** Every element has an
  explicit `role` (WebKit drops table semantics when `display` changes). Columns new to a
  screen are absent below lg. _Why:_ the container query is in root rems, so large text
  falls back to cards and phones stay as they are. Sort headers are `th[aria-sort]` holding
  a button, at least 44px wide and high (D-283-8); logic in `src/lib/tables/sort.ts`. Phone
  rows: a tap anywhere toggles the row (the checkbox cell's label fills its cell), tinted
  by `has-[label:active]`, a `globals.css` utility replacing `press-row` on the door label
  (refines D-111-11 for table rows). Sticky heads sit below the pinned sync bar: only the
  pinned button carries `data-sync-pinned`, `:root:has([data-sync-pinned])` sets
  `--sync-row`, so sticky is banner-top plus `--sync-row`, 0 inside a sheet body; rows and
  the elements focus scrolls to (checkbox, its label, History) carry scroll-margin-top.
  The ungrouped `tbody`'s key is constant, so a change of first row does not remount it
  (focus returns to History). Status chip and Last visit dates stay on one line in table
  mode.
- **D-283-15 · Sessions is a table from lg; order and the first 25 unchanged, no sort.**
  The Kind column reads "Door-to-door" for a regular session, in the table only (card mode
  hides the Kind cell): refines D-117-20, which put a badge on follow-up sessions alone,
  because a column needs a value in every row.
- **D-283-16 · The planner is the New session form, two panes from lg; no new route.**
  D-117-39 kept (everything starts ticked); its summary now reads "Visiting N of M
  households" so it does not collide with the picker's `role="status"` line. The plan pane
  is 16 reader-rems (18 left the table under 36rem at 1024px). The container threshold is
  55rem with `gap-x-4` and `p-3` at planner width, so two panes hold at 1024px with a
  17px classic scrollbar while the table keeps at least 36rem. The sticky pane reads the
  count, then Create draft and Cancel, then the blocker and failure, then the by-block
  list, so Create draft is in view with a long list. A block heading shows "Blk N" on
  phones and "Blk N · street" from 1024px. `PickedSummary`'s list is focusable
  (`tabIndex` 0) so it scrolls by keyboard. At large text the panes stack. Enter in the
  planner's search, Overdue only and every row checkbox is swallowed; Enter in the session
  name still submits. Refines D-117-39.
- **D-283-17 · The planner sorts by block (grouped, default), interest, last visit and
  due, and filters by search, block, interest and overdue, on the device; filters and sort
  are form state, not the address.** Extends D-246-1, D-246-2; D-246-3 and D-257-1 do not
  apply (a form, never left by a navigation); block options come from the list, not
  `/blocks` (unlike D-246-5). _Tick all acts on the rows shown (orchestrator's decision
  after review; the owner can override):_ while any filter is set (a search of only spaces
  is not one) the buttons read "Tick shown" / "Untick shown"; "N ticked households are
  hidden by filters" with Show all at every width; the phone's "N households hidden" line
  only when none of the hidden rows is ticked. Show all also resets the sort to Door
  (orchestrator's choice; the owner can override). A block filter whose last household
  leaves the list is cleared. Refines D-117-39 (Tick all / Untick all) and D-117-22.
- **D-283-18 · From the planner, a household's history opens in a right-hand panel
  (`HouseholdHistorySheet`); changes in it re-read the list, quietly.** Quiet means sort,
  filters, the open panel and the ticks are kept. After a `409`, Create draft stays
  disabled while the list is read again and focus stays on the page, as D-221-15 (owner)
  requires, which is kept; a failed re-read shows "Could not load the follow-up list."
  with Try again and keeps Create draft disabled. Refines D-221-6 and D-117-38 (the 409
  path). Keeps D-160-7, D-90-9, D-252-12.
- **D-283-19 · Add households reads the same list through the same picker, without
  History, and from lg is also a sortable, filterable table inside its dialog.** Keeps
  D-117-42, D-117-43.

Slice 3: not yet built. Its decisions (the admin lists' tables, part 3's scope) will be
added here from D-283-20.

## Evidence

Slice 2 (fix round 3, d3bf879): coverage thresholds met; native E2E on five projects 232
passed, 35 project skips. Device checks rounds 1 and 2 (`scratchpad/board/verify-283s2-r1.md`,
`-r2.md`) and two review rounds. The planner E2E seeds its own blocks `P{C|W}{n}` on
"Planner Test Street" through sync and the follow-ups API and leaves a draft session
(sessions cannot be deleted; blocks are not cleaned up; the E2E database is reset per run,
D-37-4, D-37-7). The integration helper is `test/listed-page.ts`.

Slice 1:

- Coverage after fix round 2: 316 files, 5784 tests.
- Native E2E, five projects: 218 passed, 16 project-gated skips. Earlier rounds: 212 at
  2087e24, 221 at f3705dc.
- Verifier round 1: under 640px byte-identical to `dev` in 40 of 40 screenshots; its
  two should-fix findings (the stuck sheet, tab order) are D-283-7 and D-283-5, and the
  minor one D-283-9. Report: `scratchpad/board/verify-283s1-r1.md`.

## Known limits

Slice 2:

- A 240px page scroll in Chromium when focus goes to the picker after the household left
  the list (cause not found).
- Units run into the row's padding at 320px and 32px text (better than `dev`).
- Screen readers: the door is read twice (checkbox name, then rowheader); block heading
  rows count as rows; at phone width the picker and the Sessions list are tables without
  column headers, where they were lists; the hidden-ticks line is not a live region.
- `listSessions` aggregates every visit on each call (D-283-12).

Slice 1:

- Desktops with always-visible scrollbars (Windows, Linux): the centred column shifts by
  the scrollbar's width when a sheet's scroll lock hides it. `scrollbar-gutter: stable`
  was tried and removed: it left an undimmed 15px strip beside every open sheet (R-267).
- In the offline shell, scrolled to the very end, Save sits about 34px higher than
  before (the page keeps its own inset padding under the bar).
- The floating install banner's content sits 16px outside the column on wide screens
  (same on `dev`).
- Not checked in a browser: the rail offset in Samsung Internet and Huawei Browser, a
  real Fold, a real installed iPad's home indicator.
- Tab order at lg is main, then the rail (D-283-5).

## Relies on

D-111-5, D-111-10, D-111-18, D-111-48, D-90-1 to D-90-11, D-25-4, D-77-12, D-30-8, D-37-6;
slice 2 also D-117-22, D-117-38, D-117-39, D-117-40, D-221-6, D-221-15, D-246-1 to D-246-3,
D-252-3, D-257-1.

- Round 4: the Sessions table has its own `wide-table` threshold (46rem box, `tabular` is 36rem; the table needs 40.8rem in DejaVu, measured in the Linux container at 16-24px, and the title wraps anywhere) so large text falls back to cards before it scrolls sideways; Due dates keep to a line in table mode; focus returned to a trigger that moved off screen is scrolled to (`nearest`), and a field taller than the screen is no longer lined up by its foot (D-90-9, D-119-15).
- Round 5: the picker's controls carry the sticky-head scroll margin only where the head is sticky (a table box of 36rem, from lg); as cards it made a tall tile line up by its top, its foot under the sheet's bar, in DejaVu at the largest text.

## Open questions

Owner question A (part 3's scope) blocks slice 3 only; recorded with slice 3. Two slice 2
choices the owner can override: D-283-17's "Tick shown" and Show all resetting the sort.
