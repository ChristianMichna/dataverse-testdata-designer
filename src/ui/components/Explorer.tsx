import { useStore } from "zustand";
import { tableCounts, visibleTables, type ExplorerStore } from "../../app/explorerStore";
import type { TableSummary } from "../../core/metadata";
import { useMessages } from "../i18n/useMessages";
import { Icon } from "./Icon";

function iconFor(table: TableSummary) {
    if (table.isActivity) return "activity" as const;
    if (table.isCustom) return "custom" as const;
    return "table" as const;
}

/** The drag format a table row puts on the clipboard; the canvas reads it on drop. */
export const TABLE_DRAG_TYPE = "application/x-tdg-table";

export function Explorer({ store, onAdd }: { store: ExplorerStore; onAdd: (table: string) => void }) {
    const m = useMessages().explorer;
    const state = useStore(store);
    const tables = visibleTables(state);
    const counts = tableCounts(state);
    const unmanaged = state.solutions.filter((s) => !s.isManaged);
    const managed = state.solutions.filter((s) => s.isManaged);
    const solution = state.solution;

    return (
        <aside className="explorer" aria-label={m.label}>
            <div className="explorer-head">
                <h2 className="label">{m.heading}</h2>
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
                    <select
                        className="solution-pick"
                        aria-label={m.solutionLabel}
                        value={state.solution?.id ?? ""}
                        onChange={(e) => void state.setSolution(e.target.value || null)}
                    >
                        <option value="">{m.allSolutions}</option>
                        {[
                            { label: m.unmanagedSolutions, items: unmanaged },
                            { label: m.managedSolutions, items: managed },
                        ]
                            .filter((group) => group.items.length > 0)
                            .map((group) => (
                                <optgroup key={group.label} label={group.label}>
                                    {group.items.map((s) => (
                                        <option key={s.id} value={s.id} title={s.uniqueName}>
                                            {s.displayName}
                                        </option>
                                    ))}
                                </optgroup>
                            ))}
                    </select>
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
                    <ul className="tables" aria-label={m.listLabel}>
                        {tables.map((t) => (
                            <li
                                key={t.logicalName}
                                className="table-item"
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
                    </ul>
                    {tables.length === 0 && <p className="explorer-note">{solution && counts.all === 0 ? m.solutionEmpty : m.noMatch(state.query.trim())}</p>}
                </>
            )}
        </aside>
    );
}
