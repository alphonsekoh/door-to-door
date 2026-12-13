# #352 · Records: changing only the sort sent a read, so it failed offline and replaced the table

- **Status:** Done on dev (branch `fix/352-sort-offline`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #342, #301, #283, #257, #246

## Task

On Records a press on a sort head or "Newest first" re-ran the pick effect (keyed on the
whole address, sort included) and sent `GET /history` for the same question. Offline that
read failed, the alert replaced the table (D-301-2), the focused head left with it and the
page went to the top. `GET /history` has no sort parameter, so the read was never needed.
UI and `src/lib` only; `openapi.yaml`, schema and server are untouched.

## Decisions

- **D-352-1 · On Records a sort-only change sends no read; the rows held are re-ordered on
  the device.** _Why:_ `/history` takes no sort and no paging for this read, and the server's
  order is fixed (`createdAt desc, id desc`, `src/server/history/service.ts:128`), so the
  rows on the device are the whole answer and sorting them there is complete. A read for a
  new sort asks the identical question. _Applies D-283-22._ _Refines D-301-2 for Records:_ a
  sort is no longer a pick, so its alert cannot replace the table. _Answers D-342's known
  limit_ (a failed sort read drops the head's focus offline) _and its open item 5._
  D-342-1 stands: the first row still comes into view in the press commit.
- **D-352-2 · The pick effect is keyed on `serverSearch(filters)`, the address without the
  order and the term (`src/lib/history/record-filters.ts`).** Only a change of what the
  server filters re-reads, whatever caused it (a pick, Clear filters, the unknown-team drop,
  Back/Forward, a link). _Why:_ one rule in `src/lib`, equal to what `toHistoryQuery` sends.
  _Applies D-257-7, D-257-8 to filter changes only; refines D-301-15_ for a sort-only
  Back/Forward, which reads nothing.
- **D-352-3 · Over 100 records a sort still orders only the newest 100.** _Why:_ a read
  would return the same 100 (D-257-9); a known limit of D-283-22, not a reason to read.
- **D-352-4 · A sort leaves the list's note as it is (a failed reload's line, "Loaded."),
  as a search does.** _Why:_ nothing was read, so the line is still true; clearing it in
  the order's commit would hit D-342's `HoldStill`-and-order-in-one-commit limit. _Refines
  D-301-5_ ("until the next pick") for a sort. **Open to the owner.**
- **D-352-5 · A sort no longer supersedes a read that is out or restarts the poll clock.** A
  pick, reload, re-sent read or poll in flight lands and is drawn in the new order. _Why:_
  it asks the same question, so dropping it only threw away a fresher answer. D-246-13's
  cleanup still applies to filter picks. **Open to the owner.**
- **D-352-6 · `chooseSort` still clears the row sentence and the pending re-send in the
  sort's commit; the re-sent read now lands with no sentence.** _Why:_ a row's index under
  the old order means nothing in the new one (D-342-5 stands); the outcome is today's.
- **D-352-7 · No contract change and no E2E.** _Why:_ D-342-9, D-351-13, D-37-6; the
  no-read is visible in jsdom through `apiFetch`, and the verifier covers offline focus and
  layout.

## How existing decisions are handled

| Decision         | Handling                                                       | By         |
| ---------------- | -------------------------------------------------------------- | ---------- |
| D-301-2          | Refined: a sort on Records is not a pick                       | D-352-1    |
| D-301-5          | Refined: a sort leaves the note                                | D-352-4    |
| D-301-15         | Refined: a sort-only Back/Forward reads nothing                | D-352-2    |
| D-342-1, D-342-5 | Stand                                                          | D-352-1, 6 |
| D-257-7, D-257-8 | Applied to filter changes only                                 | D-352-2    |
| D-246-13         | Stands for filter picks; a sort no longer bumps the generation | D-352-5    |

## Known limits

- A Back/Forward step that changes only the sort keeps a row's sentence (the left-row
  line), where a pressed sort clears it (D-352-6). Unreachable today: nothing pushes a
  sort-only history entry that a sentence could survive. Not a bug.
- Over 100 records a door, member or interest sort orders only the newest 100 (D-352-3).
- Needs a return visit sorts on the server and pages (D-283-21), so its sort must read; a
  failed sort read there still replaces the table offline (D-351's limit).

## Relies on

D-283-22, D-257-7, D-257-8, D-257-9, D-301-2, D-301-5, D-301-15, D-246-13, D-342-1,
D-342-5, D-342-9, D-351-13, D-37-6.

## Open items

- **For the owner (defaults taken, work not stopped):**
  1. D-352-4: "Loaded." and a failed reload's line stay through a sort (the alternative:
     a sort clears "Loaded." as its pick used to).
  2. D-352-5: a read in flight is no longer dropped by a sort, and the 30s poll clock is
     not restarted.
- Offered, not filed: Needs a return visit's sort could keep the old rows under #301's
  held-list line when its read fails, instead of the alert (would refine D-301-2 for
  server sorts). Over 100 records, "Showing the first 100 of N records." could say the rows
  are the newest 100, not the first by the chosen order.

## Open questions

None.
