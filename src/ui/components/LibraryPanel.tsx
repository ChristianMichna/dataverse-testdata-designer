import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { LibraryStore } from "../../app/libraryStore";
import type { PlanStore } from "../../app/planStore";
import { searchLibrary, type LibraryEntry } from "../../core/library";
import { totalRecords } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { Icon } from "./Icon";

interface LibraryPanelProps {
    library: LibraryStore;
    plan: PlanStore;
}

/** What the row waits for the user to confirm. */
type Pending = { kind: "open" | "delete"; id: string };

/**
 * The tab "Collections": every collection the user saved, with search. Opening one replaces the plan on the
 * canvas, so it asks first when that plan has unsaved changes; deleting asks too.
 */
export function LibraryPanel({ library, plan }: LibraryPanelProps) {
    const m = useMessages().library;
    const entries = useStore(library, (s) => s.entries);
    const damaged = useStore(library, (s) => s.damaged);
    const source = useStore(plan, (s) => s.source);
    const unsaved = useUnsavedChanges(library, plan);
    const [query, setQuery] = useState("");
    const [pending, setPending] = useState<Pending | null>(null);
    const shown = useMemo(() => searchLibrary(entries, query), [entries, query]);
    const actions = library.getState();

    // Another tool window may have saved collections since this one started.
    useEffect(() => {
        void library.getState().load();
    }, [library]);

    const open = (id: string) => {
        setPending(null);
        void actions.open(id);
    };

    return (
        <div className="library">
            <div className="dock-filters">
                <label className="search">
                    <Icon name="search" size={15} />
                    <input type="search" aria-label={m.searchLabel} placeholder={m.searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <button type="button" className="btn" onClick={() => void actions.saveAsNew()}>
                    {m.saveAsNew}
                </button>
                <button type="button" className="btn" onClick={() => actions.startNew()}>
                    {m.newCollection}
                </button>
            </div>
            <div className="fields-scroll">
                {damaged > 0 && (
                    <p className="dock-note" role="status">
                        {m.damaged(damaged)}
                    </p>
                )}
                {entries.length === 0 ? (
                    <div className="dock-note">
                        <p>{m.empty}</p>
                        <p>{m.emptyHint}</p>
                    </div>
                ) : shown.length === 0 ? (
                    <p className="dock-note">{m.noMatch}</p>
                ) : (
                    <ul className="library-list" role="list" aria-label={m.listLabel}>
                        {shown.map((entry) => (
                            <li key={entry.id} aria-label={entry.collection.name} data-current={entry.id === source || undefined}>
                                <LibraryRow
                                    entry={entry}
                                    current={entry.id === source}
                                    modified={entry.id === source && unsaved}
                                    pending={pending?.id === entry.id ? pending.kind : null}
                                    onAsk={(kind) => setPending({ kind, id: entry.id })}
                                    onCancel={() => setPending(null)}
                                    onOpen={() => (unsaved ? setPending({ kind: "open", id: entry.id }) : open(entry.id))}
                                    onDiscardAndOpen={() => open(entry.id)}
                                    onDuplicate={() => void actions.duplicate(entry.id)}
                                    onExport={() => void actions.exportEntry(entry.id)}
                                    onDelete={() => {
                                        setPending(null);
                                        void actions.remove(entry.id);
                                    }}
                                />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

interface LibraryRowProps {
    entry: LibraryEntry;
    current: boolean;
    modified: boolean;
    pending: Pending["kind"] | null;
    onAsk: (kind: Pending["kind"]) => void;
    onCancel: () => void;
    onOpen: () => void;
    onDiscardAndOpen: () => void;
    onDuplicate: () => void;
    onExport: () => void;
    onDelete: () => void;
}

function LibraryRow({ entry, current, modified, pending, onAsk, onCancel, onOpen, onDiscardAndOpen, onDuplicate, onExport, onDelete }: LibraryRowProps) {
    const messages = useMessages();
    const m = messages.library;
    const [first] = entry.collection.scenarios;
    const scenarios = entry.collection.scenarios.length;
    return (
        <>
            <div className="library-main">
                <span className="library-name">{entry.collection.name}</span>
                <span className="library-meta">
                    {messages.planBar.size(first?.nodes.length ?? 0, first?.edges.length ?? 0, first ? totalRecords(first) : 0)}
                    {scenarios > 1 && ` · ${m.scenarios(scenarios)}`}
                    {` · ${m.savedAt(new Date(entry.savedAt))}`}
                </span>
                {current && <span className="library-badge">{m.current}</span>}
                {modified && <span className="library-badge alert">{m.modified}</span>}
            </div>
            <div className="library-actions">
                {pending === "open" && (
                    <>
                        <span role="status">{m.discardWarning}</span>
                        <button type="button" className="btn primary" onClick={onDiscardAndOpen}>
                            {m.discardAndOpen}
                        </button>
                        <button type="button" className="btn" onClick={onCancel}>
                            {m.cancel}
                        </button>
                    </>
                )}
                {pending === "delete" && (
                    <>
                        <button type="button" className="btn primary" onClick={onDelete}>
                            {m.confirmDelete}
                        </button>
                        <button type="button" className="btn" onClick={onCancel}>
                            {m.cancel}
                        </button>
                    </>
                )}
                {pending === null && (
                    <>
                        <button type="button" className="btn" onClick={onOpen}>
                            {m.open}
                        </button>
                        <button type="button" className="btn" onClick={onDuplicate}>
                            {m.duplicate}
                        </button>
                        <button type="button" className="btn" onClick={onExport}>
                            {m.export}
                        </button>
                        <button type="button" className="btn" onClick={() => onAsk("delete")}>
                            {m.delete}
                        </button>
                    </>
                )}
            </div>
        </>
    );
}
