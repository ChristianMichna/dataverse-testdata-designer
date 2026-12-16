import type { Issue } from "../../core/plan";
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
    if (issues.length === 0) return <p className="dock-note">Keine Probleme. Der Plan kann laufen.</p>;
    return (
        <ul className="problems" aria-label="Probleme">
            {issues.map((issue) => (
                <li key={`${issue.nodeId}|${issue.code}|${issue.column ?? ""}`}>
                    <button type="button" className="problem" onClick={() => onSelect(issue.nodeId)}>
                        <Icon name="alert" size={14} />
                        <span className="problem-card">{labels[issue.nodeId]}:</span>{" "}
                        {issueText(issue, issue.column ? columnName(issue.nodeId, issue.column) : "")}
                    </button>
                </li>
            ))}
        </ul>
    );
}
