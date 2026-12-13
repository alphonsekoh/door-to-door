# #328 · A row's sentence lands one row too low when a row above it leaves in the same re-read

- **Status:** Done on dev (branch `fix/328-left-row-neighbours`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #300, #315, #317, #324

## Task

`leftPlace` put a leaving row's sentence at the row's index at the press (D-300-4). If a row
above it left in the same read (an earlier change's failed re-read left it drawn, another
member changed it, or a poll dropped it), the sentence landed one row low. #324's device
check saw it between notes 5 and 6, not 2 and 5; the issue's 1170px page move was keep-still
(D-300-17) chasing that wrong place. The same sequence on a grouped list drew no sentence and
focus fell to `<body>`. UI and tests only; `openapi.yaml`, schema and server are untouched.

D-328-6 (the grouped case) was folded into this issue by the orchestrator and is **open to
the owner**; it is a separate commit (c4eb43f) and can move to its own issue.

## Decisions

- **D-328-1 · A sentence is placed by the row's neighbours, not its index.** It goes before
  the nearest following row still drawn, else after the nearest preceding row still drawn,
  else at D-300-4's index (the end if the list is shorter, above the empty line if empty).
  Supersedes D-300-4's first sentence; the index is now the fallback. _Why:_ any row leaving
  above shifted the index.
- **D-328-2 · When the following and preceding places differ, the one that keeps more old
  neighbours on their side wins; a tie goes before the following row.** _Why:_ one moved row
  must not drag a sentence a poll keeps (D-300-2); following first matches D-300-17.
- **D-328-3 · The neighbours are read from the page at `leave()`.** The rows' ids come from
  elements marked by `leftRowAttr`, which now also sets `data-left-list`, matched exactly,
  never by prefix (`list` and `list:<door>` nest). No call site changes. _Why:_ `leave()`
  already reads the row there (D-300-17), and callers take `at` at different moments.
- **D-328-4 · Every row whose id a list passes to `placed` carries `leftRowAttr`.** The
  household timeline's visit rows and at-door "Follow-up done" rows gain it. _Why:_ an
  unmarked row is invisible as a neighbour, so a sentence would land past a visit. At the
  door the "Follow-up done" attribute is for consistency only: its timeline notes have no
  Reopen, so no timeline row there can leave.
- **D-328-5 · A list read again (`replaced`) records no neighbours; its place stays the
  index.** Keeps D-317-4 and D-317-14. _Why:_ the old rows mean nothing among the new ones.
- **D-328-6 · A row drawn inside another list's row records that group too; if the group
  leaves in the same read, the sentence goes among the groups, by the group's neighbours.**
  Refines D-300-4's group rule, now decided at placement, not at the press. _Why:_ the same
  sequence on Admin follow-ups' list tab and a session's households drew nothing.
- **D-328-7 · Vitest per piece and per screen; no E2E** (D-37-6, D-300-15, D-315-11,
  D-317-12). _Why:_ order is DOM order, which jsdom sees; the device check covered the rest.

## How existing decisions are handled

| Decision                  | Handling                                                                            | By      |
| ------------------------- | ----------------------------------------------------------------------------------- | ------- |
| D-300-4, first sentence   | Superseded in part: the row's index becomes the fallback                            | D-328-1 |
| D-300-4, group rule       | Refined: the groups are chosen at placement, by the group's neighbours              | D-328-6 |
| D-300-4, other fallbacks  | Kept: the end, above the empty line                                                 | D-328-1 |
| D-317-4, D-317-14         | Kept: a list read again keeps the index                                             | D-328-5 |
| #300 known limit          | Closed as far as placement goes: two presses in flight                              | D-328-1 |
| #324 known limit          | Answered: the sentence one row too low after a failed re-read                       | D-328-1 |
| D-300-17, D-300-20, D-315 | Applied unchanged: keep-still and anchoring now pin the sentence in the right place |         |
| D-300-5                   | Applied unchanged: focus moves as the line is first drawn                           |         |

## Evidence

- Gates: 361 files, 7013 tests under coverage, `left-row.ts` at 100%; lint, typecheck and
  format clean. Linux E2E: to come.
- Bite proofs, each failing the named tests:
  - old `Math.min(at, len)`: 8 `left-row` cases, the hook and household-screen tests;
  - the tie going the other way; dropping the `kept` comparison;
  - `ids.length` when nothing survives; recording `drawn` for a `replaced` list;
  - prefix matching in `drawnRows`; dropping the group branch;
  - removing the timeline rows' `leftRowAttr`; recording `drawn` only after a noted press;
  - fix round (89eec51): removing the blocks' `leftRowAttr` fails the new session-households
    test (a block's last two households leaving one after the other). It also restored the
    `tone` comment in `left-row.ts`.
- Device check, passed: about 170 runs on Pixel 5 and iPhone 13, 16px and 32px, by key and tap.
  - The issue's sequence 8/8, between notes 2 and 5. An iPhone tap at 16px moves the page
    356px (was 1170); the sentence's top lands 0px off.
  - Groups 16/16: the sentence is drawn among the doors or blocks and takes focus (before,
    nothing was drawn).
  - Rows leaving above, below or both, and reorders, on Follow-ups 56/56: the page moves by
    one card per row leaving or arriving above on an iPhone tap; the sentence stays 0px off.
  - The timeline 16/16. #317 on Records keeps the index rule 4/4. #300, #315 and #324
    unchanged; no errors.
- Reviewed: passed.

## Known limits

- A row already gone from the page when `leave()` runs keeps the index (a poll dropped it
  first, or on Teams React committed the re-read first).
- A group-level leave from a door's only row, whose group keeps another row in the read,
  still draws nothing. Predates this issue; rare.
- If a group that left reappears while its sentence shows, the sentence moves into it.
- Two lists with the same name on one page mix their rows, as `leftRowElement` already does.
- **Predates #328, found by the device check, not filed:**
  1. **The 32px tap.** On an iPhone tap at 32px, when the pressed row starts above the
     screen, D-300-17's "above" branch in `arrived()` (`src/lib/hooks/use-left-row.ts`) keeps
     what followed in place, so another note's Edit can end up under the thumb. A single Mark
     done at 32px does this too (682px). _Answered by #332 (D-332-1)._
  2. **The scroll clamp.** Keep-still counts a browser scroll clamp (the page got shorter and
     WebKit clamped `scrollY` before the sentence arrived) as the member's own scroll. The
     sentence lands 87 to 169px low. Seen on session households (129px), the timeline
     sequence (169px), and a block's only household removed at the page foot (87px), a path
     #328 does not touch. Possible fix: compensate in viewport terms when `moved()` is false.
     _Answered by #330 (D-330-1, D-330-2): `moved()` never saw the clamp; `arrived()` kept
     the lowering since `leave()`. Fixed except at the page foot, where scrolling cannot
     reach (D-330-7)._
  3. **The Chromium poll reorder.** On admin Records, a 30s poll that moves a row from below
     the sentence to above it makes React move the focused sentence node; Chromium blurs it
     and the scroll jumps, so the sentence ends below the screen. Inferred to predate #328,
     not compared on a dev build. (The plan's claim that React moves other nodes, not the
     sentence, holds only when no row crosses it.)
     **Answered by #331:** measured on dev f0ec1eb, it predates #328 and is not the sentence's
     doing. React moves the rows a moved row passed, the browser re-anchors on the row React
     left in place, and the page follows it, with or without a sentence. Focus is restored
     within the commit (D-331-1).

## Relies on

D-37-6, D-300-2, D-300-4, D-300-5, D-300-15, D-300-17, D-300-20, D-315-4, D-315-11, D-317-4,
D-317-12, D-317-14, D-324.

## Open items

- **For the owner:** confirm folding D-328-6 into this issue.
- **Not filed:** the three problems under Known limits (the 32px tap, the scroll clamp, the
  Chromium poll reorder).

## Open questions

None.
