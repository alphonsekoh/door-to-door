# #278 · Offline, a follow-up session offers every block it has

- **Status:** In progress
- **Phase:** 7 - Hardening
- **Depends on:** #272, #275, #117, #77

## Task

Since #272 the server takes a record at any unit in a follow-up session's blocks, but the
offline shell offered only the blocks of households on the list, so a session block with
nothing on the list could not be reached without signal. Owner ruling, 2026-12-01: the
shell offers every block the session has, including one pinned by an off-list visit
(D-272-20). No API, schema or server change.

## Decisions

- **D-278-1 · Offline, a follow-up session offers every block it has (owner ruling).**
  The shell offers the blocks the last session answer named, then any on the list as last
  read, then any opened with signal. An opened block opens whole, a listed one never
  opened with its listed households, any other with no units. Supersedes D-117-48 in part
  (its "With a list saved, only its blocks are offered" and "The copy's contents are
  unchanged"), D-272-21 in full, D-275-20 in part (its keeping of D-117-48 and D-272-21),
  and D-77-4's "Refined by D-117-48" clause. _Why:_ since D-272-2 the server takes a
  record at any unit in the session's blocks.
- **D-278-2 · Kept from D-117-48.** The list alone makes a copy usable, and the home is
  Households to revisit. A listed block never opened is built from the list and says so.
  After Continue the shell opens the block and unit the failed address named, now any
  block it offers. _Why:_ nothing should rest on a superseded ID.
- **D-278-3 · No contract, schema or server change.** The blocks come from the
  `GET /sessions/active` answer every copy writer already holds. `noteOuting` stores their
  `Block`s as `outingBlocks` on every write, for both kinds, and `[]` when none runs. The
  copy gains block rows only (id, name, street, postal code, createdAt), no personal data,
  so #276's privacy-policy wording is unaffected. Refines D-77-3 and D-77-4. _Why:_ the
  screens already have the answer; a new read would need keeping fresh.
- **D-278-4 · `LocalCopy` is `v: 4`.** v1 to v3 copies read as v4 with `outingBlocks: []`;
  a follow-up shell then offers opened and listed blocks until the next online write. A
  tab of the previous build, or a rollback, reads a v4 copy as unreadable, as with v3.
  Extends D-275-10 and D-117-17. _Why:_ a phone that updates mid-session keeps its copy.
- **D-278-5 · The rule follows the session's kind, not the list.** A follow-up copy with
  no list read, or an empty list, still offers every block, and is usable on the session
  answer alone. Refines D-117-48 and D-117-60 offline. _Why:_ the server's rule does not
  depend on the list.
- **D-278-6 · The follow-up home adds "Blocks in this session"** under Households to
  revisit, with the caption "For recording a unit that is not on the list.", an empty list
  included. With no list saved, the block list itself is labelled "Blocks in this
  session". The section's list carries no second accessible name, so the region is named
  once. Extends D-272-9 to the shell. _Why:_ it matches the Session screen and is the only
  way into a block with nothing on the list.
- **D-278-7 · ~~An unlisted block never opened says "This block was not opened with signal,
  so its earlier units are not on this phone."~~** _Superseded by D-279-31_ (the string is
  now "Its earlier units are not on this phone. Open it with signal to save them."). _Why:_
  the list-built line would claim it has listed households. (First wording, "none of its
  units are saved", sat above a unit just saved there and contradicted it.)
- **D-278-8 · Door-to-door is unchanged.** It offers opened blocks only (D-77-3, D-77-4).
  _Why:_ the ruling and D-272-2 concern follow-up sessions; D-77-3 was the owner's option A.
- **D-278-9 · Known limit: the shell does not read the session again.** A block that
  leaves the follow-up session while the phone is in the shell stays offered until the
  next online write. A record queued there is refused as `conflict`, held without
  retrying, shown as "The server would not accept this record. Ask an admin.", and sent
  only by Retry; nothing is lost (D-33-2, D-74-23). The shell's list re-read no longer
  drops a block. _Why:_ it takes an admin removing a block's last pick with nobody
  recorded there; a second background read is not worth it.
- **D-278-10 · Threads are unchanged (D-275-11).** Only listed households have one, so a
  block this rule alone offers has none.
- **D-278-11 · Comments saying the list decides where a member records are rewritten** in
  the shell, the local copy, the block screen and `revisits.ts`. No behaviour changes.
  _Why:_ D-272-2.
- **D-278-12 · No new E2E spec.** The stairwell test in `e2e/pwa.spec.ts` also checks that
  the copy holds the session's blocks (`outingBlocks: 1`) and that the shell shows
  "Blocks in this session". It also shrinks the viewport to 320x300, scrolls the home to
  the bottom, opens Blk 123 from "Blocks in this session", and checks its heading and Unit
  number field are in view and `window.scrollY` is 0 (Chromium only). It fails without the
  scroll at 320x300, not at 320x400, where the block's first render already reset the
  scroll. The `window.scrollTo(0, 0)` before `open()` in `e2e/large-text.spec.ts` is
  removed (it had hidden S1); that spec does not itself guard S1. _Why:_ D-37-6; the real
  write through IndexedDB and the worker fallback are what jsdom cannot see.
- **D-278-13 · The shell scrolls to the top whenever it moves between the home and a
  block,** keyed on the open block's id, so a list re-read does not jump the page. Plain
  `window.scrollTo(0, 0)`, not `{ behavior: "instant" }`, and no first-render skip.
  _Refined by D-287-1:_ the heading's focus runs in a passive effect beside it.
  _Why:_ verifier S1: a block opened from the home kept its scroll position (at 320x568
  and 32px on WebKit the unit field was at -554px, the title at -906px). It matches online
  navigation (Next 16 resets scroll; the block's way back is a link to `/`) and also fixes
  the older Households to revisit rows. An older iPhone Safari rejecting `"instant"` would
  throw inside a layout effect and break the shell; nothing sets smooth scrolling, so the
  plain call is instant; a fresh load is already at the top.
- **D-278-14 · `UnitList` takes an optional `emptyText`** (default unchanged, "No units
  recorded here yet."). The shell passes "None recorded on this phone yet." for a block
  never opened with signal (`savedAt === null`); online screens and a block opened with
  signal keep the default. _Why:_ the default read as a fact about the block, not the phone.

## Evidence

Lint, typecheck and format pass. `npm test`: 263 files, 4488 tests. `test:coverage`: 312
files, 5758 tests, thresholds met. Prover: 22 mutations, 21 caught, 1 equivalent (the
opened-before-listed lookup order, identical output). `e2e/pwa.spec.ts` and
`e2e/large-text.spec.ts` on both projects: 64 passed, 4 WebKit skips. Full native E2E at
2436b71: 193 passed, 0 failed, 7 deliberate WebKit skips (the stairwell test runs on
Chromium only, D-32-18). Verifier rounds 1 (S1, D-278-13) and 2 passed on both engines;
reviewer rounds 1 and 2 passed.

## Known limits

- The region assertion in `e2e/pwa.spec.ts` would pass from the listed block alone; the
  `outingBlocks: 1` poll is what guards the Session screen's write (a one-block E2E
  session). The unlisted-block path is covered by Vitest only.
- The stairwell test's check of "All visits sent" is weak: it can show offline before
  anything is sent. The verifier confirmed sending through the API and IndexedDB instead.
- ~~Older than #278, tracked in #287: opening a block in the shell announces nothing to a
  screen reader (online, the route announcer reads the title); at 320px and 32px the block
  header cuts the street short; the block tabs have no side padding.~~ Resolved by
  D-287-1 to D-287-3.
- D-278-9, above.

## Owner checks

Real device (#134), "a session block with nothing on its list". As an admin, with signal:

1. Pick blocks A and B, with a household on the follow-up list in A. For B open any unit
   and "Add to follow-up list" with a note like "Test #278".
2. Admin > Sessions > New session > Follow-up. Tick the household in A and the test one in
   B; create and Start it.
3. Follow-ups > On the list: remove B's test household ("Test #278"). B stays a session
   block but leaves the list.

On the phone, as a member, in the installed app:

4. With signal, open the Session tab: A's household is under Households to revisit; A and
   B are under Blocks in this session. Do not open B.
5. Airplane mode on; close the app fully, open it from the home screen; Offline, then
   Continue as (your name).
6. Expect Households to revisit (A only), then Blocks in this session with A and B. Tap B:
   it opens and All units says "This block was not opened with signal, so its earlier units
   are not on this phone." with "None recorded on this phone yet." below. Type a
   unit, pick an interest level, Save: "Saved ... on this phone."
7. Airplane mode off; wait for "All visits sent"; the unit's page shows the visit.
8. Repeat at the largest text: the section is reachable, a block opened from Blocks in
   this session opens at its title with the unit field in view, and "The list" goes back.
   End the session.

## Relies on

D-77-3, D-77-4, D-117-17, D-117-60, D-272-2, D-272-6, D-272-9, D-272-20, D-275-10,
D-275-11, D-33-2, D-74-23, D-32-18, D-37-6.

## Open questions

None. Offering every attached block in a door-to-door shell too would change D-77-3 (owner
option A); that needs its own issue.
