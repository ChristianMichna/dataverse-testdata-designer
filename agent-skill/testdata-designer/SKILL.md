---
name: testdata-designer
description: Create linked test records in a Dynamics 365 / Dataverse environment through the Testdata Designer tool in Power Platform ToolBox (MCP), and clean them up afterwards. Use when asked for test data, sample records, demo data or a cleanup of earlier test data in Dataverse.
---

# Testdata Designer (Power Platform ToolBox, MCP)

The tool is one MCP tool with an `action`. It plans chains of records linked by lookups, previews them, creates them
after the user confirmed, and removes them later by a run prefix. Work in this order and do not skip a step.

## 1. Describe: never guess a table or column name

Call `describe` before you write a plan. Logical names (`contact`, `new_anfrage`, `parentcustomerid`) decide
everything, and custom tables differ between environments.

- `describe` with `search` finds tables by display or logical name. Without `search` and `tables` it lists the first tables.
- `describe` with `tables: ["contact", "account"]` (at most 8) lists the settable columns with type, required flag,
  limits and options, the lookups with their target tables, the statuses and the many-to-many relationships.
  Add `columns: "address"` to narrow a table with many columns.
- Use the lookups from the answer for `edges` and the relationships for `associations`. A column that is not listed
  cannot be filled.

## 2. Check: a plan costs nothing until it runs

Call `check` with the plan. It validates against the environment, names every problem and previews the first records.
Fix every problem before you go on. Read the preview: are the names, dates and numbers what the user meant? The values
and the run id in a check are only a sample; a run generates its own. A check covers at most 12 tables.

## 3. Run: the user confirms in the tool window

`run` creates records, so the tool opens a window with the plan on the canvas and waits for the user. Always:

- pass `__pptb.executionMode: "windowed"` and `__pptb.connectionNames` (otherwise the ToolBox asks which connection to use),
- wait with a long timeout (several minutes): the user reads the plan and confirms or discards it,
- treat the answer as the truth: `status` is `success`, `cancelled` (the user said no, so do not retry on your own) or
  `error`. The answer lists the `runId`, the counts, the ids of the first records per card, failures and the cleanup queries.

Report failures to the user with their message. A failure never means "try again with the same plan": a run that
failed halfway has created records, and the window closes with the answer, so the way on is a new `run` for what is
missing, or a `cleanup` of that `runId` (only if the user wants that).

## 4. Cleanup: only on request, one run at a time

Never delete on your own initiative. When the user asks to remove the test data of a run, call `cleanup` with the same
`plan` as the run, the `runId` from its answer, `__pptb.executionMode: "windowed"` and `__pptb.connectionNames`.
The window names the run and the environment; the user confirms; one Dataverse bulk-delete job is created for the
records that start with `TDG-<runId>-`. The job runs inside Dataverse, so the records disappear a little later.
The answer is `status: "success"` with `runId`, `jobName` and `tables`; `cancelled` means the user declined, so do not
ask again on your own. There is no way to delete every run through this tool.

## The plan

```json
{
    "name": "Customers with requests",
    "nodes": [
        { "id": "n1", "table": "contact", "count": 3 },
        { "id": "n2", "table": "new_anfrage", "count": 2, "fields": { "new_name": { "pattern": "Request {n}" } } }
    ],
    "edges": [{ "from": "n2", "to": "n1", "column": "new_kundeid" }]
}
```

- A **node** is one card: `count` records of `table`. Ids default to `n1`, `n2` … in list order.
- An **edge** binds the lookup `column` of node `from` to node `to`: the records of `from` point to the records of `to`.
  Parents are created first, so edges must not form a cycle. The first edge to a node that creates records means
  `count` records **for each** parent record (3 contacts and 2 requests each give 3 + 6 = 9 records). With
  `mode: "assign"` on the edge `count` stays the total: 2 requests, handed out over the 3 contacts in turn (3 + 2 = 5 records).
- **Fields** map a column to a fixed value, a `{ "pattern": "Name {n}" }`, a list to pick from (`["Open", "Won"]`),
  `{ "kind": "range", "min": 1, "max": 9 }`, `{ "kind": "sequence", "start": 100, "step": 5 }` or
  `{ "kind": "faker", "category": "city" }`. Dates are `2026-12-31` or relative (`today+14d`, `now+2h`). Name only the
  columns that matter; required columns are filled by the generator.
- **Existing records:** a node with `existing: { "column": "name", "value": "Standard" }` stands for a record that is
  already there (a price list, an owner). Nothing is created for it; point edges at it. `pool: { "size": 5, "order": "turn" }`
  takes several matching records.
- `status: { "state": 1, "reason": 2 }` moves the records to a state after creation.
- `locale` (`de`, `en`, `fr`) is the language of names and places, `scale` multiplies the counts, `edgeCases: true`
  fills unset columns with limits (longest text, empty, largest number).
- Every created record carries the prefix `TDG-<runId>-` in its name column, which is what the cleanup finds.

## Things to tell the user instead of deciding yourself

- Production-like environments: the tool names the environment in its window. If the user did not say which
  environment to use, ask before a `run`.
- Large counts (thousands of records) take minutes and touch API limits; say so before a `run`.
- Plug-ins and flows on the tables run for the created records. In the window the user can bypass custom plug-ins (this needs the privilege "Bypass Custom Business Logic"); flows still run.
