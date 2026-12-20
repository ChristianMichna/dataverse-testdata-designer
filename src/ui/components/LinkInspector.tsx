import type { ReactNode } from "react";
import { useStore } from "zustand";
import type { LinkRef, PlanStore } from "../../app/planStore";
import { useMessages } from "../i18n/useMessages";
import { Icon } from "./Icon";
import { LinkModeChoice } from "./LinkModeChoice";

interface LinkInspectorProps {
    plan: PlanStore;
    link: LinkRef;
    /** Card labels by node id. */
    labels: Record<string, string>;
}

/** The link picked on the canvas: which cards it joins, and the way to take it off the plan (the Delete key does the same). */
export function LinkInspector({ plan, link, labels }: LinkInspectorProps) {
    const t = useMessages().inspector;
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const card = (nodeId: string) => labels[nodeId] ?? scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
    let head: { name: string; detail: string; remove: string } | null = null;
    let choice: ReactNode = null;
    if (link.kind === "lookup") {
        const edge = scenario.edges.find((e) => e.id === link.edgeId);
        if (edge) {
            const table = scenario.nodes.find((n) => n.id === edge.from)?.table ?? "";
            const lookup = tables[table]?.lookups.find((l) => l.column === edge.column)?.displayName ?? edge.column;
            head = { name: t.link.lookup(card(edge.from), card(edge.to)), detail: lookup, remove: t.link.removeLookup };
            // A lookup to an existing record has no "each": there is only one record to point to.
            if (!scenario.nodes.find((n) => n.id === edge.to)?.existing)
                choice = <LinkModeChoice plan={plan} scenario={scenario} edge={edge} child={card(edge.from)} parent={card(edge.to)} />;
        }
    } else {
        const association = scenario.associations?.find((a) => a.id === link.id);
        if (association)
            head = {
                name: t.link.association(card(association.from), card(association.to)),
                detail: association.relationship,
                remove: t.link.removeAssociation,
            };
    }
    if (!head) return <p className="inspector-note">{t.empty}</p>;
    return (
        <div className="inspector-body">
            <div className="inspector-title">
                <div>
                    <p className="card-name">{head.name}</p>
                    <p className="card-logical">{head.detail}</p>
                </div>
                <button
                    type="button"
                    className="icon-btn"
                    aria-label={head.remove}
                    title={t.link.removeHint(head.remove)}
                    onClick={() => plan.getState().removeLink()}
                >
                    <Icon name="close" size={14} />
                </button>
            </div>
            {choice}
        </div>
    );
}
