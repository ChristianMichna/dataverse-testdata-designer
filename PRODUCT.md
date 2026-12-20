# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Dynamics 365 CE / Dataverse developers and customizers in a small team, working in development and test
environments. They know the data model of their environment, sign in interactively and already use the Power
Platform ToolBox, XrmToolBox and browser extensions daily. Their job: get realistic, connected test records into an
environment fast, repeatably, and remove them again without leaving traces.

## Product Purpose

The Dataverse Testdata Designer reads live table metadata of any Dataverse environment and lets developers design
chains of records linked by lookups (for example contact, then request, then order, to any depth) by drag and drop.
One click creates the records in dependency order, including any statecode/statuscode and special state
transitions. Every record carries a run prefix (`TDG-<RunID>-`) in its primary name (or, when the primary name is
computed, in the first writable required text column, else in any writable text column with room for the prefix)
so a D365 bulk-delete job can clean it up. Success: a developer builds a reusable plan in minutes and never writes a
creation script again.

## Positioning

Metadata-driven and generic: it works on every table, custom or standard, with every lookup (several lookups to
the same table, polymorphic lookups, aliases of one table) and every state, instead of shipping templates for a few
standard entities. Plans are portable collection files, like Postman collections, and the tool keeps the ones you save in its library, so they are still there next session.

## Operating Context

Runs as a PPTB tool inside the PPTB desktop app and the PPTB VS Code extension, next to the code editor and the D365
web client. In the extension the window can be as small as 960 × 640, so the tool stays fully usable down to about 700px of width: the side areas turn
into rails that open over the canvas, the plan bar and the dock tabs compact (see `DESIGN.md`, "Narrow windows"). Uses the host's Dataverse connection; developers switch between DEV, TEST and UAT connections often.
Cleanup happens later through D365 system bulk-delete jobs that match the run prefix. From the cleanup tab the tool can also create such a job, or delete the records of the last run, but only after a confirmation that names the environment.

## Capabilities and Constraints

- MVP: correct extraction of tables and metadata; drag-and-drop plan designer; execution with tagging; FetchXML for
  bulk-delete in delete order.
- No backend, no telemetry, no external endpoints, self-hosted fonts; tokens never touched by the tool.
- Plans are never stored in the repository; they are exported and imported as files. Saved collections live in the tool's preferences on the user's machine (the library), nowhere else.
- A card can be created for each record of one lookup's parent (the first bound lookup by default, visible and changeable in the inspector), of several (every combination, limited to combinations whose records share the same ancestor record), or of none (a fixed count); the other lookups spread their parents' records in turn. A plan that creates more than 1,000 records in total gets a non-blocking warning in the plan bar, the Problems tab and the run confirmation.
- "Tidy up" (button in the canvas tools, Ctrl+Shift+L, canvas menu on right click or Shift+F10) arranges the cards by their links, parents left of children, in one undo step; the same menu tidies just the selected cards. A card you did not place by hand follows its link partner when it gets linked; cards you dragged stay where you put them. Left to right only.
- Designing is forgiving: undo and redo for every change of the plan (history ends when another plan is loaded), and Start run always says why it cannot start.
- No schema changes or solutions in the target environment; the identifier is the name prefix.
- MCP access: an AI describes tables, checks plans, proposes a run and asks for the cleanup of one earlier run through the PPTB MCP server; the plan appears
  in the UI and the user confirms before anything is created or deleted (a cleanup is one bulk-delete job for one run id, in the environment the window names, windowed only). Built, not yet verified in the PPTB desktop app.
- The UI speaks German and English and starts in English for everyone (a language saved in the preferences wins). German terminology: Tabelle, Spalte, Verweis, Lauf, Aufräumen, Sammlung (the saved artefact) and Plan (what is on the canvas); English: table, column, lookup, run, cleanup, collection and plan. "Columns" are what a table has, "fields" the ones a card sets a value for.

## Brand Commitments

Name: Dataverse Testdata Designer. Open source under MIT, built in spare time by Christian Michna. Own lean visual
identity ("Soft Studio", light and graphite, logo "Eins wird viele"), explicitly not Fluent UI and not the look of generic AI-generated dashboards.

## Evidence on Hand

Design mockups and their generators in the project files (`design/`); no screenshots of real customer environments
may be used. The demo environment in `src/adapters/fake/fixtures/` is the only sample data.

## Product Principles

1. Metadata decides: nothing is hard-coded for specific tables.
2. Show what will happen before it happens: order, counts, status changes, cleanup query.
3. Safe by construction: every created record is traceable to its run and removable.
4. Fast for experts: dense information, keyboard friendly, no wizards.
5. Plans are artifacts developers own and share like code.

## Accessibility & Inclusion

WCAG 2.2 AA for text contrast in every theme (checked by tests, placeholders included), full keyboard operation including the canvas (one tab stop per list or tab bar with arrow keys, F6 between the areas, Enter on a card opens it in the inspector),
visible focus, respects reduced motion and the host's light or dark mode. Narrow windows lose no function: rails and drawers keep their names, `aria-expanded`, shortcuts and focus return, and a layout saved in a wide window is never overwritten by a narrow one. Lines and symbols that carry meaning (links, focus ring, selection) reach 3:1. One known exception, chosen with the look: the resting boundary of an input is its fill only (about 1.1:1 against the panel), so the label and the focus ring identify a field.
