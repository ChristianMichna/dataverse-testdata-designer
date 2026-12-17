import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import { findableColumns, type DeriveStore } from "../../app/deriveStore";
import type { TableDetails } from "../../app/tableDetails";
import type { ColumnInfo, TableSummary } from "../../core/metadata";
import { useMessages } from "../i18n/useMessages";
import { Select } from "./Select";

interface DeriveDialogProps {
    derive: DeriveStore;
    details: TableDetails;
    catalog: readonly TableSummary[];
    /** The plan on the canvas has changes that are not saved; the plan from the record replaces it. */
    unsaved: boolean;
}

/** The button "From a record" and its dialog: which table, which column and value find the record, and whether to copy its parents. */
export function DeriveDialog({ derive, details, catalog, unsaved }: DeriveDialogProps) {
    const m = useMessages().derive;
    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [table, setTable] = useState("");
    const [columns, setColumns] = useState<ColumnInfo[]>([]);
    const [column, setColumn] = useState("");
    const [value, setValue] = useState("");
    const [copyParents, setCopyParents] = useState(false);
    const status = useStore(derive, (s) => s.status);
    const error = useStore(derive, (s) => s.error);

    useEffect(() => {
        if (!table) return;
        let current = true;
        void findableColumns(details, table).then((found) => {
            if (!current) return;
            setColumns(found);
            const primary = found.find((c) => c.isPrimaryName) ?? found[0];
            setColumn(primary?.logicalName ?? "");
        });
        return () => {
            current = false;
        };
    }, [table, details]);

    useEffect(() => {
        if (status === "done") dialog.current?.close();
    }, [status]);

    const show = () => {
        derive.getState().reset();
        flushSync(() => setOpen(true));
        dialog.current?.showModal();
        cancel.current?.focus();
    };
    const picked = columns.find((c) => c.logicalName === column);
    /** A number column takes a number, yes/no takes the words, everything else the text as typed. */
    const typed =
        picked?.type === "boolean"
            ? value.trim().toLowerCase() === "true"
            : picked && ["integer", "bigint", "decimal", "double", "money"].includes(picked.type)
              ? Number(value)
              : value;
    const ready = table !== "" && column !== "" && value.trim() !== "" && status !== "running";

    return (
        <>
            <button type="button" className="btn" onClick={show}>
                {m.open}
            </button>
            <dialog ref={dialog} className="confirm derive" aria-labelledby="derive-title" onClose={() => setOpen(false)}>
                {open && (
                    <>
                        <h1 id="derive-title">{m.title}</h1>
                        <p>{m.intro}</p>
                        {unsaved && <p className="confirm-warning">{m.unsaved}</p>}
                        <div className="derive-form">
                            <Select
                                label={m.table}
                                value={table}
                                options={[
                                    { value: "", label: m.pickTable },
                                    ...catalog.map((t) => ({ value: t.logicalName, label: `${t.displayName} (${t.logicalName})` })),
                                ]}
                                onChange={setTable}
                            />
                            <Select
                                label={m.column}
                                value={column}
                                options={columns.map((c) => ({ value: c.logicalName, label: `${c.displayName} (${c.logicalName})` }))}
                                onChange={setColumn}
                            />
                            <label>
                                <span className="label">{m.value}</span>
                                <input
                                    type="text"
                                    className="field-input"
                                    autoComplete="off"
                                    spellCheck={false}
                                    value={value}
                                    onChange={(e) => setValue(e.target.value)}
                                />
                            </label>
                            <label className="derive-copy">
                                <input type="checkbox" checked={copyParents} onChange={(e) => setCopyParents(e.target.checked)} />
                                {m.copyParents}
                            </label>
                        </div>
                        {status === "failed" && error && <p role="alert">{error}</p>}
                        <div className="confirm-actions">
                            <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close()}>
                                {m.cancel}
                            </button>
                            <button
                                type="button"
                                className="btn primary"
                                aria-disabled={!ready}
                                onClick={() => ready && void derive.getState().derive({ table, column, value: typed, copyParents })}
                            >
                                {status === "running" ? m.running : m.derive}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
