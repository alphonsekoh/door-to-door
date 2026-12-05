# #313 · The listed unit's thread is cached again on first load

- **Status:** Done on dev (branch `fix/313-thread-preload`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #301, #275

## Task

Filed as an E2E flake (`large-text.spec.ts:1144`, threads on the phone stayed 0). It was a
regression from #301 (PR #312): on first load the revisit list's copy write was lost, so a
member lost a listed unit's history offline (#275). Fixed on Home's revisit list
(e4405c8) and on the block screen (a715e2b). UI and tests only.

## Decisions

- **D-313-1 · Nothing that writes the offline copy is a dependency of a read.** A screen
  writes the copy from an effect keyed on the data it shows plus the writer
  (`useEffect(..., [data, noteRevisits])`). _Why:_ the writer is a no-op until the member
  has loaded, so it changes identity; a read depending on it was made again, but D-301-20
  skips polls while a read is out, so the re-run could be dropped and the list never
  reached the live writer. Refines D-301-20; extends D-301-9 to the revisit list and the
  block screen; what `local-copy-writer.ts` already asks for.
- **D-313-2 · Evidence, not a rule.** 648b947 passed 20 of 20 on both engines; cebf690
  failed 3 of 20 on Chromium and 9 of 20 on WebKit. After the fix (a715e2b),
  `large-text.spec.ts:1144` passed 20 of 20 on mobile-chromium and 20 of 20 on
  mobile-webkit in the Linux container. _Why:_ the first report called it a flake; the
  counts show it was the code.
- **D-313-3 · A revisit read landing after the list unmounts writes nothing.** The write
  is an effect of the list's state, so a session that ended no longer has its outing
  written back into the copy. _Why:_ the read used to write on arrival, mounted or not.
- **D-313-4 · The block screen had the same shape, older than #301.** `readRevisits`
  depends on `[followUpSession]` only; an effect keyed on `[listRead, followUpSession,
noteRevisits]`, declared above `useThreadCache`, writes the list. Its list used to reach
  the live writer only through a second read, which a failed re-read lost. Also drops a
  duplicate `/revisits` request per block load. _Why:_ same rule as D-313-1.

## Evidence

- a715e2b: coverage run 354 files, 6729 tests; `npm test` 298 files, 5291 tests.
- Block screen: three unit tests, plus `block-screen-copy.test.tsx` with the real writer,
  thread cache and copy store on fake-indexeddb. Revisit list: unit tests in
  `revisit-list.test.tsx`.
- Screens swept and safe: Home (load depends only on a stable `giveBack`; `noteOuting` in
  its own effect), the session's households (callbacks stable today; an inline `onCounted`
  would bring the shape back), session detail, Records, `thread-cache.ts`,
  `record-visit-form`'s thread reads (handler in a ref), the offline shell (writes
  directly), Follow-ups, own history, outing team, `use-active-session`.
- #278 needs nothing (threads unchanged, D-278-10).

## Relies on

D-77-4, D-275-10 to D-275-12, D-278-10, D-301-9, D-301-20.
