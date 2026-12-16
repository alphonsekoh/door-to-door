# #365 · After Clear filters, "Filters cleared." takes the button's place and its focus

- **Status:** In progress (branch `fix/365-clear-filters-focus`, off `dev`)
- **Phase:** 7 - Hardening
- **Depends on:** #246, #233, #363

## Task

Clear filters hides itself when pressed, so keyboard focus fell to the page on Records,
All records, Needs a return visit and the Follow-up list. The words "Filters cleared." now
take the button's place and its focus. UI and tests only; no contract, schema or server change.

## Decisions

- **D-365-1 - After Clear filters, "Filters cleared." takes the button's place and its
  focus.** It is a plain line with no role; `tabIndex={-1}` is on the words only, with
  `scroll-clear-nav`. It is drawn in the press's own commit, and focus moves through
  `usePressFocus` only when the press focused the button. _Why:_ applies D-233-6 (a button
  replaced by a sentence gives it focus), as D-342-7 and D-351-6 do for the self-removing sort
  buttons. Lines, never controls (D-300-3). A tap that focused nothing is D-208-3 and
  D-350-1's C1.
- **D-365-2 - Rejected alternatives.** (a) The first filter control: on Android a tap notes
  the button and focusing a field inside that activation raises the keyboard (D-233-7,
  D-90-2); it differs per screen (search box on three, a select on the Follow-up list); it
  says nothing; a second Enter acts on it. (b) Keeping the button disabled: a disabled
  focused button loses focus, the very drop of #214 and #233 (R-213, D-233-1), and
  `aria-disabled` is a dead control against D-246-6. (c) The list heading or results region:
  there is no heading over the rows, and the region still holds the old rows until the pick
  lands (D-246-8).
- **D-365-3 - One component, `ClearFilters` (`src/components/ui/clear-filters.tsx`), with its
  rule in `src/lib/lists/cleared-line.ts`.** It owns the button, the words and their focus.
  **Extends D-246-6 and D-363-10:** the button still shows only while a filter is set; the
  slot is empty until a press and holds the words after one. _Why:_ the issue asks for one
  helper; the `said` pattern was hand-rolled twice.
  - **Contract:** a caller must make `filtered` false in the same commit as the press, in
    `onClear`. A clear a render later erases the words and drops focus to the page.
- **D-365-4 - The words go when the screen's `view` changes** (filters, search term, toggle,
  tab, Back and Forward) and never return to the same view. They stay through a sort, a poll,
  a reload, an amendment, Show more, Record for a member and a failed read. _(owner default:
  they stay through a sort.)_ _Why:_ sentences go at the next change (D-300-2, D-342-7). Every
  such change is above the slot or brings the button back into it; a sort's control sits
  below, so removing the words there would move the table under the press (#342, #351). The
  alternative, going with a sort, costs that move.
- **D-365-5 - The button and the words keep one footprint** (`hold-text`, each holding the
  other's words, same size and weight). _Why:_ a press must move nothing (D-341-1); focus
  lands where the press was, so the `nearest` scroll is a no-op in view and `scroll-clear-nav`
  clears the nav when it is not (D-233-4, D-233-12).
- **D-365-6 - No new live region; plain words with focus.** _(owner default.)_ Focus is what
  announces them. _Why:_ replaced-button lines are plain (D-233-6, D-300-9), a status that
  also takes focus may be read twice, and a region inserted with its text may go unread
  (D-196-25). The alternative, `role="status"` as D-300-2's row sentences have, may read twice
  by key.
- **D-365-7 - Clear filters forgets a pending Show more press** on All records, Needs a
  return visit and the Follow-up list. _Why:_ applies D-300-22; the newer press owns focus,
  and on the Follow-up list Show more gives focus back even when its read was overtaken.
- **D-365-8 - What each Clear filters clears is unchanged** (D-246-6, D-246-14, D-283-22,
  D-363-7): Records and Needs a return visit keep the sort, Needs a return visit keeps the
  toggle, the Follow-up list keeps the tab. Focus lands in the same slot whatever was kept.
- **D-365-9 - Vitest only, no new E2E spec.** _Why:_ D-37-6, D-233-10, D-342-9, D-350-8;
  jsdom draws the drop (R-199). The one E2E edit is D-365-12's.
- **D-365-10 - The words are "Filters cleared."** _(owner default.)_
- **D-365-11 - The `view` keys use the trimmed search term** (`q.trim()`) on Records, All
  records and Needs a return visit. _Why:_ a leading space typed after a clear is not a new
  search; it dropped the words, so the list rose 44px and fell again at the next letter.
  Fix-round decision.
- **D-365-12 - All records' Export CSV row now wraps (`flex-wrap`).** _Why:_ "Filters
  cleared." is wider than "Clear filters" at the largest text; before the wrap All records
  overflowed sideways at 32px by 7px at 360px, 23px at 344px and 47px at 320px. The wrap also
  clears dev's own 14px at 320px. `e2e/large-text.spec.ts`'s admin check now also sets a filter
  on All records so the button is on screen. Fix-round decision.

## Relies on

D-37-6, D-90-2, D-196-25, D-208-3, D-208-4, D-233-1, D-233-4, D-233-6, D-233-7, D-233-10,
D-233-12, D-246-6 (extended), D-246-8, D-246-14, D-283-22, D-300-2, D-300-3, D-300-9,
D-300-22, D-301-5, D-301-23, D-341-1, D-342-7, D-342-9, D-350-1, D-350-8, D-351-6, D-363-7,
D-363-10 (extended).

## Device results

Verifier, Pixel 5 / iPhone 13 / desktop / iPad:

- Focus lands on the words by key and by Pixel tap, and stays on `<body>` after an iPhone tap.
- The list below moves 0px at the press, where on dev it rose 52px.
- At planner width the slot rises one row (56px) when the team select leaves at the press.

## Known limits

- What VoiceOver and TalkBack announce was not checked on a real device (D-300-9).
- A plain iPhone tap focuses no button, so it gets no focus and is silent (D-365-6).
- Pre-existing, same on dev: while the clear's read is out, Records and All records briefly
  show their "nothing recorded" line under "Filters cleared." **Resolved by #371** (D-371-1).
- After a sort the words can stay a long time; they are still true.
- On Records, if the clear's read finds no running session, "No session is running." replaces
  the screen and focus falls to the page, as for any pick.

## Open questions

None.
