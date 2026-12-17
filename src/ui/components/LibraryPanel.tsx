import { useEffect, useId, useMemo, useRef, useState } from "react";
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

/** What waits for the user's confirmation: a row's open or delete, or starting a new collection (no row). */
type Pending = { kind: "open" | "delete"; id: string } | { kind: "new" };

/**
 * The tab "Collections": every collection the user saved, with search. Opening one or starting a new one replaces
 * the plan on the canvas, so both ask first when that plan has unsaved changes; deleting asks too. Focus never
 * falls back to the page: a confirmation takes it (on Cancel, the safe choice) and gives it back when it ends.
 */
export function LibraryPanel({ library, plan }: LibraryPanelProps) {
    const m = useMessages().library;
    const entries = useStore(library, (s) => s.entries);
    const damaged = useStore(library, (s) => s.damaged);
    const source = useStore(plan, (s) => s.source);
    const unsaved = useUnsavedChanges(library, plan);
    const [query, setQuery] = useState("");
    const [pending, setPending] = useState<Pending | null>(null);
    /** The control that should have focus after the next render, named by its data-focus value. */
    const focusOn = useRef<string | null>(null);
    const [, render] = useState(0);
    const root = useRef<HTMLDivElement>(null);
    const shown = useMemo(() => searchLibrary(entries, query), [entries, query]);
    const actions = library.getState();

    // Another tool window may have saved collections since this one started.
    useEffect(() => {
        void library.getState().load();
    }, [library]);

    // After every render: hand focus to the control a finished confirmation asked for.
    useEffect(() => {
        if (focusOn.current === null) return;
        const wanted = focusOn.current;
        focusOn.current = null;
        [...(root.current?.querySelectorAll<HTMLElement>("[data-focus]") ?? [])].find((e) => e.dataset.focus === wanted)?.focus();
    });

    const finish = (focus: string) => {
        focusOn.current = focus;
        setPending(null);
        render((n) => n + 1);
    };
    const open = (id: string) => {
        finish(`open:${id}`);
        void actions.open(id);
    };

    return (
        <div className="library" ref={root}>
            <div className="dock-filters">
                <label className="search">
                    <Icon name="search" size={15} />
                    <input
                        type="search"
                        data-focus="search"
                        aria-label={m.searchLabel}
                        placeholder={m.searchLabel}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </label>
                {pending?.kind === "new" ? (
                    <>
                        <span role="status">{m.discardWarning}</span>
                        <button
                            type="button"
                            className="btn"
                            onClick={() => {
                                finish("new");
                                void actions.startNew();
                            }}
                        >
                            {m.discardAndStartNew}
                        </button>
                        <button
                            type="button"
                            className="btn primary"
                            onClick={() => {
                                finish("new");
                                void actions.saveCurrent().then(async (saved) => {
                                    if (saved) await actions.startNew();
                                });
                            }}
                        >
                            {m.saveAndStartNew}
                        </button>
                        <button type="button" className="btn" autoFocus onClick={() => finish("new")}>
                            {m.cancel}
                        </button>
                    </>
                ) : (
                    <>
                        <button type="button" className="btn" onClick={() => void actions.saveAsNew()}>
                            {m.saveAsNew}
                        </button>
                        <button
                            type="button"
                            className="btn"
                            data-focus="new"
                            onClick={() => {
                                if (unsaved) setPending({ kind: "new" });
                                else void actions.startNew();
                            }}
                        >
                            {m.newCollection}
                        </button>
                    </>
                )}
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
                            <li key={entry.id} aria-label={entry.collection.name} aria-current={entry.id === source || undefined}>
                                <LibraryRow
                                    entry={entry}
                                    current={entry.id === source}
                                    modified={entry.id === source && unsaved}
                                    pending={pending && pending.kind !== "new" && pending.id === entry.id ? pending.kind : null}
                                    onAsk={(kind) => setPending({ kind, id: entry.id })}
                                    onCancel={(kind) => finish(`${kind}:${entry.id}`)}
                                    onOpen={() => (unsaved ? setPending({ kind: "open", id: entry.id }) : open(entry.id))}
                                    onDiscardAndOpen={() => open(entry.id)}
                                    onSaveAndOpen={() => {
                                        finish(`open:${entry.id}`);
                                        void actions.saveCurrent().then(async (saved) => {
                                            if (saved) await actions.open(entry.id);
                                        });
                                    }}
                                    onDuplicate={() => void actions.duplicate(entry.id)}
                                    onExport={() => void actions.exportEntry(entry.id)}
                                    onDelete={() => {
                                        finish("search");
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
    pending: "open" | "delete" | null;
    onAsk: (kind: "delete") => void;
    onCancel: (kind: "open" | "delete") => void;
    onOpen: () => void;
    onDiscardAndOpen: () => void;
    onSaveAndOpen: () => void;
    onDuplicate: () => void;
    onExport: () => void;
    onDelete: () => void;
}

function LibraryRow({
    entry,
    current,
    modified,
    pending,
    onAsk,
    onCancel,
    onOpen,
    onDiscardAndOpen,
    onSaveAndOpen,
    onDuplicate,
    onExport,
    onDelete,
}: LibraryRowProps) {
    const messages = useMessages();
    const m = messages.library;
    const nameId = useId();
    const [first] = entry.collection.scenarios;
    const scenarios = entry.collection.scenarios.length;
    /** Every button names its collection as its description, so a screen reader can tell the rows apart. */
    const row = { "aria-describedby": nameId };
    return (
        <>
            <div className="library-main">
                <span className="library-name" id={nameId}>
                    {entry.collection.name}
                </span>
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
                        <button type="button" className="btn" aria-describedby={nameId} onClick={onDiscardAndOpen}>
                            {m.discardAndOpen}
                        </button>
                        <button type="button" className="btn primary" aria-describedby={nameId} onClick={onSaveAndOpen}>
                            {m.saveAndOpen}
                        </button>
                        <button type="button" className="btn" aria-describedby={nameId} autoFocus onClick={() => onCancel("open")}>
                            {m.cancel}
                        </button>
                    </>
                )}
                {pending === "delete" && (
                    <>
                        <button type="button" className="btn" aria-describedby={nameId} onClick={onDelete}>
                            {m.confirmDelete}
                        </button>
                        <button type="button" className="btn" aria-describedby={nameId} autoFocus onClick={() => onCancel("delete")}>
                            {m.cancel}
                        </button>
                    </>
                )}
                {pending === null && (
                    <>
                        <button type="button" className="btn" {...row} data-focus={`open:${entry.id}`} onClick={onOpen}>
                            {m.open}
                        </button>
                        <button type="button" className="btn" {...row} onClick={onDuplicate}>
                            {m.duplicate}
                        </button>
                        <button type="button" className="btn" {...row} onClick={onExport}>
                            {m.export}
                        </button>
                        <button type="button" className="btn" {...row} data-focus={`delete:${entry.id}`} onClick={() => onAsk("delete")}>
                            {m.delete}
                        </button>
                    </>
                )}
            </div>
        </>
    );
}
