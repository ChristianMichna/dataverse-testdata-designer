import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { PLAN_PROBLEM_TEXT } from "../planErrors";

/** The row under the header: collection name, plan size, import and export. */
export function PlanBar({ store }: { store: PlanStore }) {
    const name = useStore(store, (s) => s.name);
    const cards = useStore(store, (s) => s.scenario.nodes.length);
    const links = useStore(store, (s) => s.scenario.edges.length);
    const problem = useStore(store, (s) => s.problem);
    const actions = store.getState();

    return (
        <div className="planbar">
            <input
                key={name}
                className="planbar-name"
                aria-label="Name der Collection"
                defaultValue={name}
                onBlur={(e) => actions.rename(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                }}
            />
            <span className="planbar-size">
                {cards} {cards === 1 ? "Karte" : "Karten"} · {links} {links === 1 ? "Verweis" : "Verweise"}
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
