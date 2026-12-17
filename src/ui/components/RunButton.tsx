import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import type { EnvironmentInfo } from "../../core/ports";
import { recordTotals, totalRecords } from "../../core/plan";
import { recordNames } from "../recordNames";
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

/** A large card lists only its first records; the run creates all of them. */
const LISTED_RECORDS = 100;

/**
 * "Start run" and the confirmation before anything is written: which environment, how many
 * records per card (an alias comes with its table). A card expands to the names of its records.
 * Cancel gets the focus when the dialog opens, so Enter alone never writes to an environment.
 */
export function RunButton({ plan, run, environment, labels, displayName, ready, onStarted }: RunButtonProps) {
    const m = useMessages();
    const dialog = useRef<HTMLDialogElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    // The content exists only while the dialog is open, so the closed dialog adds no hidden text to the page.
    const [open, setOpen] = useState(false);
    const scenario = useStore(plan, (s) => s.scenario);
    const running = useStore(run, (s) => s.status === "running");
    const totals = recordTotals(scenario);
    const tables = useStore(plan, (s) => s.tables);
    const seed = useStore(plan, (s) => s.seed);
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const total = totalRecords(scenario);
    const [before, after] = m.run.confirmBody(total);
    // Cheap (at most 100 records per card), so every card is computed when the dialog opens, not when it expands.
    const names = useMemo(() => (open ? recordNames(scenario, tables, seed, LISTED_RECORDS) : new Map<string, string[]>()), [open, scenario, tables, seed]);
    const toggle = (id: string) =>
        setExpanded((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });
    const disabled = !ready || !environment || total === 0 || running;

    const openDialog = () => {
        // Render the content first, so Cancel exists to be focused. showModal would focus the first
        // card in the list, which is not the safe choice.
        flushSync(() => setOpen(true));
        dialog.current?.showModal();
        cancel.current?.focus();
    };

    const onClose = () => {
        setOpen(false);
        setExpanded(new Set());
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
                            {scenario.nodes.map((n) => {
                                const count = totals.get(n.id) ?? 0;
                                const listed = names.get(n.id);
                                const isOpen = expanded.has(n.id);
                                const label = n.alias ? `${labels[n.id]} (${displayName(n.table)})` : labels[n.id];
                                const row = (
                                    <>
                                        <span>{label}</span>
                                        <span className="count">{n.existing ? m.run.existing : count}</span>
                                    </>
                                );
                                return (
                                    <li key={n.id}>
                                        {listed ? (
                                            <button type="button" className="confirm-card" aria-expanded={isOpen} onClick={() => toggle(n.id)}>
                                                <Icon name="chevron" size={12} />
                                                {row}
                                            </button>
                                        ) : (
                                            <div className="confirm-card">{row}</div>
                                        )}
                                        {listed && isOpen && (
                                            <ol className="confirm-records">
                                                {/* Names can repeat (a fixed or patterned prefix column), so the position is the key. */}
                                                {listed.map((name, index) => (
                                                    <li key={index}>{name}</li>
                                                ))}
                                                {count > LISTED_RECORDS && <li className="more">{m.run.more(count - LISTED_RECORDS)}</li>}
                                            </ol>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                        <div className="confirm-actions">
                            <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close("")}>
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
