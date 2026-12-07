# #325 · Force patched js-yaml and esbuild under two development tools

- **Status:** Done on dev (branch `chore/325-js-yaml-override`); closes with the release.
- **Phase:** Maintenance
- **Depends on:** #11 (the generator), #118 (the first override)

## Task

Four Dependabot alerts on `main` are not cleared by dev's dependency updates, all in development
tools:

- **Alerts 2, 3 and 4 (high).** `js-yaml` below 4.3.2 has quadratic CPU use from merge-key
  chains, `!!omap` and empty merge sources. The only copy was 4.2.0, under `@hey-api/openapi-ts` →
  `@hey-api/json-schema-ref-parser`. That package pins it exactly, even in its latest release
  (1.4.4, checked 2026-12-06). It parses our own `openapi.yaml` when `npm run generate:api` runs.
- **Alert 1 (medium).** `esbuild` 0.24.2 or below lets any website read its development server's
  responses. The only copy was 0.18.20, under `drizzle-kit` → `@esbuild-kit/esm-loader` →
  `@esbuild-kit/core-utils`, which pins `~0.18.20`.

Nothing in either chain reaches a bundle or the server.

## Decisions

- **D-325-1 · Two scoped overrides, each keyed to the vulnerable versions only:**
  `"@hey-api/json-schema-ref-parser": { "js-yaml@<4.3.2": "^4.3.2" }` and
  `"@esbuild-kit/core-utils": { "esbuild@<0.25.0": "^0.25.0" }`.
  _Why:_ each package's own exact or tilde pin blocks the fix, which is the one case D-118-2
  allows an override for. Scoping each override to its parent touches nothing else in the tree:
  - The lockfile now holds one `js-yaml` (4.3.2).
  - The old esbuild 0.18.20 is gone. `@esbuild-kit/core-utils` now gets 0.25.12, the same version
    drizzle-kit already uses.
  - No other package entry changed.
  - `^4.3.2` stays on 4.x, the major the parser was written for.
- **D-325-2 · The tools' own output is the check.** `npm run generate:api` produces byte-identical
  `src/generated/**`; CI fails otherwise (D-11-2). `drizzle-kit check` still loads its config.
  The parser calls only `load(data)` with default options. The 4.3 changes cap merge keys and
  sequences and make `!!omap` linear, and `openapi.yaml` has no merge keys, anchors, aliases or
  tags. It parses deep-equal under both versions.
- **D-325-3 · The overrides retire themselves.** A key with a version range applies only while the
  parent's own range still allows a vulnerable version. Once upstream takes a fixed release, it
  stops matching, and no one has to remember to remove it.
  _Why:_ a plain key, such as `"js-yaml"`, applies to every version. It would silently hold
  `js-yaml` on 4.x even after the parser moved to a newer major. npm's `EOVERRIDE` guard covers
  only the root's direct dependencies (R-92), so nothing would fail loudly. Remove both entries
  when they no longer match anything.
- **D-325-4 · Forcing esbuild 0.25 under `@esbuild-kit` changes no code that runs.**
  `drizzle-kit` 0.31.11, the latest, lists `@esbuild-kit/esm-loader` as a dependency but never
  loads it: nothing in `node_modules/drizzle-kit` but its `package.json` names it. It loads its
  config through a bundled `tsx`, whose `require("esbuild")` resolves to drizzle-kit's own 0.25.12.
  _Why recorded:_ the issue first left this alert out because it "needs drizzle-kit to move". The
  review found that premise was wrong, so the alert is cleared here.

## Evidence

- `npm ls js-yaml esbuild`: `js-yaml` 4.3.2 only, and no esbuild below 0.25.
- `npm explain`: both overrides are applied.
- The lockfile diff touches only the two overridden subtrees.
- `npm run generate:api` makes no change, and `drizzle-kit check` passes.
- `npm test`: 304 files, 5525 tests.
- Lint, typecheck and format are clean.

## Relies on

D-11-2 (the generated output is checked in CI); D-118-2 (an override only where a package's own pin
blocks the fix); D-118-3 (the `zod` override this sits beside); R-92 (npm overrides and
`EOVERRIDE`). D-118-9 left the dev-only advisories to Dependabot as a scope cut, not a standing
rule; this clears the ones Dependabot cannot.
