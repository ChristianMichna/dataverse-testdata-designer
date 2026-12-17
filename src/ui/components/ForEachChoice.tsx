import { useId } from "react";
import type { PlanStore } from "../../app/planStore";
import type { PlanNode } from "../../core/plan";
import type { ForEachModel } from "../cardModel";
import { useMessages } from "../i18n/useMessages";

interface ForEachChoiceProps {
    plan: PlanStore;
    node: PlanNode;
    model: ForEachModel;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/**
 * "Created for each": which of the card's bound lookups multiply its records. Every option shows what the card
 * would create in total if it were switched; the result line says how the number comes about. Nothing ticked
 * means a fixed count. The lookups that are not ticked spread their records across the card's records in turn.
 */
export function ForEachChoice({ plan, node, model, labels }: ForEachChoiceProps) {
    const m = useMessages().card;
    const hint = useId();
    const label = (nodeId: string) => labels[nodeId] ?? "";
    const chosen = model.options.filter((o) => o.checked).map((o) => o.edge.column);
    const parents = model.parents.map((p) => ({ label: label(p.nodeId), total: p.total }));
    return (
        <fieldset className="inspector-foreach" aria-describedby={hint}>
            <legend>{m.forEachLabel}</legend>
            <p id={hint} className="inspector-hint">
                {m.forEachHint}
            </p>
            {model.options.map((option) => {
                const ifSwitched = `${hint}-${option.edge.column}`;
                return (
                    <div key={option.edge.column} className="foreach-option">
                        <label>
                            <input
                                type="checkbox"
                                checked={option.checked}
                                aria-describedby={option.totalIfSwitched !== null ? ifSwitched : undefined}
                                onChange={() =>
                                    plan
                                        .getState()
                                        .setMultipliers(
                                            node.id,
                                            option.checked ? chosen.filter((c) => c !== option.edge.column) : [...chosen, option.edge.column],
                                        )
                                }
                            />
                            <span className="foreach-name">{m.forEachOption(label(option.edge.to), option.lookup)}</span>
                        </label>
                        {option.totalIfSwitched !== null && (
                            <span id={ifSwitched} className="foreach-if">
                                {m.forEachIf(option.totalIfSwitched, option.truncatedIfSwitched)}
                            </span>
                        )}
                    </div>
                );
            })}
            <p className="foreach-result" role="status">
                <span className="label">{m.forEachResultLabel}</span>{" "}
                {parents.length === 0
                    ? m.forEachResultNone(model.total)
                    : m.forEachResult(parents, node.count, model.combinations, model.total, model.shared.length > 0, model.truncated)}
            </p>
            {model.shared.length > 0 && model.parents.length > 1 && <p className="inspector-hint">{m.forEachShared(model.shared.map(label))}</p>}
        </fieldset>
    );
}
