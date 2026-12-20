import { useStore } from "zustand";
import type { LinkRef, PlanStore } from "../../app/planStore";
import type { PlanAssociation, PlanEdge } from "../../core/plan";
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
    const empty = useMessages().inspector.empty;
    const scenario = useStore(plan, (s) => s.scenario);
    if (link.kind === "lookup") {
        const edge = scenario.edges.find((e) => e.id === link.edgeId);
        return edge ? <LookupLink plan={plan} edge={edge} labels={labels} /> : <p className="inspector-note">{empty}</p>;
    }
    const association = scenario.associations?.find((a) => a.id === link.id);
    return association ? <AssociationLink plan={plan} association={association} labels={labels} /> : <p className="inspector-note">{empty}</p>;
}

function LookupLink({ plan, edge, labels }: { plan: PlanStore; edge: PlanEdge; labels: Record<string, string> }) {
    const t = useMessages().inspector.link;
    const scenario = useStore(plan, (s) => s.scenario);
    const tables = useStore(plan, (s) => s.tables);
    const from = scenario.nodes.find((n) => n.id === edge.from);
    const to = scenario.nodes.find((n) => n.id === edge.to);
    const lookup = tables[from?.table ?? ""]?.lookups.find((l) => l.column === edge.column)?.displayName ?? edge.column;
    const child = labels[edge.from] ?? from?.table ?? "";
    const parent = labels[edge.to] ?? to?.table ?? "";
    return (
        <LinkBody plan={plan} name={t.lookup(child, parent)} detail={lookup} remove={t.removeLookup}>
            {/* A lookup to an existing record has no "for each": there is only one record to point to. */}
            {!to?.existing && <LinkModeChoice plan={plan} scenario={scenario} edge={edge} child={child} parent={parent} labels={labels} />}
        </LinkBody>
    );
}

function AssociationLink({ plan, association, labels }: { plan: PlanStore; association: PlanAssociation; labels: Record<string, string> }) {
    const t = useMessages().inspector.link;
    const scenario = useStore(plan, (s) => s.scenario);
    const card = (nodeId: string) => labels[nodeId] ?? scenario.nodes.find((n) => n.id === nodeId)?.table ?? "";
    return (
        <LinkBody
            plan={plan}
            name={t.association(card(association.from), card(association.to))}
            detail={association.relationship}
            remove={t.removeAssociation}
        />
    );
}

function LinkBody({ plan, name, detail, remove, children }: { plan: PlanStore; name: string; detail: string; remove: string; children?: React.ReactNode }) {
    const t = useMessages().inspector.link;
    return (
        <div className="inspector-body">
            <div className="inspector-title">
                <div>
                    <p className="card-name">{name}</p>
                    <p className="card-logical">{detail}</p>
                </div>
                <button type="button" className="icon-btn" aria-label={remove} title={t.removeHint(remove)} onClick={() => plan.getState().removeLink()}>
                    <Icon name="close" size={14} />
                </button>
            </div>
            {children}
        </div>
    );
}
