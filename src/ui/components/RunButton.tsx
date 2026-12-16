import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import type { EnvironmentInfo } from "../../core/ports";
import { recordTotals, totalRecords } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";
import { Icon } from "./Icon";

interface RunButtonProps {
    plan: PlanStore;
    run: RunStore;
    environment: EnvironmentInfo | null;
    /** Card labels by node id. */
    labels: Record<string, string>;
    /** The table's display name, shown next to an alias so the confirmation says what gets created. */
    displayName: (table: string) => string;
    /** False while the plan has problems or metadata is still loading. */
    ready: boolean;
    onStarted: () => void;
}

/**
 * "Start run" and the confirmation before anything is written: which environment, how many
 * records per card (an alias comes with its table). Cancel comes first and gets the focus, so Enter alone never writes to an environment.
 */
export function RunButton({ plan, run, environment, labels, displayName, ready, onStarted }: RunButtonProps) {
    const m = useMessages();
    const dialog = useRef<HTMLDialogElement>(null);
    // The content exists only while the dialog is open, so the closed dialog adds no hidden text to the page.
    const [open, setOpen] = useState(false);
    const scenario = useStore(plan, (s) => s.scenario);
    const running = useStore(run, (s) => s.status === "running");
    const totals = recordTotals(scenario);
    const total = totalRecords(scenario);
    const [before, after] = m.run.confirmBody(total);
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
                {m.run.start}
            </button>
            <dialog ref={dialog} className="confirm" aria-labelledby="run-confirm-title" onClose={onClose}>
                {open && (
                    <>
                        <h1 id="run-confirm-title">{m.run.confirmTitle}</h1>
                        <p>
                            {before}
                            <strong>{environment?.name}</strong>
                            {after}
                        </p>
                        <code className="confirm-url">{environment?.url}</code>
                        <ul className="confirm-cards">
                            {scenario.nodes.map((n) => (
                                <li key={n.id}>
                                    <span>{n.alias ? `${labels[n.id] ?? n.alias} (${displayName(n.table)})` : labels[n.id]}</span>
                                    <span className="count">{totals.get(n.id)}</span>
                                </li>
                            ))}
                        </ul>
                        <div className="confirm-actions">
                            <button type="button" className="btn" onClick={() => dialog.current?.close("")}>
                                {m.run.cancel}
                            </button>
                            <button type="button" className="btn primary" onClick={() => dialog.current?.close("run")}>
                                {m.run.create}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
