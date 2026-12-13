# #282 · Withdraw an erasure request logged by mistake

- **Status:** In progress (PR into dev)
- **Phase:** Cross-cutting
- **Depends on:** #279 (the requests), #289 (D-289-32)

## Task

An erasure request logged by mistake, or one the person takes back, could only be carried
out. An admin can now withdraw an open request with a reason, and the record keeps who,
when and why. Nothing is erased. Owner's rulings of 2026-12-03: admins only; a fixed
reason ("Logged by mistake", "They changed their mind"); a Withdrawn tab.

## Decisions

- **D-282-1 · Withdraw is `POST /erasure-requests/{id}/withdraw`, admins only.** Body
  `{reason}`, `200` with the request. _Why:_ it mirrors `/erase` and D-117-34; carrying
  requests out is an admin's duty (D-279-20) and members cannot read requests. _(owner)_
- **D-282-2 · The reason is required and a fixed choice:** `mistake` or `changed_mind`.
  _Why:_ keeps D-279-2 (no personal data, no free text in `erasure_requests`); free text
  would have to be erased with its subject. Takes D-117-33's "a reason is required"
  without the text. _(owner)_
- **D-282-3 · A withdrawal is soft and final.** `withdrawn_at`, `withdrawn_by` and
  `withdraw_reason` are set together, never with `erased_at` (two checks:
  `erasure_requests_withdrawn_check`, `erasure_requests_one_outcome_check`). No
  un-withdraw: log a new request. _Why:_ D-117-4's who, when and why, on the compliance
  record. Migration `0012_gigantic_golden_guardian.sql`, checksum appended.
- **D-282-4 · Open means neither carried out nor withdrawn.** One predicate,
  `openRequest()`, serves the list, the create fallback, both stamps and the job; both
  one-open partial unique indexes were recreated with `erased_at IS NULL AND withdrawn_at
IS NULL`, so a subject can be logged again after a withdrawal. _Refines D-279-2._
- **D-282-5 · `ErasureRequest.status` (`open | erased | withdrawn`) is derived by the
  server;** the list filter takes the same enum and Withdrawn lists newest first. _Why:_
  the states are named once and the UI branches on one field.
- **D-282-6 · Races.** A household request is withdrawn under the household's lock
  (`FOR UPDATE`, taken with the query builder), which the job holds while it reads the open
  request and dates the erasure (D-279-25): the withdrawal comes before the job's read
  (dated at the cutoff) or finds the request carried out (`409`). An account request takes
  no subject lock; the conditional stamp settles it (an account erasure needs no request).
  `eraseRequest`'s stamp requires open, so an erase that lost to a withdrawal rolls back
  with `409`. Locks run household, then request. _Caveat:_ a rare deadlock (`40P01`, a
  `500`, data correct) when an admin withdraws the request to erase their own account while
  another admin erases it: the withdraw stamp locks the request row, then `FOR KEY SHARE`
  on the withdrawer's `users` row (the `withdrawn_by` key), while `eraseAccount` holds
  `FOR UPDATE` on that row. _Refines D-279-23._
- **D-282-7 · `409 conflict` for any closed request,** on withdraw and erase alike, with
  one message for carried out and one for withdrawn (`closedError`). `404` unknown, `403`
  non-admin, `401` anonymous. An extra property in the body is stripped, not refused:
  generated Zod objects strip, as on every body; the spec's `400` text says so.
- **D-282-8 · The job ignores withdrawn requests:** it neither dates an erasure at the run
  for one nor closes one. D-289-32 is unchanged; an admin may now withdraw the request it
  leaves open. _Refines D-279-3, D-279-23, D-279-25._
- **D-282-9 · Erasure requests gets a third tab, Withdrawn** (who, when, why; no actions,
  no "Erase by"). Waiting rows gain "Withdraw…" under "Erase…". "Overdue" (D-279-19) is for
  open requests only. A new `src/lib/privacy/closed-line.ts` writes the "Erased …" and
  "Withdrawn … by … · reason" lines. After a withdrawal "Withdrawn. Nothing was erased."
  shows as a status; it clears on every other action and announces again on a second
  withdrawal. _(owner)_ _Refined by D-300-2:_ the notice moves into the withdrawn row's
  place, with the info tone; Withdraw… and Erase… clear it, and the 409s are said there.
- **D-282-10 · The withdraw sheet is a `Sheet`, not a `ConfirmDialog`,** because it holds a
  choice: two radio cards, no default, one docked button waiting on a pick. A failure stays
  in the sheet; a `409` also re-reads the list.
- **D-282-11 · Withdraw is offered only on Erasure requests,** not the unit or member page.
  _Why:_ it is the only screen that shows requests. _Refines D-279-20._
- **D-282-12 · The member who passed a request on is not told it was withdrawn.** _Why:_
  members have no view of requests (D-279-20); unlike D-117-35.
- **D-282-13 · The policy names withdrawn requests.** The `erasures` retention row says the
  record keeps when it was asked, who passed it on and when (orchestrator, under D-273-15),
  when and by whom it was carried out or withdrawn, and why; a new bullet says a person may
  withdraw before it is carried out. `POLICY_UPDATED` moves to 2026-12-03. _Refines
  D-279-21, D-273-15._ The owner may strike the bullet at review.
- **D-282-14 · `withdrawn_by` restricts,** as every key on the table does; no index on
  `withdrawn_at`. _Why:_ the table holds a handful of rows.
- **D-282-15 · No new E2E (D-37-6).** The screen is admin-only; `Sheet`'s docking is
  covered by existing specs.

## Evidence

Coverage thresholds met; erasure and account specs 12 of 12 on both phone projects; four
race tests (withdraw behind an erase, job after a withdrawal, erase after a withdrawal,
two withdrawals); reviewed, with a fix round. Device check (2026-12-03) on Pixel 5, iPhone 13, the iPad and
desktop Chromium at 16px and 32px: tabs, sheet, offline and `409`, member refusals and
the privacy page pass.

## Relies on

D-279-19, D-279-20, D-289-32, D-117-4, D-117-33, D-117-34, D-37-6.

## Known limits

- A log that hits the one-open rule, whose open request is carried out or withdrawn before
  the fallback read, gets `500`; a retry works. Needs two admins within milliseconds.
- The deadlock in D-282-6.
- After success the opener's row leaves the Waiting tab and focus falls to the page; the
  same after closing the sheet on a `409`. Withdrawing a row low in the list leaves the
  notice out of sight above the screen (about 2700px at 32px on a Pixel 5). Both are
  listed in #300.
- After a `409` the sheet's "Withdraw request" stays enabled; pressing it again repeats
  the `409`, and Cancel is the way out.
- At 32px on a phone each reason card (250 to 266px) is taller than the sheet's scroll
  area (190 to 253px); both are reachable and can be picked.

**Refines:** D-279-2, D-279-3, D-279-20, D-279-21, D-279-23, D-279-25 and D-273-15.
**Supersedes:** none.
