# #355 · A failed re-read gives focus back only to the press it answers

- **Status:** In progress (PR #387)
- **Phase:** 7 - Hardening
- **Depends on:** #301, #324, #350

## Task

A press whose sheet was cancelled stayed recorded, so a later change's failed re-read could move
focus to it (#324's known limit). One source file, `src/lib/hooks/use-left-row.ts`, and tests; no
contract, schema, server or screen change.

## Decisions

- **D-355-1 · A failed `reload` gives focus back only to the press whose change led to it:**
  `leave()` was called for the row that holds the pressed control, and no other control was
  pressed since (D-355-2). Otherwise the press is forgotten and focus stays where it is. A
  cancelled sheet and a change that failed to save led to no read. **Narrows D-301-8, D-301-13
  and D-324-9**; the row still stays as read. _Why:_ the issue: a give-back returns only to the
  press that led to the read.
- **D-355-2 · "Another control" is a click, by pointer or key, on a link, button, input, select
  or textarea on the same page or in the same dialog as the pressed one.** A click on blank page
  does not count, nor one in the sheet the press opened. _Why:_ a sheet's own confirm is part of
  the press.
- **D-355-3 · The press is matched to the change by its row, not by order.** Once its row has
  left, an earlier press's row leaving later does not undo the match. It ends at the next press,
  or when a whole read lands: that read answered the press, so a later one's failure is not its
  own. _Why:_ a second press may be made while the first change is saving, and either may save
  first.
- **D-355-4 · The press is judged as the read fails and dropped at the give-back, not cleared
  when its sheet is cancelled.** Differs from the issue's "clear the recorded press". _Why:_ the
  first version cleared it from the admin screen: that left the other screens broken, and stopped
  the scroll watch, so a member who had scrolled on during a slow save was pulled back.
- **D-355-5 · The rule is in `useLeftRow`, for `reload` only.** It reaches the four places that
  give back after a failed reload: Follow-ups, Admin follow-ups, Needs a return visit, and the
  household panel (page and history sheet). Refusals, picks (D-317-8), Show more and Try again
  are unchanged, as are lists that call `failed()` with no read (erasure, approvals, teams, a
  member's sign-ins). _Why:_ no code per screen.

## How existing decisions are handled

| Decision          | Handling                                                                                       | By               |
| ----------------- | ---------------------------------------------------------------------------------------------- | ---------------- |
| D-301-8, D-301-13 | Narrowed: only the press that led to the read gets focus back                                  | D-355-1          |
| D-324-9           | Narrowed the same way, on the page and in the panel                                            | D-355-1          |
| D-233-2           | Narrowed on these lists: a saved press is not given focus back once another control is pressed | D-355-1, D-355-2 |
| D-350-7           | Its "stale cancelled press stays #355's" is answered                                           | D-355-1          |
| #324's limit      | "A stale press can get focus back" is closed                                                   | D-355-1          |

## Known tradeoffs

Stated in the PR; not approved by the owner.

- After a save, pressing another control means a failed re-read leaves focus on the page, where
  before it went back to the first control.
- A cancelled press stays recorded until the next press or give-back.

## Not checked

E2E, coverage thresholds, and the issue's mouse and keyboard check in a real browser (per the PR).

## Relies on

D-208-3, D-300-5, D-301-22, D-315-5, D-338-10, D-350-1.

## Open questions

- Owner: is leaving focus on the page right when another control was pressed after the save
  (D-355-2)?
