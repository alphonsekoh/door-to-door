# #285 · Adopt typescript-eslint 8.74 and zod's `error` option

- **Status:** In progress
- **Phase:** Maintenance
- **Depends on:** #166 (D-166-9)

## Task

Dependabot's #284 brought typescript-eslint 8.74. Its `strictTypeChecked` config adds
`no-unsafe-class-instance-assignment`, and `no-deprecated` now reports zod 4's `message`
option. `npm run lint` failed with 84 errors, none a bug. #284's other updates merged
with typescript-eslint held at 8.72.1 (an exact pin in `package.json`, owner, 2026-12-01);
this task adopts 8.74 and ends the hold.

## Decisions

- **D-285-1 · Services take `DbOrTx`, not `Database`.**
  `DbOrTx = PgDatabase<NodePgQueryResultHKT, typeof schema>`, drizzle's own base class,
  which a connection and a transaction both extend. `Database` stays the connection from
  `createDatabase` and `getDatabase`, and stays on code that opens and owns its
  transaction: `runBlankTextCheck`, `runRetention`, `takeLease`, `clearOutcomeOnly`.
  _Why:_ inside a transaction drizzle turns a nested `transaction()` into a savepoint and
  drops its config, so read-only, the lease's `409` and one transaction per erased subject
  would silently break. The blank-text integration test that passed its own rolled-back
  transaction now checks `findBlankText` and the formatted report instead.
- **D-285-2 · Test doubles are real instances or typed fakes, never literals cast to a class.**
  `unconnectedDatabase()` (`drizzle.mock`) for tests that only pass the database along;
  `untouchableDatabase()` (a throwing `Proxy` over it) for refusals; a real
  `NextFetchEvent` from `next/dist/server/web/spec-extension/fetch-event`, in one shared
  helper, `test/fetch-event.ts`; typed `it.each` tables; redundant casts on real drizzle
  instances removed. _Why:_ the rule flags a value not built by the class's constructor.
  `next/server` exports `NextFetchEvent` only as a type, so importing the class from
  there typechecks but throws at runtime; a Next upgrade that moves the deep path fails
  loudly.
- **D-285-3 · typescript-eslint is unpinned at `^8.74.0`; `@redocly/cli` goes to `^2.83.0`.**
  Ends the 8.72.1 hold from #284. The rule stays on, with no per-line disables.
  `@redocly/cli` is taken so Dependabot's #291 (the same two bumps) can be closed as
  superseded. _Why:_ both releases are past Dependabot's 7-day cooldown (8.74.0 published
  2026-11-23, 2.83.0 on 2026-11-24). _Research:_ R-167.
- **D-285-4 · zod's `error` option replaces the deprecated `message` in `src/lib/config.ts`.**
  _Why:_ `no-deprecated` reports `message`; `error` is zod 4's name for it.
- **D-285-5 · `src/proxy.ts` uses `request.nextUrl.href` as the redirect's URL base.**
  _Why:_ the same resolution, since `NextURL.toString()` returns `href`, and the base is
  now a string rather than a `NextURL` that was not built by `URL`'s constructor.

D-166-9 still holds at 8.74.0 (R-167): the peer range is unchanged, and only an optional
`@typescript/native` peer was added.

## Relies on

D-166-9 (Dependabot ignores TypeScript majors), D-118-7.

## Evidence

Lint, typecheck and format clean; `npm test` 288 files, 4917 tests; coverage 344 files,
6346 tests; reviewed with one fix round.
