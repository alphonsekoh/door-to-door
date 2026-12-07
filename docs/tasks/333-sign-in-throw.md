# #333 · An email sign-in whose request fails stays on "Signing in…" with nothing said

- **Status:** Done on dev (branch `fix/333-sign-in-throw`); closes with the release.
- **Phase:** 7 - Hardening
- **Depends on:** #14, #151, #208

## Task

`signIn` from next-auth rejects when the POST fails mid-submit, or resolves `undefined` when
its first request fails. The form awaited it with no catch, so the member stayed on
"Signing in…" with an unhandled rejection. Client only; `openapi.yaml`, schema and server are
untouched (Auth.js routes are outside the contract, D-120-9).

## Decisions

- **D-333-1 · Every failure of `signIn` to answer on the email form, on the first go or the
  resend, ends as `"unfinished"`.** That is a throw, or next-auth answering `undefined`. The
  form shows "Sign-in didn't finish. Check your connection and try again.", enables Sign in
  and Google, and gives focus back (D-208-3). The typed email and password stay. _Why:_ the
  issue; mirrors D-14-6's Google catch. **Open to the owner (the words).**
- **D-333-2 · The catch lives in `signInWithPassword`, around the `signIn` call only, so
  `onSubmit` cannot reject.** The `undefined` check sits outside the try. _Why:_ one place
  maps outcomes, lib is at 100%, and a catch around the check would hide its removal.
- **D-333-3 · A throw is never resent.** Extends D-151-4. _Why:_ fetch cannot tell a request
  that never left from a lost answer (D-74-43, R-36); a POST that reached `authorize` was
  charged, so a tap still charges at most one attempt.
- **D-333-4 · `CredentialsSignIn` is typed `... | undefined`, and `undefined` reads as
  `"unfinished"`.** _Why:_ next-auth returns nothing after sending the page to
  `/api/auth/error`; the form cannot know whether the page leaves, so it stays usable.
  **Open to the owner (show the message rather than hold "Signing in…").**
- **D-333-5 · With `navigator.onLine` false at send time nothing is sent and the same message
  shows.** The caller reads it after `finishing`, at send time, and passes it in; the lib
  never reads `navigator`. _Why:_ an offline first request would send the page to
  `/api/auth/error` and lose what was typed. `false` is reliable (D-74-42); `true` is not
  (Known limits). **Open to the owner (the pre-check).**
- **D-333-6 · The message says nothing about the account and nothing about what was sent or
  charged.** _Why:_ D-15-1, D-151-3, D-74-43.
- **D-333-7 · A lost answer's charge or orphaned `sign_ins` row is not surfaced.** _Why:_
  members never see the budget (D-15-1, D-86-3); the charge equals a delivered refusal's, a
  success clears it (D-86-1), and D-125-7 ends an unheld row.
- **D-333-8 · Google's button is unchanged.** Its throw already shows `GOOGLE_UNFINISHED`
  (D-14-6, D-208-5). _Why:_ scope, as D-151-6. **Open to the owner (a pre-check there is as
  small).**
- **D-333-9 · No E2E.** _Why:_ the suite stays thin (D-214-7); Vitest owns the branches and
  the device check ran the real library.

## How existing decisions are handled

| Decision                 | Handling                                                  | By      |
| ------------------------ | --------------------------------------------------------- | ------- |
| D-151-4                  | Extended: a throw is not resent                           | D-333-3 |
| #151 first known limit   | Answered by #333, except the one-bar case (Known limits)  | D-333-1 |
| D-14-6, D-208-3, D-208-6 | Applied unchanged: same wording style, focus and enabling | D-333-1 |
| D-74-42                  | Applied: trusts `onLine === false` only                   | D-333-5 |

## Evidence

- Gates: 361 files, 7024 tests under coverage, `password-sign-in.ts` at 100%; lint,
  typecheck and format clean. Linux container E2E on 11f25ee (dev f0ec1eb): 251 passed, 42 skipped, 0 failed.
- Bite proofs, each failing the named tests:
  - M1 dropping the try/catch: 5 tests, plus unhandled rejections;
  - M2 resending on "unfinished"; M3 mapping it to the generic failure;
  - M4 dropping the `undefined` check; M5 ignoring `online`;
  - M6a dropping `giveBack`, M6b dropping `setSubmitting(false)`;
  - fix round (11f25ee): reading `onLine` once at render fails the new test.
- Device check, passed on Pixel 5 and iPhone 13, no must-fix or should-fix findings:
  - an aborted POST at 16 and 32px, by key, tap and Go: 12 of 12 show the message; Sign in
    and Google enabled, one POST, fields and page kept, no rejections;
  - offline at send time: `onLine` false on both engines, nothing sent, message shown, the
    next tap online signs in;
  - a CSRF refusal then the resend aborted: 2 POSTs, the connection message, never "This
    page expired";
  - layout at 32px and a 340px-tall screen: alert in view, Sign in reachable, no sideways
    scroll;
  - unchanged: wrong password, member and admin sign-ins, a `/history` callbackUrl through an
    unfinished attempt, the Google button; auth, google and sign-ins specs 44 passed, 2
    skipped by design.
- Reviewed: passed with four nits. Three fixed in 11f25ee (the `let answer` annotation, the
  widened "unfinished" comment, a test that `onLine` is read at send time); the fourth is the
  lost-answer limit and README row below.

## Known limits

Ranked by what a member in a stairwell would hit first.

1. **A hung request** still sits on "Signing in…" (not tested).
2. **One bar** (`onLine` true, nothing gets through). The providers fetch fails and
   next-auth sends the page to `/api/auth/error`:
   - with the service worker in charge, the Offline shell shows, in recording wording, and
     Try again leads to an empty `/sign-in`;
   - without it, the page goes to `/sign-in?error=undefined`, losing the typed email and the
     callbackUrl; with Google set up it shows Google's "didn't finish" after an email attempt.
   - Not fixed: it needs our own fetches in place of next-auth's `signIn`, or
     `window.stop()`, which is unsafe across engines.
3. **An answer lost after a success.** The member sees "didn't finish" while signed in. A
   reload shows the empty form, because nothing sends a signed-in member away from
   `/sign-in`; going to `/` shows them signed in. The sign-in's `clearServiceWorkerCaches` and
   `clearLocalCopy` never ran. Not a regression: before, a reload was the only way out. Each
   loss adds one orphaned `sign_ins` row, which D-125-7 ends.
4. Google's offline tap also reaches `/api/auth/error`, after D-14-9's clears.
5. R-176's token-fetch limit, unchanged.
6. Not checked: a real iPhone or installed PWA, real airplane mode, real Safari's own error
   page.

## Relies on

D-14-6, D-14-9, D-15-1, D-74-42, D-74-43, D-86-1, D-86-3, D-120-6, D-120-9, D-125-7,
D-125-15, D-151-1 to D-151-5, D-151-6, D-151-7, D-151-11, D-208-3, D-208-5, D-208-6,
D-214-3, D-214-7, D-221-5.

## Open items

- **For the owner (defaults taken, work not stopped):**
  1. the words "Sign-in didn't finish. Check your connection and try again." (the
     alternative, "Could not sign in...", is false when the answer was lost after a success);
  2. the `navigator.onLine` check (a developer on `localhost` with the network off cannot
     sign in, as with D-74-42's team card);
  3. the message on an `undefined` answer;
  4. no change to the Google button.

## Open questions

None.
