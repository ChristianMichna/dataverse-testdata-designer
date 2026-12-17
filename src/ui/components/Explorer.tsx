import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useStore } from "zustand";
import { tableCounts, visibleTables, type ExplorerStore } from "../../app/explorerStore";
import type { TableSummary } from "../../core/metadata";
import { useMessages } from "../i18n/useMessages";
import { rovingTarget } from "../roving";
import { useCollapseFocus } from "../useCollapseFocus";
import { useWindowedRows } from "../useWindowedRows";
import { Icon } from "./Icon";
import { Select } from "./Select";

function iconFor(table: TableSummary) {
    if (table.isActivity) return "activity" as const;
    if (table.isCustom) return "custom" as const;
    return "table" as const;
}

/** The drag format a table row puts on the clipboard; the canvas reads it on drop. */
export const TABLE_DRAG_TYPE = "application/x-tdg-table";

/** Height of one row in px. Every row has it (CSS reads it from `--table-row-height`), so rows can be drawn on demand. */
const ROW_HEIGHT = 36;
/** Space above the first row and below the last one in the list (CSS `.tables` padding), which the scroll position has to count. */
const LIST_PADDING = { top: 6, bottom: 12 };

interface ExplorerProps {
    store: ExplorerStore;
    onAdd: (table: string) => void;
    /** False collapses the explorer to a narrow rail with a button to open it; the search and filter are kept. */
    open: boolean;
    /** A narrow window: the rail is always there and the explorer opens as a flyout over the canvas instead of beside it. */
    flyout?: boolean;
    onToggle: () => void;
    /** A table was dragged out of the flyout and let go (anywhere): the flyout has done its job. */
    onDragFinished?: () => void;
}

export function Explorer({ store, onAdd, open, flyout = false, onToggle, onDragFinished }: ExplorerProps) {
    const messages = useMessages();
    const m = messages.explorer;
    const layout = messages.layout;
    const state = useStore(store);
    const solution = state.solution;
    // The box shows what was typed at once; the list catches up when the browser has a moment.
    const query = useDeferredValue(state.query);
    const tables = useMemo(
        () => visibleTables({ catalog: state.catalog, solution, query, filter: state.filter }),
        [state.catalog, solution, query, state.filter],
    );
    const counts = useMemo(() => tableCounts({ catalog: state.catalog, solution }), [state.catalog, solution]);
    const { attach, start, end, before, after } = useWindowedRows(tables.length, ROW_HEIGHT, `${query}|${state.filter}|${solution?.id ?? ""}`);

    // Collapsed, the explorer stays mounted but hidden, so the search text and the filter survive. A browser drops the
    // scroll position of a hidden box, so the list remembers where it was and returns there.
    const list = useRef<HTMLElement | null>(null);
    const scrollTop = useRef(0);
    const attachList = useCallback(
        (el: HTMLElement | null) => {
            list.current = el;
            return attach(el);
        },
        [attach],
    );
    const rail = useRef<HTMLButtonElement>(null);
    const hide = useRef<HTMLButtonElement>(null);
    // While a table is dragged out of the flyout it steps aside (see .flyout.dragging in app.css), so the canvas under it can take the drop.
    const [dragging, setDragging] = useState(false);
    const panelId = useId();
    useLayoutEffect(() => {
        if (open && list.current) list.current.scrollTop = scrollTop.current;
    }, [open]);
    useCollapseFocus("explorer", open, rail, hide);

    // The list is one tab stop: the row last focused (or the first one) can be reached with Tab, the arrows move between rows.
    const [active, setActive] = useState<string | null>(null);
    const pendingFocus = useRef<string | null>(null);
    const hint = useId();
    const tabbable = tables.slice(start, end).some((t) => t.logicalName === active) ? active : tables[start]?.logicalName;
    // A row far away may not be drawn yet: it is scrolled into the window first and focused once it exists.
    useEffect(() => {
        const name = pendingFocus.current;
        if (name === null) return;
        const row = [...(list.current?.querySelectorAll<HTMLElement>("[data-table]") ?? [])].find((el) => el.dataset.table === name);
        if (!row) return;
        pendingFocus.current = null;
        row.focus();
    });
    const focusRow = (index: number) => {
        const table = tables[index];
        const el = list.current;
        if (!table || !el) return;
        const top = LIST_PADDING.top + index * ROW_HEIGHT;
        if (top < el.scrollTop) el.scrollTop = top - LIST_PADDING.top;
        else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_HEIGHT + LIST_PADDING.bottom - el.clientHeight;
        el.dispatchEvent(new Event("scroll"));
        pendingFocus.current = table.logicalName;
        setActive(table.logicalName);
    };
    const onRowKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const name = event.target instanceof HTMLElement && event.target.classList.contains("table-row") ? event.target.dataset.table : undefined;
        if (name === undefined) return;
        // Enter (and +) put the table on the canvas; Space and a click only show its columns.
        if (event.key === "Enter" || event.key === "+") {
            event.preventDefault();
            onAdd(name);
            return;
        }
        const to = rovingTarget(
            event.key,
            tables.findIndex((t) => t.logicalName === name),
            tables.length,
            "vertical",
            false,
        );
        if (to === null) return;
        event.preventDefault();
        focusRow(to);
    };

    // The rail stands for the explorer while it is collapsed, and always in a narrow window. It is the explorer's landmark
    // and focus target only while the explorer itself is out of sight. One element throughout, so the focus stays on the button.
    const railLabel = flyout ? layout.explorerRail : layout.showExplorer;
    const onRail = !open;
    return (
        <>
            {(!open || flyout) && (
                <div
                    className="explorer-rail"
                    role={onRail ? "complementary" : undefined}
                    aria-label={onRail ? m.label : undefined}
                    data-area={onRail ? "explorer" : undefined}
                    data-rail="explorer"
                >
                    <button
                        ref={rail}
                        type="button"
                        className="icon-btn"
                        aria-label={railLabel}
                        title={railLabel}
                        aria-expanded={open}
                        aria-controls={panelId}
                        onClick={onToggle}
                    >
                        <Icon name="panelLeft" size={16} />
                    </button>
                </div>
            )}
            <aside
                id={panelId}
                className={flyout ? (dragging ? "explorer flyout dragging" : "explorer flyout") : "explorer"}
                aria-label={m.label}
                hidden={!open}
                data-area="explorer"
                data-overlay={flyout ? "explorer" : undefined}
            >
                <div className="explorer-head">
                    <div className="explorer-title">
                        <h2 className="label">{m.heading}</h2>
                        <button ref={hide} type="button" className="icon-btn" aria-label={layout.hideExplorer} title={layout.hideExplorer} onClick={onToggle}>
                            <Icon name="panelLeft" size={16} />
                        </button>
                    </div>
                    <label className="search">
                        <Icon name="search" size={15} />
                        <input
                            type="search"
                            aria-label={m.searchLabel}
                            placeholder={m.searchLabel}
                            value={state.query}
                            onChange={(e) => state.setQuery(e.target.value)}
                            onKeyDown={(event) => {
                                // In the flyout the first Escape only clears the text; the next one closes the flyout.
                                if (event.key !== "Escape" || !flyout || state.query === "") return;
                                event.preventDefault();
                                state.setQuery("");
                            }}
                        />
                    </label>
                    {state.solutions.length > 0 && (
                        <Select
                            className="solution-pick"
                            label={m.solutionLabel}
                            value={state.solution?.id ?? ""}
                            options={[
                                { value: "", label: m.allSolutions },
                                ...state.solutions.map((s) => ({
                                    value: s.id,
                                    label: s.isManaged ? `${s.displayName} (${m.managedSolution})` : s.displayName,
                                })),
                            ]}
                            onChange={(id) => void state.setSolution(id || null)}
                        />
                    )}
                    {state.solutionsError && state.status === "ready" && <p className="solution-note">{m.solutionsFailed}</p>}
                    <div className="chips">
                        <button type="button" className="chip" aria-pressed={state.filter === "all"} onClick={() => state.setFilter("all")}>
                            {m.filterAll} <span className="count">{counts.all}</span>
                        </button>
                        <button type="button" className="chip" aria-pressed={state.filter === "custom"} onClick={() => state.setFilter("custom")}>
                            {m.filterCustom} <span className="count">{counts.custom}</span>
                        </button>
                    </div>
                </div>

                {state.status === "loading" && <p className="explorer-note">{m.loading}</p>}
                {state.status === "disconnected" && (
                    <div className="explorer-note" role="status">
                        <p>{m.disconnected}</p>
                        <button type="button" className="btn" onClick={() => void state.load()}>
                            {m.reload}
                        </button>
                    </div>
                )}
                {state.status === "error" && (
                    <div className="explorer-note" role="alert">
                        <p>{m.loadFailed}</p>
                        <p className="note-detail">{state.error}</p>
                        <button type="button" className="btn" onClick={() => void state.load()}>
                            {m.reload}
                        </button>
                    </div>
                )}
                {state.status === "ready" && solution?.status === "loading" && (
                    <p className="explorer-note" role="status">
                        {m.solutionLoading}
                    </p>
                )}
                {state.status === "ready" && solution?.status === "error" && (
                    <div className="explorer-note" role="alert">
                        <p>{m.solutionFailed}</p>
                        <p className="note-detail">{solution.error}</p>
                        <button type="button" className="btn" onClick={() => void state.setSolution(solution.id)}>
                            {m.reload}
                        </button>
                    </div>
                )}
                {state.status === "ready" && (!solution || solution.status === "ready") && (
                    <>
                        <p id={hint} className="visually-hidden">
                            {m.listHint}
                        </p>
                        <ul
                            className="tables"
                            aria-label={m.listLabel}
                            aria-describedby={hint}
                            ref={attachList}
                            onKeyDown={onRowKeyDown}
                            onScroll={(e) => {
                                // A hidden list reports a jump to the top; only an open one tells where the user is.
                                if (open) scrollTop.current = e.currentTarget.scrollTop;
                            }}
                            style={{ "--table-row-height": `${ROW_HEIGHT}px` } as CSSProperties}
                        >
                            <li aria-hidden="true" className="table-spacer" style={{ height: before }} />
                            {tables.slice(start, end).map((t, i) => (
                                <li
                                    key={t.logicalName}
                                    className="table-item"
                                    aria-setsize={tables.length}
                                    aria-posinset={start + i + 1}
                                    draggable
                                    onDragStart={(e) => {
                                        e.dataTransfer.setData(TABLE_DRAG_TYPE, t.logicalName);
                                        e.dataTransfer.effectAllowed = "copy";
                                        if (flyout) setDragging(true);
                                    }}
                                    onDragEnd={() => {
                                        if (!dragging) return;
                                        setDragging(false);
                                        onDragFinished?.();
                                    }}
                                >
                                    <button
                                        type="button"
                                        className="table-row"
                                        title={t.logicalName}
                                        data-table={t.logicalName}
                                        tabIndex={t.logicalName === tabbable ? 0 : -1}
                                        aria-pressed={state.detail.table === t.logicalName}
                                        onFocus={() => setActive(t.logicalName)}
                                        onClick={() => void state.select(t.logicalName)}
                                        onDoubleClick={() => onAdd(t.logicalName)}
                                    >
                                        <Icon name={iconFor(t)} />
                                        <span className="name">{t.displayName}</span>
                                        <span className="logical">{t.logicalName}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="add"
                                        // Enter on the row does the same, so the keyboard reaches the list with one tab stop.
                                        tabIndex={-1}
                                        aria-label={m.addToCanvas(t.displayName)}
                                        title={m.addTitle}
                                        onClick={() => onAdd(t.logicalName)}
                                    >
                                        <Icon name="plus" size={14} />
                                    </button>
                                </li>
                            ))}
                            <li aria-hidden="true" className="table-spacer" style={{ height: after }} />
                        </ul>
                        {tables.length === 0 && <p className="explorer-note">{solution && counts.all === 0 ? m.solutionEmpty : m.noMatch(query.trim())}</p>}
                    </>
                )}
            </aside>
        </>
    );
}
