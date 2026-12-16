# #364 · All records: From and To are the viewer's local days

- **Status:** In progress (branch `fix/364-all-records-local-days`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #30, #363

## Task

All records (`/admin/history`) sent From and To as UTC days, so in Singapore a visit at 00:00
to 07:59 counted on the previous day. They are now the viewer's local days, as on the
Follow-up list (#363). No contract change.

## Decisions

- **D-364-1 - From and To are the viewer's local days.** `from` is local midnight at the
  start of the day; `to` is the last millisecond before the next local midnight. It reuses
  #363's `dueDayToInstant` and `dayAfterToInstant`, and the CSV export goes through the same
  `toHistoryRequest`, so it filters the same way. **Refines D-30-5.** It departs from
  D-363-6's "no 23:59:59.999" only because `/history`'s `to` is inclusive and the follow-up
  list's `createdBefore` is exclusive. _Why:_ the day an admin means is the one on their
  clock; answers #363's open question.
- **D-364-2 - The server's `to` on `/history` and `/history/mine` is inclusive at
  millisecond precision.** It compares `created_at < to + 1 ms`, not `<= to`. _Why:_
  `created_at` keeps microseconds, so a visit at ...59.9994 matched no day's range.
- **D-364-3 - An impossible day in the address (`from=2026-02-30`, `to=2026-13-45`) reads as
  unset.** It uses #363's round-trip `asDay` (D-363-7), now shared from
  `src/lib/history/follow-ups.ts`. Applies D-29-4. _Why:_ the old shape-only check let a day
  that rolls over into March through.
- **D-364-4 - The tests pin `TZ` to Asia/Singapore, and to America/Santiago for one
  daylight-saving case.** _Why:_ they must bite on a UTC CI machine. The pin relies on
  vitest's forks pool; a threads pool ignores a runtime `TZ` change.

## Relies on

D-29-4, D-30-5 (refined), D-35-4, D-363-6, D-363-7.

## Known limits

- The CSV's "Recorded at" column is still a UTC instant: a 1 March export in Singapore can
  start with rows that read `2026-02-28T16:30:00.000Z`. **Resolved by #369** (D-369-1).
- On a clock-change day a local day is 23 to 25 hours long.

## Open questions

- Should the CSV's "Recorded at" be local time with an offset? Owner decision; not made here.
  **Answered by #369** (D-369-1).
