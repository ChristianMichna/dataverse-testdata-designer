import { useStore } from "zustand";
import { tableCounts, visibleTables, type ExplorerStore } from "../../app/explorerStore";
import type { TableSummary } from "../../core/metadata";
import { Icon } from "./Icon";

function iconFor(table: TableSummary) {
    if (table.isActivity) return "activity" as const;
    if (table.isCustom) return "custom" as const;
    return "table" as const;
}

export function Explorer({ store }: { store: ExplorerStore }) {
    const state = useStore(store);
    const tables = visibleTables(state);
    const counts = tableCounts(state.catalog);

    return (
        <aside className="explorer" aria-label="Tabellen-Explorer">
            <div className="explorer-head">
                <h2 className="label">Tabellen</h2>
                <label className="search">
                    <Icon name="search" size={15} />
                    <input
                        type="search"
                        aria-label="Tabelle suchen"
                        placeholder="Tabelle suchen"
                        value={state.query}
                        onChange={(e) => state.setQuery(e.target.value)}
                    />
                </label>
                <div className="chips">
                    <button type="button" className="chip" aria-pressed={state.filter === "all"} onClick={() => state.setFilter("all")}>
                        Alle <span className="count">{counts.all}</span>
                    </button>
                    <button type="button" className="chip" aria-pressed={state.filter === "custom"} onClick={() => state.setFilter("custom")}>
                        Eigene <span className="count">{counts.custom}</span>
                    </button>
                </div>
            </div>

            {state.status === "loading" && <p className="explorer-note">Metadaten werden geladen …</p>}
            {state.status === "disconnected" && (
                <div className="explorer-note" role="status">
                    <p>Keine Verbindung ausgewählt. Wähle in der ToolBox eine Dataverse-Verbindung und lade dann neu.</p>
                    <button type="button" className="btn" onClick={() => void state.load()}>
                        Erneut laden
                    </button>
                </div>
            )}
            {state.status === "error" && (
                <div className="explorer-note" role="alert">
                    <p>Die Tabellen konnten nicht geladen werden.</p>
                    <p className="note-detail">{state.error}</p>
                    <button type="button" className="btn" onClick={() => void state.load()}>
                        Erneut laden
                    </button>
                </div>
            )}
            {state.status === "ready" && (
                <>
                    <ul className="tables" aria-label="Tabellen">
                        {tables.map((t) => (
                            <li key={t.logicalName}>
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
                            </li>
                        ))}
                    </ul>
                    {tables.length === 0 && <p className="explorer-note">Keine Tabelle passt zu „{state.query.trim()}“.</p>}
                </>
            )}
        </aside>
    );
}
