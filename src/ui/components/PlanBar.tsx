import { useMemo } from "react";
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
                <button type="button" className={unsaved ? "btn primary" : "btn"} onClick={() => void library.getState().saveCurrent()}>
                    {m.planBar.save}
                </button>
                <button type="button" className="btn" onClick={() => void actions.importCollection()}>
                    {m.planBar.import}
                </button>
                <button type="button" className="btn" onClick={() => void actions.exportCollection()}>
                    {m.planBar.export}
                </button>
            </div>
        </div>
    );
}
