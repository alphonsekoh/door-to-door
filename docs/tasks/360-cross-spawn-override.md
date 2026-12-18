# #360 · Force patched cross-spawn under the API generator, and take the patched minimatch

- **Status:** Done on dev (branch `chore/cross-spawn-7.1`); closes with the release.
- **Phase:** Maintenance
- **Depends on:** #325 (the scoped, self-retiring override pattern)

## Task

Two advisories are not cleared by what is already on dev.

- **cross-spawn 7.0.6** (GHSA-m6qr-m48x-3xhh, high, Dependabot alert 14). On Windows,
  backslashes before a double quote let an argument inject another; fixed in 7.1.0.
  - One hoisted copy serves:
    - eslint;
    - `@vercel/functions` → `@vercel/oidc` → `@vercel/cli-exec` → `execa`, the one runtime path;
    - `@hey-api/openapi-ts` → `@hey-api/shared`.
  - `@hey-api/shared` pins `7.0.6` exactly, even in its latest release (0.5.0, checked 2026-12-13).
    So `npm update cross-spawn` leaves the whole tree on 7.0.6.
  - The flaw is Windows-only, and production runs on Linux.
- **minimatch 11.0.9** (GHSA-3924-r96c-gp9w, low). `npm audit` reports it; Dependabot has no alert
  yet.
  - Fixed in 11.0.10.
  - Only eslint and typescript-eslint use this copy.
  - Every range that asks for it allows 11.0.10.

## Decisions

- **D-360-1 · cross-spawn is forced by one scoped override keyed to the vulnerable versions:**
  `"@hey-api/shared": { "cross-spawn@<7.1.0": "^7.1.0" }`.
  _Why:_ the package's own exact pin blocks the fix, the one case D-118-2 allows an override for.
  It applies D-325-1 and D-325-3:
  - It is scoped to the parent that pins.
  - It stops matching once `@hey-api/shared` takes a fixed release, so it retires itself. Remove
    it when it no longer matches anything.
  - With the pin lifted, the one hoisted copy moves to 7.1.2 for all three paths.
  - 7.1.2 has the same dependencies and engines as 7.0.6.
- **D-360-2 · minimatch comes from the lockfile, not an override** (D-118-2).
  - It is resolved to 11.0.10 with `npm update minimatch --before=2026-12-01`, which skips 11.0.11
    to 11.0.13, all published within the last week.
  - 11.0.10 was already in the tree under `glob`, so the two copies of 11.x become one.
  - The 3.1.5 copy under eslint-config-next's plugins is outside both advisories' ranges and stays.

## Evidence

- `npm ls cross-spawn minimatch`: `cross-spawn` 7.1.2 only; `minimatch` 11.0.10 and 3.1.5.
- `npm audit`: 0 vulnerabilities.
- The lockfile diff touches only the `cross-spawn` entry and the `minimatch` entries.
- `npm run generate:api` makes no change, and `drizzle-kit check` passes.

## Relies on

- D-118-2: an override only where a package's own pin blocks the fix.
- D-325-1 and D-325-3: scoped, version-keyed overrides that retire themselves.
- D-11-2: the generated output is checked in CI.
