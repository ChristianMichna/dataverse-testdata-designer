# Dataverse Testdata Designer

A [Power Platform ToolBox](https://www.powerplatformtoolbox.com/) tool for Dynamics 365 CE and Dataverse. Design
chains of test records linked by lookups, by drag and drop, on any table of your environment. Run them in one click
and clean them up later with a bulk-delete job.

> Status: early development. Increment 1 (connection and table explorer) is in progress.

## What it does

- Reads the live metadata of the connected environment: tables, columns, choices, states and lookups.
- Lets you build a plan of nodes (tables) and edges (lookups), to any depth. A table can appear several times with
  an alias, and a table can have any number of lookups, including several to the same table.
- Creates the records in dependency order, including any status and status reason and special state transitions.
- Puts a run prefix `TDG-<RunID>-` in the primary name of every record and shows the FetchXML for a bulk-delete job.
- Saves plans as collection files that you export, import and share yourself.

## What this tool changes

- **In your environment:** it only creates and updates the records of a plan when you start a run. It installs no
  solution, changes no schema and writes no configuration.
- **On your machine:** nothing, except the plan files you save yourself.
- **Network and data:** all requests go through the ToolBox host's Dataverse connection. The tool has no backend,
  sends no telemetry, calls no external endpoints and never reads or stores access tokens. Fonts are bundled.

## Development

Requirements: Node.js 20.12 or newer.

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

Contributors using Claude Code: see `CLAUDE.md`. Restore the third-party agent skills with `npm run skills:install`.

## License

[MIT](LICENSE) © Christian Michna
