import { useState } from "react";
import { useStore } from "zustand";
import type { RunLogStore } from "../../app/runLogStore";
import { recordLink, type RunLogEntry } from "../../core/run";
import { cardLabels } from "../cardLabels";
import { useMessages } from "../i18n/useMessages";
import { Icon } from "./Icon";

interface RunLogPanelProps {
    log: RunLogStore;
    tableName: (table: string) => string;
}

/**
 * The tab "Letzte Läufe": every run with the records it created per card, each with a link to its
 * form in the environment the run wrote to. The newest run starts open, older ones open on request.
 */
export function RunLogPanel({ log, tableName }: RunLogPanelProps) {
    const m = useMessages();
    const entries = useStore(log, (s) => s.entries);
    const saveError = useStore(log, (s) => s.saveError);
    /** Runs the user opened or closed; every other run follows the default (only the newest is open). */
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    if (entries.length === 0 && !saveError) return <p className="dock-note">{m.runLog.empty}</p>;

    return (
        <div className="fields-scroll">
            {saveError && (
                <p className="dock-note" role="alert">
                    {m.runLog.saveFailed(saveError)}
                </p>
            )}
            <ul className="runlog" role="list" aria-label={m.runLog.listLabel}>
                {entries.map((entry, index) => {
                    const open = toggled[entry.runId] ?? index === 0;
                    return (
                        <li key={entry.runId}>
                            <RunLogHead entry={entry} open={open} onToggle={() => setToggled({ ...toggled, [entry.runId]: !open })} />
                            {open && <RunLogBody entry={entry} tableName={tableName} />}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function RunLogHead({ entry, open, onToggle }: { entry: RunLogEntry; open: boolean; onToggle: () => void }) {
    const m = useMessages().runLog;
    const problems = [...(entry.failed > 0 ? [m.failed(entry.failed)] : []), ...(entry.skipped > 0 ? [m.skipped(entry.skipped)] : [])];
    return (
        <button type="button" className="runlog-head" aria-expanded={open} onClick={onToggle}>
            <span className="runlog-id">{m.title(entry.runId)}</span>
            <span>{m.time(new Date(entry.at))}</span>
            <span>{entry.environment?.name ?? m.unknownEnvironment}</span>
            <span>{m.created(entry.created)}</span>
            {(problems.length > 0 || entry.outcome !== "done") && (
                <span className="runlog-trouble">
                    <Icon name="alert" size={14} />
                    {[...(entry.outcome === "done" ? [] : [m.outcomes[entry.outcome]]), ...problems].join(" · ")}
                </span>
            )}
        </button>
    );
}

function RunLogBody({ entry, tableName }: { entry: RunLogEntry; tableName: (table: string) => string }) {
    const messages = useMessages();
    const m = messages.runLog;
    const labels = cardLabels({ nodes: entry.cards.map((c) => ({ id: c.nodeId, table: c.table, alias: c.alias })) }, tableName);
    const failures = entry.cards.flatMap((card) =>
        card.failed.map((f) => ({ key: `${card.nodeId}#${String(f.number)}`, text: `${labels[card.nodeId] ?? card.table} ${String(f.number)}: `, failure: f })),
    );
    return (
        <div className="runlog-body">
            {entry.error && (
                <p role="status" className="runlog-note">
                    <Icon name="alert" size={14} />
                    {m.interrupted(entry.error)}
                </p>
            )}
            {failures.length > 0 && (
                <ul className="problems" role="list" aria-label={messages.run.failuresLabel}>
                    {failures.map(({ key, text, failure }) => (
                        <li key={key} className="problem static">
                            <Icon name="alert" size={14} />
                            <span>
                                <span className="problem-card">{text}</span>
                                {failure.id ? messages.run.statusNotSet(failure.message) : failure.message}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            {entry.cards
                .filter((card) => card.createdCount > 0)
                .map((card) => (
                    <section key={card.nodeId} className="runlog-card">
                        <h3>
                            {labels[card.nodeId] ?? card.table} <span className="count">{card.createdCount}</span>
                            {card.status && <span className="runlog-status">{m.status(card.status)}</span>}
                        </h3>
                        <ul role="list" aria-label={labels[card.nodeId] ?? card.table}>
                            {card.created.map((record) => {
                                const name = record.name ?? `${labels[card.nodeId] ?? card.table} ${String(record.number)}`;
                                return (
                                    <li key={record.id}>
                                        {entry.environment ? (
                                            <a
                                                href={recordLink(entry.environment.url, card.table, record.id)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                aria-label={m.openRecord(name)}
                                            >
                                                {name}
                                            </a>
                                        ) : (
                                            <span>{name}</span>
                                        )}
                                        <code>{record.id}</code>
                                    </li>
                                );
                            })}
                            {card.createdCount > card.created.length && <li className="runlog-more">{m.more(card.createdCount - card.created.length)}</li>}
                        </ul>
                    </section>
                ))}
        </div>
    );
}
