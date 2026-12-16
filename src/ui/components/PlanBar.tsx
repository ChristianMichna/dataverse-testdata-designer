import { useMemo } from "react";
import { useStore } from "zustand";
import { buildPlan } from "../../core/plan";
import type { PlanStore } from "../../app/planStore";
import { PLAN_PROBLEM_TEXT } from "../planErrors";
import { DraftInput } from "./DraftInput";

/** The row under the header: collection name, plan size, import and export. */
export function PlanBar({ store }: { store: PlanStore }) {
    const name = useStore(store, (s) => s.name);
    const scenario = useStore(store, (s) => s.scenario);
    const cards = scenario.nodes.length;
    const links = scenario.edges.length;
    const records = useMemo(
        () =>
            buildPlan(scenario)
                .flat()
                .reduce((sum, step) => sum + step.total, 0),
        [scenario],
    );
    const problem = useStore(store, (s) => s.problem);
    const actions = store.getState();

    return (
        <div className="planbar">
            <DraftInput className="planbar-name" aria-label="Name der Collection" value={name} onCommit={(text) => actions.rename(text)} />
            <span className="planbar-size">
                {cards} {cards === 1 ? "Karte" : "Karten"} · {links} {links === 1 ? "Verweis" : "Verweise"} · {records}{" "}
                {records === 1 ? "Datensatz" : "Datensätze"}
            </span>
            {problem && (
                <p className="planbar-message" role="alert">
                    {PLAN_PROBLEM_TEXT[problem.code]}
                    {problem.detail && <code className="planbar-detail">{problem.detail}</code>}
                </p>
            )}
            <div className="planbar-actions">
                <button type="button" className="btn" onClick={() => void actions.importCollection()}>
                    Importieren
                </button>
                <button type="button" className="btn" onClick={() => void actions.exportCollection()}>
                    Exportieren
                </button>
            </div>
        </div>
    );
}
