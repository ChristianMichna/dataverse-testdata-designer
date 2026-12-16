import { useState } from "react";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { PLAN_ERROR_TEXT } from "../planErrors";

/** The row under the header: collection name, plan size, import and export. */
export function PlanBar({ store }: { store: PlanStore }) {
    const { name, scenario, problem } = useStore(store);
    const actions = store.getState();
    const [importError, setImportError] = useState<string | null>(null);
    const message = importError ?? (problem ? PLAN_ERROR_TEXT[problem] : null);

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
                {scenario.nodes.length} Karten · {scenario.edges.length} Verweise
            </span>
            {message && (
                <p className="planbar-message" role="alert">
                    {message}
                </p>
            )}
            <div className="planbar-actions">
                <button
                    type="button"
                    className="btn"
                    onClick={() =>
                        void actions.importCollection().then((result) => {
                            setImportError(result.ok || result.error === null ? null : `Die Datei ist keine gültige Collection: ${result.error}`);
                        })
                    }
                >
                    Importieren
                </button>
                <button type="button" className="btn" onClick={() => void actions.exportCollection()}>
                    Exportieren
                </button>
            </div>
        </div>
    );
}
