# #279 · Erasure and retention (PDPA)

- **Status:** Merged into `feat/273-privacy-policy` through #280; ships to `dev` with PR #276 (dev merged in; waits for #289)
- **Phase:** Cross-cutting
- **Depends on:** #273 (the policy this makes true); #289 (the policy's "store less" for no-answer and declined visits, D-273-17)

## Task

Delete personal data on a request, and when its retention period ends, so the privacy
policy of #273 is true. Households and member accounts are erased; sign-ins are pruned;
phones drop what they hold; an unsent record for an erased unit is refused.

## Decisions

Owner rulings of 2026-11-25 (the plan's eight questions, answer (a) on each) are marked
_(owner)_.

- **D-279-1 · Erasing keeps the household row as the unit alone.** _Refined by D-289-17:_ an age-only erasure keeps no-response and declined visits from the 24 months before the run. `name`, `contact`,
  `religion` and the withdrawal mark are nulled, `erased_at` is set; visits, follow-up
  notes (removed ones and their reasons) are hard-deleted. `session_households` and
  `session_blocks` stay. _Why:_ the row is the minimal record the sync refusal needs; picks
  and the "at least one household" rule stay untouched. Applies D-273-11. _(owner, Q4:
  delete the visits, no detach.)_
- **D-279-2 · `erasure_requests` holds no personal data.** One of `household_id` or
  `user_id`, when asked, who logged it, when and by whom it was carried out. One open
  request per subject (partial unique indexes); rows are kept as the compliance record. _Refined by D-282-4: open also excludes withdrawn._
  _Why:_ who asked is the subject itself; a name would be more data to erase.
- **D-279-3 · A retention erasure writes no request row.** `erased_at` and the
  `retention_runs` counts are its record. The job closes any open request it meets, with
  `erased_by` null (D-279-23). _Refined by D-289-32:_ not at a unit with no personal data, which is only pruned. _Refined by D-282-8:_ nor a withdrawn one.
- **D-279-4 · Last activity at a household** is the newest visit `created_at` or note
  `created_at`, `updated_at`, `listed_at`, `done_at` or `deleted_at`. Amends do not
  count. _Refined by D-289-16:_ a no-response or declined visit does not count. _Why:_ D-273-4 says "any follow-up activity", and a removal does not touch
  `updated_at`.
- **D-279-5 · A unit that holds nothing is never erased again.** _Refined by D-289-18, D-289-29:_ "holds" is personal data, so outcome-only visits do not count; a withdrawal mark does.
- **D-279-6 · `household_erased` (409)** applies when the record's `clientCreatedAt` is
  earlier than the unit's `erased_at`, for every caller. Sync checks it after the replay
  short-circuit and **before** the clock bounds; `POST /visits` checks it under the
  household lock, after `assertNotInFuture`. _Why:_ before the bounds, a clock-skew
  restamp cannot launder an old record in sync.
- **D-279-7 · Sync reads the erased places once per batch,** in parallel with the blocks
  read: one more statement, constant in batch size. Refines D-251-2 (four reads), within
  its ceilings.
- **D-279-8 · `getVisit` and the amend lock answer 404** for a visit erased meanwhile.
  Supersedes D-123-6. _(owner, Q3.)_ _Why:_ erasure deletes visits; D-123-6's own
  trade-off line anticipated this.
- **D-279-9 · A follow-up cannot be created on an erased unit** that has no visit since
  (409 `household_erased`).
- **D-279-10 · Unscoped `GET /households` lists only units with a visit.** _Why:_ a bare
  unit in the list would tell members that someone there asked to be erased.
- **D-279-11 · Erasing an account anonymises it in place.** Name, email (to
  `erased-<id>@erased.invalid`), image, password, `email_verified`, Google links, sign-ins
  and verification tokens are removed; visits, notes and teams stay, shown as "Someone".
  Same locks and refusals as `updateUser`: not self, not the last active admin. An erased
  account is on no list and `GET /users/{id}` answers 404. A later Google sign-in with the
  same email makes a new pending account. Supersedes D-29-3. _(owner, Q1 and Q5.)_
- **D-279-12 · Account periods.** Approved: 12 months from `deactivated_at`. Blocked: from
  `updated_at`. Pending: from `reopened_at` (set only when an admin puts a turned-down
  request back to waiting), else `created_at`; saving a name while waiting does not
  restart it. One SQL rule (`accountDueWhere`) picks the accounts and re-checks each under
  its lock, sparing one an admin reactivated, approved or reopened while the job ran. Sign-ins: D-125-7's bound, now also
  deleted by the job. Constants live in `src/lib/privacy/policy.ts` (extends
  D-273-14). Refines D-125-7. _(owner, Q1: turned-down and unanswered sign-ups go too.)_
- **D-279-13 · The job takes its time from an injected `Clock`,** one transaction per
  subject, at most 200 households and 200 accounts per run; `more` is set when capped, and
  `maxDuration` is 60. _Refined by D-289-20, D-289-26:_ one due rule, and up to 200 identity clears besides the 200 erasures or prunes. _Why:_ a backlog is then spread over runs, and a fixed clock drives
  the tests.
- **D-279-14 · One run at a time, by a lease row, not an advisory lock.** A unique index on
  the constant `(true)` where `finished_at` is null; a run unfinished for 1 hour is closed
  by the next. A second caller gets 409. _Why:_ Neon's transaction-mode pooler (D-250)
  does not hold session advisory locks.
- **D-279-15 · The cron route is authorised by the bearer `CRON_SECRET` only.** `GET
/api/retention/run`, `cronSecret` scheme; read per request through `readSecret`
  (with `_FILE`), never at module scope or in config, compared in constant time; unset
  means 401 and nothing is read. `src/proxy.ts` skips `auth()` for `CRON_PATH` alone.
  Refines D-13-4, D-16-1 and D-273-9. Vercel Cron calls it daily at `0 18 * * *` UTC
  (02:00 Singapore); a self-hosted install calls the same URL from host cron. _(owner, Q7.)_
  _Research:_ R-261.
- **D-279-16 · A `household_erased` refusal turns the phone record into a no-data "not
  kept" stub at once,** kept 24 hours. The stub is state `synced` with `lastError.code`
  `household_erased`, recognised by `isErased`; there is no new `RecordState` and no
  `isSettled`. It carries only id, block, unit, session and times. Carves out D-33-2 (the
  erased stub). _Refined by D-279-29, D-279-30._ _(owner, Q2.)_
- **D-279-17 · App start purges for every owner, signed in or not** _(corrupt-record rule refined by D-297-8)_ (`purge-on-start.ts`,
  from `SyncProvider`'s mount): sent records and stubs older than 24 hours; any record
  still unsent 30 days after it was saved, held, stopped and unreadable ones included (or
  at once when its time cannot be read); an expired copy, by calling `loadLocalCopy`.
  Every unsent record shows "Deleted from this phone on <date> if not sent" from the day
  it is saved; a salvaged record's age is its `clientCreatedAt`.
  Supersedes D-33-2 in part, D-33-8 and D-34-8; refines D-33-9 and D-77-5. _(owner, Q2.)_
- **D-279-18 · Contact withdrawal is a timestamp** (`contact_withdrawn_at`). A member or an
  admin marks it (409 when no contact is recorded); only an admin clears it; a new contact
  does not clear it; erasure does. It shows beside the contact and as a CSV column. The
  contract field is optional so older phone copies still validate. _(owner, Q6.)_
- **D-279-19 · "Erase by" is 10 weekdays after the request,** Monday to Friday in the
  device's time zone, no holidays: the stricter of the policy's two response times.
- **D-279-20 · Placement.** _Refined by D-282-11: an admin may withdraw a request, on Erasure requests only._ _Refined by D-279-27: in thread mode the unit panel's buttons sit at the form's foot._ Members pass on a household's request and mark a withdrawal
  from the unit panel; admins log either kind, erase from the unit page, from
  `/admin/privacy` (Erasure requests) and from a member's page, and clear a withdrawal. A
  member asks for their own account's erasure by email to the operator or via an admin;
  there is no in-app self-request. _(owner, Q6.)_
- **D-279-21 · The policy text changes here.** Erasure, retention rows (visits, accounts,
  sign-up requests, the erasure record), phones (30 days at most), calls and messages, and
  "exported copies are deleted too" (D-279-24). A large backlog "can take a few days"
  (D-279-13), not "within a day". Refines D-273-15. _(owner, Q8 for exports.)_ _Refined by D-289-22: an "unanswered" visit row._ _Refined by D-282-13: the erasure record's row names withdrawals._
- **D-279-22 · A unit with zero visits now exists.** `visitCount(0)` reads "No visits".
  Refines D-196-20.
- **D-279-23 · Closing requests.** The job, and `eraseRequest` for an account that is
  already erased, close an open request with `erased_by` null. _Refined by D-289-32: not at a unit with no personal data._ _Refined by D-282-6, D-282-8: a withdrawn request is not closed, and a withdrawal takes the household's lock._ _Why:_ a request must not
  wait for an erasure that already happened.
- **D-279-24 · CSV exports are the admin's to clean.** The erase sheet reminds the admin to
  delete exports that hold the unit; retention erasures prompt nothing. _(owner, Q8.)_
- **D-279-25 · A retention erasure for age alone is dated at its cutoff;** _(refined by D-282-8: a withdrawn request counts as none)_ one that meets
  an open request is dated at the run, as an admin's erasure is. Neither moves an earlier
  `erased_at` back; `updated_at` and the run row hold when it happened. _Why:_ a record
  saved since the cutoff and synced late is new fieldwork, not erased data; but once the
  person has asked, nothing recorded before the erasure may come back.
- **D-279-26 · Code comments cite "D-279" with no number.** Numbering them means editing
  those comments later.

Fix rounds on PR #276, after `dev` was merged in:

- **D-279-27 · In thread mode the privacy buttons sit at the form's foot,** after the interest
  picker and notes, not inside the thread panel (`privacy={false}` on the panel; the form
  draws `PrivacyActions`). Refines D-279-20 and D-275-2. _Why:_ they follow everything a
  member taps at every door, so a slip toward the interest level cannot reach them.
- **D-279-28 · Each saved block in the phone's copy expires 12 h after its own `savedAt`**
  (`liveBlocks`, applied in `noteOuting` and `loadLocalCopy`); `LocalCopy` stays v4. Refines
  D-77-5, D-77-4 and D-273-15. _Why:_ the copy's write moves on with every poll, and must not
  keep an erased unit's name and notes on a phone through a multi-day session.
- **D-279-29 · `stateOnPhone` ignores erased stubs.** Refines D-279-16. _Why:_ a "not kept"
  stub holds nothing of a visit, so it cannot count a unit as recorded.
- **D-279-30 · An erased stub stays out of the unit thread (`queuedInThread`), and the visit
  form says "Not kept #unit." for it.** Closes #280's known limit "form still says Saved".
  Refines D-279-16. _Why:_ nothing of the visit exists to list or to call saved.
- **D-279-31 · The shell's note for a block with no saved rows is "Its earlier units are not
  on this phone. Open it with signal to save them."** Supersedes D-278-7's string. _Why:_ a
  block can lack rows because it was never opened or because its rows expired (D-279-28); the
  old text claimed only the first.
- **D-279-32 · Merge of `origin/dev` (#272, #275, #278, #146, #284).** The `POST /visits` 409
  text combines #272's wording with the `household_erased` clause. This branch's research
  entry on Do Not Call was renumbered R-259 to R-263 (dev's R-259 is the #275 measurement).

## Supersedes

- **D-29-3** by D-279-11, D-279-12.
- **D-33-2** in part by D-279-16, D-279-17; **D-33-8** and **D-34-8** by D-279-17.
- **D-123-6** by D-279-8.
- **D-278-7** (its string) by D-279-31.
- **Applies D-273-11:** D-117-4, D-117-33 (a removal's reason is erased with its note),
  D-07-1 and D-07-2 (visits and identity erased; marked in their files).
- **Refined:** D-279-20 and D-275-2 (D-279-27); D-77-4, D-77-5, D-273-15 (D-279-28); D-279-16 (D-279-29, D-279-30); D-33-9, D-77-5 (D-279-17); D-125-7 (D-279-12); D-251-2 (D-279-7); D-196-20
  (D-279-22); D-13-4, D-16-1, D-273-9 (D-279-15); D-273-15 (D-279-21).

## Known limits

- Team names are not erased.
- A record restamped after a clock-skew refusal can come back after an erasure.
- Retention erasures prompt no deletion of CSV exports, though the policy says exported
  copies are deleted.
- A bare erased unit still shows in a follow-up session's picks.
- Vercel's log retention is unverified (R-260).
- An All records export walked by offset during an erasure can skip a row.
- An erased household's cached thread can show offline ("as last read with signal") until 12
  h after that read. The next list read with signal drops it: `GET /households/{id}` answers
  200 with nulls for an erased household, and erasure removes it from the follow-up list.
- The follow-up list in the phone's copy has no 12-hour limit of its own: `noteOuting`
  keeps `base.revisits` while moving `savedAt`. In practice it is re-read on every poll.

## Relies on

D-07-3, D-13-4, D-16-2, D-33-9, D-117-4, D-117-33, D-125-7, D-250, D-251-2, D-273-4,
D-273-11, D-273-14.

## For the publish step

The PR body must tell the owner to set `CRON_SECRET` in Vercel Production before the
promotion to `main` (until then the route answers 401 and nothing is erased by age), to
check the footer on Erasure requests after the first run, and that self-hosted installs
call the same URL from host cron with the same bearer header. The PR targets a feature
branch, so CI runs no E2E without the `e2e` label; only `erasure.spec` has run natively
on d8b2ffd, so the publish step's full Linux E2E run is the one that counts.

## Open questions

None for the owner.
