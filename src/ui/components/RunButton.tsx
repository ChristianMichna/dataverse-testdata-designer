import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import type { EnvironmentInfo } from "../../core/ports";
import { recordTotals } from "../../core/plan";
import { Icon } from "./Icon";

interface RunButtonProps {
    plan: PlanStore;
    run: RunStore;
    environment: EnvironmentInfo | null;
    /** Card labels by node id. */
    labels: Record<string, string>;
    /** False while the plan has problems or metadata is still loading. */
    ready: boolean;
    onStarted: () => void;
}

/**
 * "Lauf starten" and the confirmation before anything is written: which environment, how many
 * records per card. Abbrechen comes first and gets the focus, so Enter alone never writes to an environment.
 */
export function RunButton({ plan, run, environment, labels, ready, onStarted }: RunButtonProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    // The content exists only while the dialog is open, so the closed dialog adds no hidden text to the page.
    const [open, setOpen] = useState(false);
    const scenario = useStore(plan, (s) => s.scenario);
    const running = useStore(run, (s) => s.status === "running");
    const totals = recordTotals(scenario);
    const total = [...totals.values()].reduce((sum, n) => sum + n, 0);
    const disabled = !ready || !environment || total === 0 || running;

    const openDialog = () => {
        // Render the content first: showModal focuses the first button (Abbrechen), which must exist by then.
        flushSync(() => setOpen(true));
        dialog.current?.showModal();
    };

    const onClose = () => {
        setOpen(false);
        const confirmed = dialog.current?.returnValue === "run";
        if (dialog.current) dialog.current.returnValue = "";
        if (!confirmed) return;
        void run.getState().start();
        onStarted();
    };

    return (
        <>
            <button type="button" className="btn primary" disabled={disabled} onClick={openDialog}>
                <Icon name="play" size={12} />
                Lauf starten
            </button>
            <dialog ref={dialog} className="confirm" aria-labelledby="run-confirm-title" onClose={onClose}>
                {open && (
                    <>
                        <h1 id="run-confirm-title">Datensätze anlegen?</h1>
                        <p>
                            In <strong>{environment?.name}</strong> werden {total} {total === 1 ? "Datensatz" : "Datensätze"} angelegt.
                        </p>
                        <code className="confirm-url">{environment?.url}</code>
                        <ul className="confirm-cards">
                            {scenario.nodes.map((n) => (
                                <li key={n.id}>
                                    <span>{labels[n.id]}</span>
                                    <span className="count">{totals.get(n.id)}</span>
                                </li>
                            ))}
                        </ul>
                        <div className="confirm-actions">
                            <button type="button" className="btn" onClick={() => dialog.current?.close("")}>
                                Abbrechen
                            </button>
                            <button type="button" className="btn primary" onClick={() => dialog.current?.close("run")}>
                                Anlegen
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
