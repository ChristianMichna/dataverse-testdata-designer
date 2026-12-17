import { useMemo, useRef } from "react";
import { useStore } from "zustand";
import { DATA_LOCALES, DEFAULT_LOCALE, MANY_RECORDS_WARNING_THRESHOLD, MAX_SCALE, planWarnings, totalRecords } from "../../core/plan";
import { Icon } from "./Icon";
import type { DeriveStore } from "../../app/deriveStore";
import type { LibraryStore } from "../../app/libraryStore";
import type { TableDetails } from "../../app/tableDetails";
import type { TableSummary } from "../../core/metadata";
import type { PlanStore } from "../../app/planStore";
import { useMessages } from "../i18n/useMessages";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { DeriveDialog } from "./DeriveDialog";
import { DraftInput } from "./DraftInput";
import { Select } from "./Select";

/** The row under the header: collection name, plan size, import and export. */
export function PlanBar({
    store,
    library,
    derive,
    details,
    catalog,
}: {
    store: PlanStore;
    library: LibraryStore;
    derive: DeriveStore;
    details: TableDetails;
    catalog: readonly TableSummary[];
}) {
    const m = useMessages();
    const name = useStore(store, (s) => s.name);
    const scenario = useStore(store, (s) => s.scenario);
    const cards = scenario.nodes.length;
    const links = scenario.edges.length;
    const records = useMemo(() => totalRecords(scenario), [scenario]);
    const tooMany = useMemo(() => planWarnings(scenario).length > 0, [scenario]);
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
            <Select
                className="planbar-locale"
                label={m.planBar.dataLocaleLabel}
                value={scenario.locale ?? DEFAULT_LOCALE}
                options={DATA_LOCALES.map((locale) => ({ value: locale, label: m.planBar.dataLocales[locale] }))}
                onChange={(locale) => actions.setLocale(locale)}
            />
            <label className="planbar-scale" title={m.planBar.scaleLabel}>
                <span aria-hidden="true">×</span>
                <DraftInput
                    type="number"
                    min={1}
                    max={MAX_SCALE}
                    aria-label={m.planBar.scaleLabel}
                    value={String(scenario.scale ?? 1)}
                    onCommit={(text) => actions.setScale(Number(text))}
                />
            </label>
            {/* More records than the warning limit: the numbers get a warning icon, a tooltip and a hidden "Warning" for screen readers, so colour is not the only sign. */}
            <span
                className={tooMany ? "planbar-size warn" : "planbar-size"}
                title={tooMany ? m.planBar.manyRecordsTitle(records, MANY_RECORDS_WARNING_THRESHOLD) : undefined}
            >
                {tooMany && (
                    <>
                        <Icon name="alert" size={14} />
                        <span className="visually-hidden">{m.planBar.warning}: </span>
                    </>
                )}
                {m.planBar.size(cards, links, records)}
            </span>
            {/* A dot keeps the numbers beside it readable at any width; the words stay for screen readers and the tooltip. */}
            {unsaved && (
                <span className="planbar-unsaved" title={m.planBar.unsaved}>
                    <span className="planbar-unsaved-dot" aria-hidden="true" />
                    <span className="visually-hidden">{m.planBar.unsaved}</span>
                </span>
            )}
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
                <DeriveDialog derive={derive} details={details} catalog={catalog} unsaved={unsaved} />
                <button type="button" className="btn" onClick={() => void actions.exportCollection()}>
                    {m.planBar.export}
                </button>
            </div>
            <dialog
                ref={dialog}
                className="confirm"
                aria-labelledby="import-confirm-title"
                onClose={() => {
                    const choice = dialog.current?.returnValue;
                    if (dialog.current) dialog.current.returnValue = "";
                    if (choice === "import") void actions.importCollection();
                    // Saving can fail (the library is full); the plan is then still the user's, so nothing is imported over it.
                    else if (choice === "save")
                        void library
                            .getState()
                            .saveCurrent()
                            .then(async (saved) => {
                                if (saved) await actions.importCollection();
                            });
                }}
            >
                <h1 id="import-confirm-title">{m.planBar.importTitle}</h1>
                <p>{m.planBar.importBody}</p>
                <div className="confirm-actions">
                    <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close("")}>
                        {m.library.cancel}
                    </button>
                    <button type="button" className="btn" onClick={() => dialog.current?.close("import")}>
                        {m.planBar.importDiscard}
                    </button>
                    <button type="button" className="btn primary" onClick={() => dialog.current?.close("save")}>
                        {m.planBar.saveAndImport}
                    </button>
                </div>
            </dialog>
        </div>
    );
}
