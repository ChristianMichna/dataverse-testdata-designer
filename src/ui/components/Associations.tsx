import { useStore } from "zustand";
import type { PlanStore } from "../../app/planStore";
import { associationChoices, associationsOf, type PlanAssociation } from "../../core/plan";
import { useMessages } from "../i18n/useMessages";
import { Icon } from "./Icon";
import { Select } from "./Select";

interface AssociationsProps {
    plan: PlanStore;
    /** The selected card. */
    nodeId: string;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

const MODES: readonly PlanAssociation["mode"][] = ["all", "turn"];

/**
 * The many-to-many links of a card: the ones it has, with how their records are joined, and a list of the
 * cards its table's relationships reach. Nothing is shown for a table without such relationships.
 */
export function Associations({ plan, nodeId, labels }: AssociationsProps) {
    const m = useMessages().associations;
    const scenario = useStore(plan, (s) => s.scenario);
    const node = scenario.nodes.find((n) => n.id === nodeId);
    const table = useStore(plan, (s) => (node ? s.tables[node.table] : undefined));
    const links = associationsOf(scenario, nodeId);
    const choices = associationChoices(scenario, nodeId, table);
    if (links.length === 0 && choices.length === 0) return null;
    const state = plan.getState();
    return (
        <>
            <h3 className="inspector-section">{m.section}</h3>
            {links.length > 0 && (
                <ul className="inspector-list" aria-label={m.section}>
                    {links.map((link) => {
                        const otherId = link.from === nodeId ? link.to : link.from;
                        const other = labels[otherId] ?? otherId;
                        return (
                            <li key={link.id} className="inspector-item">
                                <span className="inspector-name" title={link.relationship}>
                                    {other}
                                </span>
                                <Select
                                    className="field-input"
                                    label={m.modeLabel(other)}
                                    value={link.mode}
                                    options={MODES.map((mode) => ({ value: mode, label: m.modes[mode] }))}
                                    onChange={(mode) => state.setAssociationMode(link.id, mode === "turn" ? "turn" : "all")}
                                />
                                <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label={m.remove(other)}
                                    title={m.remove(other)}
                                    onClick={() => state.disassociate(link.id)}
                                >
                                    <Icon name="close" size={12} />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {choices.length > 0 && (
                <Select
                    className="card-add"
                    label={m.add}
                    value=""
                    options={[
                        { value: "", label: m.addPlaceholder },
                        ...choices.map(({ relationship, other }) => ({
                            value: `${relationship}|${other.id}`,
                            label: `${labels[other.id] ?? other.table} (${relationship})`,
                        })),
                    ]}
                    onChange={(choice) => {
                        const [relationship = "", to = ""] = choice.split("|");
                        if (relationship && to) state.associate(nodeId, to, relationship);
                    }}
                />
            )}
        </>
    );
}
