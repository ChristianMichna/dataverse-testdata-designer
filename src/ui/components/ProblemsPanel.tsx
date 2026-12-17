import { MANY_RECORDS_WARNING_THRESHOLD, type Issue, type PlanWarning } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";
import { issueText } from "../issueText";
import { Icon } from "./Icon";

interface ProblemsPanelProps {
    issues: Issue[];
    /** Things worth knowing that do not stop a run; listed after the problems. */
    warnings: PlanWarning[];
    /** Card labels by node id. */
    labels: Record<string, string>;
    /** Display name of a column of a card's table, falling back to the logical name. */
    columnName: (nodeId: string, column: string) => string;
    onSelect: (nodeId: string) => void;
}

/** The problems tab: everything that would make a run fail, each one leading to its card, then the warnings, which never stop a run. */
export function ProblemsPanel({ issues, warnings, labels, columnName, onSelect }: ProblemsPanelProps) {
    const m = useMessages();
    if (issues.length === 0 && warnings.length === 0) return <p className="dock-note">{m.problems.none}</p>;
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
            {warnings.map((warning) => (
                <li key={warning.code}>
                    <p className="problem static warning">
                        <Icon name="alert" size={14} />
                        <span className="problem-card">{m.problems.warningTag}:</span>{" "}
                        {m.problems.warnings[warning.code](warning.records, MANY_RECORDS_WARNING_THRESHOLD)}
                    </p>
                </li>
            ))}
        </ul>
    );
}
