# Toolchain spike (ADR-0026, ADR-0027)

Checks the points that ADR-0026 lists under "Not verified", in an npm workspace
with two packages (`core` as a library on a given `fetch`, `cli` as an entry).

Run: `npm install`, then

| Command | Checks |
|---|---|
| `npm run typecheck` | TypeScript 7.0.2 (alias `typescript-7`) builds both packages with project references |
| `npm run lint` | ESLint 10 with `typescript-eslint` 8.73.0 on TypeScript 6.0.3; must report `packages/cli/src/floating.ts` |
| `npm test` | Vitest 5.1.1, one test per package, one across packages |
| `npm run css` and `npm run signin` | `@inrupt/solid-client-authn-node` 5.0.3 signs in with client credentials against CSS 7.3.0 (in memory, port 3100); `signin` runs with `tsx` |

`seed.json` (test accounts for the local server) is not committed; copy it from `spikes/css/seed.example.json`.

## Results (2026-11-18, Node 24.12.0, npm 11.6.2)

- Type check with TypeScript 7.0.2: passes.
- Lint with TypeScript 6.0.3: reports the forgotten `await` on a function imported
  from the other package (`no-floating-promises`), with and without a prior build.
- Vitest: 2 of 2. Without a build the test that imports `@spike/core` fails,
  because the package exports `dist/`. An alias to `src/` in `vitest.config.ts`
  solves it: 2 of 2 without any build. A build takes 0.3 s here, 0.1 s unchanged.
- `tsx` runs TypeScript 7 sources; the same holds for the import across packages.
- Inrupt sign-in against CSS 7.3.0: 6 of 6 (signed in, WebID, write through the
  library with the Inrupt `fetch`, read back, 401 without sign-in, clean up).

## Re-run on Node 26 (2026-11-19, Node 26.13.1, npm 11.20.0)

Same lockfile, installed with `npm ci`. Same results as on Node 24.12:

- Type check with TypeScript 7.0.2: passes.
- Lint with TypeScript 6.0.3: reports `packages/cli/src/floating.ts`
  (`no-floating-promises`), and nothing else.
- Vitest: 2 of 2.
- Inrupt sign-in against CSS 7.3.0, with `tsx`: 6 of 6. The server started
  in 4 s and logged no warning about the runtime.

Found on the way: npm 11.20 no longer runs the install scripts of
dependencies unless they are allowed (here `esbuild` and `fsevents`). The
checks above pass without them.

Not checked here: editors. lefthook and Prettier are checked in the
repository setup itself (#5), not in this spike.
