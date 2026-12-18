---
name: Dataverse Testdata Designer
description: Werkbank Kompakt, a dense, angular workbench for designing Dataverse test data.
colors:
    paper: "#f1ece1"
    sheet: "#fbf9f4"
    sheet-shade: "#f6f2e9"
    rule: "#d9cfbd"
    rule-faint: "#e7dfd0"
    ink: "#2a2620"
    ink-muted: "#635b4e"
    rust: "#b93a0b"
    rust-deep: "#8f2c07"
    rust-wash: "#f7e2d3"
    moss: "#3d6b35"
    moss-wash: "#e1ebd9"
typography:
    heading:
        fontFamily: "IBM Plex Sans Condensed, IBM Plex Sans, system-ui, sans-serif"
        fontSize: "15px"
        fontWeight: 600
        lineHeight: 1.2
    body:
        fontFamily: "IBM Plex Sans, system-ui, sans-serif"
        fontSize: "13px"
        fontWeight: 400
        lineHeight: 1.45
    label:
        fontFamily: "IBM Plex Sans, system-ui, sans-serif"
        fontSize: "12px"
        fontWeight: 500
        lineHeight: 1.3
    technical:
        fontFamily: "IBM Plex Mono, ui-monospace, monospace"
        fontSize: "12px"
        fontWeight: 400
        lineHeight: 1.3
rounded:
    none: "0"
spacing:
    xs: "4px"
    sm: "8px"
    md: "12px"
    lg: "16px"
components:
    button-primary:
        backgroundColor: "{colors.rust}"
        textColor: "{colors.sheet}"
        rounded: "{rounded.none}"
        padding: "0 12px"
        height: "30px"
    node-card:
        backgroundColor: "{colors.sheet}"
        textColor: "{colors.ink}"
        rounded: "{rounded.none}"
        padding: "8px 10px"
    chip-active:
        backgroundColor: "{colors.rust-wash}"
        textColor: "{colors.rust-deep}"
        rounded: "{rounded.none}"
        padding: "2px 6px"
---

# Design System: Dataverse Testdata Designer

## Overview

"Werkbank Kompakt": a workbench on warm paper. Angular, gridded, dense and calm, made for experts who spend hours in
it. The canvas is a measured work surface; cards sit on it like labelled parts. Layout (mockup V1, chosen 2026-12-16): table explorer on the
left, canvas in the centre, an inspector on the right over the full height, a bottom dock under the canvas with tabs (Spalten, Probleme, Datenvorschau, Lauf, Letzte Läufe, Aufräumen, Sammlungen). The explorer's and the inspector's width and the dock's height are resizable like in VS Code (drag the border, arrow keys,
double-click for the default), and all three areas collapse to a rail (Ctrl+B explorer, Ctrl+Alt+B inspector, Ctrl+J dock). In a narrow window the side areas become rails by themselves and open over the canvas (see "Narrow windows"). The inspector edits the selected card: count, canvas name, status, lookups and fields. The words are fixed: "Columns" (DE "Spalten") are what a table has, listed in the bottom tab; "Fields" (DE "Felder") are the columns a card sets a value for (inspector, card). The saved artefact is a "collection" (DE "Sammlung"), what is on the canvas is the "plan". The card on the canvas is the overview and has no inputs. The header stays quiet: environment
stage and name and one primary action ("Lauf starten"). The collection's name is not repeated there: it is only in the plan bar, where it is edited.

These tokens describe the light theme "Werkbank". The dark theme "Werkbank Abend" maps the same roles in
`src/ui/theme/themes/werkbank-abend.css`. Components only use role variables (`--bg`, `--surface`, `--accent` …);
see `src/ui/theme/roles.ts`.

## Colors

### Primary

`rust` is the only accent: primary action, selection, active tab, focus ring. `rust-deep` is accent-coloured text on
light grounds; `rust-wash` is the selected or active background.

### Neutral

`paper` is the app background, `sheet` raised surfaces (cards, panels), `sheet-shade` recessed areas, `rule` borders,
`rule-faint` grid lines and separators, `ink` text, `ink-muted` secondary text (AA on all surfaces).

### Named Rules

`moss` and `moss-wash` mark success (run finished, record created). Problems use the accent with an icon, never
colour alone.

## Typography

### Hierarchy

Condensed Plex for panel and card headings, Plex Sans for body and labels, Plex Mono for logical names, ids,
FetchXML and run logs. One step of size difference is enough; weight and the condensed face carry hierarchy.

## Layout

Spacing uses a 2px base unit in compact steps (2, 4, 6, 8, 10, 12, 14, 16px); prefer the 4px multiples. Panels are separated by 1px rules, not gaps. The canvas shows a line grid because it is a real
measuring surface for placing nodes (this is deliberate; the impeccable advisory about grid backgrounds does not
apply here). Dense lists use 28 to 30px rows.

## Elevation & Depth

Hard offset shadows without blur are a deliberate workbench choice: cards cast `3px 3px 0` in `rule`, the selected
card `4px 4px 0` in `rust`. Things that float over the work surface use the card shadow too: the confirmation dialog, the
dropdown and menu lists, and the two overlays of a narrow window, the inspector drawer and the explorer flyout (a 1px
edge in `ink` towards the canvas and `3px 0 0` in `rule` on that side, mockup U01). Nothing else has shadows. No blur, glass, gradients or glow.

## Narrow windows

The tool also lives in the PPTB VS Code extension, where the window can be 960 × 640 or less. The layout adapts to the
width of the window (measured on the workspace with a ResizeObserver, never the screen), as a cascade (chosen 2026-12-17
from the mockups, U01 "A then B"). Narrowness is a derived state: it is never saved, so the layout the user saved in a wide
window (what is collapsed, how wide) comes back unchanged when the window widens, and a user who collapsed an area stays collapsed.
The rules are pure functions in `src/app/responsive.ts`.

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

Radius 0 everywhere. Lookup edges are orthogonal lines with small square ports.

## Components

- **Node card (overview, no inputs):** heading (display name or canvas label), mono logical name, the count as an
  outlined multiplier badge ("×3 per Account", or "×1 per Account × Team"; the tooltip says "Creates records for each Account") and the remove button. Below, under the label "Lookups and fields of each
  record", one row per lookup and per column the user chose: name and value in mono, or "automatic" / "not bound" in
  muted italic. A bound lookup row reads "→ card" and a chip, "each" (solid) or "spread" (dashed outline), with a tooltip saying what it means (long names are cut and show in full as a tooltip), with its port on the left edge; an unbound row is an open socket with
  a hollow port. A required lookup carries a `*` after its name (the word "required" is the tooltip and the screen reader text), so it is not told by colour alone. Ports look small but catch the pointer from a frame of 7 to 9px around them, and a link let go within 32px of a port still binds. A recessed footer shows the status the records end in, when one was chosen. While a connection is
  dragged, rows and cards that take it show the accent tint with a dashed accent outline and become one big drop
  target; the others step back to 0.75 opacity (never lower: text stays AA). The selected card keeps the accent
  border and hard shadow, which nothing else uses. Several cards can be selected (Ctrl+click, Shift+drag a box, Ctrl+A);
  Ctrl+C, Ctrl+V (at the mouse) and Ctrl+D copy them with the links among them and their links to cards that stay.
- **Inspector:** the editor of the selected card (the last one when several are selected, with a note): title and
  remove, then count, canvas label and status, then "Created for each" (see below), then "Lookups" (a bound row shows "→ card", its chip and a remove button, with one plain sentence under it that says what the lookup does: "Creates 2 records for every record of Account." or "Records take turns using the 4 records of Contact."; an
  open row has a dropdown of the cards that fit; a dashed "Add lookup" dropdown) and "Fields" (name, compact value
  editor, remove; a dashed "Add field" dropdown). A table without lookups says so under "Lookups" instead of leaving the heading empty. Empty state: one line asking to select a card.
- **Created for each (inspector):** a fieldset after count, label and status (so Enter on a card still lands on the count field first). One checkbox per bound lookup that points to a card creating records, "Account · Customer", each with what the card would create in total if that box were switched ("→ 24 records", muted mono). Ticked lookups multiply the card's records: with one the count is per record of that parent, with several every combination is created, but where the ticked parents share an ancestor (both descend from the same account) only combinations that belong to the same ancestor record exist, and a hint names that card. The unticked bound lookups spread their parents' records across the card's records in turn. A recessed result line says how the number comes about ("Account (3) × Team (4), only matching ones: 6 combinations × 2 = 12 records"); nothing ticked means a fixed count. The first lookup bound on a card to a card that creates records is ticked by default; every later lookup starts unticked (it spreads), so binding one more lookup never changes a card's count. Unticking everything is a valid choice and stays when other lookups are bound or removed. Counting stops once a card is over the limit per card (it is blocked anyway): its option and result lines then say "more than 10,000 records" instead of a number.
- **Canvas tools:** a small bordered strip at the bottom left of the canvas with Undo, Redo and "Fit view" (icon buttons, 28px) and, set off by a rule, the labelled command "Tidy up" (DE "Aufräumen"; icon and word, 28px high, tooltip "Arrange the cards by their links, parents on the left (Ctrl+Shift+L)"; disabled with fewer than two cards). The strip is about 170px wide in English and keeps fitting, next to the link legend, down to the 700px window (checked in headless Chromium at 960 and 700px). Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes the last change of the plan (not while typing in a field, where the browser's own undo wins). Removing cards shows a one-line "Card removed · Restore" notice at the bottom of the canvas for a few seconds. Delete and Backspace remove the selected cards, but only while the focus is on the canvas (or nowhere in particular), never on a tab, a list row or an inspector button. After "Restore" the focus moves to the canvas. The view fits the whole plan only on the first card and when a plan is loaded or imported; later a new card is panned into view with the zoom kept. Under `prefers-reduced-motion` the view jumps and CSS transitions are off.
- **Tidy up (U11, chosen 2026-12-17 as "A + context menu"):** arranges the cards by their links, left to right (rule in `src/core/plan/layout.ts`, a pure function). A parent is a card a lookup points to (the card of an existing record is always one; a many-to-many link counts with its `from` card as parent; a link that would close a cycle is ignored). A card sits one column right of its deepest parent; the columns are `CARD_WIDTH` + 112px apart, so a link's vertical piece and its label ("for each ×2", "spread") fit between them and never sit on a card. Rows are ordered by the barycenter heuristic (a few sweeps) and each card is then moved towards the middle of its linked cards as far as the cards above and below allow, so a parent is centred on its children. Separate groups of linked cards are stacked, each from the first column; cards without any link form a band of rows below. The result depends only on the order of the cards, their sizes (measured by the canvas, estimated until then) and the top left corner of the group, never on where the cards stood, so tidying twice changes nothing. It is one undo step, keeps the selection and then fits the view (instant under `prefers-reduced-motion`). **Left to right only:** the ports are on the left edge (lookup rows) and the right edge of a card and cannot move to the top and bottom edges, so the top-to-bottom variant of the mockup is not built. A link that would still cross a card (it skips a column) leaves its port, takes a lane above the cards in the way and comes down beside its target (`src/ui/canvas/linkRoute.ts`); the labels of several links into one card are staggered.
- **Cards placed by hand:** a card the user positions explicitly is marked (`placedByHand` on the card, optional in the collection file): dragging it, dropping it from the explorer at a spot, and pasting or duplicating it (the copy lands where the user put it). A card added with "+", Enter or a double click on an explorer row gets the automatic grid place and stays free. Cards of files without the mark (saved before it existed) are free to move until they are dragged; the tool does not guess from their positions. A card that was not placed by hand moves next to its link partner when it gets linked (one column right of its parents, at the partner's height or the first free place below, in the same undo step as the link) unless it already stands within about a column of its parents. "Tidy up" clears the mark of the cards it arranges. Nothing else moves cards by itself.
- **Canvas menu:** a right click on the empty canvas or on a card, or Shift+F10 / the context menu key with the focus on the canvas or a card, opens the menu "Canvas commands": "Tidy up" (Ctrl+Shift+L), with two or more cards selected "Tidy up selection (n)", then "Fit view" and "Select all" (Ctrl+A). It is the `MenuList` of the menu button (roving focus, Home and End, Escape closes and gives the focus back to the canvas or card, Tab closes and goes on from there) placed at the pointer or, from the keyboard, at the focused card or the top left of the canvas. An empty canvas has no menu. "Tidy up selection" arranges only the selected cards among themselves (only the links among them count), starting at their current top left corner and moved down past any other card in the way; the other cards never move, and links to them are not considered.
- **Explorer list:** search field, chips "Alle n" and "Eigene n", rows with display name and mono logical name. Each row ends in a "+" that is always visible in `muted` and turns accent on hover, focus and for the selected row; it sits beside the name, never over it. A double click on a row, Enter or "+" on a focused row adds the card; a click or Space only shows the table's columns.
- **Links on the canvas:** 2px in `muted`, `accent` and 3px on hover and keyboard focus, an arrowhead (always `muted`, unaffected by hover, scales with the cards) at the card the lookup points to. They must keep 3:1 against the canvas in every theme (theme test). Two kinds, told by line style and by word, never by colour alone: "for each" (the card is created for each record of the parent) is solid in `ink` and labelled "for each ×2" (just "for each" when several lookups multiply); "spread across" (the parent's records are handed out in turn) is dashed in `muted` and labelled "spread". A small legend in the bottom right corner of the canvas (a sample line and a word each, the full sentence as tooltip) appears as soon as the plan has a link.
- **Dropdown:** the tool's own, never the native menu (it ignores the theme). Closed it looks like a field with a
  chevron, the list uses `surface`, the hard card shadow, an accent tint on the active entry and a bar on the chosen one.
- **Problems tab:** one row per problem (a button that selects its card), then the warnings: a static row with the alert icon and "Warning:" (today only "more than 1,000 records in total"); a warning never disables Start run and counts in the tab's number.
- **Dock:** tabs only, counts as plain text, Probleme count in accent, selected node name small on the right (at most 140px, it gives way to the tabs). The tabs follow the ARIA tab pattern with automatic activation: the selected tab is the only tab stop, Left/Right (wrapping), Home and End select and focus a tab. Tabs that do not fit move into a "⋯ n" menu (see "Narrow windows").
- **Menu button:** the tool's own, never a native menu (its list, `MenuList`, is also the canvas menu): a button with `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`, whose list (`role="menu"`, hard card shadow, drawn inside the themed app) opens on Enter, Space, click or the down arrow with the focus on the first command; arrows, Home and End move, Escape closes it and gives the focus back to the button, Tab closes it. A row can be a note (summary text, skipped by the arrows).
- **Columns tab:** one fixed-height row per column (windowed), in the order name, display name, value (only while a card is selected), type, required, rules. The rules are a small info icon with the full text as tooltip, so the value editor fits without scrolling sideways with explorer and inspector open at 1280px.
- **Keyboard:** Ctrl+Shift+L tidies up (not while typing in a field, not behind a dialog), Shift+F10 or the context menu key opens the canvas menu. Ctrl+B, Ctrl+J and Ctrl+Alt+B toggle the explorer, the bottom area and the inspector; F6 and Shift+F6 move the focus to the next or previous area (tables, canvas, inspector, bottom area); Enter on a focused card selects it and moves the focus to the inspector. In a narrow window Ctrl+B and Ctrl+Alt+B open and close the flyout and the drawer (nothing is saved), F6 and Enter open the area they go to and close it again when the focus moves on (also with Tab or Shift+Tab out of it, so it never hides what has the focus), and Escape closes it (in the flyout's search field the first Escape only clears the text). The table list and the dock tabs are one tab stop each, arrows move inside them. The markup order, which is the tab order, is tables, plan bar, canvas, inspector, bottom area; the grid places them (see `.workspace`).
- **Start run:** never a dead button. While it cannot run it stays focusable (`aria-disabled`) and a one-line reason shows on hover and focus ("No cards yet.", "Not connected.", "Loading metadata …", "N problems: open Problems"); a click with problems open the Problems tab. A plan over the warning limit never blocks the button. The confirmation adds a visible accent line "This run creates N records, more than 1,000." and shows the environment chip like the header, the run prefix `TDG-<RunID>-` with a copy button and the records per card.
- **Plan bar:** name, then the plan numbers (cards, links, records) which never get cut off and, when the run creates more than 1,000 records (`MANY_RECORDS_WARNING_THRESHOLD` in core), turn into a warning: accent text, an alert icon, "Warning:" for screen readers and a tooltip, then Save, Import and Export (in a narrow plan bar the numbers are icons and Import and Export sit in the "File" menu, see "Narrow windows"). Unsaved changes are a small accent square after the numbers (tooltip and screen reader text "Unsaved changes"), not a phrase. A dialog that would discard unsaved work offers Cancel, "Discard and …" and the primary "Save and …".
- **Run tab:** phase with an icon (check in `moss` when finished without failures, alert otherwise), a progress bar (`moss` when done), the progress text as a polite live region, the created records by their names, and "Clean up this run", which opens the Cleanup tab.
- **Cleanup tab:** intro, "Copy all", a scope line (all runs `TDG-%` or this run's prefix), a collapsible "How to run this in Dynamics 365" and one FetchXML per table.
- **Buttons:** primary in `rust`, secondary as outlined `rule` buttons, icon buttons 28px square.

## Do's and Don'ts

- Placeholder text uses the `placeholder` role (AA on `bg`, `surface` and `surface-2`, checked by the theme test); the browser's own grey is switched off.
- Do use role variables only; new colours go into every theme file and `THEME_ROLES`.
- Do keep UI copy short and concrete in both languages ("Lauf starten" / "Start run", "Erneut laden" / "Reload").
- Don't add rounded corners, soft shadows, gradients or decorative illustrations.
- Don't use the accent for decoration; it marks action, selection and problems only.
- Don't crowd the header with status information, and don't put inputs back on the cards: they are the overview, the inspector edits.
