# #382 · Admins can delete a draft session

- **Status:** In progress (branch `feat/382-delete-draft-session`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #74, #226, #283, #300, #301, #350

## Task

A draft session made by mistake (wrong blocks or households) stayed in Admin → Sessions for
good: nothing deleted a session. An admin can now delete a draft from the Sessions list.
`DELETE /sessions/{id}` is new; no schema change. A session ever started is never deleted.

## Decisions

_(owner)_ = an owner answer or default; _(derived)_ = the planner's or builder's choice, the
owner can override.

- **D-382-1 · `DELETE /sessions/{id}`: 204, admin only by `currentUser("admin")` in the
  handler (403), 404 unknown, 409 `conflict` when not a draft; no new error code.** _(owner)_
  _Why:_ the shape of `deleteTeam` and `detachSessionBlock`; every 409 on a session already
  makes the screen read again (D-226-1).
- **D-382-2 · Only `status = 'draft'` can be deleted; a session ever started stays, whatever
  its status (ended and reopened too).** _(owner)_ _Why:_ every visit belongs to a session,
  and the record stays.
- **D-382-3 · A hard delete in one transaction under the session's row lock: draft check,
  visit check, the draft's teams, then the session; blocks, participants and picks go by
  cascade.** _(owner)_ _Why:_ Start takes the same lock, so Start and Delete never both
  succeed (the loser gets 409 or 404).
- **D-382-4 · Visits are checked under the lock, not by D-74-18's key mapping; any visit
  row, soft-deleted too, is 409.** _(derived)_ _Why:_ the lock makes every visit insert wait,
  so the check cannot be raced, and refusing before the team delete keeps one clear sentence.
- **D-382-5 · `session_teams.session_id` stays `restrict`; the service deletes a draft's
  teams itself.** _(derived)_ _Why:_ a cascade would let any session's delete take its teams;
  restrict stays the database's guard for every session that is not a draft.
- **D-382-6 · A draft's teams (D-74-14) and participants (D-74-13) go with it, and the
  confirmation says teams go.** _(owner)_
- **D-382-7 · Hard, not soft, and no record of who deleted it.** _(derived)_ _Why:_ D-117-4
  is for follow-up notes, a record about a person; a draft holds no visit or note, and the
  other structural removals (Delete team, Remove block, a session's household Remove) are
  already hard.
- **D-382-8 · "Delete draft" sits in a draft row's action cell in the Sessions list only, not
  the draft's own page (`/admin/sessions/<id>`), under the action button, the same on cards
  and the table; stacked so the column keeps its width.** _(owner, asked: the place, list
  only; derived: the layout)_ _Why:_ the owner's answer to the planner's open question; the
  page keeps Start alone. The "desktop planner" in the issue is this screen at desktop width;
  the New session form never shows a saved draft.
- **D-382-9 · The confirmation is `ConfirmDialog`, destructive: "Delete <title>?", words per
  kind (teams go too; blocks, or households on the follow-up list, stay; can't be undone),
  "Delete draft" and "Keep it".** _(owner: asks first; derived: words)_ Extends D-300-16's
  words.
- **D-382-10 · A deleted row is replaced in its place by "Draft deleted.", which takes focus;
  the list is read again.** _(owner)_ Applies D-300-2, D-300-5, D-328-1, D-350-1.
- **D-382-11 · A 404 (deleted elsewhere) leaves the row the same way, in the info tone: "This
  draft was already deleted."** _(derived)_ Applies D-300-11, D-300-19.
- **D-382-12 · A 409 replaces the button with the server's sentence as the dialog closes; it
  takes focus (the dialog's `returnFocus`), then the list is read again.** _(owner: say it
  and re-read; derived: where, focus)_ Applies D-300-3, D-300-6, D-300-7, D-226-1; mirrors
  D-226-2 (a keyless slot, so the line outlives the status change).
- **D-382-13 · Any other failure, offline included, is said under the button, which keeps
  focus; nothing is queued, nothing pre-checked.** _(owner: the screen's pattern)_ Applies
  D-28-3, D-90-9, D-214-2, D-232.
- **D-382-14 · `LeftLine` gains `table="wide"`: a `tr` that is a table row from 46rem
  (`wide-table`) with no sticky head, for the Sessions table.** _(derived)_ Extends D-300-5.
  _Why:_ the default `tr` suits the 50rem `list-table` lists and would be a block inside the
  Sessions table between 46 and 50rem.
- **D-382-15 · A session's page answered 404 on any read, poll included, says "No such
  session. It may have been a draft that was deleted." in place of the page, with no Try
  again, and stops polling.** _(derived)_ Refines D-301-3 for that page. _Why:_ a page left
  open on a deleted draft showed it for good. See D-382-20 for how fast it flips.
- **D-382-16 · Tests: Postgres for the service, the races and the routes; components for
  both layouts and the page; one E2E test in `session-lifecycle.spec.ts`, and the planner
  E2E now deletes its draft.** _(derived)_ Applies D-37-6; ends the leftover-draft note in
  #283.

Fix rounds:

- **D-382-17 · "Draft deleted." goes at the list's next change.** _(derived)_ Applies D-300-2.
  Any change clears it: New session, Start, End or Reopen on any row, or a Delete refused
  with 409. A 204 or 404 delete places its own sentence. `AdminSessions` calls `changed()`
  (`left.clear()` then load) for every other change, and a plain load for the delete itself.
- **D-382-18 · A failure line under Delete draft ("Could not delete this draft.", or a
  500's sentence) goes when that session's status changes.** _(derived)_
- **D-382-19 · The 409 refusal line counts reads drawn since it: it stays through the
  re-read it set off and goes at the next.** _(derived)_ Applies D-226-9's pattern, not a
  captured read number.
- **D-382-20 · A deleted draft's own page goes to its gone state at once.** _(derived)_
  Extends D-382-15. A 404 from Start or from Attach blocks triggers one re-read, which flips
  the page. The gone line has `role="alert"`, since the poll's swap drops focus to body.
  `SessionActionButton` gains an optional `onGone`, passed only by that page, so the list's
  404 handling is unchanged.
- **D-382-21 · In the list's action column (flex-col, gap-2) a failure line sits 8px under
  its button, as on dev.** _(derived)_ `SessionActionButton` gains `stacked`, which drops its
  own `mt-2`; the list passes it and the detail page does not. Delete's lines carry no `mt-2`.
- **D-382-22 · The Sessions page subtitle reads "Create, start, end and reopen, or delete a
  draft."** _(derived)_

## Relies on

D-74-13, D-74-14, D-74-18, D-117-4, D-226-1, D-226-2, D-226-9, D-283-15, D-300-2 to D-300-7,
D-301-3, D-350-1, D-37-6. Supersedes nothing.

## Known limits

Recorded, not fixed.

- **Two admins acting on one draft at once can get a server error, not a sentence:** a join
  or an attach during a delete is a 500 (foreign key 23503); adding a team member can
  deadlock (40P01); a team rename during a delete is a 500. All rare; data stays whole.
- After Keep it from a WebKit tap (iPhone, iPad) focus goes to body, because the tap never
  focused the button. End's confirm does the same on dev.
- The focused 409 line can sit flush on the bottom nav; it uses `scroll-clear-nav`, as the
  app's other focused notice lines do.
- Unchanged from dev: `/admin/sessions/not-a-uuid` says "Invalid path parameters." with a
  Try again that cannot work, and a member's `/history/<unknown id>` says "You recorded
  nothing in this session.".
- Not changed: the follow-up sheets' "Also add to <draft>" refuses a deleted target with the
  server's 404 sentence and no retry; the follow-up list's session filter lists no drafts
  (D-363-8). Cleaning up blocks with no session stays out of scope, as the issue says.

## Evidence

Device check: all 10 cases pass on production builds (dev vs branch) at 7 widths and fonts
16-32px; cards and table switch at the same points as on dev, with no sideways scroll. E2E on
five projects: 44 passed, 35 skipped by `onlyOn`, 0 failed. Review: one must-fix (the
sentence clearing) and the should-fixes above, fixed in 296b82f and 9e71be8. Gates: lint,
typecheck and format clean; `test:coverage` 7539 tests passing, thresholds met.
