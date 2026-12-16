import type { Issue } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";
import { issueText } from "../issueText";
import { Icon } from "./Icon";

interface ProblemsPanelProps {
    issues: Issue[];
    /** Card labels by node id. */
    labels: Record<string, string>;
    /** Display name of a column of a card's table, falling back to the logical name. */
    columnName: (nodeId: string, column: string) => string;
    onSelect: (nodeId: string) => void;
}

/** The problems tab: everything that would make a run fail, each one leading to its card. */
export function ProblemsPanel({ issues, labels, columnName, onSelect }: ProblemsPanelProps) {
    const m = useMessages();
    if (issues.length === 0) return <p className="dock-note">{m.problems.none}</p>;
    return (
        <ul className="problems" aria-label={m.problems.label}>
            {issues.map((issue) => (
                <li key={`${issue.nodeId}|${issue.code}|${issue.column ?? ""}`}>
                    <button type="button" className="problem" onClick={() => onSelect(issue.nodeId)}>
                        <Icon name="alert" size={14} />
                        <span className="problem-card">{labels[issue.nodeId]}:</span>{" "}
                        {issueText(issue, issue.column ? columnName(issue.nodeId, issue.column) : "", m)}
                    </button>
                </li>
            ))}
        </ul>
    );
}
