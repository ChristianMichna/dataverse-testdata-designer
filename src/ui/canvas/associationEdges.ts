import type { Edge } from "@xyflow/react";
import type { PlanAssociation, Scenario } from "../../core/plan";

/** How far the labels of several links between the same two cards sit apart. */
const LABEL_STEP = 18;

/**
 * The many-to-many links of a plan as canvas edges. A link has no direction of its own, so it is drawn like a lookup: out
 * of the left port of the card on the right into the right port of the card on the left. A card for an existing record has
 * no left port, so the other card takes that part; a link between two such cards is not drawn.
 */
export function associationEdges(scenario: Scenario, label: (link: PlanAssociation) => string): Edge[] {
    const links = scenario.associations ?? [];
    const pairOf = (a: PlanAssociation) => [a.from, a.to].sort().join("|");
    return links.flatMap((link, index) => {
        const from = scenario.nodes.find((n) => n.id === link.from);
        const to = scenario.nodes.find((n) => n.id === link.to);
        if (!from || !to) return [];
        const [left, right] = from.position.x <= to.position.x ? [from, to] : [to, from];
        const [source, target] = right.existing ? [left, right] : [right, left];
        if (source.existing) return [];
        const group = links.filter((o) => pairOf(o) === pairOf(link));
        return [
            {
                id: `association-${link.id}`,
                source: source.id,
                target: target.id,
                sourceHandle: "out",
                targetHandle: "in",
                type: "link",
                data: { lane: index, labelShift: (group.indexOf(link) - (group.length - 1) / 2) * LABEL_STEP },
                interactionWidth: 24,
                label: label(link),
                className: "edge-association",
            },
        ];
    });
}
