# #369 · The CSV's Recorded at is the viewer's local time, with its offset

- **Status:** In progress (branch `feat/369-csv-local-time`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #30, #364

## Task

All records' CSV export wrote **Recorded at** as a UTC instant, so a 1 March export in
Singapore could start with `2026-02-28T16:30:00.000Z`, a day that disagrees with the From/To
days filtered by (D-364-1). It is now the viewer's local time with its offset. No contract
change; the file is built client-side from the same entries.

## Decisions

- **D-369-1 - Recorded at is ISO 8601 in the viewer's local time with its offset**, e.g.
  `2026-03-01T00:30:00+08:00`: seconds only, `±HH:MM`, and UTC written `+00:00`, not `Z`.
  Owner, 2026-12-16. _Why:_ it reads as the same day the From/To filter used (D-364-1) and
  stays exact and machine-readable. _Rejected:_ a plain local `2026-03-01 00:30`, which Excel
  parses better but loses the offset.
- **D-369-2 - One column.** Recorded at changes in place; the header is unchanged and there
  is no extra UTC column. Owner, 2026-12-16.
- **D-369-3 - Milliseconds are truncated, not rounded.** _Why:_ rounding `...23:59:59.999`
  would move a visit into the next day, which its day filter excluded.
- **D-369-4 - `instantToLocalIso` (`src/lib/history/dates.ts`) takes the offset once from
  the instant, then reads every clock field from the instant shifted by that offset.**
  _Why:_ the time and the offset then always agree, in the repeated hour after clocks go
  back, for negative offsets with minutes (St John's -03:30), and for pre-1901 local mean
  time, whose offset has seconds that `getTimezoneOffset()` drops.
- **D-369-5 - The tests pin `TZ` per case:** Singapore, New York (both sides of the change),
  Kolkata, Kathmandu, St John's and UTC. _Why:_ they must bite on a UTC CI machine. Relies
  on D-364-4's forks pool.

## Relies on

D-30-3 and D-30-4 (the export and its formula guard; unchanged), D-364-1, D-364-4.

## Known limits

- Excel may show the offset form as text rather than a date-time. The owner accepted this by
  choosing the offset form (D-369-1).
- On a clock-change day a local day is 23 to 25 hours long.
- A pre-1901 offset with seconds is cut to whole minutes, so such a time is off by under a
  minute from the true local mean time (D-369-4).

## Open questions

None.
