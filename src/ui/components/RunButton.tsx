import { useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import type { RunStore } from "../../app/runStore";
import { runPrefixOf } from "../../core/generate";
import { REQUESTS_PER_WINDOW } from "../../core/run";
import { MANY_RECORDS_WARNING_THRESHOLD, planWarnings, recordTotals, totalRecords } from "../../core/plan";
import type { Clipboard, EnvironmentInfo } from "../../core/ports";
import { recordNames } from "../recordNames";
import { runBlocker } from "../runBlocker";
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
    /** How many problems the plan has; a run needs none. */
    problems: number;
    /** False while the metadata of the cards on the canvas is still loading. */
    loaded: boolean;
    clipboard: Clipboard;
    onStarted: () => void;
    /** Called when the button is pressed although the plan has problems, so the problems can be shown. */
    onShowProblems: () => void;
}

/** A large card lists only its first records; the run creates all of them. */
const LISTED_RECORDS = 100;

/**
 * "Start run" and the confirmation before anything is written: which environment, how many
 * records per card (an alias comes with its table). A card expands to the names of its records.
 * Cancel gets the focus when the dialog opens, so Enter alone never writes to an environment.
 */
export function RunButton({ plan, run, environment, labels, displayName, problems, loaded, clipboard, onStarted, onShowProblems }: RunButtonProps) {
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
    const manyRecords = planWarnings(scenario).length > 0;
    const [before, after] = m.run.confirmBody(total);
    // Cheap (at most 100 records per card), so every card is computed when the dialog opens, not when it expands.
    const names = useMemo(() => (open ? recordNames(scenario, tables, seed, LISTED_RECORDS) : new Map<string, string[]>()), [open, scenario, tables, seed]);
    const toggle = (id: string) =>
        setExpanded((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });
    // Worked out when the dialog opens; the plan cannot change while it is open.
    const estimate = useMemo(() => (open ? run.getState().estimate() : null), [open, run]);
    const estimateLabel = useId();
    const reasonId = useId();
    const automation = useStore(run, (s) => s.automation);
    const [skipPlugins, setSkipPlugins] = useState(false);
    const skipHint = useId();
    const [runAs, setRunAs] = useState("");
    const runAsHint = useId();
    const [prefixCopy, setPrefixCopy] = useState<"idle" | "copied" | "failed">("idle");
    const prefix = runPrefixOf(seed);
    // Why the button does nothing, in the order the user can fix it.
    const blocker = runBlocker({ running, connected: environment !== null, cards: scenario.nodes.length, loaded, problems, records: total });
    const blocked = blocker === null ? null : blocker === "problems" ? m.run.blocked.problems(problems) : m.run.blocked[blocker];

    const openDialog = () => {
        // Render the content first, so Cancel exists to be focused. showModal would focus the first
        // card in the list, which is not the safe choice.
        flushSync(() => setOpen(true));
        void run.getState().checkAutomation();
        dialog.current?.showModal();
        cancel.current?.focus();
    };

    const onClose = () => {
        setOpen(false);
        setExpanded(new Set());
        setPrefixCopy("idle");
        const confirmed = dialog.current?.returnValue === "run";
        if (dialog.current) dialog.current.returnValue = "";
        const skip = skipPlugins;
        const runAsName = runAs.trim();
        setSkipPlugins(false);
        setRunAs("");
        if (!confirmed) return;
        void run
            .getState()
            .start({ skipPlugins: skip, ...(runAsName ? { runAs: runAsName } : {}), ...(environment ? { environmentUrl: environment.url } : {}) });
        onStarted();
    };

    return (
        <>
            <span className="run-start">
                {/* aria-disabled keeps the button focusable, so the reason is reachable by keyboard and screen reader. */}
                <button
                    type="button"
                    className="btn primary"
                    aria-disabled={blocked !== null}
                    aria-describedby={blocked ? reasonId : undefined}
                    onClick={() => {
                        if (blocked === null) openDialog();
                        else if (problems > 0 && loaded && !running) onShowProblems();
                    }}
                >
                    <Icon name="play" size={12} />
                    {m.run.start}
                </button>
                {blocked && (
                    <span id={reasonId} className="run-reason" role="tooltip">
                        {blocked}
                    </span>
                )}
            </span>
            <dialog ref={dialog} className="confirm" aria-labelledby="run-confirm-title" onClose={onClose}>
                {open && (
                    <>
                        <h1 id="run-confirm-title">{m.run.confirmTitle}</h1>
                        <p>
                            {before}
                            <strong>{environment?.name}</strong>
                            {after}
                        </p>
                        {manyRecords && (
                            <p className="confirm-warning">
                                <Icon name="alert" size={14} />
                                <span>{m.run.manyRecords(total, MANY_RECORDS_WARNING_THRESHOLD)}</span>
                            </p>
                        )}
                        {estimate && (
                            <div className="confirm-estimate" role="group" aria-labelledby={estimateLabel}>
                                <span id={estimateLabel} className="label">
                                    {m.run.estimateLabel}
                                </span>
                                <ul>
                                    <li>
                                        {m.run.estimateRequests(
                                            estimate.requests.total,
                                            estimate.requests.reads,
                                            estimate.requests.creates,
                                            estimate.requests.statusSteps,
                                            estimate.requests.links,
                                        )}
                                    </li>
                                    <li>{m.run.estimateTime(estimate.seconds)}</li>
                                    <li>{m.run.estimateAllowance(estimate.limitShare, REQUESTS_PER_WINDOW)}</li>
                                    <li>{m.run.estimateStorage(estimate.storageBytes)}</li>
                                </ul>
                                <span className="confirm-hint">{m.run.estimateHint}</span>
                            </div>
                        )}
                        {automation && automation.tables.length > 0 && (
                            <div className="confirm-warning confirm-automation">
                                <Icon name="alert" size={14} />
                                <div>
                                    <p>{m.run.automationWarning}</p>
                                    <ul>
                                        {automation.tables.map((t) => (
                                            <li key={t.table}>
                                                {displayName(t.table)}: {m.run.automationLine(t.plugins.length, t.workflows.length, t.flows.length)}
                                                <span className="confirm-hint"> ({[...t.plugins, ...t.workflows, ...t.flows].join(", ")})</span>
                                            </li>
                                        ))}
                                    </ul>
                                    {automation.tables.some((t) => t.plugins.length > 0) && (
                                        <div className="confirm-skip">
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={skipPlugins}
                                                    aria-describedby={skipHint}
                                                    onChange={(e) => setSkipPlugins(e.target.checked)}
                                                />
                                                {m.run.skipPlugins}
                                            </label>
                                            <span id={skipHint} className="confirm-hint">
                                                {m.run.skipPluginsHint}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {automation === null && <p className="confirm-hint">{m.run.automationChecking}</p>}
                        {automation?.incomplete && <p className="confirm-hint">{m.run.automationIncomplete}</p>}
                        <p className="confirm-env">
                            {environment?.stage && <span className="env-stage">{environment.stage}</span>}
                            <code className="confirm-url">{environment?.url}</code>
                        </p>
                        <div className="confirm-prefix">
                            <span className="label">{m.run.prefixLabel}</span>
                            <code>{prefix}</code>
                            <button
                                type="button"
                                className="btn"
                                onClick={() =>
                                    void clipboard.copyText(prefix).then(
                                        () => setPrefixCopy("copied"),
                                        () => setPrefixCopy("failed"),
                                    )
                                }
                            >
                                {prefixCopy === "copied" ? m.run.prefixCopied : prefixCopy === "failed" ? m.run.prefixCopyFailed : m.run.copyPrefix}
                            </button>
                            <span className="confirm-hint">{m.run.prefixHint}</span>
                        </div>
                        <div className="confirm-runas">
                            <label>
                                <span className="label">{m.run.runAsLabel}</span>
                                <input
                                    type="text"
                                    className="field-input"
                                    autoComplete="off"
                                    spellCheck={false}
                                    value={runAs}
                                    aria-describedby={runAsHint}
                                    onChange={(e) => setRunAs(e.target.value)}
                                />
                            </label>
                            <span id={runAsHint} className="confirm-hint">
                                {m.run.runAsHint}
                            </span>
                        </div>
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
                            {/* Until the check has answered the warning and the plug-in choice are not there yet, so the run waits for it. */}
                            <button type="button" className="btn primary" disabled={automation === null} onClick={() => dialog.current?.close("run")}>
                                {m.run.create}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
