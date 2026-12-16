import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { useStore } from "zustand";
import { tableCounts, visibleTables, type ExplorerStore } from "../../app/explorerStore";
import type { TableSummary } from "../../core/metadata";
import { useMessages } from "../i18n/useMessages";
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

interface ExplorerProps {
    store: ExplorerStore;
    onAdd: (table: string) => void;
    /** False collapses the explorer to a narrow rail with a button to open it; the search and filter are kept. */
    open: boolean;
    onToggle: () => void;
}

export function Explorer({ store, onAdd, open, onToggle }: ExplorerProps) {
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
    const wasOpen = useRef(open);
    useLayoutEffect(() => {
        if (wasOpen.current === open) return;
        wasOpen.current = open;
        if (open && list.current) list.current.scrollTop = scrollTop.current;
        // Focus that sat in the part that went away would drop to the page; it moves to the button that is left.
        const focused = document.activeElement;
        if (!focused || focused === document.body || !focused.isConnected || focused.closest("[hidden]")) (open ? hide : rail).current?.focus();
    }, [open]);

    return (
        <>
            {!open && (
                <aside className="explorer-rail" aria-label={m.label}>
                    <button ref={rail} type="button" className="icon-btn" aria-label={layout.showExplorer} title={layout.showExplorer} onClick={onToggle}>
                        <Icon name="panelLeft" size={16} />
                    </button>
                </aside>
            )}
            <aside className="explorer" aria-label={m.label} hidden={!open}>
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
                        <ul
                            className="tables"
                            aria-label={m.listLabel}
                            ref={attachList}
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
                                    }}
                                >
                                    <button
                                        type="button"
                                        className="table-row"
                                        title={t.logicalName}
                                        aria-pressed={state.detail.table === t.logicalName}
                                        onClick={() => void state.select(t.logicalName)}
                                    >
                                        <Icon name={iconFor(t)} />
                                        <span className="name">{t.displayName}</span>
                                        <span className="logical">{t.logicalName}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="add"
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
