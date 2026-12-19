---
name: Dataverse Testdata Designer
description: Soft Studio, a calm, rounded workspace with floating panels for designing Dataverse test data, in light and graphite.
colors:
    canvas: "#f2f3f9"
    panel: "#ffffff"
    field: "#f6f7fc"
    line: "#e7e9f4"
    ink: "#1c1e33"
    ink-muted: "#666b88"
    indigo: "#5b4bff"
    indigo-deep: "#3f33d6"
    indigo-wash: "#edebff"
    green: "#16773f"
    green-wash: "#e3f7ec"
colors-graphite:
    canvas: "#121214"
    panel: "#1c1c20"
    field: "#25252a"
    line: "#41414d"
    ink: "#ededf0"
    ink-muted: "#a3a3ae"
    indigo: "#6c5cff"
    indigo-deep: "#c4bbff"
    indigo-wash: "#2c2850"
    green: "#4fd18b"
    green-wash: "#1d3328"
typography:
    heading:
        fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
        fontSize: "14px"
        fontWeight: 700
        lineHeight: 1.2
    body:
        fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
        fontSize: "13px"
        fontWeight: 400
        lineHeight: 1.45
    label:
        fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
        fontSize: "12px"
        fontWeight: 600
        lineHeight: 1.3
    technical:
        fontFamily: "IBM Plex Mono, ui-monospace, monospace"
        fontSize: "12px"
        fontWeight: 400
        lineHeight: 1.3
rounded:
    field: "10px"
    panel: "16px"
    pill: "999px"
spacing:
    xs: "4px"
    sm: "8px"
    md: "12px"
    lg: "16px"
components:
    button-primary:
        backgroundColor: "{colors.indigo}"
        textColor: "{colors.panel}"
        rounded: "{rounded.panel}"
        padding: "0 20px"
        height: "44px"
    node-card:
        backgroundColor: "{colors.panel}"
        textColor: "{colors.ink}"
        rounded: "{rounded.panel}"
        padding: "12px 14px"
    chip-active:
        backgroundColor: "{colors.indigo-wash}"
        textColor: "{colors.indigo-deep}"
        rounded: "{rounded.pill}"
        padding: "3px 11px"
---

# Design System: Dataverse Testdata Designer

## Overview

> Status 2026-12-19: this document describes the target. The themes and the logo follow in a second pull request and the
> floating layout in a third; until they are merged the app still shows Werkbank Kompakt.

"Soft Studio" (chosen 2026-12-19 from the mockups, direction B; it replaces "Werkbank Kompakt"): a calm, rounded workspace
for experts who spend hours in it. The canvas is a dotted work surface that fills the whole window; the table explorer, the
inspector and the bottom dock float over it as rounded panels with soft shadows, and the cards sit on it like labelled parts.
The areas are those of mockup V1 (chosen 2026-12-16): table explorer on the
left, canvas in the centre, an inspector on the right over the full height, a bottom dock under the canvas with tabs (Spalten, Probleme, Datenvorschau, Lauf, Letzte Läufe, Aufräumen, Sammlungen). The explorer's and the inspector's width and the dock's height are resizable like in VS Code (drag the border, arrow keys,
double-click for the default), and all three areas collapse to a rail (Ctrl+B explorer, Ctrl+Alt+B inspector, Ctrl+J dock). In a narrow window the side areas become rails by themselves and open over the canvas (see "Narrow windows"). The inspector edits the selected card: count, canvas name, status, lookups and fields. The words are fixed: "Columns" (DE "Spalten") are what a table has, listed in the bottom tab; "Fields" (DE "Felder") are the columns a card sets a value for (inspector, card). The saved artefact is a "collection" (DE "Sammlung"), what is on the canvas is the "plan". The card on the canvas is the overview and has no inputs. The header is a row of floating pills over the canvas: the brand, the plan bar, the environment chip, Settings and one primary
action ("Lauf starten"). The collection's name is not repeated there: it is only in the plan bar, where it is edited.

These tokens describe the light theme "Studio"; the dark theme "Studio Graphit" (`colors-graphite`, palette A of the dark
mockups) maps the same roles in `src/ui/theme/themes/studio-graphit.css`. The light theme lives in `studio.css`. Components only use role variables (`--bg`, `--surface`, `--accent` …);
see `src/ui/theme/roles.ts`.

## Colors

### Primary

`indigo` is the only accent: primary action, selection, active tab, focus ring, the "for each" link. `indigo-deep` is
accent-coloured text on tinted or light grounds; `indigo-wash` is the selected or active background and the badge tint. In
Graphit the accent fill is a slightly deeper indigo (white text on it reaches AA) and the accent text is the light `#c4bbff`.

### Neutral

`canvas` is the work surface and the window background, `panel` raised surfaces (panels, cards, menus), `field` recessed
areas (inputs, the explorer's active row, the segmented tab control), `line` borders and separators, `ink` text,
`ink-muted` secondary text (AA on all surfaces). The dots of the canvas grid (`grid`) are about 2:1 against the canvas in
both themes, so they read as a surface and never compete with text. Graphit's neutrals carry no colour cast: only the
indigo adds colour. The borders of panels and cards in Graphit are lifted to about 1.8:1 against the canvas (Christian,
2026-12-19: they did not stand out enough).

### Named Rules

`green` and `green-wash` mark success (run finished, record created). `warn` (amber, with `warn-text` and `warn-tint`) marks
unsaved changes, the environment stage chip and warnings such as "more than 1,000 records". Problems use the accent with an
icon, never colour alone, and the same goes for warnings (icon and "Warning:" for screen readers).

### Table tags

Every card and explorer row shows a small rounded square with the first letter of its table, tinted from a fixed palette of
six pairs (`tag-1` to `tag-6` with a matching `-ink`, AA on their tint in both themes). The tint comes from a stable hash of
the logical name, so a table keeps its colour in every plan. The colour carries no meaning (it is no status and no category);
it only helps the eye tell cards apart.

## Typography

### Hierarchy

Plus Jakarta Sans (weights 400, 500, 600, 700) for everything that is read: panel and card headings in 700, body and labels
in 400 to 600. IBM Plex Mono for logical names, ids, FetchXML, the values in cards and fields, and run logs. One step of size
difference is enough; weight carries hierarchy. Both families are self-hosted (SIL Open Font License) through `@fontsource`
packages, never loaded from a font service.

## Layout

Spacing uses a 4px base with 2px half steps in dense lists (4, 8, 12, 16, 20, 24px). The panels float 16px in from the
window edge and keep a 16px gap to each other and to the header pills. The canvas dot grid (22px spacing, 1.2px dots) is the
only background texture; it is a real measuring surface for placing nodes (this is deliberate; the impeccable advisory
about grid backgrounds does not apply here). The canvas runs under the panels, but fitting the view and panning a card into
sight use the free rectangle between the panels, as the narrow-window drawer already does. Dense lists use 28 to 36px rows.

## Elevation & Depth

Panels, cards, menus and dialogs rest on soft two-layer shadows (a tight 1px one and a wide diffuse one); in Graphit the
shadow is deeper and a 1px light line along the top edge replaces the lift a dark ground cannot show. The selected card has a
2px `indigo` border and a 5px soft ring in the accent at low opacity; nothing else uses a ring. The two overlays of a narrow
window, the inspector drawer and the explorer flyout, are panels with the same shadow. No glass, no gradients, no glow, no
hard offset shadows.

## Narrow windows

The tool also lives in the PPTB VS Code extension, where the window can be 960 × 640 or less. The layout adapts to the
width of the window (measured on the workspace with a ResizeObserver, never the screen), as a cascade (chosen 2026-12-17
from the mockups, U01 "A then B"). Narrowness is a derived state: it is never saved, so the layout the user saved in a wide
window (what is collapsed, how wide) comes back unchanged when the window widens, and a user who collapsed an area stays collapsed.
The rules are pure functions in `src/app/responsive.ts`. With Soft Studio the wide layouts float; the cascade itself is unchanged: from 1100px up the panels float 16px in from the edge, below that the explorer and the inspector are rails at the edge and open as drawers and flyouts (floating panels with the panel shadow) over the canvas, exactly as described below.

| Window width   | Explorer       | Inspector      | Dock                     | Plan bar                |
| -------------- | -------------- | -------------- | ------------------------ | ----------------------- |
| 1280 and wider | 240, resizable | 316, resizable | all tabs while they fit  | by its own room (below) |
| 1100 to 1279   | default 208    | default 280    | tab overflow when needed |                         |
| 900 to 1099    | 208            | rail + drawer  | as above                 |                         |
| under 900      | rail + flyout  | rail + drawer  | as above                 |                         |

- **Plan bar by its own width:** from 960px the numbers read as a sentence and Save, Import and Export are buttons. From 560px
  ("compact") the numbers are icons with their words as tooltip (cards, links, records), Save keeps its icon and word, and Import
  and Export move into a "File" menu ("Datei"; its last row repeats the numbers as a sentence). Under 560px ("minimal") Save is an
  icon button, the File menu a "⋯" button, and only the record count stays. The unsaved square and the 1,000-record warning
  (icon, accent, "Warning:" for screen readers) stay in every form; numbers are never cut off, the name gives way first (not under 88px).
- **Inspector drawer** (under 1100px): the inspector is a 36px rail whose button says "Inspector (Ctrl+Alt+B)" with
  `aria-expanded` and `aria-controls`, and whose vertical title names the selected card. A click on a card (without
  Ctrl, Cmd or Shift), Enter on a card, the rail button, Ctrl+Alt+B or F6 open the content as a drawer over the right edge of
  the canvas only (plan bar and dock stay usable, the width is the inspector's width). The canvas pans just far enough
  (zoom kept, instant under reduced motion) so that the selected card is in the free part. Escape (heard first when the focus is on a card, so the
  card stays selected), a click on the empty canvas, the rail button, Ctrl+Alt+B or F6 moving on close it; the focus
  goes back to where it was. A user who collapsed the inspector is not opened by a card click, only by the explicit ways. Ctrl+Alt+B then
  opens and closes the drawer and writes nothing.
- **Explorer flyout** (under 900px): the same for the tables: rail "Tables (Ctrl+B)", the flyout opens beside the rail over the canvas,
  plan bar and dock, and keeps its search, filter and scroll position while closed. Adding a card from it keeps it open; dragging a table
  out of it makes it step aside (invisible, not hit) and it closes when the drag ends. Only one overlay is open at a time.
- **Dock:** by default lower in a window that is not tall (the workspace under 680px: 200, under 600px: 132; a height the user
  set stays). Tabs that do not fit go into a "⋯ n" menu (n is the number of hidden tabs; the label adds the Problems count when that tab
  is among them); the selected tab is always in the row. The arrows walk through all tabs, including the hidden ones.
  The row asks for the natural width of all tabs and shrinks like any flex item (shrink factor 1; the context name's 1000 makes it
  give way first). Verified in headless Chromium at 960, 900, 800, 760, 700 and 640px in English and German, with and without a
  selected card: the menu appears, no tab is clipped and the dock toggle stays visible. jsdom cannot see this layout.
- Below about 700px a stacked-panes layout is planned as a last resort; it is not built yet.

## Shapes

Panels, cards, menus and dialogs have a 16px radius, fields, buttons and the segmented tab control 10px, chips, badges, link
labels and switches are fully round (pills). Ports are small circles. Lookup edges are smooth curves where they run directly
between two cards and rounded orthogonal lanes where they have to go around cards (`src/ui/canvas/linkRoute.ts`), with a
pill label ("each ×2", "spread") at the middle.

## Components

- **Node card (overview, no inputs):** heading (display name or canvas label), mono logical name, the count as a
  multiplier pill in `indigo-wash` ("×3 per Account", or "×1 per Account × Team"; the tooltip says "Creates records for each Account") and the remove button. Below, under the label "Lookups and fields of each
  record", one row per lookup and per column the user chose: name and value in mono, or "automatic" / "not bound" in
  muted italic. A bound lookup row reads "→ card" and a chip, "each" (solid) or "spread" (dashed outline), with a tooltip saying what it means (long names are cut and show in full as a tooltip), with its port on the left edge; an unbound row is an open socket with
  a hollow port. A required lookup carries a `*` after its name (the word "required" is the tooltip and the screen reader text), so it is not told by colour alone. Ports look small but catch the pointer from a frame of 7 to 9px around them, and a link let go within 32px of a port still binds. A recessed footer shows the status the records end in, when one was chosen. While a connection is
  dragged, rows and cards that take it show the accent tint with a dashed accent outline and become one big drop
  target; the others step back to 0.75 opacity (never lower: text stays AA). The selected card keeps the accent
  border and a soft ring, which nothing else uses. Several cards can be selected (Ctrl+click, Shift+drag a box, Ctrl+A);
  Ctrl+C, Ctrl+V (at the mouse) and Ctrl+D copy them with the links among them and their links to cards that stay.
- **Inspector:** the editor of the selected card (the last one when several are selected, with a note): title and
  remove, then count, canvas label and status, then "Created for each" (see below), then "Lookups" (a bound row shows "→ card", its chip and a remove button, with one plain sentence under it that says what the lookup does: "Creates 2 records for every record of Account." or "Records take turns using the 4 records of Contact."; an
  open row has a dropdown of the cards that fit; a dashed "Add lookup" dropdown) and "Fields" (name, compact value
  editor, remove; a dashed "Add field" dropdown). A table without lookups says so under "Lookups" instead of leaving the heading empty. Empty state: one line asking to select a card.
- **Created for each (inspector):** a fieldset after count, label and status (so Enter on a card still lands on the count field first). One checkbox per bound lookup that points to a card creating records, "Account · Customer", each with what the card would create in total if that box were switched ("→ 24 records", muted mono). Ticked lookups multiply the card's records: with one the count is per record of that parent, with several every combination is created, but where the ticked parents share an ancestor (both descend from the same account) only combinations that belong to the same ancestor record exist, and a hint names that card. The unticked bound lookups spread their parents' records across the card's records in turn. A recessed result line says how the number comes about ("Account (3) × Team (4), only matching ones: 6 combinations × 2 = 12 records"); nothing ticked means a fixed count. The first lookup bound on a card to a card that creates records is ticked by default; every later lookup starts unticked (it spreads), so binding one more lookup never changes a card's count. Unticking everything is a valid choice and stays when other lookups are bound or removed. Counting stops once a card is over the limit per card (it is blocked anyway): its option and result lines then say "more than 10,000 records" instead of a number.
- **Canvas tools:** a small floating strip (panel surface, 10px radius) at the bottom left of the canvas with Undo, Redo and "Fit view" (icon buttons, 28px) and, set off by a rule, the labelled command "Tidy up" (DE "Aufräumen"; icon and word, 28px high, tooltip "Arrange the cards by their links, parents on the left (Ctrl+Shift+L)"; disabled with fewer than two cards). The strip is about 170px wide in English and keeps fitting, next to the link legend, down to the 700px window (checked in headless Chromium at 960 and 700px). Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes the last change of the plan (not while typing in a field, where the browser's own undo wins). Removing cards shows a one-line "Card removed · Restore" notice at the bottom of the canvas for a few seconds. Delete and Backspace remove the selected cards, but only while the focus is on the canvas (or nowhere in particular), never on a tab, a list row or an inspector button. After "Restore" the focus moves to the canvas. The view fits the whole plan only on the first card and when a plan is loaded or imported; later a new card is panned into view with the zoom kept. Under `prefers-reduced-motion` the view jumps and CSS transitions are off.
- **Tidy up (U11, chosen 2026-12-17 as "A + context menu"):** arranges the cards by their links, left to right (rule in `src/core/plan/layout.ts`, a pure function). A parent is a card a lookup points to (the card of an existing record is always one; a many-to-many link counts with its `from` card as parent; a link that would close a cycle is ignored). A card sits one column right of its deepest parent; the columns are `CARD_WIDTH` + 112px apart, so a link's vertical piece and its label ("for each ×2", "spread") fit between them and never sit on a card. Rows are ordered by the barycenter heuristic (a few sweeps) and each card is then moved towards the middle of its linked cards as far as the cards above and below allow, so a parent is centred on its children. Separate groups of linked cards are stacked, each from the first column; cards without any link form a band of rows below. The result depends only on the order of the cards, their sizes (measured by the canvas, estimated until then) and the top left corner of the group, never on where the cards stood, so tidying twice changes nothing. It is one undo step, keeps the selection and then fits the view (instant under `prefers-reduced-motion`). **Left to right only:** the ports are on the left edge (lookup rows) and the right edge of a card and cannot move to the top and bottom edges, so the top-to-bottom variant of the mockup is not built. A link that would still cross a card (it skips a column) leaves its port, takes a lane above the cards in the way and comes down beside its target (`src/ui/canvas/linkRoute.ts`); the labels of several links into one card are staggered.
- **Cards placed by hand:** a card the user positions explicitly is marked (`placedByHand` on the card, optional in the collection file): dragging it, dropping it from the explorer at a spot, and pasting or duplicating it (the copy lands where the user put it). A card added with "+", Enter or a double click on an explorer row gets the automatic grid place and stays free. Cards of files without the mark (saved before it existed) are free to move until they are dragged; the tool does not guess from their positions. A card that was not placed by hand moves next to its link partner when it gets linked (one column right of its parents, at the partner's height or the first free place below, in the same undo step as the link) unless it already stands within about a column of its parents. "Tidy up" clears the mark of the cards it arranges. Nothing else moves cards by itself.
- **Canvas menu:** a right click on the empty canvas or on a card, or Shift+F10 / the context menu key with the focus on the canvas or a card, opens the menu "Canvas commands": "Tidy up" (Ctrl+Shift+L), with two or more cards selected "Tidy up selection (n)", then "Fit view" and "Select all" (Ctrl+A). It is the `MenuList` of the menu button (roving focus, Home and End, Escape closes and gives the focus back to the canvas or card, Tab closes and goes on from there) placed at the pointer or, from the keyboard, at the focused card or the top left of the canvas. An empty canvas has no menu. "Tidy up selection" arranges only the selected cards among themselves (only the links among them count), starting at their current top left corner and moved down past any other card in the way; the other cards never move, and links to them are not considered.
- **Explorer list:** search field, chips "Alle n" and "Eigene n", rows with display name and mono logical name. Each row ends in a "+" that is always visible in `muted` and turns accent on hover, focus and for the selected row; it sits beside the name, never over it. A double click on a row, Enter or "+" on a focused row adds the card; a click or Space only shows the table's columns.
- **Links on the canvas:** 2px in `muted`, `accent` and 3px on hover and keyboard focus, an arrowhead (always `muted`, unaffected by hover, scales with the cards) at the card the lookup points to. They must keep 3:1 against the canvas in every theme (theme test). Two kinds, told by line style and by word, never by colour alone: "for each" (the card is created for each record of the parent) is solid in `ink` and labelled "for each ×2" (just "for each" when several lookups multiply); "spread across" (the parent's records are handed out in turn) is dashed in `muted` and labelled "spread". A small legend in the bottom right corner of the canvas (a sample line and a word each, the full sentence as tooltip) appears as soon as the plan has a link.
- **Dropdown:** the tool's own, never the native menu (it ignores the theme). Closed it looks like a field with a
  chevron, the list uses `surface`, the panel shadow, an accent tint on the active entry and a bar on the chosen one.
- **Problems tab:** one row per problem (a button that selects its card), then the warnings: a static row with the alert icon and "Warning:" (today only "more than 1,000 records in total"); a warning never disables Start run and counts in the tab's number.
- **Dock:** tabs only, counts as plain text, Probleme count in accent, selected node name small on the right (at most 140px, it gives way to the tabs). The tabs follow the ARIA tab pattern with automatic activation: the selected tab is the only tab stop, Left/Right (wrapping), Home and End select and focus a tab. Tabs that do not fit move into a "⋯ n" menu (see "Narrow windows").
- **Menu button:** the tool's own, never a native menu (its list, `MenuList`, is also the canvas menu): a button with `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`, whose list (`role="menu"`, hard card shadow, drawn inside the themed app) opens on Enter, Space, click or the down arrow with the focus on the first command; arrows, Home and End move, Escape closes it and gives the focus back to the button, Tab closes it. A row can be a note (summary text, skipped by the arrows).
- **Columns tab:** one fixed-height row per column (windowed), in the order name, display name, value (only while a card is selected), type, required, rules. The rules are a small info icon with the full text as tooltip, so the value editor fits without scrolling sideways with explorer and inspector open at 1280px.
- **Keyboard:** Ctrl+Shift+L tidies up (not while typing in a field, not behind a dialog), Shift+F10 or the context menu key opens the canvas menu. Ctrl+B, Ctrl+J and Ctrl+Alt+B toggle the explorer, the bottom area and the inspector; F6 and Shift+F6 move the focus to the next or previous area (tables, canvas, inspector, bottom area); Enter on a focused card selects it and moves the focus to the inspector. In a narrow window Ctrl+B and Ctrl+Alt+B open and close the flyout and the drawer (nothing is saved), F6 and Enter open the area they go to and close it again when the focus moves on (also with Tab or Shift+Tab out of it, so it never hides what has the focus), and Escape closes it (in the flyout's search field the first Escape only clears the text). The table list and the dock tabs are one tab stop each, arrows move inside them. The markup order, which is the tab order, is tables, plan bar, canvas, inspector, bottom area; the grid places them (see `.workspace`).
- **Start run:** never a dead button. While it cannot run it stays focusable (`aria-disabled`) and a one-line reason shows on hover and focus ("No cards yet.", "Not connected.", "Loading metadata …", "N problems: open Problems"); a click with problems open the Problems tab. A plan over the warning limit never blocks the button. The confirmation adds a visible accent line "This run creates N records, more than 1,000." and shows the environment chip like the header, the run prefix `TDG-<RunID>-` with a copy button and the records per card.
- **Plan bar:** a pill in the header row next to the brand: name, then the plan numbers (cards, links, records) which never get cut off and, when the run creates more than 1,000 records (`MANY_RECORDS_WARNING_THRESHOLD` in core), turn into a warning: accent text, an alert icon, "Warning:" for screen readers and a tooltip, then Save, Import and Export (in a narrow plan bar the numbers are icons and Import and Export sit in the "File" menu, see "Narrow windows"). Unsaved changes are a small accent square after the numbers (tooltip and screen reader text "Unsaved changes"), not a phrase. A dialog that would discard unsaved work offers Cancel, "Discard and …" and the primary "Save and …".
- **Run tab:** phase with an icon (check in `moss` when finished without failures, alert otherwise), a progress bar (`moss` when done), the progress text as a polite live region, the created records by their names, and "Clean up this run", which opens the Cleanup tab.
- **Cleanup tab:** intro, "Copy all", a scope line (all runs `TDG-%` or this run's prefix), a collapsible "How to run this in Dynamics 365" and one FetchXML per table.
- **Buttons:** primary in `indigo` (white text, 44px high in the header, 32px elsewhere, with a soft accent shadow), secondary as `panel` buttons with a `line` border, icon buttons 28px square.

## Do's and Don'ts

- Placeholder text uses the `placeholder` role (AA on `bg`, `surface` and `surface-2`, checked by the theme test); the browser's own grey is switched off.
- Do use role variables only; new colours go into every theme file and `THEME_ROLES`.
- Do keep UI copy short and concrete in both languages ("Lauf starten" / "Start run", "Erneut laden" / "Reload").
- Don't add hard offset shadows, gradients, glass or decorative illustrations, and keep the radii to the three steps (10, 16, pill).
- Don't use the accent for decoration; it marks action, selection and problems only.
- Don't crowd the header with status information, and don't put inputs back on the cards: they are the overview, the inspector edits.
