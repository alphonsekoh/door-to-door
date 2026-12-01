# #146 · Enforce the CSP, HSTS with includeSubDomains

- **Status:** Done (PR pending)
- **Phase:** 7 - Hardening
- **Depends on:** #122

## Task

#122 shipped the Content-Security-Policy as Report-Only and HSTS without
`includeSubDomains`, both waiting for the first deployment. The owner ruled on 2026-12-01
that neither needs to wait. The policy is enforced, in production and in `next dev`
alike, and HSTS gains `includeSubDomains`.

## Decisions

- **D-146-1 · The CSP is enforced (owner, 2026-12-01). Supersedes the order in D-122-14.**
  `CSP_HEADER` is `Content-Security-Policy`, in production and under `next dev`;
  `'unsafe-eval'` stays dev-only. Reverting is that one constant. _Why:_ the risk
  D-122-14 named first, a CDN or proxy injecting scripts, does not apply: DNS and hosting
  are both on Vercel, nothing sits in front, and production loads no third-party script.
  The device pass moves to #134, rewritten as one real-device pass after the release;
  with the policy enforced a violation breaks something visibly, so it needs no console.
  _Evidence:_ the builder ran `next dev` under the enforced policy, `/sign-in` in
  headless Chromium and WebKit, with no violation and HMR connected; reverting the
  constant fails the "is enforced, not report-only" test. The E2E runner ran the whole
  suite natively at 6a1c642 with the policy enforced: 200 tests, 193 passed, 0 failed,
  0 flaky, 7 skipped (all mobile-webkit, the deliberate skips in `pwa.spec.ts`,
  `record-visit.spec.ts` and `sign-ins.spec.ts`, because Playwright's WebKit offline
  emulation bypasses the service worker), and no violation anywhere. So the worker's own
  policy and the offline flows were exercised under enforcement on Chromium only; on iOS
  that is #134's pass. The reviewer found nothing the policy blocks: Google sign-in
  (`signIn` is a same-origin fetch, then `window.location` to Google, so `form-action`
  and `connect-src` are not hit), the forms, the built worker (no eval, no
  `importScripts`, no external origin), `/offline`, images, fonts and styles.
- **D-146-2 · HSTS is `max-age=63072000; includeSubDomains`, no `preload`
  (owner, 2026-12-01). Supersedes D-122-5.** _Why:_ production is served on a `www`
  host and the apex only redirects to it (a Vercel domain redirect, 308). Under
  RFC 6797 `includeSubDomains` covers only subdomains of the host that sent the header,
  so it cannot reach a sibling on the apex, which was D-122-5's concern. `preload` is
  hard to leave. _Condition for self-hosting operators:_ safe only on a host with no
  http-only subdomains; serving at a shared apex, drop it. _Research:_ R-260.
- **D-146-3 · Refinements to D-122, each marked in its file.** D-122-3: only the
  Report-Only half is superseded. No report endpoint (D-121-6) and no
  `upgrade-insecure-requests` both stay; the latter now because it would break plain-http
  runs, and HSTS covers it. D-122-4: `X-Frame-Options: DENY` stays, now for browsers that
  ignore `frame-ancestors`. D-122-7: "once enforced" is now the case, and WebKit
  reports eval, so jitless client zod is what keeps it clean. D-122-8: the watcher
  stays, because a blocked request can fail quietly. _Why:_ the owner's ruling changes
  their premise, not their rule.
- **D-146-4 · Correction to D-122-2's trade-off.** It says an injected inline script
  "cannot reach another origin". That overstates it: top-level navigation (`location`,
  `window.open`, link clicks) is still open, since CSP has no `navigate-to`. Enforcement
  stops plugins, `<base>` changes, off-site form posts and fetches to other origins. It
  does not stop injected inline script from running, which `'unsafe-inline'` allows
  (D-122-2). _Research:_ R-260.
- **D-146-5 · `/offline` keeps its `s-maxage=31536000`; settled.** It is prerendered
  static HTML with no cookie, and its shell reads everything about a member on the phone
  at runtime (D-77-7), so the response cannot carry anything per member. A CDN keeping it
  is the same as the worker's precache of it. Closes the loose end in D-122's and
  D-150's Open questions.

## Known limits

- **Vercel's toolbar is blocked on previews.** Vercel injects a script from `vercel.live`
  into preview deployments, which the enforced policy blocks. Previews are not built
  today (an Ignored Build Step skips every branch but `main`). If one is, a missing
  toolbar or a `vercel.live` violation there is not an app bug.
- **#134 must confirm the live response** carries exactly one `Content-Security-Policy`
  and exactly one `Strict-Transport-Security` header, with `includeSubDomains`. RFC 6797
  processes only the first HSTS header, so one the host sent ahead of the app's would
  silently drop it. That check is in #134's checklist. _Research:_ R-260.
- **Enforcement was exercised on Chromium only for the worker and offline flows.** The
  seven WebKit skips are deliberate; iOS is #134.

## Relies on

D-32-4, D-77-7, D-121-6, D-122-1, D-122-2, D-122-6, D-150-1.

## Open questions

None.
