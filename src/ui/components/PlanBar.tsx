import { useMemo, useRef } from "react";
import { useStore } from "zustand";
import { totalRecords } from "../../core/plan";
import type { LibraryStore } from "../../app/libraryStore";
import type { PlanStore } from "../../app/planStore";
import { useMessages } from "../i18n/useMessages";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { DraftInput } from "./DraftInput";

/** The row under the header: collection name, plan size, import and export. */
export function PlanBar({ store, library }: { store: PlanStore; library: LibraryStore }) {
    const m = useMessages();
    const name = useStore(store, (s) => s.name);
    const scenario = useStore(store, (s) => s.scenario);
    const cards = scenario.nodes.length;
    const links = scenario.edges.length;
    const records = useMemo(() => totalRecords(scenario), [scenario]);
    const problem = useStore(store, (s) => s.problem);
    const libraryProblem = useStore(library, (s) => s.problem);
    const unsaved = useUnsavedChanges(library, store);
    const actions = store.getState();
    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);

    // An import replaces the plan on the canvas, so it asks first when that plan has unsaved changes.
    const startImport = () => {
        if (!unsaved) {
            void actions.importCollection();
            return;
        }
        dialog.current?.showModal();
        cancel.current?.focus();
    };

    return (
        <div className="planbar">
            <DraftInput className="planbar-name" aria-label={m.planBar.nameLabel} value={name} onCommit={(text) => actions.rename(text)} />
            <span className="planbar-size">{m.planBar.size(cards, links, records)}</span>
            {unsaved && <span className="planbar-unsaved">{m.planBar.unsaved}</span>}
            {libraryProblem && (
                <p className="planbar-message" role="alert">
                    {m.library.problems[libraryProblem.code](libraryProblem.detail)}
                </p>
            )}
            {problem && (
                <p className="planbar-message" role="alert">
                    {m.planProblems[problem.code]}
                    {problem.detail && <code className="planbar-detail">{problem.detail}</code>}
                </p>
            )}
            <div className="planbar-actions">
                <button type="button" className="btn" onClick={() => void library.getState().saveCurrent()}>
                    {m.planBar.save}
                </button>
                <button type="button" className="btn" onClick={startImport}>
                    {m.planBar.import}
                </button>
                <button type="button" className="btn" onClick={() => void actions.exportCollection()}>
                    {m.planBar.export}
                </button>
            </div>
            <dialog
                ref={dialog}
                className="confirm"
                aria-labelledby="import-confirm-title"
                onClose={() => {
                    const confirmed = dialog.current?.returnValue === "import";
                    if (dialog.current) dialog.current.returnValue = "";
                    if (confirmed) void actions.importCollection();
                }}
            >
                <h1 id="import-confirm-title">{m.planBar.importTitle}</h1>
                <p>{m.planBar.importBody}</p>
                <div className="confirm-actions">
                    <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close("")}>
                        {m.library.cancel}
                    </button>
                    <button type="button" className="btn primary" onClick={() => dialog.current?.close("import")}>
                        {m.planBar.importDiscard}
                    </button>
                </div>
            </dialog>
        </div>
    );
}
