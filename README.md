# Dataverse Testdata Designer

A [Power Platform ToolBox](https://www.powerplatformtoolbox.com/) tool for Dynamics 365 CE and Dataverse. Design
chains of test records linked by lookups, by drag and drop, on any table of your environment. Run them in one click
and clean them up later with a bulk-delete job.

> Status: early development. The designer, runs and cleanup work; the AI connection (MCP) is verified in ToolBox desktop 1.2.8.

## What it does

- Reads the live metadata of the connected environment: tables, columns, choices, states and lookups. The table list can be searched and narrowed to the tables of one solution.
- Lets you build a plan of nodes (tables) and edges (lookups), to any depth. A table can appear several times with
  an alias, and a table can have any number of lookups, including several to the same table.
- Creates the records in dependency order, including any status and status reason and special state transitions.
- Puts a run prefix `TDG-<RunID>-` in the primary name of every record and shows the FetchXML for a bulk-delete job.
- Points records to ones that already exist: a card can stand for an existing record (a price list, a currency, a business unit) that the run finds by a column and a value. Nothing is created or cleaned up for it, and a missing record stops the run before anything is written.
- Generates addresses that reach nobody: e-mail and web addresses end in `example.invalid`, phone numbers come from the ranges the authorities keep for fiction, so a flow or mailing that runs on test records has nobody to write to.
- Pool of existing records: a card for an existing record can take the first N matching records ("Records to take" in the inspector, 2 to 50) instead of only the first one. The records that point to the card get one of them each, in turn or by chance (the same chance for the same seed), e.g. ten users as owners, five products or three price lists. With fewer matches than asked for, the found ones are used again in turn (by chance then favours the first records, because the preview cannot know how many exist); with none the run stops before creating anything. Many-to-many links to such a card use its first record. Unverified in a live environment: the lookup query with `$top` above 1 (a contract assertion was added).
- Failed records come with a hint: the tool recognises the usual kinds of failure (missing privilege, duplicate rule, missing parent record, required column, plug-in or business rule, value that does not fit, unreachable status, throttling, no answer, aborted run) from the text Dataverse returns, says what probably happened and what to do, and "Show card" in the run tab selects the card of the failed record. A text it does not recognise is shown as it is.
- Estimate before the run: the confirmation says about how many requests the run sends (creates, status steps, links, lookups), how long that takes, what share of Dataverse's 6,000 requests per five minutes it uses and roughly how much storage the records need; an AI gets the same `estimate` from `check`. The numbers are guesses from the plan alone (no plug-ins or flows), so read them as an order of magnitude. An AI's `check` assumes a host with batches.
- Diagram of the plan for people who do not have the tool: the plan bar's Export menu (in the File menu in a narrow window) saves the cards and lookups as a picture (SVG, at the positions on the canvas, in the colours of the theme in use), as Mermaid text (a flowchart that GitHub, Azure DevOps wikis and many editors draw) or as a short description in words. PNG is not offered: the file stores save text only; open the SVG in a browser to take a PNG.
- Plan as code for end-to-end tests: the plan bar's Code menu copies the plan to the clipboard as JavaScript, TypeScript or C# (.NET 8+) with no dependencies; paste it into a file of your test project (`.mjs`, `.ts`, `.cs`). The file holds the plan as plain calls, one block per card, and a short helper below it. `createTestData(environmentUrl, token)` (C#: `Plan.CreateAsync(httpClient)`) creates the records through the Web API with the values of the preview (the same seed), takes them to their status, links the many-to-many pairs, and returns the ids and values per card plus `cleanup()` (C#: disposing the result). Every call gets its own `TDG-<RunID>-` prefix, so parallel tests never meet and the bulk-delete cleanup still works. If anything fails, what was created is deleted again before the error is thrown. The caller brings the token; the tool never touches one. Values are fixed at export (relative dates are resolved then). The run options "skip plug-ins" and "run as another user" are not part of the file.
- Continue a run: a run that was aborted, interrupted or had failed records shows "Continue run" in the run tab. After a confirmation that names the environment, only what is missing is created, with the same run id and values: failed and never-sent records, status steps that failed (the record is not created again) and links that were not made. It is refused in another environment than the run started in, and after records of the run were deleted from the Cleanup tab. A run that stopped before it began (a user to act as that was not found) cannot be continued; start it again. A record whose answer was lost (a time-out or a server error, for a batch up to 100 records) may exist already and is created again; a link whose answer was lost and that was made is refused as a duplicate on the second try and stays listed as failed; a status step that is repeated can be refused when it already happened (a closed case). Look at the Cleanup tab afterwards.
- Fills dates relative to the day of the run: type `today`, `today+14d`, `today-3m`, `today+1y` or `now+2h` into a date column instead of a calendar date (days start at midnight UTC). A collection file that uses a language, a factor, a pool or a card for an existing record needs this version or newer; older versions ignore them (and would create a normal card instead of using the existing record).
- Fills a column in more ways than one fixed value, typed into the value box of the field: `Open | Won*3 | Lost` picks one of several values (a value with `*3` three times as often), `seq(100, 5)` counts 100, 105, 110 … in number columns, `range(10, 99)` picks a random number, `range(today-30d, today)` a random date (add `spread` to hand the dates out evenly over the card's records, `weekdays` to keep to working days: `range(today-12m, today, spread, weekdays)`), `faker(city)` a kind of fake text (first and last names, company, city, street, zip code, country, e-mail, phone, web address, a word or a sentence), and `{n}` or `{customerid.name}` in a text puts the record number or a value of the parent record into it (the parent card has to fill that column). A collection file with these settings needs this version or newer. A text that contains `|` becomes a list unless it also has `{n}` or a parent value; a literal pipe cannot be typed as plain text (a plan file can hold it as a fixed value). Parent values are meant for text columns: a choice or yes/no column of the parent gives its code.
- Multi-select columns take values: type the labels of the options separated by `;` (`Beratung; Schulung`); without a value they get a random, non-empty selection. The owner of a record (a user or a team) and its currency are lookups like any other: add a card for the existing user, team or currency (found by its name or ISO code) and connect it to the `ownerid` or `transactioncurrencyid` lookup. Users and teams can be found by their name although it cannot be written. Unverified in a live environment: owner and currency binding, and that a multi-select value is accepted as the comma-separated text.
- Links records of two cards through a many-to-many (N:N) relationship: select a card and pick the other card under "N:N links" (the tables must share a relationship in the metadata). Either every record of one card is linked to every record of the other, or the records take turns; the run links them after everything is created, and a link that fails is reported without stopping the others. Links are not copied with pasted cards and are not drawn on the canvas. After ten failed links of one relationship the rest of it is skipped. Unverified in a live environment: the association call itself (the relationship's schema name is used as the navigation property, which may differ for self-referencing relationships), and whether the PPTB VS Code extension supports it.
- Warns before a run when something reacts to the tables it writes to: custom plug-in steps on create or update, published classic workflows and active cloud flows (found by the table in their trigger). The confirmation lists them per table and can send `MSCRM.BypassCustomPluginExecution` with every request of the run, which skips custom plug-ins (the user needs the "Bypass Custom Business Logic" privilege; workflows and flows still run). Best effort and unverified in a live environment: the queries on `sdkmessageprocessingsteps` and `workflows`, and that the PPTB host passes the header through. The AI run tool does not skip plug-ins, and many-to-many links always fire them (the host's associate call takes no headers).
- Runs as another user: type the full name of a user in the confirmation ("Run as user"); the run looks the user up first (a name nobody has, or that more than one user has, stops it before anything is created) and sends their id as `MSCRMCallerID` with every create, update and action, so the records are created in their name. The signed-in user needs the privilege "Act on Behalf of Another User". Unverified in a live environment: that the PPTB host passes the header through. Many-to-many links are not sent in the user's name, and the AI run tool cannot run as another user.
- Cleans up from the cleanup tab, after a confirmation that names the environment: "Delete the records of the last run now" deletes what this session's last run created (children first; what Dataverse refuses is listed, the rest goes on; invoices an order created itself are not included), and "Create bulk-delete job" creates one Dataverse bulk-delete job (a QueryExpression per table with a `Like` condition on the run prefix, in delete order, starting at once, not repeating). Deleting is irreversible, so nothing deletes without that confirmation. Unverified in a live environment: the `BulkDelete` request body through the PPTB `execute` call, and the privileges for it.
- Derives a plan from an existing record ("From a record" next to the collection name): pick a table, a column (text, number, yes/no or choice) and the value that finds one record. The record becomes a card with its values as fixed values (dates are left out), its status when it is not active, and every lookup it has becomes a card for the record it points to: found again by that record's name (the first record with that name is used), or, with "Copy the records the lookups point to", a copy with its values (their own lookups are left out). The plan replaces the one on the canvas, so the dialog warns when the plan has unsaved changes. Only lookups a record can be created with are followed (not the user who created it or its business unit), and a record that is closed, or active in another status reason than a new one starts with, keeps that status. Unverified in a live environment: reading lookups as `_<column>_value`.
- Notes, activities and files: a note (`annotation`) or an activity (`task`, `phonecall` …) is a card like any other, connected through its lookup that can point to many tables (`objectid`, `regardingobjectid`) to the card of the record it belongs to. `file(png)` in the value box fills an image column (such as a contact's `entityimage`) with a small sample picture; `file(png)`, `file(txt)`, `file(csv)` or `file(pdf)` in the text column that holds an attachment (a note's `documentbody`) writes a small valid sample file as base64, and the note's `filename` and `mimetype` are filled to match unless the card sets them. File columns (the "File" column type) are not filled: the PPTB host has no upload call. Activity parties (the to and from of an e-mail, the attendees of an appointment) are not supported yet. Unverified in a live environment: the image column type name (`ImageType`), a note with `documentbody`, and a task regarding a contact (contract assertions added).
- Back-dated records: a column such as `overriddencreatedon` ("Record Created On", settable once when a record is created) takes a date range like any date column, so records can look a year old for reports, dashboards and ageing. Unverified in a live environment: the environment may refuse it without a matching privilege.
- Edge cases: the toggle "Edge cases" in the bar above the canvas fills every column that takes a value and has no setting with the values at its limits, taken from the column's metadata: the longest text (cut so that it still fits next to the run prefix), special characters, umlauts and emoji, a single character, leading and trailing blanks, the smallest and largest number the column allows, zero, the first and last day, every option of a choice in turn, and the empty value for a column that is not required. Record 1 gets the first value, record 2 the second, and so on round, so the same plan gives the same records. What you set on a card stays as set. E-mail, phone and web columns stay in the reserved .invalid ranges. Columns that are on no form (plumbing such as cached time zone codes or process paths), columns the environment marks as deprecated, and whole numbers that are time zone, language or locale codes are left empty (unless you set them on the card), because Dataverse refuses every value outside their own lists (found in a live run on CDX Dev). Optional columns are written too, so a run may fail on a column whose plug-in or dependency refuses an extreme value: that is what the mode is for.
- Read back after a run: when a table of the plan has calculated or rollup columns, the run tab offers "Read values" (the first five records of each card, with what Dataverse holds now) and "Recalculate rollups, then read" (works the rollups out first with the `CalculateRollupField` function, which Dataverse otherwise does in the background). Values are shown as Dataverse answers them (a choice as its number, a date as ISO text). The `CalculateRollupField` call and the `SourceType` read were checked live (a knowledge article's views); formula columns (counted as calculated) were not. It only reads; what plug-ins or flows created on top of the run is not looked for, because that cannot be told apart from other records in general.
- Many-to-many links are drawn on the canvas as dotted lines (out of the card on the right into the card on the left, like a lookup) and are copied with pasted cards: a copy of one side is linked to the other card that stays, copies of both sides are linked to each other.
- Command palette (Ctrl+K, Cmd+K on a Mac): one search box for commands (undo, save, export, show or hide the work areas, open a dock tab, duplicate or delete the selected card), tables to add and cards to jump to. With a card selected, "add table" offers the tables that fit its lookups first and links the new card at once (Enter); Shift+Enter adds it without a link. A card that already holds the lookup is linked through the first free lookup, preferring a required one. A "Commands" button next to "Tidy up" on the canvas opens it too.
- Generates names and places in German (default), English or French per plan, and scales the number of records of a whole plan with one factor (the cards created per parent follow their parents).
- Creates a card's records for each record of one lookup's parent, of several (every combination, but only those whose records share the same ancestor record) or of none, and warns, without blocking, when a run would create more than 1000 records. A collection file with several "for each" lookups on one card (edge `mode: "perParent"` on more than one edge) needs this version or newer; older versions refuse it instead of creating a different number of records.
- Keeps your collections between sessions in the tab "Collections" (save, open, search, duplicate, delete) and exports and imports them as files that you share yourself.
- Lets an AI assistant design and run a plan through the ToolBox MCP server (see below).

## Use it from an AI assistant (MCP)

The ToolBox desktop app has a built-in MCP server (preview). Connect your MCP client to it and enable this tool for
agents. The tool is one MCP tool with an `action`; it needs a connection selected in the ToolBox:

| Action     | What happens                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `describe` | Finds tables or describes them (settable columns, lookups with targets, statuses), so the assistant uses valid logical names. Runs without a window and only reads.                                                            |
| `check`    | Validates a plan against the connected environment and previews its first records. Runs without a window, creates nothing, covers at most 12 tables per call.                                                                  |
| `run`      | Opens the tool window with the plan on the canvas. You review it and confirm as for any run; the result (run id, counts, record ids, failures, cleanup FetchXML) goes back to the assistant.                                   |
| `cleanup`  | Opens the tool window with the plan of an earlier run and its run id. You confirm, and one bulk-delete job is created for the records of that run (prefix `TDG-<runId>-`); the job name and tables go back. One run at a time. |

The assistant passes `__pptb.connectionNames` with every call (the ToolBox asks which connection to use otherwise).
`run` and `cleanup` must be called with `__pptb.executionMode` set to `windowed`; each such call opens its own tab in the ToolBox
and waits for your answer, so the client needs a long timeout (several minutes; many clients default to 60 s, and a
call that timed out leaves its tab open, so close or discard it). Nothing is created without your confirmation, and
every record carries the run prefix, so the cleanup works as for plans you built yourself.

`describe` lists at most 60 columns per table (required first) and 25 options per choice; the assistant narrows the
columns with the `columns` text. The plan format is described in the tool's input schema; it is the collection
format with optional ids, positions and edge details.
Example prompt: _"Create two contacts with a request each, one request closed, in my dev environment."_

The folder `agent-skill/` ships a skill (`testdata-designer/SKILL.md`, the usual skill format, copy it into your assistant's skills folder) that teaches an assistant the order describe, check, run, the plan format and the cleanup rules, and `agent-skill/prompts.md` with example prompts.

## What this tool changes

- **In your environment:** it creates and updates the records of a plan when you start a run, and deletes records only when you confirm a cleanup (the records of the last run, or one bulk-delete job by run prefix). It installs no
  solution, changes no schema and writes no configuration.
- **On your machine:** the plan files you save yourself and the tool's preferences in the ToolBox: the sizes of the work areas and whether the table list and the bottom area are collapsed, the collections you saved with Save or Ctrl+S (up to 200; the whole plan, including fixed field values and patterns you typed, never metadata or tokens) and the log of your last 20 runs, and a copy of the table list and of the up to 40 tables you opened last (names, types and options per environment and language, no records), which shows at once next time and is replaced by what Dataverse answers
  (run id, time, environment, the ids and names of the records each run created and error messages, which can quote values; never other column values or tokens).
  The tab "Recent runs" shows it.
- **AI assistants:** an assistant can read metadata and propose plans, but only creates records after you confirm a run in the tool window, and only deletes (one bulk-delete job for one run) after you confirm that in the window.
- **Network and data:** all requests go through the ToolBox host's Dataverse connection. The tool has no backend,
  sends no telemetry, calls no external endpoints and never reads or stores access tokens. Fonts are bundled.

## Checking in the real ToolBox (test support)

Playwright can drive the running ToolBox over the Chrome DevTools Protocol, so a check needs neither mouse, keyboard
nor window focus and uses the sign-in you already have there. The ToolBox must be started once with a local debug
port (close a running ToolBox first; it is a different process otherwise):

```bash
npm run pptb -- launch      # starts PPTB with --remote-debugging-port=9222 (override: PPTB_CDP_PORT, PPTB_EXE)
npm run pptb -- targets     # windows and frames PPTB exposes
npm run pptb -- snapshot "role=region[name=Dock]"   # accessibility tree of the tool or of one part (the whole tree is long)
npm run pptb -- shot out.png
```

The debug port is only reachable on the machine itself, so a cloud session runs these commands through a Remote Control
session on that PC (a plain shell, no screen control). Check the tool's accessible names with `snapshot` before you
write a locator.

Then load the tool as usual (DEBUG panel > Local Development; a locally loaded tool is not kept across restarts).
Scripts import `connectPptb` and `findToolFrame` from `scripts/pptb-cdp.mjs` and work with the returned Playwright
frame. The port listens on the loopback address only, but any program on the machine can drive the ToolBox while it
is open with it, so start it this way only for checks and restart it normally afterwards.

## Share it with your team (private marketplace)

The ToolBox desktop app can read a private marketplace, so a team installs the tool without the public marketplace. Everyone adds the source once:
Settings, Marketplace, Add private source, with the address `https://<worker>.<account>.workers.dev/<key>/registry.json`. Then the tool shows up in the Tools
Marketplace, and new versions appear as an update badge. Whoever has added the old source on `raw.githubusercontent.com` removes it.
The VS Code extension of the ToolBox only knows the public marketplace.

The files are on Cloudflare (Workers static assets, free plan). Cloudflare builds every push to `main` itself and puts the result online (`wrangler.jsonc`,
`scripts/marketplace.mjs`), so there is nothing to release by hand. It does not wait for the checks on GitHub: merge only when they are green, because a merge
reaches the team. The last number of the version is the time of the commit, so each merge is an update. To go from 0.1 to 0.2, change `version` in
`package.json`.

The ToolBox cannot sign in to a private marketplace. Whoever knows the address can read the files, so the key in it is a secret of the team and is not in this
repository. With a new key (the variable `MARKETPLACE_KEY` at Cloudflare, then a new build) the old address stops working.

Set up once, in the [Cloudflare dashboard](https://dash.cloudflare.com):

1. Workers & Pages, Create, import a repository, and pick this one. Cloudflare asks for access to GitHub; this repository is enough.
2. Keep the name `dataverse-testdata-designer` and the deploy command `npx wrangler deploy`. The build command can stay empty.
3. Add the build variable `MARKETPLACE_KEY` with at least 32 random letters and digits, as a secret.
4. Deploy. Then switch off the builds for other branches in the settings of the worker.

## Development

Requirements: Node.js 22.12 or newer.

```bash
npm install
npm run dev     # dev server with a built-in demo environment, no Dataverse needed
npm run check   # types, lint, styles, format, dead code, tests, build, manifest
```

Tests run against an in-memory fake of the Dataverse Web API. The same contract suite also runs against a real
environment. Sign in with the Azure CLI (`az login`), or set `DATAVERSE_AUTH=devicecode` to confirm a code in the
browser once per work session. Settings can live in a gitignored `.env.local` (see `.env.example`):

```bash
DATAVERSE_URL=https://yourorg.crm4.dynamics.com npm run test:contract:live
```

To load the tool into the ToolBox desktop app, run `npm run build` and add the project folder as a local tool.

### Live check without a desktop (cloud container)

`scripts/cloud-pptb/` runs the real Power Platform ToolBox on Linux, in a headless cloud session, so a live check needs
no desktop and no one's PC. It builds the open-source ToolBox from source at a pinned commit (release downloads are
blocked there), starts it under Xvfb, drives it over the Chrome DevTools Protocol, loads this tool as a local tool and
talks to the ToolBox MCP server like an AI assistant would. Needs Node, pnpm, `xvfb-run` and access to GitHub and npm.

```bash
node scripts/cloud-pptb/cloud-pptb.mjs setup          # once per container: fetch + build ToolBox and this tool
export PPTB_CONNECTION_URL=https://yourorg.crm4.dynamics.com
node scripts/cloud-pptb/cloud-pptb.mjs start          # start ToolBox, add the connection
node scripts/cloud-pptb/cloud-pptb.mjs signin start   # prints the URL and a device code: the owner enters it once
node scripts/cloud-pptb/cloud-pptb.mjs signin wait
node scripts/cloud-pptb/cloud-pptb.mjs load           # Local Development load + MCP server
node scripts/cloud-pptb/cloud-pptb.mjs mcp dataverse-testdata-designer '{"action":"describe","tables":["account"],"__pptb":{"connectionNames":["Cloud test env"]}}'
node scripts/cloud-pptb/cloud-pptb.mjs stop
```

The ToolBox only offers a browser sign-in with a `localhost` redirect, which a cloud container cannot receive. A small
patch (`device-code.patch`, applied by `setup`) makes it use the device-code flow when `PPTB_DEVICE_CODE` is set; the
owner opens the printed URL and enters the code once. While it runs, the ToolBox keeps the sign-in in memory and a
short-lived (about an hour) access token in its own connection store under `PPTB_CLOUD_DIR/user-data` (default
`/tmp/pptb-cloud`, owner-only). No refresh token is written. `stop` deletes that folder, and so does `start` when it
finds one left behind, so after a `stop` the owner enters a new code.

Verified end to end on 2026-12-17 against a real environment: device-code sign-in, loading this tool, and the MCP
actions `describe` and `check`. `start`, `shot` and `stop` (including removal of the user data) were run on their own.
Not verified: `setup` as one run on a fresh container (its steps were run by hand), and a windowed `run`, which needs
the confirmation click in the tool window.

Contributors using Claude Code: see `CLAUDE.md`. Restore the third-party agent skills with `npm run skills:install`.

## License

[MIT](LICENSE) © Christian Michna
