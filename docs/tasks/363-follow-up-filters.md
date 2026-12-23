# #363 · Follow-up list: filter by session and date; keep the loaded rows after Add to list

- **Status:** In progress (branch `feat/363-follow-up-filters`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #246, #257, #258, #301, #304, #328, #350, #352

## Task

An admin could not narrow the follow-up list (`/admin/follow-ups`) by where a note came from
or when it was written, and Add to list, Dismiss and an Edit save re-read only the first
page, so a list drawn through several Show mores jumped back to 20 rows. The three tabs gain
a session select and From / To dates, held in the address, and a change re-reads as many
rows as were drawn. `GET /follow-ups` gains four options; no schema change.

## Decisions

Owner defaults 1-6 were taken without stopping the work; they are marked _(owner)_.

- **D-363-1 · Four typed options on `GET /follow-ups`:** `sessionId`, `fromSession`,
  `createdSince` (>=) and `createdBefore` (<). _Why:_ a `none` sentinel inside an id field
  would break its uuid type; the names follow `deletedSince` and `dueBefore`.
- **D-363-2 · A note's session is its visit's** (`visit_id` to `visits.session_id`), even
  when the note was written later from that visit (the household panel's anchor, Needs a
  return visit's Add to list). `fromSession=false` is `visit_id IS NULL`, which also catches
  notes whose visit was later deleted (retention's outcome-only prune sets it null). _Why:_
  the issue's definition, and no note falls outside every option.
- **D-363-3 · Validation.** `sessionId` with `fromSession=false` is `400` (path
  `/sessionId`), checked before the caller is identified. An unknown session, or a range
  that ends before it starts, is `200` with an empty list. _Why:_ D-246-16 (a filter, not a
  lookup), and an editable address must not turn an empty range into an error.
- **D-363-4 · Members may pass the four options; no new `403`.** `deleted=true` keeps its
  own rule. _(owner)_ _Why:_ every live note is visible to every member, and visits carry
  `sessionId`, so the options only narrow, like `householdId` and `dueBefore`. _Rejected:_
  admin-only, which would refuse nothing that leaks.
- **D-363-5 · No schema change and no index.** _Why:_ the data exists; the session subquery
  uses `visits_session_idx`; `follow_ups` is small.
- **D-363-6 · Days are the device's.** From sends the local midnight that starts its day; To
  sends the local midnight that starts the next day, exclusive. _Why:_ D-35-4, with no
  23:59:59.999. This deliberately does not copy All records' UTC days (open question 1).
- **D-363-7 · The address is `tab`, `sessionId` (a uuid or `none`), `from`, `to`,** written
  in a fixed order through `useAddressFilters` and validated on read. Junk reads as unset, and
  a date must be a real day. A tab change keeps the filters; Clear filters keeps the tab.
  _Why:_ D-29-4, D-257-1 and D-257-4.
- **D-363-8 · The session picker reads `GET /sessions?limit=100`:** drafts left out, newest
  start first (ties by id), each labelled "title · day · kind"; "Not from a session" comes
  right after "Any session"; a failure leaves the two fixed options and asks again on the next
  filter change. _Why:_ the endpoint exists and is admin-only; a draft has no visits; the day a
  session ran is the date an admin remembers. Follows D-246-5 and All records' picker.
- **D-363-9 · Filters apply to all three tabs and to their counts.** _(owner, defaults 1 and 4)_ _Why:_ a tab's number then says what tapping it shows. _Rejected:_ whole-list counts,
  which match the Sessions card.
- **D-363-10 · Layout.** The filters sit under the tabs, stacked full width: the session
  select, From and To side by side with visible labels (`aria-label` "Suggested or added
  from" / "to", D-258-1, D-258-2), then Clear filters only while a filter is set. They render
  in every list state and in one column at every width. _Why:_ D-246-6, D-246-9, D-258-1.
- **D-363-11 · With any filter set, every tab's empty line is "Nothing here matches those
  filters."** _Why:_ D-246-7. _Refined by D-371-1 and D-371-4:_ it follows what the held rows
  were read for, and a tab reached by Back or Forward shows none until its read lands (its box
  keeps its room, D-377-2).
- **D-363-12 · A filter change is a pick:** the rows stay, only the newest read lands, the
  sentence is cleared, a failure shows the pick alert. The pick effect is keyed on the
  filters, and its cleanup bumps the generation. _Why:_ applies D-246-8, D-246-13, D-257-8,
  D-300-2, D-301-7, D-352-2. Closes #257's "no cleanup bump" limit on this screen.
- **D-363-13 · On To review and Dismissed, a reload re-reads from offset 0 as many rows as
  are drawn** (at least one page), in pages of 100, each id once, landing as one state change.
  The reloads are Add to list, Dismiss, an Edit save, and Try again after a failed reload;
  Try again after a pick or a first read reads one page. _(owner, default 6: Dismiss and an
  Edit save keep the rows too.)_ **Refines D-246-15 for this list:** it still reads from the
  first page, but keeps the count. _Why:_ the issue; and the left row's neighbours are now
  drawn, so D-328-1 and D-300-17 put the sentence where the row was. On the list is read whole
  and is unchanged.
- **D-363-14 · The count is read synchronously at the reload's call, from a ref set in a
  layout effect.** _Why:_ a sheet's callback closes over the render it opened in (D-304-8).
- **D-363-15 · Show more waits for any read of the list.** _Why:_ D-246-12 applied here.
  Closes #257's limit for this screen.
- **D-363-16 · The left-row machinery is unchanged.** `leave()` gets no `replaced` (the window
  is the same list); `landed()` takes every id in the window; on failure `failed("reload")`
  plus D-301-13's give-back. Add to list and Dismiss opened a sheet, so their sentence takes
  focus when drawn (D-350-1).
- **D-363-17 · The order and the date are unchanged:** the D-22-1 order, filtered on
  `created_at`. _(owner, defaults 2 and 3)_
- **D-363-18 · No new E2E spec.** `e2e/pwa.spec.ts`'s "admin filters are at least 44px tall"
  gains `/admin/follow-ups`, and `date-fields.test.ts` the two ids. _Why:_ D-37-6, D-245-4,
  D-258-4; `large-text.spec` already loads the page at 32px.
- **D-363-19 · The filters stay visible above the list,** though on an iPhone at 16px on a
  first visit they push the first row's Add to list under the bottom nav. _(owner,
  2026-12-16: "keep the filters visible, that's fine".)_ _Why:_ the controls must not hide
  behind a toggle; the row scrolls clear of the nav. Not a bug to fix here.
- **D-363-20 · A date typed into From or To keeps a partial year.** A date input passes
  through values like "0002-12-01" while a year is typed; every complete value stays in the
  field and the address and is read, and the generation guard drops the stale answers.
  `new Date(y, m, d)` reads a year below 100 as 19xx, so a shared `localMidnight` (in
  `src/lib/history/follow-ups.ts`) uses `setFullYear`; `instantToDueDay` pads the year to four
  digits. _Why:_ rejecting a partial year would empty the field under the typist's thumb.
- **D-363-21 · When the filters change, the tab counts go to null until the new counts
  arrive;** a tab press alone keeps them. _Why:_ a failed count must never show the old
  numbers under new filters (extends D-363-9).
- **D-363-22 · `readFollowUps` stops between pages once a newer read has overtaken it** (its
  `stale` callback). _Why:_ a window of 280 rows is three requests; the superseded ones are
  wasted. `loadAllListed` now takes `{ pageSize, query }`, the filters as an extra query.

## Relies on

D-07-5, D-16-2, D-22-1, D-29-4, D-35-4, D-37-6, D-117-21, D-117-56, D-137-2, D-245-1,
D-245-4, D-246-5 to D-246-9, D-246-12, D-246-13, D-246-15 (refined), D-246-16, D-257-1,
D-257-4, D-257-8, D-258-1, D-258-2, D-300-2, D-300-17, D-300-20, D-300-21, D-301-4, D-301-7,
D-301-13, D-304-8, D-315-1, D-328-1, D-350-1, D-352-2.

## Known limits

- Sessions past the newest 100 by creation are not listed. An address that names one shows
  "Any session" while the list is filtered; Clear filters recovers.
- A Show more page in flight when a reload starts is dropped; press Show more again.
- Across the window's pages, offset paging can skip a row that moves between requests.
  Repeats are de-duplicated and the next read catches a skip.
- From after To shows only the empty line.
- On an iPhone at 16px on a first visit the filters push the first row's Add to list under
  the bottom nav (D-363-19, accepted).

## Open questions

Not decided here; each could be its own issue.

- **All records' From and To are UTC days** (`toHistoryRequest` sends `T00:00:00.000Z` and
  `T23:59:59.999Z`), so in Singapore a visit at 00:00 to 07:59 counts on the previous day.
  This list uses the device's day (D-363-6). Fix All records in its own issue?
  **Answered by #364** (D-364-1).
- **Focus after Clear filters** falls to the page on all three filtered screens, as Clear
  filters hides itself. Sweep it in its own issue?
  **Answered by #365** (D-365-1).
- Words open to the owner: "Not from a session"; the option label "title · day · kind"; the
  date names "Suggested or added from/to" (visible "From" and "To").
