# Dataverse Testdata Designer

A Power Platform ToolBox (PPTB) tool for Dynamics 365 CE / Dataverse. Developers design chains of test records
linked by lookups (drag and drop), run them in one click and clean them up later with a bulk-delete job that
matches the run prefix in the primary name column (`TDG-<RunID>-`).

The full architecture lives in the "Architektur" Claude Doc (https://claude.ai/artifact/BVZWS88ker9SWnMG8QAiMN).
Product truth is in `PRODUCT.md`, the visual system in `DESIGN.md`. Read them before larger changes.

## Commands

| Task                                             | Command                                                                                                                                               |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everything CI runs                               | `npm run check`                                                                                                                                       |
| Tests (core + ui)                                | `npm test` · `npm run test:core` · `npm run test:ui` · `npm run test:watch`                                                                           |
| Contract against a real environment              | `DATAVERSE_URL=https://org.crm4.dynamics.com npm run test:contract:live`; sign-in via `az login`, or `DATAVERSE_AUTH=devicecode` (see `.env.example`) |
| Types / lint / styles / format                   | `npm run typecheck` · `npm run lint` · `npm run lint:styles` · `npm run format`                                                                       |
| Dead code                                        | `npm run knip`                                                                                                                                        |
| Check in the real PPTB without taking the screen | `npm run pptb -- launch\|targets\|snapshot\|shot` (CDP, see README "Checking in the real ToolBox")                                                    |
| Dev server with the demo environment             | `npm run dev`                                                                                                                                         |
| Build + PPTB manifest check                      | `npm run build && npm run validate`                                                                                                                   |
| Restore third-party agent skills                 | `npm run skills:install`                                                                                                                              |

## Layers (enforced by eslint-plugin-boundaries)

- `src/core/` pure TypeScript: metadata model, search, plan model, generators, executor, `export` (the plan as JavaScript, TypeScript or C# for end-to-end tests), and `agent` (the use
  cases an AI gets through MCP: read a plan, describe tables, check a plan, read a cleanup request). No DOM, no host
  globals, no `fetch`. Talks to the outside only through the ports in `src/core/ports.ts`.
- `src/adapters/` port implementations: `pptb/` (host APIs) and `fake/` (in-memory Dataverse for tests and the
  dev server). May import `core`.
- `src/app/` framework-free stores (zustand vanilla) that orchestrate core use cases. May import `core`.
- `src/ui/` React components, CSS and themes. May import `core` and `app`, never `adapters`.
- `src/main.tsx` is the composition root and wires adapters into the app. `src/headless.ts` is the second one, for
  automated runs by AI agents (PPTB MCP); `vite.headless.config.ts` builds it to `dist/headless.cjs`, `pptb.config.json`
  declares the contract.

## How we work

- **Architecture first.** Larger changes are planned in the architecture doc and approved before code is written.
- **Test-driven, meaningful tests only.** Write the failing test first. Prefer integration tests through public
  entry points (`loadTableCatalog`, stores, rendered components) against the fake environment, property tests
  (fast-check) for search and generators, and the Dataverse contract suite (`tests/contract/`) that runs the same
  assertions against the fake and a live environment. No tests that only restate the implementation or mock
  internals. When the fake learns a new query, add a contract assertion so fake and live cannot drift apart.
- UI tests use Testing Library with roles and visible text (render `App` with `locale="de"`), never CSS classes or test ids.
- Use the `tdd-increment` skill for a new feature slice.
- **Browser checks never take over Christian's screen.** UI behaviour: headless Playwright against `npm run dev`.
  Real PPTB: attach over CDP with `npm run pptb` (needs PPTB started once with the debug port, so ask Christian to
  close it first). Remote Control only for what neither covers (e.g. a first sign-in).
- **Average user:** a PR that changes something the user sees in `npm run dev`, texts and errors included, is tried by a
  fresh `average-user` agent before the `code-reviewer`. It runs in cloud sessions only: open its
  window with `node .claude/average-user/window.cjs <url>` in the background, then give it the goal of the PR in
  everyday words, without naming a button or a way. Fix a `BLOCKS` the PR caused and try again, at most three runs per
  PR. If the third still has one, the owner decides. A `BLOCKS` that was there before the PR does not hold up the
  merge: tell the owner. The PR description names the result.
- **PR acceptance:** every PR is accepted by a fresh `code-reviewer` agent instance, never by hand. The reviewer
  only reports; the implementer fixes the findings and a new fresh reviewer checks again until it accepts.

## Product rules that must not be broken

- Generic for any table: never special-case customer table names. Metadata decides everything.
- A table can have any number of lookups, including several to the same target table. The same table may appear
  as several plan nodes with an alias. Edges are unique by (from node, lookup column).
- Every statecode/statuscode must be settable, including special transitions (salesorder fulfill/cancel, quote
  win/close, opportunity win/lose, incident close, lead qualify) and EnforceStateTransitions.
- Security: no backend, no telemetry, no external endpoints, fonts self-hosted. The tool never reads, logs or
  stores tokens; all Dataverse access goes through the PPTB host APIs.
- The only exception is test support, never shipped: the live contract test's device-code sign-in keeps its
  refresh token in the machine's temp folder (owner-only) so one confirmation covers a work session. The owner
  chose this on 2026-12-16 over a stored password or secret. Nothing else may persist a token.
- Plans are exportable/importable collection files. They are never stored in this repo.

## Design and theming

- Own design "Soft Studio" (see `DESIGN.md`; chosen 2026-12-19, it replaced "Werkbank Kompakt"). Not Fluent UI. Avoid generic AI-UI patterns; run
  `npm run design:scan` and the impeccable skill for UI work, and follow the modern-web-guidance skill.
- Colors, fonts, radii and shadows only via semantic role variables (`var(--accent)` …). Raw values live only in
  `src/ui/theme/themes/*.css`; stylelint blocks color literals elsewhere.
- A new theme = one CSS file + one entry in `src/ui/theme/themes.ts`. `tests/theme/themes.test.ts` checks that
  every role exists and that text contrast meets WCAG AA.
- UI text comes in German and English; code, comments and docs are English. The tool starts in English for
  everyone (owner's decision, 2026-12-16), whatever the system language is; a language the user saved in the
  `language` preference wins when the tool speaks it.
- No literal UI text in components: every text lives in the catalogs in `src/ui/i18n/` (`en.ts` defines the shape,
  `de.ts` must satisfy it) and is read with `useMessages()`. A new language = one file like `de.ts` + one line in
  `src/ui/i18n/index.ts`; the compiler lists what is missing. Keep metadata from Dataverse (table and column names) as it is.

## PPTB specifics

- Use the pptb-tool-dev skill for host APIs. `window.dataverseAPI.queryData(url)` runs a GET relative to
  `api/data/v9.x/` and works in the desktop app and the VS Code extension.
- The VS Code extension has no `executeBatch`; the executor must fall back to single requests.
- Live checks in the cloud: `scripts/cloud-pptb/cloud-pptb.mjs` runs PPTB itself (see README, "Live check without a desktop"). Sign-in is a device code the owner enters once; never ask for credentials in chat. While it runs, PPTB holds a short-lived access token in its own store under `/tmp` (no refresh token); `stop` deletes it.
- Build output is an IIFE bundle without module scripts (see `fixHtmlForPPTB` in `vite.config.ts`).
