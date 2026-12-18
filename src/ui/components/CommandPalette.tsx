import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useStore } from "zustand";
import type { LibraryStore } from "../../app/libraryStore";
import { rankMatches } from "../../app/paletteSearch";
import type { PlanStore } from "../../app/planStore";
import { isLookupRequired, type TableSummary } from "../../core/metadata";
import { useMessages } from "../i18n/useMessages";
import type { DockTab } from "./Dock";
import { Icon } from "./Icon";

/** The areas the palette can show or hide; the window decides whether that is a panel or a flyout. */
export interface PaletteAreas {
    toggleExplorer(): void;
    toggleInspector(): void;
    toggleDock(): void;
    openTab(tab: DockTab): void;
}

interface CommandPaletteProps {
    plan: PlanStore;
    library: LibraryStore;
    catalog: readonly TableSummary[];
    /** Card names by card id (the alias, or the table's name, numbered when a table appears more than once). */
    labels: Record<string, string>;
    areas: PaletteAreas;
    open: boolean;
    onClose: () => void;
}

type Group = "linked" | "commands" | "tables" | "cards";

interface Entry {
    key: string;
    group: Group;
    label: string;
    detail?: string;
    /** The keys that do the same, as the words of the language. */
    keys?: string;
    /** What the entry is found by, besides its label. */
    texts: string[];
    /** `plain` is Shift+Enter: a table is added without the link its row offers. */
    run: (plain: boolean) => void | Promise<void>;
}

/** Most entries one group shows while something is typed; the best ones come first. */
const GROUP_LIMIT = 8;
const GROUP_ORDER: Group[] = ["linked", "commands", "tables", "cards"];
const DOCK_TABS: Array<{ id: DockTab; label: "columns" | "problems" | "preview" | "run" | "runLog" | "cleanup" | "library" }> = [
    { id: "columns", label: "columns" },
    { id: "problems", label: "problems" },
    { id: "preview", label: "preview" },
    { id: "run", label: "run" },
    { id: "runlog", label: "runLog" },
    { id: "cleanup", label: "cleanup" },
    { id: "library", label: "library" },
];

const chord = (...names: string[]) => names.join("+");

/** The entries to show, by group in a fixed order. Nothing typed shows what can be linked and the commands; a query ranks every group. */
function visibleEntries(entries: readonly Entry[], query: string): Entry[] {
    const typed = query.trim() !== "";
    return GROUP_ORDER.flatMap((group) => {
        if (!typed && (group === "tables" || group === "cards")) return [];
        const found = rankMatches(
            entries.filter((e) => e.group === group),
            query,
            (e) => [e.label, e.detail ?? "", ...e.texts],
        );
        return typed || group === "linked" ? found.slice(0, GROUP_LIMIT) : found;
    });
}

/**
 * Ctrl+K: one box for the commands, the tables to add and the cards to go to. With a card selected, the tables that
 * can be linked to it come first and are added already linked (Shift+Enter adds without the link): the way a chain of
 * records is built without dragging. The metadata of the selected card decides which tables those are.
 */
export function CommandPalette({ plan, library, catalog, labels, areas, open, onClose }: CommandPaletteProps) {
    const m = useMessages();
    const p = m.palette;
    const dialog = useRef<HTMLDialogElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const listId = useId();
    const [query, setQuery] = useState("");
    const [active, setActive] = useState(0);
    const k = p.keyNames;
    const scenario = useStore(plan, (s) => s.scenario);
    const selected = useStore(plan, (s) => s.selected);
    const selectionSize = useStore(plan, (s) => s.selection.length);
    const tables = useStore(plan, (s) => s.tables);
    const canUndo = useStore(plan, (s) => s.past.length > 0);
    const canRedo = useStore(plan, (s) => s.future.length > 0);

    useEffect(() => {
        const element = dialog.current;
        if (!element) return;
        if (open && !element.open) {
            setQuery("");
            setActive(0);
            element.showModal();
            input.current?.focus();
        } else if (!open && element.open) element.close();
    }, [open]);

    const entries = useMemo<Entry[]>(() => {
        if (!open) return [];
        const now = () => plan.getState();
        const commands = (
            [
                canUndo && { id: "undo", label: p.commands.undo, keys: chord(k.ctrl, "Z"), run: () => now().undo() },
                canRedo && { id: "redo", label: p.commands.redo, keys: chord(k.ctrl, k.shift, "Z"), run: () => now().redo() },
                { id: "save", label: p.commands.save, keys: chord(k.ctrl, "S"), run: () => void library.getState().saveCurrent() },
                { id: "export", label: p.commands.exportFile, run: () => void now().exportCollection() },
                { id: "import", label: p.commands.importFile, run: () => void now().importCollection() },
                { id: "values", label: p.commands.newValues, run: () => now().reseed() },
                selectionSize > 0 && { id: "duplicate", label: p.commands.duplicate, keys: chord(k.ctrl, "D"), run: () => void now().duplicateSelection() },
                selectionSize > 0 && { id: "delete", label: p.commands.deleteCards, keys: k.del, run: () => now().removeNodes(now().selection) },
                { id: "explorer", label: p.commands.explorer, keys: chord(k.ctrl, "B"), run: () => areas.toggleExplorer() },
                { id: "inspector", label: p.commands.inspector, keys: chord(k.ctrl, k.alt, "B"), run: () => areas.toggleInspector() },
                { id: "dock", label: p.commands.dock, keys: chord(k.ctrl, "J"), run: () => areas.toggleDock() },
                ...DOCK_TABS.map((tab) => ({ id: `tab-${tab.id}`, label: p.commands.openTab(m.dock.tabs[tab.label]), run: () => areas.openTab(tab.id) })),
            ] as const
        ).flatMap((c) => (c ? [c] : []));
        const commandEntries: Entry[] = commands.map((c) => ({
            key: `command:${c.id}`,
            group: "commands",
            label: c.label,
            ...("keys" in c ? { keys: c.keys } : {}),
            texts: [],
            run: c.run,
        }));

        // What the selected card can be linked with, read from its table's metadata.
        const node = scenario.nodes.find((n) => n.id === selected);
        const detail = node && tables[node.table];
        const cardName = node ? (labels[node.id] ?? node.table) : "";
        const bound = new Set(scenario.edges.filter((e) => e.from === node?.id).map((e) => e.column));
        // The card that was selected stays the one linked to, whatever is clicked while the new table's metadata loads.
        const addAndLink = (table: string, link: { from: "new" | "selected"; column: string } | null) => async (plain: boolean) => {
            const created = await plan.getState().addTable(table);
            if (plain || !link || !node) return;
            // A link the metadata refuses is reported by the plan like any other (the card stays, unlinked).
            if (link.from === "new") plan.getState().connect(created, link.column, node.id);
            else plan.getState().connect(node.id, link.column, created);
        };
        const tableEntries: Entry[] = [];
        const linkedEntries: Entry[] = [];
        for (const table of catalog.filter((t) => !t.isIntersect)) {
            const name = table.displayName;
            const texts = [table.logicalName];
            tableEntries.push({
                key: `table:${table.logicalName}`,
                group: "tables",
                label: p.add(name),
                detail: table.logicalName,
                texts,
                run: addAndLink(table.logicalName, null),
            });
            if (!node || !detail) continue;
            // A card of this table that holds a lookup to the selected card, one entry per such lookup. Once the table is known
            // (it was on the plan before), only lookups a record can be created with are offered.
            const own = tables[table.logicalName];
            for (const child of detail.referencedBy.filter((r) => r.table === table.logicalName)) {
                if (own && !own.columns.some((c) => c.logicalName === child.column && c.isValidForCreate)) continue;
                linkedEntries.push({
                    key: `child:${table.logicalName}:${child.column}`,
                    group: "linked",
                    label: p.add(name),
                    detail: p.linksChild(cardName, child.column),
                    texts,
                    run: addAndLink(table.logicalName, { from: "new", column: child.column }),
                });
            }
            // A card the selected card holds a free lookup to; an existing record takes no lookups.
            const free = node.existing ? [] : detail.lookups.filter((l) => !bound.has(l.column) && l.targets.some((t) => t.table === table.logicalName));
            // A required lookup first: it is the one the card cannot run without.
            const parent = free.find(isLookupRequired) ?? free[0];
            if (parent) {
                linkedEntries.push({
                    key: `parent:${table.logicalName}`,
                    group: "linked",
                    label: p.add(name),
                    detail: p.linksParent(cardName, parent.column),
                    texts,
                    run: addAndLink(table.logicalName, { from: "selected", column: parent.column }),
                });
            }
        }
        const cardEntries: Entry[] = scenario.nodes.map((n) => ({
            key: `card:${n.id}`,
            group: "cards",
            label: p.goTo(labels[n.id] ?? n.table),
            detail: `${n.table} ${p.cardRecords(n.count)}`,
            texts: [n.table],
            run: () => plan.getState().select(n.id),
        }));
        return [...linkedEntries, ...commandEntries, ...tableEntries, ...cardEntries];
    }, [open, plan, library, catalog, labels, areas, scenario, selected, selectionSize, tables, canUndo, canRedo, p, k, m.dock.tabs]);

    const shown = useMemo(() => visibleEntries(entries, query), [entries, query]);
    const activeIndex = Math.min(active, Math.max(shown.length - 1, 0));
    const current: Entry | undefined = shown[activeIndex];
    const node = scenario.nodes.find((n) => n.id === selected);
    const groupLabel = (group: Group) => (group === "linked" ? p.groups.linked(node ? (labels[node.id] ?? node.table) : "") : p.groups[group]);

    useEffect(() => {
        document.getElementById(`${listId}-${String(activeIndex)}`)?.scrollIntoView({ block: "nearest" });
    }, [activeIndex, listId]);

    const run = (entry: Entry | undefined, plain: boolean) => {
        if (!entry) return;
        onClose();
        void entry.run(plain);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (shown.length === 0) return;
            setActive((activeIndex + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length);
        } else if (event.key === "Escape") {
            // The dialog's own Escape does the same; this one also works where the browser does not send it.
            event.preventDefault();
            onClose();
        } else if (event.key === "Enter") {
            event.preventDefault();
            run(current, event.shiftKey);
        }
    };

    return (
        <dialog
            ref={dialog}
            className="palette"
            aria-label={p.title}
            onClose={onClose}
            onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
        >
            {open && (
                <div onKeyDown={onKeyDown}>
                    <div className="palette-input">
                        <Icon name="search" size={16} />
                        <input
                            type="text"
                            role="combobox"
                            aria-label={p.search}
                            aria-expanded
                            aria-controls={listId}
                            aria-activedescendant={current ? `${listId}-${String(activeIndex)}` : undefined}
                            placeholder={p.placeholder}
                            autoComplete="off"
                            spellCheck={false}
                            ref={input}
                            value={query}
                            onChange={(event) => {
                                setQuery(event.target.value);
                                setActive(0);
                            }}
                        />
                    </div>
                    <ul id={listId} role="listbox" aria-label={p.results} className="palette-list">
                        {shown.length === 0 && <li className="palette-none">{p.none}</li>}
                        {shown.map((entry, index) => {
                            const heading = index === 0 || entry.group !== shown[index - 1]?.group;
                            return (
                                <PaletteRow
                                    key={entry.key}
                                    id={`${listId}-${String(index)}`}
                                    entry={entry}
                                    heading={heading ? groupLabel(entry.group) : null}
                                    active={entry === current}
                                    onHover={() => setActive(index)}
                                    onRun={() => run(entry, false)}
                                />
                            );
                        })}
                    </ul>
                    <div className="palette-foot">
                        <span>
                            <kbd>↑</kbd>
                            <kbd>↓</kbd> {p.keys.move}
                        </span>
                        <span>
                            <kbd>{k.enter}</kbd> {p.keys.run}
                        </span>
                        {current?.group === "linked" && (
                            <span>
                                <kbd>{chord(k.shift, k.enter)}</kbd> {p.keys.addOnly}
                            </span>
                        )}
                        <span>
                            <kbd>{k.esc}</kbd> {p.keys.close}
                        </span>
                    </div>
                </div>
            )}
        </dialog>
    );
}

function PaletteRow({
    id,
    entry,
    heading,
    active,
    onHover,
    onRun,
}: {
    id: string;
    entry: Entry;
    heading: string | null;
    active: boolean;
    onHover: () => void;
    onRun: () => void;
}) {
    return (
        <>
            {heading && (
                <li role="presentation" className="palette-group">
                    {heading}
                </li>
            )}
            <li id={id} role="option" aria-selected={active} className={active ? "palette-row on" : "palette-row"} onMouseMove={onHover} onClick={onRun}>
                <span className="palette-label">{entry.label}</span>
                {entry.detail && <span className="palette-detail">{entry.detail}</span>}
                {entry.keys && <kbd className="palette-key">{entry.keys}</kbd>}
            </li>
        </>
    );
}
