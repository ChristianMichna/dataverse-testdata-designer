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
- Fills dates relative to the day of the run: type `today`, `today+14d`, `today-3m`, `today+1y` or `now+2h` into a date column instead of a calendar date (days start at midnight UTC). A collection file that uses a language, a factor or a card for an existing record needs this version or newer; older versions ignore them (and would create a normal card instead of using the existing record).
- Fills a column in more ways than one fixed value, typed into the value box of the field: `Open | Won*3 | Lost` picks one of several values (a value with `*3` three times as often), `seq(100, 5)` counts 100, 105, 110 … in number columns, `range(10, 99)` picks a random number, `range(today-30d, today)` a random date, `faker(city)` a kind of fake text (first and last names, company, city, street, zip code, country, e-mail, phone, web address, a word or a sentence), and `{n}` or `{customerid.name}` in a text puts the record number or a value of the parent record into it (the parent card has to fill that column). A collection file with these settings needs this version or newer. A text that contains `|` becomes a list unless it also has `{n}` or a parent value; a literal pipe cannot be typed as plain text (a plan file can hold it as a fixed value). Parent values are meant for text columns: a choice or yes/no column of the parent gives its code.
- Multi-select columns take values: type the labels of the options separated by `;` (`Beratung; Schulung`); without a value they get a random, non-empty selection. The owner of a record (a user or a team) and its currency are lookups like any other: add a card for the existing user, team or currency (found by its name or ISO code) and connect it to the `ownerid` or `transactioncurrencyid` lookup. Users and teams can be found by their name although it cannot be written. Unverified in a live environment: owner and currency binding, and that a multi-select value is accepted as the comma-separated text.
- Generates names and places in German (default), English or French per plan, and scales the number of records of a whole plan with one factor (the cards created per parent follow their parents).
- Keeps your collections between sessions in the tab "Collections" (save, open, search, duplicate, delete) and exports and imports them as files that you share yourself.
- Lets an AI assistant design and run a plan through the ToolBox MCP server (see below).

## Use it from an AI assistant (MCP)

The ToolBox desktop app has a built-in MCP server (preview). Connect your MCP client to it and enable this tool for
agents. The tool is one MCP tool with an `action`; it needs a connection selected in the ToolBox:

| Action     | What happens                                                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `describe` | Finds tables or describes them (settable columns, lookups with targets, statuses), so the assistant uses valid logical names. Runs without a window and only reads.                          |
| `check`    | Validates a plan against the connected environment and previews its first records. Runs without a window, creates nothing, covers at most 12 tables per call.                                |
| `run`      | Opens the tool window with the plan on the canvas. You review it and confirm as for any run; the result (run id, counts, record ids, failures, cleanup FetchXML) goes back to the assistant. |

The assistant passes `__pptb.connectionNames` with every call (the ToolBox asks which connection to use otherwise).
`run` must be called with `__pptb.executionMode` set to `windowed`; each such call opens its own tab in the ToolBox
and waits for your answer, so the client needs a long timeout (several minutes; many clients default to 60 s, and a
call that timed out leaves its tab open, so close or discard it). Nothing is created without your confirmation, and
every record carries the run prefix, so the cleanup works as for plans you built yourself.

`describe` lists at most 60 columns per table (required first) and 25 options per choice; the assistant narrows the
columns with the `columns` text. The plan format is described in the tool's input schema; it is the collection
format with optional ids, positions and edge details.
Example prompt: _"Create two contacts with a request each, one request closed, in my dev environment."_

## What this tool changes

- **In your environment:** it only creates and updates the records of a plan when you start a run. It installs no
  solution, changes no schema and writes no configuration.
- **On your machine:** the plan files you save yourself and the tool's preferences in the ToolBox: the sizes of the work areas and whether the table list and the bottom area are collapsed, the collections you saved with Save or Ctrl+S (up to 200; the whole plan, including fixed field values and patterns you typed, never metadata or tokens) and the log of your last 20 runs
  (run id, time, environment, the ids and names of the records each run created and error messages, which can quote values; never other column values or tokens).
  The tab "Recent runs" shows it.
- **AI assistants:** an assistant can read metadata and propose plans, but only creates records after you confirm a run in the tool window.
- **Network and data:** all requests go through the ToolBox host's Dataverse connection. The tool has no backend,
  sends no telemetry, calls no external endpoints and never reads or stores access tokens. Fonts are bundled.

## Share it with your team (private marketplace)

The ToolBox desktop app can read a private marketplace source, so a team installs the tool without the public
marketplace and without a review by the ToolBox team. Releases of this repository work as that source:

1. Each release is a GitHub release with the archive `dataverse-testdata-designer-<version>.tar.gz`. Versions below 1.0.0
   are marked as pre-release.
2. [`registry.json`](registry.json) in this repository lists the current version and links the archive.
3. Everyone in the team adds the source once in the ToolBox: Settings, Marketplace, Add private source, URL
   `https://raw.githubusercontent.com/ChristianMichna/dataverse-testdata-designer/main/registry.json`. Then the tool shows up in the
   Tools Marketplace; updates appear as an update badge.

The VS Code extension of the ToolBox only knows the public marketplace; the private source works in the desktop app.
The repository must be public: the ToolBox cannot sign in to a private source in v1, so the files are readable by anyone who knows the URLs.
Before the first release exists, `registry.json` on `main` already lists a download that is not there yet; add the source only after the release is out.

To publish a new version: raise `version` in `package.json`, run `npm run package` (builds, writes the archive to
`release/` and updates `registry.json`), commit and merge both, then push the tag `v<version>`. The release workflow
checks everything again, creates the GitHub release and attaches the archive.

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
