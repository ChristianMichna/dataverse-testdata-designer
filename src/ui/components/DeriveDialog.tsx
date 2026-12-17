import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { DeriveStore } from "../../app/deriveStore";
import type { TableDetails } from "../../app/tableDetails";
import { parseSearchValue, type DeriveFailure } from "../../core/derive";
import type { ColumnInfo, TableSummary } from "../../core/metadata";
import { canFindBy } from "../../core/plan";
import type { Messages } from "../i18n/en";
import { useMessages } from "../i18n/useMessages";
import { Select } from "./Select";

function failureText(failure: DeriveFailure, m: Messages["derive"]): string {
    switch (failure.kind) {
        case "column":
            return m.failures.column(failure.column);
        case "notFound":
            return m.failures.notFound(failure.table, failure.column, failure.value);
        case "ambiguous":
            return m.failures.ambiguous(failure.table, failure.column, failure.value);
    }
}

/** The values a choice or yes/no column can have, to pick from; null for a column whose value is typed. */
function fixedValuesOf(column: ColumnInfo): Array<{ value: string; label: string }> | null {
    if (column.type === "choice") return column.options.map((o) => ({ value: String(o.value), label: o.label }));
    if (column.type === "boolean")
        return [
            { value: "true", label: column.trueOption.label },
            { value: "false", label: column.falseOption.label },
        ];
    return null;
}

interface DeriveDialogProps {
    derive: DeriveStore;
    details: TableDetails;
    catalog: readonly TableSummary[];
    /** The plan on the canvas has changes that are not saved; the plan from the record replaces it. */
    unsaved: boolean;
    /** Filled with the function that opens the dialog, so the plan bar can put the button wherever it has room (or in a menu). */
    showRef: { current: (() => void) | null };
}

/** The dialog behind "From a record" (the button belongs to the plan bar): which table, which column and value find the record, and whether to copy its parents. */
export function DeriveDialog({ derive, details, catalog, unsaved, showRef }: DeriveDialogProps) {
    const m = useMessages().derive;
    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [table, setTable] = useState("");
    const [loaded, setLoaded] = useState<{ table: string; columns: ColumnInfo[] }>({ table: "", columns: [] });
    const [column, setColumn] = useState("");
    const [value, setValue] = useState("");
    const [copyParents, setCopyParents] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const status = useStore(derive, (s) => s.status);
    const error = useStore(derive, (s) => s.error);

    useEffect(() => {
        if (!table) return;
        let current = true;
        void details.get(table).then(
            (detail) => {
                if (!current) return;
                const found = detail.columns.filter(canFindBy);
                setLoaded({ table, columns: found });
                setColumn((found.find((c) => c.isPrimaryName) ?? found[0])?.logicalName ?? "");
                setValue("");
                setLoadError(null);
            },
            (error: unknown) => {
                if (current) setLoadError(error instanceof Error ? error.message : String(error));
            },
        );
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
    useEffect(() => {
        showRef.current = show;
        return () => {
            showRef.current = null;
        };
    });
    // A table not picked (or picked again) has no columns; the list of the last table is not shown for it.
    const columns = table !== "" && loaded.table === table ? loaded.columns : [];
    const picked = columns.find((c) => c.logicalName === column);
    const searchValue = picked ? parseSearchValue(picked, value) : null;
    const ready = searchValue !== null && status !== "running";
    const invalid = picked !== undefined && value.trim() !== "" && searchValue === null;
    const fixedValues = picked && fixedValuesOf(picked);

    return (
        <>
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
                            {fixedValues ? (
                                <Select label={m.value} value={value} options={[{ value: "", label: m.pickValue }, ...fixedValues]} onChange={setValue} />
                            ) : (
                                <label>
                                    <span className="label">{m.value}</span>
                                    <input
                                        type="text"
                                        className="field-input"
                                        autoComplete="off"
                                        spellCheck={false}
                                        aria-invalid={invalid}
                                        value={value}
                                        onChange={(e) => setValue(e.target.value)}
                                    />
                                    {invalid && <span className="derive-hint">{m.invalidValue}</span>}
                                </label>
                            )}
                            <label className="derive-copy">
                                <input type="checkbox" checked={copyParents} onChange={(e) => setCopyParents(e.target.checked)} />
                                {m.copyParents}
                            </label>
                        </div>
                        {loadError !== null && <p role="alert">{loadError}</p>}
                        {status === "failed" && error && <p role="alert">{error.kind === "message" ? error.text : failureText(error.failure, m)}</p>}
                        <div className="confirm-actions">
                            <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close()}>
                                {m.cancel}
                            </button>
                            <button
                                type="button"
                                className="btn primary"
                                aria-disabled={!ready}
                                onClick={() =>
                                    searchValue !== null &&
                                    status !== "running" &&
                                    void derive.getState().derive({ table, column, value: searchValue, copyParents })
                                }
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
