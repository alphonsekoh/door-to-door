# #325 · Force js-yaml 4.3.2 or later under the API generator

- **Status:** Done on dev (branch `chore/325-js-yaml-override`); closes with the release.
- **Phase:** Maintenance
- **Depends on:** #11 (the generator)

## Task

Dependabot alerts 2, 3 and 4 (high) flag `js-yaml` below 4.3.2 for quadratic CPU use: merge-key
chains, `!!omap`, and empty merge sources. The tree's only copy was 4.2.0, under
`@hey-api/openapi-ts` → `@hey-api/json-schema-ref-parser`, which pins it exactly, even in its
latest release (1.4.4, checked 2026-12-06). It is a development dependency only: it parses our own
`openapi.yaml` when `npm run generate:api` runs, and nothing reaches a bundle or the server.

## Decisions

- **D-325-1 · A scoped npm override, `"@hey-api/json-schema-ref-parser": { "js-yaml": "^4.3.2" }`.**
  _Why:_ no upstream release takes a fixed `js-yaml`. A scoped override changes only that
  dependency's copy, so nothing else in the tree is touched. The lockfile now holds one `js-yaml`,
  4.3.2. `^4.3.2` stays on 4.x, the major the parser was written for.
- **D-325-2 · The generator's output is the check.** `npm run generate:api` produces
  byte-identical `src/generated/**`, and CI's stale-output check would fail otherwise.
- **D-325-3 · Drop the override once `@hey-api/json-schema-ref-parser` takes a fixed `js-yaml`.**
  _Why:_ npm refuses an install whose direct dependency conflicts with an override, so a stale
  one can block a later bump. Dependabot's next update of `@hey-api/openapi-ts` is the moment to check.
- **D-325-4 · Alert 1 (medium, `esbuild` 0.18.20 under `drizzle-kit` → `@esbuild-kit/core-utils`)
  is left.** _Why:_ forcing esbuild 0.25 under `@esbuild-kit` would change the bundler drizzle-kit
  loads its config with. The flaw is in esbuild's development server, which drizzle-kit never starts.
  It goes when drizzle-kit drops `@esbuild-kit`.

## Evidence

`npm ls js-yaml`: one copy, 4.3.2. `npm run generate:api`: no change. `npm test`: 304 files,
5525 tests; lint, typecheck and format clean.

## Relies on

D-11-2 (`src/generated/` is committed, and CI regenerates and fails on a difference).
