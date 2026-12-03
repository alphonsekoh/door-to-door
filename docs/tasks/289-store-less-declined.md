# #289 · Keep the outcome only for a visit nobody answered or the person declined

- **Status:** In progress; PR into `feat/273-privacy-policy`, ships to `dev` with #276
- **Phase:** Cross-cutting
- **Depends on:** #273 (the policy), #279 (erasure and retention, which this narrows)

## Task

Store less (D-273-17). A visit where nobody came to the door, or the person declined to
talk, keeps the unit, the outcome, the dates and who recorded it, and nothing about the
householder. A decline is its own outcome. The retention clock and the age erasure follow
from that. Owner rulings of 2026-12-01 and 2026-12-02 (Q1 to Q4) are marked _(owner)_.

## Terms

- **Outcome only** = `no_response` or `declined`. Kept: unit, outcome, dates
  (`clientCreatedAt`, `createdAt`, `updatedAt`) and the structural fields every visit has
  (member, session, team stamp, teammate snapshot). They name members, not the householder.
- **A visit where someone talked with us** = low, medium or high. It is the retention
  clock's term (`lastTalkedAt`). **"Answered"** keeps meaning someone came to the door,
  Declined included, in the thread and the history's `answered`. The two are distinct on
  purpose (D-289-27).

## Decisions

- **D-289-1 · A decline is its own outcome, `declined`, appended to `interest_level`
  (owner, Q1).** Refines D-07-7; D-25-2 and D-113-2 are now five radios. Migration
  `0011_daily_roulette.sql` is one `ADD VALUE`, checksum appended. _Why:_ a decline is not
  a no answer, and appending keeps the enum parity test and the migration plain.
- **D-289-2 · Outcome only is one rule, `src/lib/visits/outcome-only.ts`:** empty
  description, never updates the household's name, contact or religion. Refines D-07-1.
  _Why:_ one place for server, sync, client and seeds to agree.
- **D-289-3 · Applied, never refused, on every write path, with the same statuses**
  (`201`, `200`, `applied`, replay `unchanged`). _Why:_ an old phone cannot fix a refusal,
  the visit must never be lost, and a deterministic strip keeps replays `unchanged`
  (D-21-1).
- **D-289-4 · Sync strips once at the batch's entry,** so judging, the household fold, the
  run insert and amend all see the same item.
- **D-289-5 · An amend is judged on the level after it;** leaving it outcome only empties
  its notes and skips the identity update. An amend still corrects the same visit, so this
  is not an exception to D-07-2 beyond the rule itself. Rights and order unchanged
  (D-123-1).
- **D-289-6 · The form hides Add details for an outcome-only level,** with a caption in its
  slot ("Only the unit, the outcome and the date are saved.", plus "The details you typed
  are not saved." when something is typed). Typed text stays in memory only and returns on
  an answered level; save and reset clear it. Refines D-25-1, D-25-8.
- **D-289-7 · The client strips in `buildVisitRequest`** (queue and direct save). Refines
  D-25-6. _Why:_ what is queued is already what is stored.
- **D-289-8 · Picker rows: No response | Declined, then Low | Medium | High;** No response
  has first focus. Refines D-25-1.
- **D-289-9 · "Declined" everywhere a level is shown, counted or filtered,** with its own
  token `--app-interest-declined` (D-01-2, D-111-5), and one `INTEREST_OUTCOMES` list
  replacing three filter copies and `ORDER`.
- **D-289-10 · Declined counts as answered.** Keeps D-160-4's `answered`; its wording now
  reads "an interest level other than `no_response`" as "someone came to the door".
- **D-289-11 · D-117-65 kept:** an outcome-only visit at a listed household still marks its
  follow-ups done.
- **D-289-12 · The amend sheet and record-on-behalf hide notes and details for outcome
  only.** The sheet says "Saving removes this visit's notes." when it will; on behalf says
  "notes".
- **D-289-13 · No Saved-line "Suggest a return visit" after a Declined save (owner, Q4 B,
  corrected 2026-12-02).** A member's Suggest is hidden; an admin's "Add to follow-up list"
  stays; No response keeps both. Refines D-35-10, D-117-26, D-272-8. _Why:_ offering a
  return visit to someone who declined is the wrong prompt for a member; an admin can still
  decide. The plan's first reading, which hid the admin's offer too, is stale.
- **D-289-14 · The retention job clears outcome-only data, every run (owner, Q2 A):** notes
  on outcome-only visits emptied with `updated_at` unmoved, and name, contact and religion
  nulled at a unit with at least one visit and no low, medium or high visit. Not only for
  legacy rows: it also catches a unit an amend left with none. Exception to D-07-1 and
  D-07-2, as D-273-11 is for erasure. _Why:_ the policy says it is not kept. The identity
  clear needs a visit (inner join) and has no `erased_at` filter; both reviewer-endorsed.
- **D-289-15 · No CHECK constraint in this slice.** _Why:_ the new enum value cannot be
  used in its own migration's transaction, and legacy rows must be cleared first. A
  follow-up issue once the job has run in production.
- **D-289-16 · The household clock is the last talked-with visit or note activity; an
  outcome-only knock never extends it (owner, Q3 C).** Refines D-279-4, D-273-4.
- **D-289-17 · An age-only erasure keeps outcome-only visits stored since the cutoff,**
  those D-279-25 already treats as new fieldwork. An erasure on request, by an admin or met
  by the job, keeps none (owner, Q3 C). `eraseHousehold` takes `keepOutcomeOnlySince`, only
  the age path passes it. Refines D-279-1; applies D-279-25.
- **D-289-18 · "Holds something" means personal data:** a name, contact or religion, a
  withdrawal mark, a talked-with visit or a note. Outcome-only visits do not count, so an
  age-erased unit is never erased again; a later talked-with visit makes it ordinary.
  Refines D-279-5.
- **D-289-19 · At a unit holding no personal data, each outcome-only visit is deleted 24
  months after it was recorded (owner, 2026-12-02),** under the household's lock, with no
  `erased_at` and no count. _Why:_ without it a never-talked-with unit, erased today 24
  months after its last knock, would keep its visits for ever.
- **D-289-20 · One due rule (erase or prune), asked of the list and again under the lock;**
  the answer under the lock decides, so a visit recorded meanwhile spares the unit.
  Replaces `activeSince` and `holdsSomething`. Refines D-279-13.
- **D-289-21 · Removals always take a unit's oldest visits,** so offset paging still
  repeats, never skips. Refines D-160-6's "visits are never removed".
- **D-289-22 · Policy text and the retention table follow:** "What we record" and "Your
  consent" say what an unanswered or declined visit keeps; a new `unanswered` retention row;
  `POLICY_UPDATED` moves with the text. Refines D-273-1, D-273-4, D-279-21.
- **D-289-23 · Seeds hold no notes or identity from outcome-only visits;** the stage seed
  adds `declined`.
- **D-289-24 · One `INTEREST_OUTCOMES` list** (see D-289-9).
- **D-289-25 · `holdsData(history)` is unchanged:** a unit holding only kept outcome-only
  visits may still take an erasure request, which deletes them (D-279-9).
- **D-289-26 · Known limits.**
  - An app older than this deploy throws drawing a `declined` chip, and drops anything it
    validates with zod once a declined visit is in it (the thread, revisits, the stored
    local copy so the offline shell has nothing, a sync response), until the member takes
    the update prompt (D-32-6). The page fails as a full-screen "This page couldn't load"
    with no update prompt (verifier F1); #297 tracks an error boundary and tolerant reads. _Partly closed by #297 (D-297-1, D-297-5) for values added after it, on phones that have it._
    Mitigation for the owner: release when no session is running, and members open the app
    and tap Update first. Not taken: shipping the enum and labels one promotion before the
    picker offers Declined (owner's call).
  - Identity cannot be corrected through an outcome-only visit's amend; amend a
    talked-with visit from All records, or erase.
  - An old phone keeps a sent record's notes for its 24 hours (D-279-17).
  - Prunes are not counted in `retention_runs`; `counts.households` counts erasures only.
  - D-279-13's "200 households per run" is now up to 200 identity clears plus 200 erasures
    or prunes; it fits `maxDuration` 60 with `sin1` next to Neon.
  - On the unit page, when details collapse while scrolled, the tapped tile moves (F2).
    Left as is.

Fix rounds (review, device check):

- **D-289-27 · Two terms.** The clock says "a visit where someone talked with us (low,
  medium or high)" (`lastTalkedAt`); the thread and history say "answered", which includes
  Declined. _Why:_ a decline is a person at the door but not data we keep, and one word
  for both made the policy and the code disagree.
- **D-289-28 · The interest chip falls back to the raw value for an unknown level.** _Why:_
  a stale read should not throw; #297 tracks the error boundary and tolerant reads.
- **D-289-29 · A withdrawal mark is personal data,** so a unit holding one is erased at 24
  months even if nobody ever talked with them. Refines D-289-18. _Why:_ the mark records a
  person's choice about contact; the policy says it is erased with the rest.
- **D-289-30 · On the unit page a member sees no per-visit Suggest under a Declined
  entry;** an admin's per-visit Add stays, and the header keeps its offers. Orchestrator's
  decision, consistent with the owner's Q4 (D-289-13).
- **D-289-31 · Dark-mode Declined is `oklch(0.95 0.02 250)`,** so it differs from Medium by
  lightness and not only hue. Borders and fills only. Refines D-289-9.
- **D-289-32 · The job no longer meets an open erasure request at a unit holding no
  personal data:** it only prunes, so the request stays open for an admin. Changes D-279-3
  and D-279-23. _Why:_ there is nothing personal to erase, and closing the request would
  hide it from the person who must answer it.

Evidence: coverage 332 files, 6108 tests; native E2E 123 passed, 5 skipped (record-visit,
large-text, erasure, follow-up-session, pwa); full suite 197 passed, 7 skipped; verifier
round 1 passed on Chromium and WebKit. No new E2E (D-37-6).

## Relies on

D-07-2, D-07-3, D-21-1, D-32-6, D-37-6, D-117-65, D-123-1, D-160-4, D-273-11, D-273-17,
D-279-6, D-279-9, D-279-10, D-279-22, D-279-25.

## Open questions

None.
