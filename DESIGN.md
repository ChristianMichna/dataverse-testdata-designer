---
name: Dataverse Testdata Designer
description: Soft Studio, a calm, rounded workspace with floating panels for designing Dataverse test data, in light and graphite.
colors:
    bg: "#f2f3f9"
    surface: "#ffffff"
    surface-2: "#f6f7fc"
    line: "#e7e9f4"
    ink: "#1c1e33"
    muted: "#666b88"
    accent: "#5b4bff"
    accent-ink: "#ffffff"
    accent-tint: "#edebff"
    accent-text: "#3f33d6"
    ok: "#16773f"
    ok-tint: "#e3f7ec"
colors-graphit:
    bg: "#121214"
    surface: "#1c1c20"
    surface-2: "#25252a"
    line: "#41414d"
    ink: "#ededf0"
    muted: "#a3a3ae"
    accent: "#6c5cff"
    accent-ink: "#ffffff"
    accent-tint: "#2c2850"
    accent-text: "#c4bbff"
    ok: "#4fd18b"
    ok-tint: "#1d3328"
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
    card: "16px"
    pill: "999px"
spacing:
    xs: "4px"
    sm: "8px"
    md: "12px"
    lg: "16px"
    xl: "24px"
components:
    button-primary:
        backgroundColor: "{colors.accent}"
        textColor: "{colors.accent-ink}"
        rounded: "{rounded.card}"
        padding: "0 20px"
        height: "44px"
    node-card:
        backgroundColor: "{colors.surface}"
        textColor: "{colors.ink}"
        rounded: "{rounded.card}"
        padding: "12px 16px"
    chip-active:
        backgroundColor: "{colors.accent-tint}"
        textColor: "{colors.accent-text}"
        rounded: "{rounded.pill}"
        padding: "4px 12px"
---

# Design System: Dataverse Testdata Designer

The front matter lists the core palette for tools that read it (`colors` is Studio, `colors-graphit` is Studio Graphit, a key
the format does not know). The table "Roles and values" under "Colors" is the source of truth for every role.

## Overview

"Soft Studio" (chosen 2026-12-19 from the mockups, direction B; it replaces "Werkbank Kompakt"): a calm, rounded workspace
for experts who spend hours in it. The canvas is a dotted work surface that fills the whole window; the table explorer, the
inspector and the bottom dock float over it as rounded panels with soft shadows, and the cards sit on it like labelled parts.

The areas are those of mockup V1 (chosen 2026-12-16): table explorer on the left, canvas in the centre, an inspector on the
right over the full height, a bottom dock under the canvas with tabs (Columns, Problems, Data preview, Run, Recent runs,
Cleanup, Collections; DE Spalten, Probleme, Datenvorschau, Lauf, Letzte Läufe, Aufräumen, Sammlungen). The explorer's and the
inspector's width and the dock's height are resizable like in VS Code (drag the border, arrow keys, double-click for the
default), and all three areas collapse to a rail (Ctrl+B explorer, Ctrl+Alt+B inspector, Ctrl+J dock). In a narrow window the
side areas become rails by themselves and open over the canvas (see "Narrow windows").

The inspector edits the selected card: count, canvas name, status, lookups and fields. The words are fixed: "Columns" (DE
"Spalten") are what a table has, listed in the bottom tab; "Fields" (DE "Felder") are the columns a card sets a value for
(inspector, card). The saved artefact is a "collection" (DE "Sammlung"), what is on the canvas is the "plan". The card on the
canvas is the overview and has no inputs.

The header is a row of floating pills over the canvas: the brand, the plan bar, the environment chip, Settings and one primary
action ("Start run", DE "Lauf starten"). The collection's name is not repeated there: it is only in the plan bar, where it is
edited.

The themes are "Studio" (light, `studio.css`) and "Studio Graphit" (dark, `studio-graphit.css`, palette A of the dark
mockups). Components only use role variables (`--bg`, `--surface`, `--accent` …); the roles and their values are in the table
under "Colors", the list every theme must define is `src/ui/theme/roles.ts`.

The theme ids are `studio` and `studio-graphit` (today `werkbank` and `werkbank-abend`). The theme pull request renames them
in `src/ui/theme/themes.ts` (including the `resolveTheme` result), the imports in `src/main.tsx`, the tests that name a theme
(`tests/theme/`, `tests/ui/settings.test.tsx`, `tests/ui/explorer.test.tsx`, `tests/integration/appearance.test.ts`),
`.claude/agents/design-critic.md` and the leftover "moss" comment in `src/ui/app.css`. The saved preference is the appearance
(auto, light, dark), not a theme id, so no stored setting needs migrating. Settings offers it as a "Dark mode"
switch: until the user flips it, the switch shows the host's mode (auto); after that the saved choice is light or dark.
The language of the generated values (a property of the collection) also lives in Settings, not in the plan bar.

## Colors

### Primary

`accent` (indigo) is the only accent: primary action fill, selection, active tab, the "for each" link. White text on it
reaches AA in both themes (`accent-ink`). `accent-tint` is the selected or active background and the badge tint,
`accent-text` is accent-coloured text on it and on `surface`. `accent-line` draws what must stand out as a line or ring:
links, the selected card's border and ring, the focus ring (3:1 against `bg` and `surface-2` in both themes).

In Graphit the accent fill is a lighter indigo than in Studio (`#6c5cff` against `#5b4bff`; white text on it still reaches
AA with 4.55:1) and the accent text is the light `#c4bbff`, because a dark ground needs light text and a mid-tone fill.

### Neutral

`bg` is the work surface and the window background, `surface` raised surfaces (panels, cards, menus), `surface-2` recessed
areas (inputs, the explorer's active row, the segmented tab control), `line` borders, `line-2` separators inside a surface,
`ink` text, `muted` secondary text, `placeholder` the hint text of inputs (AA on `bg`, `surface` and `surface-2`, the only grounds they sit on; `muted` is not used on `lane`),
`lane` the recessed band behind lists, `scrim` the dim behind dialogs. `grid` colours the dots of the canvas: 1.3:1 against
`bg` in Studio (as approved) and 2:1 in Graphit, where 1.3:1 made the dots vanish. Graphit's neutrals carry no colour cast:
only the indigo adds colour. Its `line` is lifted to about 1.8:1 against `bg`, because the first draft's panels and cards did
not stand out from the canvas. Studio's `line` is only 1.09:1 against `bg` on purpose: there panels and cards part from the
canvas by their shadow and their white fill, so do not "fix" it with a darker border.

### Named Rules

`ok` and `ok-tint` mark success (run finished, record created). `warn`, `warn-text` and `warn-tint` (amber) mark unsaved
changes, the environment stage chip and warnings such as "more than 1,000 records". `danger`, `danger-text` and
`danger-tint` (red) mark problems that block a run and failed runs. Neither relies on colour alone: a warning or a problem
always has an icon and, for screen readers, the word "Warning:" or "Problem:".

### Table tags

Every card and explorer row shows a small square tag (22px, 8px radius) with the first letter of its table, tinted from six fixed pairs
(`tag-1` to `tag-6`, text in `tag-1-ink` to `tag-6-ink`). The pair comes from a stable hash of the logical name, so a table
keeps its colour in every plan. The colour carries no meaning (it is no status and no category); it only helps the eye tell
cards apart.

### Roles and values

| Role                                   | Studio (light)                                                  | Studio Graphit (dark)                                               |
| -------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| `bg`                                   | `#f2f3f9`                                                       | `#121214`                                                           |
| `surface`                              | `#ffffff`                                                       | `#1c1c20`                                                           |
| `surface-2`                            | `#f6f7fc`                                                       | `#25252a`                                                           |
| `line`                                 | `#e7e9f4`                                                       | `#41414d`                                                           |
| `line-2`                               | `#eef0f8`                                                       | `#2f2f38`                                                           |
| `ink`                                  | `#1c1e33`                                                       | `#ededf0`                                                           |
| `muted`                                | `#666b88`                                                       | `#a3a3ae`                                                           |
| `placeholder`                          | `#626783`                                                       | `#8e8e9a`                                                           |
| `accent`                               | `#5b4bff`                                                       | `#6c5cff`                                                           |
| `accent-ink`                           | `#ffffff`                                                       | `#ffffff`                                                           |
| `accent-tint`                          | `#edebff`                                                       | `#2c2850`                                                           |
| `accent-text`                          | `#3f33d6`                                                       | `#c4bbff`                                                           |
| `accent-line`                          | `#6f63ff`                                                       | `#9a8cff`                                                           |
| `ok`, `ok-tint`                        | `#16773f`, `#e3f7ec`                                            | `#4fd18b`, `#1d3328`                                                |
| `warn`                                 | `#b36b00`                                                       | `#ffb84d`                                                           |
| `warn-text`, `warn-tint`               | `#7a4b00`, `#fff1d6`                                            | `#ffc977`, `#403527`                                                |
| `danger`                               | `#c4261d`                                                       | `#ff7a70`                                                           |
| `danger-text`, `danger-tint`           | `#a01c14`, `#fdeceb`                                            | `#ffa39c`, `#402b2d`                                                |
| `tag-1` / `-ink` (blue)                | `#e5efff` / `#1d4fc4`                                           | `#313748` / `#8fb4ff`                                               |
| `tag-2` / `-ink` (pink)                | `#ffe8f0` / `#b8265c`                                           | `#45333c` / `#ff9bbd`                                               |
| `tag-3` / `-ink` (green)               | `#e3f7ec` / `#16773f`                                           | `#2b3f38` / `#6fe0a3`                                               |
| `tag-4` / `-ink` (amber)               | `#fff1d6` / `#8f5700`                                           | `#453b30` / `#ffc977`                                               |
| `tag-5` / `-ink` (teal)                | `#dcf4f3` / `#0f6b6b`                                           | `#2b3d41` / `#6fd6d6`                                               |
| `tag-6` / `-ink` (violet)              | `#ece8ff` / `#4c3fd0`                                           | `#3a3848` / `#c4b5ff`                                               |
| `lane`                                 | `#eceef7`                                                       | `#17171a`                                                           |
| `grid`                                 | `#d4d7e8`                                                       | `#46464c`                                                           |
| `radius`, `radius-card`, `radius-pill` | `10px`, `16px`, `999px`                                         | same                                                                |
| `shadow-card`                          | `0 1px 2px rgb(28 30 51 / 6%), 0 8px 24px rgb(60 64 120 / 10%)` | `0 1px 0 rgb(255 255 255 / 7%) inset, 0 10px 30px rgb(0 0 0 / 50%)` |
| `shadow-selected`                      | `0 0 0 5px rgb(111 99 255 / 14%)`, then `shadow-card`           | `0 0 0 5px rgb(154 140 255 / 22%)`, then `shadow-card`              |
| `scrim`                                | `rgb(28 30 51 / 40%)`                                           | `rgb(0 0 0 / 60%)`                                                  |

The new roles are `accent-line`, the `warn`, `danger` and `tag` families and `radius-pill`; they join `THEME_ROLES`
(`font-sans`, `font-head` and `font-mono` stay, see "Typography").

The pairs the theme test checks, in full. `CONTRAST_PAIRS` (4.5:1): the fifteen that exist today (`ink` on `bg`, `surface`,
`surface-2`; `muted` and `placeholder` on `bg`, `surface`, `surface-2`; `accent-ink` on `accent`; `ink` and `accent-text` on
`accent-tint`; `accent-text` on `surface`; `ink` on `ok-tint`; `ok` on `surface`) plus `warn-text` on `warn-tint` and on
`surface`, `danger-text` on `danger-tint` and on `surface`, `ink` on `warn-tint`, and each `tag-n-ink` on `tag-n`.
`GRAPHIC_PAIRS` (3:1): the five that exist today (`ink` and `muted` on `bg`, `accent` on `bg` and on `surface-2`, `ok` on
`surface-2`; the accent is still drawn as an icon and a progress bar on those grounds) plus `accent-line` on `bg` and on
`surface-2`, and `warn` and `danger` on `surface`. `muted` on `accent-tint` is not a pair (4.46:1 in Studio): see "Don'ts".

Fields are told apart by their fill (`surface-2` on `surface`), their label and a 2px `accent-line` focus ring, not by a
border. The fill alone is far from 3:1 (1.07:1 in Studio, 1.11:1 in Graphit), so WCAG 1.4.11 is not met for the resting
boundary of an input. This is a deliberate exception chosen with the look (the mockups were approved this way) and is stated
in PRODUCT.md under "Accessibility & Inclusion": every field has a visible label, and the focus ring reaches 3:1.

## Typography

### Hierarchy

Plus Jakarta Sans (weights 400, 600 and 700 are imported; 500 is not used) for everything that is read: panel and card
headings in 700, labels and buttons in 600, body in 400. The role `font-head` stays and now names the same family as
`font-sans`, so a theme could still give headings their own face; `font-sans` is the family for everything else.
IBM Plex Mono (weights 400 and 500, as today) for logical names, ids, FetchXML, the values in cards and fields, and run logs. One step of size
difference is enough; weight carries hierarchy. Both families are self-hosted (SIL Open Font License) through `@fontsource`
packages imported in `src/main.tsx`, the mechanism the Plex fonts already use (the build inlines the files into the IIFE bundle's
assets, so the CSP does not change), never loaded from a font service. The IBM Plex Sans and Plex Sans Condensed packages are
removed with the switch, `@fontsource/plus-jakarta-sans` is added, and `knip` has to stay green.

## Layout

Spacing uses a 4px base with 2px half steps in dense lists (4, 8, 12, 16, 20, 24px). The panels float 16px in from the
window edge and keep a 16px gap to each other and to the header pills. The canvas dot grid (22px spacing, 1.2px dots) is the
only background texture; it is a real measuring surface for placing nodes (this is deliberate; the impeccable advisory
about grid backgrounds does not apply here).

The canvas runs under the panels (and under the header band, 76px: 16 inset, 44px pills, 16 gap). Fitting the view and panning
a card into sight therefore use the free rectangle between the panels: `freeInsets` in `src/app/floatingLayout.ts` says how
much each edge is covered, the canvas pads its fit by that plus 24px of air, and `useRevealInFreeArea` keeps the selected
card inside it (selecting a card or opening a drawer pans just far enough; resizing or collapsing a panel does not pan).
The numbers there must match the CSS (`--panel-gap`, `--header-band`, the grid of `.workspace`). The "Canvas tools" strip,
the link legend and the empty-canvas hint stand in the free rectangle's corners. Dense lists use 28 to 36px rows.

The header band holds three pills: the brand on the left, the plan bar (with the AI banner under it) in the middle and the
environment, Settings and Start run on the right. The plan bar fills what the other two leave (their widths are measured,
`useHeaderReserve`). Under 1280px the brand shows only its mark (the name stays for screen readers). In a window under 1100px there is no room for that: the plan bar gets a row of its own under the
band, as wide as the canvas column (52px more at the top of the free rectangle; `headerStacked` in `src/app/responsive.ts`).

## Elevation & Depth

Panels, cards, menus and dialogs rest on soft two-layer shadows (a tight 1px one and a wide diffuse one); in Graphit the
shadow is deeper and a 1px light line along the top edge replaces the lift a dark ground cannot show. The selected card has a
2px `accent-line` border and a 5px soft ring in the same colour at low opacity (`shadow-selected`; the ring uses the value of
`accent-line` in each theme); it is the only soft ring (the focus ring is a 2px outline). The two overlays of a narrow
window, the inspector drawer and the explorer flyout, are panels with the same shadow. No glass, no gradients, no glow, no
hard offset shadows.

## Narrow windows

The tool also lives in the PPTB VS Code extension, where the window can be 960 × 640 or less. The layout adapts to the
width of the window (measured on the workspace's border box, padding included, with a ResizeObserver, never the screen), as a cascade (chosen 2026-12-17
from the mockups, U01 "A then B"). Narrowness is a derived state: it is never saved, so the layout the user saved in a wide
window (what is collapsed, how wide) comes back unchanged when the window widens, and a user who collapsed an area stays collapsed.
The rules are pure functions in `src/app/responsive.ts`. With Soft Studio the cascade below is unchanged, only the look of
its steps is new: the explorer floats as a panel down to 900px, the inspector down to 1100px, and below those widths they are
rails (36px wide) that open as drawers and flyouts (panels with the panel shadow) over the canvas. The floating insets and
gaps cost 64px of canvas width. The narrowest free canvas in each step is: 548px at a 1100px window (16 + 208 + 16 + canvas +
16 + 280 + 16 = 1100; it was 612px before), 592px at 900px (explorer floating, inspector as a rail: 16 + 208 + 16 + canvas +
16 + 36 + 16) and about 564px at 700px (two 36px rails). These three states were checked in headless Chromium (screenshots in the pull request).

| Window width   | Explorer       | Inspector      | Dock                     | Plan bar                |
| -------------- | -------------- | -------------- | ------------------------ | ----------------------- |
| 1280 and wider | 240, resizable | 316, resizable | all tabs while they fit  | by its own room (below) |
| 1100 to 1279   | default 208    | default 280    | tab overflow when needed |                         |
| 900 to 1099    | 208            | rail + drawer  | as above                 |                         |
| under 900      | rail + flyout  | rail + drawer  | as above                 |                         |

- **Plan bar by its own width:** from 1040px the numbers read as a sentence and Save and Import are buttons, followed by one "Export" menu (the collection file, then the diagram as picture, Mermaid or text, after a line) and the Code menu. From 640px
  ("compact") the numbers are icons with their words as tooltip (cards, links, records), Save keeps its icon and word, and Import
  and the exports move into a "File" menu ("Datei"; its last row repeats the numbers as a sentence). Under 640px ("minimal") Save is an
  icon button, the File menu a "⋯" button, and only the record count stays. The unsaved dot and the 1,000-record warning
  (icon, `warn`, "Warning:" for screen readers) stay in every form; numbers are never cut off, the name gives way first (not under 88px). The tier follows the bar's own width, which is not monotonic in the window width: in the header band (1100px and wider) the bar is narrower than in the stacked row just below 1100px, so windows of 1100 to about 1160 and 1280 to about 1340 show the minimal form.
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
- **Dock:** by default lower in a window that is not tall (the workspace, which starts under the header band, under 680px: 200, under 600px: 132; a height the user
  set stays). Tabs that do not fit go into a "⋯ n" menu (n is the number of hidden tabs; the label adds the Problems count when that tab
  is among them); the selected tab is always in the row. The arrows walk through all tabs, including the hidden ones.
  The row asks for the natural width of all tabs and shrinks like any flex item (shrink factor 1; the context name's 1000 makes it
  give way first). Verified in headless Chromium at 960, 900, 800, 760, 700 and 640px in English and German, with and without a
  selected card: the menu appears, no tab is clipped and the dock toggle stays visible. jsdom cannot see this layout.
- Below about 700px a stacked-panes layout is planned as a last resort; it is not built yet.

## Shapes

Panels, cards, menus, dialogs, the header pills and the 44px Start run button have a 16px radius (`radius-card`), fields, buttons
in panels and the segmented tab control 10px (`radius`), chips, badges, link labels and switches are fully round (`radius-pill`). Ports are small circles. Lookup edges are smooth curves where they run directly
between two cards and rounded orthogonal lanes where they have to go around cards (`src/ui/canvas/linkRoute.ts`), with a
pill label ("each ×2", "spread") at the middle.

## Components

- **Node card (overview, no inputs):** 300px wide. Heading (display name or canvas label), then one line with the mono logical name and the count as a
  multiplier pill in `accent-tint` ("×3 per Account", or "×1 per Account × Team"; the tooltip says "Creates records for each Account"), and the remove button. Names are never cut: a heading of up to 40 characters wraps onto a second line, and the logical name and the pill wrap below each other when they do not fit side by side. Below, under the label "Lookups and fields of each
  record", one row per lookup and per column the user chose: name and value in mono, or "automatic" / "not bound" in
  muted italic. A bound lookup row reads "→ card" and a chip, "each" (solid) or "spread" (dashed outline), with a tooltip saying what it means (a long name or value wraps, so a row grows instead of hiding text), with its port on the left edge; an unbound row is an open socket with
  a hollow port. A required lookup carries a `*` after its name (the word "required" is the tooltip and the screen reader text), so it is not told by colour alone. Ports look small but catch the pointer from a frame of 7 to 9px around them, and a link let go within 32px of a port still binds. A recessed footer shows the status the records end in, when one was chosen. While a connection is
  dragged, rows and cards that take it show the accent tint with a dashed accent outline and become one big drop
  target; the others step back to 0.75 opacity (never lower: text stays AA). The selected card keeps the `accent-line`
  border and a soft ring, the only soft ring in the app. Several cards can be selected (Ctrl+click, Shift+drag a box, Ctrl+A);
  Ctrl+C, Ctrl+V (at the mouse) and Ctrl+D copy them with the links among them and their links to cards that stay.
- **Inspector:** the editor of the selected card (the last one when several are selected, with a note): title and
  remove, then count, canvas label and status, then "Created for each" (see below), then "Lookups" (a bound row shows "→ card", its chip and a remove button, with one plain sentence under it that says what the lookup does: "Creates 2 records for every record of Account." or "Records take turns using the 4 records of Contact."; an
  open row has a dropdown of the cards that fit; a dashed "Add lookup" dropdown) and "Fields" (name, compact value
  editor, remove; a dashed "Add field" dropdown). A table without lookups says so under "Lookups" instead of leaving the heading empty. Empty state: one line asking to select a card.
- **Created for each (inspector):** a fieldset after count, label and status (so Enter on a card still lands on the count field first). One checkbox per bound lookup that points to a card creating records, "Account · Customer", each with what the card would create in total if that box were switched ("→ 24 records", muted mono). Ticked lookups multiply the card's records: with one the count is per record of that parent, with several every combination is created, but where the ticked parents share an ancestor (both descend from the same account) only combinations that belong to the same ancestor record exist, and a hint names that card. The unticked bound lookups spread their parents' records across the card's records in turn. A recessed result line says how the number comes about ("Account (3) × Team (4), only matching ones: 6 combinations × 2 = 12 records"); nothing ticked means a fixed count. The first lookup bound on a card to a card that creates records is ticked by default; every later lookup starts unticked (it spreads), so binding one more lookup never changes a card's count. Unticking everything is a valid choice and stays when other lookups are bound or removed. Counting stops once a card is over the limit per card (it is blocked anyway): its option and result lines then say "more than 10,000 records" instead of a number.
- **Link inspector:** a link picked on the canvas (click, or Enter on a focused link; links are focusable and named "Link Anfrage → Kontakt (Kunde)") replaces the card in the inspector, and cards and a link are never selected together (a box around cards wins over the links it touches). Delete or Backspace on the canvas removes it, as does the close button in the inspector head ("Remove link", one undo step; undo keeps the link picked while it is still on the plan). A lookup link shows the choice "How many X per Y?" as two option cards, each a whole radio label with a recessed accent-tint fill when chosen: "Every Y gets 3 × X" (for each) and "3 × X in total, shared out" (spread), each with one plain sentence and a small picture (parent boxes `surface-2`, one square per record in `accent`, ghosted `accent-line` for spread, at most 3 boxes and 6 squares with "+n"), then a result line "Creates 6 records" (`role=status`, the plan's real total for the card, "more than 10,000 records" when cut off). With other "for each" lookups on the card, or a scale factor, the wording drops the claims that would no longer hold ("X shared out", "in every combination …") and the pictures are left out. A lookup to an existing record has no choice. A many-to-many link shows only its name and the remove button. The card inspector keeps its "Created for each" fieldset for now.
- **Canvas tools:** a small floating strip (panel surface; a small strip, so it uses the 10px `radius` step) at the bottom left of the canvas with Undo, Redo and "Fit view" (icon buttons, 28px) and, set off by a rule, the labelled command "Tidy up" (DE "Aufräumen"; icon and word, 28px high, tooltip "Arrange the cards by their links, parents on the left (Ctrl+Shift+L)"; disabled with fewer than two cards). The strip is about 170px wide in English and keeps fitting, next to the link legend, down to the 700px window (checked in headless Chromium at 960 and 700px). Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes the last change of the plan (not while typing in a field, where the browser's own undo wins). Removing cards shows a one-line "Card removed · Restore" notice at the bottom of the canvas for a few seconds. Delete and Backspace remove the selected cards (or the picked link, see "Link inspector"), but only while the focus is on the canvas (or nowhere in particular), never on a tab, a list row or an inspector button. After "Restore" the focus moves to the canvas. The view fits the whole plan only on the first card and when a plan is loaded or imported; later a new card is panned into view with the zoom kept. Under `prefers-reduced-motion` the view jumps and CSS transitions are off.
- **Tidy up (U11, chosen 2026-12-17 as "A + context menu"):** arranges the cards by their links, left to right (rule in `src/core/plan/layout.ts`, a pure function). A parent is a card a lookup points to (the card of an existing record is always one; a many-to-many link counts with its `from` card as parent; a link that would close a cycle is ignored). A card sits one column right of its deepest parent; the columns are `CARD_WIDTH` + 112px apart, so a link's vertical piece and its label ("for each ×2", "spread") fit between them and never sit on a card. Rows are ordered by the barycenter heuristic (a few sweeps) and each card is then moved towards the middle of its linked cards as far as the cards above and below allow, so a parent is centred on its children. Separate groups of linked cards are stacked, each from the first column; cards without any link form a band of rows below. The result depends only on the order of the cards, their sizes (measured by the canvas, estimated until then) and the top left corner of the group, never on where the cards stood, so tidying twice changes nothing. It is one undo step, keeps the selection and then fits the view (instant under `prefers-reduced-motion`). **Left to right only:** the ports are on the left edge (lookup rows) and the right edge of a card and cannot move to the top and bottom edges, so the top-to-bottom variant of the mockup is not built. A link that would still cross a card (it skips a column) leaves its port, takes a lane above the cards in the way and comes down beside its target (`src/ui/canvas/linkRoute.ts`); the labels of several links into one card are staggered.
- **Cards placed by hand:** a card the user positions explicitly is marked (`placedByHand` on the card, optional in the collection file): dragging it, dropping it from the explorer at a spot, and pasting or duplicating it (the copy lands where the user put it). A card added with "+", Enter or a double click on an explorer row gets the automatic grid place and stays free. Cards of files without the mark (saved before it existed) are free to move until they are dragged; the tool does not guess from their positions. A card that was not placed by hand moves next to its link partner when it gets linked (one column right of its parents, at the partner's height or the first free place below, in the same undo step as the link) unless it already stands within about a column of its parents. "Tidy up" clears the mark of the cards it arranges. Nothing else moves cards by itself.
- **Canvas menu:** a right click on the empty canvas or on a card, or Shift+F10 / the context menu key with the focus on the canvas or a card, opens the menu "Canvas commands": "Tidy up" (Ctrl+Shift+L), with two or more cards selected "Tidy up selection (n)", then "Fit view" and "Select all" (Ctrl+A). It is the `MenuList` of the menu button (roving focus, Home and End, Escape closes and gives the focus back to the canvas or card, Tab closes and goes on from there) placed at the pointer or, from the keyboard, at the focused card or the top left of the canvas. An empty canvas has no menu. "Tidy up selection" arranges only the selected cards among themselves (only the links among them count), starting at their current top left corner and moved down past any other card in the way; the other cards never move, and links to them are not considered.
- **Explorer list:** search field, chips "All n" and "Custom n" (DE "Alle n", "Eigene n"), rows with display name and mono logical name. Each row ends in a "+" that is always visible in `muted` and turns accent on hover, focus and for the selected row; it sits beside the name, never over it. A double click on a row, Enter or "+" on a focused row adds the card; a click or Space only shows the table's columns.
- **Links on the canvas:** 2px in the kind's colour and 3px on hover and keyboard focus, an arrowhead (always `muted`, unaffected by hover, scales with the cards) at the card the lookup points to. They must keep 3:1 against the canvas in every theme (theme test). Two kinds, told by line style and by word, never by colour alone: "for each" (the card is created for each record of the parent) is solid in `accent-line` and labelled "for each ×2" (just "for each" when several lookups multiply); "spread across" (the parent's records are handed out in turn) is dashed in `muted` and labelled "spread". A small legend in the bottom right corner of the canvas (a sample line and a word each, the full sentence as tooltip) appears as soon as the plan has a link.
- **Dropdown:** the tool's own, never the native menu (it ignores the theme). Closed it looks like a field with a
  chevron, the list uses `surface`, the panel shadow, an accent tint on the active entry and a bar on the chosen one.
- **Problems tab:** one row per problem (a button that selects its card), then the warnings: a static row with the alert icon and "Warning:" (today only "more than 1,000 records in total"); a warning never disables Start run and counts in the tab's number.
- **Dock:** tabs only, counts as plain text, Problems count in `danger-text`, selected node name small on the right (at most 140px, it gives way to the tabs). The tabs follow the ARIA tab pattern with automatic activation: the selected tab is the only tab stop, Left/Right (wrapping), Home and End select and focus a tab. Tabs that do not fit move into a "⋯ n" menu (see "Narrow windows").
- **Menu button:** the tool's own, never a native menu (its list, `MenuList`, is also the canvas menu): a button with `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`, whose list (`role="menu"`, panel shadow, drawn inside the themed app) opens on Enter, Space, click or the down arrow with the focus on the first command; arrows, Home and End move, Escape closes it and gives the focus back to the button, Tab closes it. A row can be a note (summary text, skipped by the arrows).
- **Columns tab:** one fixed-height row per column (windowed), in the order name, display name, value (only while a card is selected), type, required, rules. The rules are a small info icon with the full text as tooltip, so the value editor fits without scrolling sideways with explorer and inspector open at 1280px.
- **Keyboard:** Ctrl+Shift+L tidies up (not while typing in a field, not behind a dialog), Shift+F10 or the context menu key opens the canvas menu. Ctrl+B, Ctrl+J and Ctrl+Alt+B toggle the explorer, the bottom area and the inspector; F6 and Shift+F6 move the focus to the next or previous area (tables, canvas, inspector, bottom area); Enter on a focused card selects it and moves the focus to the inspector. In a narrow window Ctrl+B and Ctrl+Alt+B open and close the flyout and the drawer (nothing is saved), F6 and Enter open the area they go to and close it again when the focus moves on (also with Tab or Shift+Tab out of it, so it never hides what has the focus), and Escape closes it (in the flyout's search field the first Escape only clears the text). The table list and the dock tabs are one tab stop each, arrows move inside them. The markup order, which is the tab order, is tables, plan bar, canvas, inspector, bottom area; the grid places them (see `.workspace`).
- **Start run:** never a dead button. While it cannot run it stays focusable (`aria-disabled`) and a one-line reason shows on hover and focus ("No cards yet.", "Not connected.", "Loading metadata …", "N problems: open Problems"); a click with problems open the Problems tab. A plan over the warning limit never blocks the button. The confirmation adds a visible accent line "This run creates N records, more than 1,000." and shows the environment chip like the header, the run prefix `TDG-<RunID>-` with a copy button and the records per card.
- **Plan bar:** a pill in the header row next to the brand: name, then the plan numbers (cards, links, records) which never get cut off and, when the run creates more than 1,000 records (`MANY_RECORDS_WARNING_THRESHOLD` in core), turn into a warning: `warn-text`, an alert icon, "Warning:" for screen readers and a tooltip, then Save and Import, the Export menu (collection file, diagram) and the Code menu (in a narrow plan bar the numbers are icons and Import and the exports sit in the "File" menu, see "Narrow windows"). Unsaved changes are a small `warn` dot after the numbers (tooltip and screen reader text "Unsaved changes"), not a phrase. A dialog that would discard unsaved work offers Cancel, "Discard and …" and the primary "Save and …".
- **Run tab:** phase with an icon (check in `ok` when finished without failures, alert in `danger` otherwise), a progress bar (`accent`, `ok` when done), the progress text as a polite live region, the created records by their names, and "Clean up this run", which opens the Cleanup tab.
- **Cleanup tab:** intro, "Copy all", a scope line (all runs `TDG-%` or this run's prefix), a collapsible "How to run this in Dynamics 365" and one FetchXML per table.
- **Buttons:** primary in `accent` (`accent-ink` text, 44px high in the header, 32px elsewhere), secondary as `panel` buttons with a `line` border, icon buttons 28px square.

## Logo

"Verweis" (logo 06 of the 2026-12-19 round): a square, the child record, points by an arc to a circle, the parent. It says
what the tool does, a lookup. Source drawings: `/mnt/project-files/design/redesign/logos/06-verweis-*.svg`; the pull request
that adds the logo copies the files into the repo, and the geometry below is enough to redraw it.

- **Geometry** (64 × 64 viewBox): the square `x=5 y=24 w=22 h=22`, the arc `M16 24 C16 5 49 5 49 22` (4px line), an arrowhead
  `M43 15 l6 7 l6 -7` (4px line) and the circle at `cx=49 cy=39 r=10` (5px line, no fill).
- **The mark is a fixed-colour image file, not a themed element.** Colour rules (`var(--…)` only, raw values only in theme
  files) cover CSS; the logo is an SVG file, like any image, and keeps its own colours. The header shows the file `src/ui/brand/mark.svg` (mark about 20px inside the 32px tile)
  (white square and arc, circle in light amber `#ffe29a`; amber on the tile is 4.26:1 in Studio and 3.6:1 in Graphit, fine for a graphic) on a 32px tile that is CSS: background `accent`, 8px radius. The
  mark is the same in both themes; the tile follows the theme.
- **App icon** (`public/icons/tdg.svg`, shown by PPTB in its tool list): a rounded square (16 of 64) in `#5b4bff` with the
  same mark in white and amber, readable down to 24px. It is a fixed file too and looks the same whatever theme the tool is in.
  A favicon-size (16px) variant draws the arc and the arrowhead with a thicker line.
- A standalone version on a light or dark ground (square and arc in the ground's text colour, circle in the accent) exists
  for documents and the README; the app itself does not show it.
- **Clear space** around the mark is half the side of the square; the minimum size is 16px.
- The wordmark is "Testdata Designer" in Plus Jakarta Sans 700, never set in the mark's colours.

## Do's and Don'ts

- Placeholder text uses the `placeholder` role (AA on `bg`, `surface` and `surface-2`, checked by the theme test); the browser's own grey is switched off.
- Do use role variables only; new colours go into every theme file and `THEME_ROLES`.
- Do keep UI copy short and concrete in both languages ("Lauf starten" / "Start run", "Erneut laden" / "Reload").
- Don't add hard offset shadows, gradients, glass or decorative illustrations, and keep the radii to the three steps (10, 16, pill). The only exceptions are the two small marks, the table tag and the
  header's logo tile (both 8px), and the app icon file, whose corner is proportional (16 of 64).
- Don't set `muted` text on `accent-tint` (4.46:1 in Studio, no pair covers it); use `ink` or `accent-text` there.
- Don't use the accent for decoration; it marks action, selection and links. Warnings use `warn`, problems `danger`, always with an icon.
- Don't crowd the header with status information, and don't put inputs back on the cards: they are the overview, the inspector edits.
