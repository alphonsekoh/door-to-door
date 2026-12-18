# #297 · An app error state that keeps the shell, and reads that tolerate newer values

- **Status:** In progress (branch `fix/297-error-boundary`)
- **Phase:** 5 - Hardening
- **Depends on:** #289

## Task

An app older than the server crashed to Next's bare page on a value it did not know (#289's
verifier F1). Give a throwing screen an error state inside the shell, and make the reads
that only draw a value tolerate one a newer server sends. Client only: `openapi.yaml`,
schema and server are untouched (D-10-2).

## Decisions

- **D-297-1 · One app error boundary, `src/app/error.tsx`, at the root segment.** It is
  drawn inside `AppShell`, so the nav or rail, the sync bar and the update banner stay. No
  per-segment boundaries. _Why:_ Next's `error.js` wraps everything below the root layout
  but not the layout itself, and one boundary is one place to keep.
- **D-297-2 · A minimal `src/app/global-error.tsx` for a throw in the shell itself.** Its
  own document and `globals.css`, the same words, a Try again (`retry()`), and "Back to
  session", a button calling `goTo("/")` (a full load, because the shell's state is what
  broke), not an `<a>`, because `@next/next/no-html-link-for-pages` refuses one. Its heading
  takes focus on mount. No nav and no Update: the update's check needs the signed-in member
  (D-33-14), and the shell holding them is what failed. It has no unit test (outside
  coverage, D-36-1); the device check covers it: a throw after load, during hydration and on
  the server render. _Why:_ never Next's bare page. The shell draws no server enum, so this
  is for bugs only.
- **D-297-3 · What the error state says and offers.** Title "Something went wrong" and "This
  screen could not be shown. Anything you saved is safe." Try again is Next's `retry()`,
  never `reset()`. Back retraces or goes to `/`, and whether to show it is decided after
  `ScreenTrailKeeper` has recorded the path (`useSyncExternalStore`), so a first paint does
  not hide it. The heading takes focus (as D-287-1). No error text, code or digest is shown
  (D-165-2). Try again leaves with its screen, so no focus is given back (D-221-2). _Its "like
  Refresh" no longer holds (D-301-6): Refresh keeps its button._ _Why:_ a stale app's crash says nothing the member can act on, and `retry` also
  recovers a server component's failure.
- **D-297-4 · The error state offers Update through the banner's own logic.**
  `useWaitingUpdate` (`src/lib/hooks/use-waiting-update.ts`) drives both it and
  `UpdatePrompt`: signed-in only, waits while this member's records are still being sent
  (D-32-6, D-33-14), and `update()` does nothing when no worker waits. The button says
  "Reload" in both places, so the blocked sentence ("Update ready. Reload once your saved
  visits have synced.") matches. When an update waits it is the primary button and the banner
  stays too. `watchForWaitingWorker` (`sw-update.ts`) now also follows a worker already
  installing when it subscribes, which closes a gap the banner had on dev. The banner's
  sentence has a 12ch basis, so Reload wraps under it at 320px and the largest text. _Why:_
  Try again cannot fix old code; the update can. One check, so the two cannot disagree.
  Extends D-32-6; nothing reloads on its own.
- **D-297-5 · `InterestLevel`, `Religion` and `ErrorCode` are the open enums.**
  `fitsContract` (`src/lib/tolerant-read.ts`) accepts a value zod refuses only if it is a
  token-shaped string (`/^[a-z][a-z0-9_]{0,31}$/`) and the enum's options are exactly
  `InterestLevel`'s, `Religion`'s or `ErrorCode`'s (set equality). It relies on zod 4's
  `reportInput` reaching into union branches, and passes a union if one branch is wholly
  tolerable. Callers keep the raw value. _Why:_ the app only draws these (and holds an
  unknown code, D-297-6). One new value must not drop a whole thread, list, local copy or
  record; a number, `""` or prose is not a newer value. Refines D-77-3 and D-33-8: such a
  value is not "invalid".
- **D-297-6 · Session kind and status, follow-up status, role, approval and the erasure
  enums stay strict in reads; `ErrorCode` in a sync result is tolerated.** The tolerance
  was added after review (orchestrator; the owner can override). A refusal with a code this
  build does not know is held at once with its own code (`applyResult`'s default, D-74-23)
  and never re-sent; before, it was re-sent about 10 times over about 20 minutes, holding
  the update. A sync result's `status` stays strict, so a refusal is never read as sent
  (`applyResult` reads any non-`rejected` status as synced). _Why:_ the rest decide what the
  app offers or does, and offline a guess is worse than a dropped read. A new value of one
  is a contract change the update brings.
- **D-297-7 · A sync answer is read result by result.** Refines D-33-17. A 200 whose
  `results` is a list is applied item by item; one this build cannot read is left out, and
  its record takes the missing-result path (retried, quarantined after 10, never counted as
  sent). "Unparseable 200" now means a body that is not JSON, or whose `results` is not a
  list. _Why:_ one unreadable result kept the whole batch backing off for ever, and the
  update's check with it. Known limit: a 200 whose every result is unreadable is now charged
  per record and ends Stopped after about 10 tries, where D-33-17 backed off without
  charging. Nothing is lost (Retry; D-279-17's 30-day purge), but it departs from D-33-6 and
  D-87-2's rule that a whole-request failure is never charged to a record. While such a
  record is failed, the update is held for up to about 20 minutes.
- **D-297-8 · A stored sent record is read as tolerantly as the sync answer that wrote
  it, but only its `serverVisit` copy.** `readRecord` keeps the member's own `item` strict
  (`zSalvageable`). _Why:_ otherwise salvage (D-34-8) turns it back into `queued` on every
  read, sends it for ever and holds the update shut; the member's own item is what we wrote,
  so it has no newer values.
- **D-297-9 · Display-only labels fall back to the raw value.** `religionLabel` and
  `withdrawReasonLabel` return it, the chip (D-289-28, kept) and the thread's level word
  already did. An unknown level sorts last in both directions of the plan's interest sort
  (`valueOf` returns `null`; `?? -1` was not used) and the medium/high filter leaves it out.
  _Why:_ a raw word beats a blank or a thrown screen until the update brings the label.
- **D-297-10 · An unknown value is drawn as the raw string the server sent** (e.g.
  `not_home`), not prettified: in the No answer style for a chip, plain text for a label.
  _Why:_ honest, temporary, and as D-289-28 says.
- **D-297-11 · The forms leave unknown values alone.** The amend sheet shows no level
  picked and sends level or religion only if changed (`diffVisit`, unchanged). _Why:_ the
  server judges every write (D-16-2).
- **D-297-12 · One E2E for the error state, on the phone projects;** Vitest for the rest
  (`e2e/error-state.spec.ts`). _Why:_ boundary placement and navigating out of it are what
  jsdom cannot see (D-37-6).
- **D-297-13 · `error.tsx` and `global-error.tsx` stay out of Motion's first load,** and
  `first-load.test.ts` lists them. _Why:_ both are in the root bundle.

When the offline shell itself throws, the nav stays hidden, because `/offline` is a public
path. Try again and Back return to the shell's gate, and the queued record is untouched.
(The plan expected the nav to come back; it does not.)

### Changes to older decisions

- D-77-3 refined (see D-297-5): "anything invalid is deleted" no longer covers a copy
  holding an unknown tolerated value.
- D-33-8 and D-34-8, and D-279-17's corrupt-record rule, refined by D-297-8.
- D-33-17 refined by D-297-7; effect on D-33-6 and D-87-2 noted there.
- D-32-6 extended by D-297-4.
- D-289-28 kept. D-289-26's first known limit is partly closed, for values added after #297
  on phones that already have #297.
- D-165-2 and D-36-1 applied.

### Known limits

- Only phones running #297 are protected. A value added before every phone has taken the
  update is still unsafe on the rest, so #289's release mitigation applies once more.
- A new value of a strict enum (D-297-6) still empties the offline copy or shows the error
  state until the update.
- Interest breakdown totals leave out a level this build does not know.
- `global-error` has no Update.
- D-297-7's all-unreadable case.
- A manual iPhone check is owed: WebKit offline cannot be automated (D-32-18). Open a screen
  that throws, lose signal, and tap Try again.

Evidence: coverage 348 files, 6393 tests; bite proofs (the fix round's and the builder's
first list); device checks r1 to r3 on Pixel 5, iPhone 13 and desktop; E2E error-state and
pwa, 43 passed; one review, with a fix round.

## Relies on

D-07-1/2, D-10-2, D-16-2, D-21-1, D-32-4, D-32-6, D-32-12, D-32-18, D-33-2, D-33-14,
D-33-16, D-34-8, D-36-1, D-37-6, D-74-23, D-77-10, D-77-12, D-165-1/2, D-221-2, D-287-1,
D-289-28.

## Open questions

None. D-297-6's `ErrorCode` tolerance was the orchestrator's call after review; the owner
can override.
