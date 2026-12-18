/**
 * The plan an AI hands in. It is a collection scenario in a short form: ids, edge details,
 * positions and field settings may be left out and are completed here. Then the strict collection
 * reader checks the result, so an AI gets exactly the rules a user gets on import, with the path of
 * the first problem in the words of its own input.
 */
import { buildPlan, parseCollection, type Scenario } from "../plan";

type AgentPlanResult = { ok: true; name: string; scenario: Scenario } | { ok: false; error: string };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);

const DEFAULT_NAME = "AI plan";
const COLUMN_SPACING = 300;
const CANVAS_MARGIN = 40;
/**
 * What a card on the canvas needs in height: the card itself, each bound lookup row, and some air below.
 * Generous estimates of the card in src/ui/app.css (core cannot read it): a card with status and the
 * add-lookup and add-field selects is about 240 px, a lookup row 28 px.
 */
const CARD_HEIGHT = 240;
const LOOKUP_ROW_HEIGHT = 40;
/** A field row on a card is 28 px; rounded up like the others. */
const FIELD_ROW_HEIGHT = 32;
const CARD_GAP = 40;

/** A plain value means a fixed value, a list one of several values (`[{ value, weight }]` or plain values), `{ pattern }` a pattern; the full form `{ kind, … }` stays as it is. */
function completeField(value: unknown): unknown {
    if (Array.isArray(value)) return { kind: "list", items: value.map((item: unknown) => (isObject(item) ? item : { value: item })) };
    if (isObject(value)) return "kind" in value || typeof value.pattern !== "string" ? value : { kind: "pattern", pattern: value.pattern };
    return { kind: "fixed", value };
}

/** Cards as the reader wants them, and the ids of the cards the AI placed itself; the others get a slot later. */
function completeNodes(nodes: readonly unknown[]): { nodes: unknown[]; placed: Set<string> } {
    const placed = new Set<string>();
    const completed = nodes.map((node: unknown, index) => {
        if (!isObject(node)) return node;
        const id = node.id ?? `n${String(index + 1)}`;
        if (typeof id === "string" && node.position != null) placed.add(id);
        const fields = isObject(node.fields)
            ? Object.fromEntries(Object.entries(node.fields).map(([column, value]) => [column, completeField(value)]))
            : node.fields;
        return {
            ...node,
            id,
            alias: node.alias ?? null,
            count: node.count ?? 1,
            position: node.position ?? { x: 0, y: 0 },
            fields: fields ?? {},
            status: node.status ?? null,
        };
    });
    return { nodes: completed, placed };
}

/**
 * The first lookup of a card (to a card that creates records) says how many records per parent, further ones hand records out,
 * as on the canvas. An edge can say `mode: "perParent"` itself, on several edges of a card: every combination is created.
 */
function completeEdges(edges: unknown, nodes: readonly unknown[]): unknown {
    if (edges === undefined) return [];
    if (!Array.isArray(edges)) return edges;
    const tableOf = new Map(nodes.filter(isObject).map((n) => [n.id, n.table]));
    const perParent = new Set<unknown>();
    const existing = new Set(nodes.filter(isObject).flatMap((n) => (n.existing === undefined ? [] : [n.id])));
    return edges.map((edge: unknown, index) => {
        if (!isObject(edge)) return edge;
        const mode = edge.mode ?? (existing.has(edge.to) || perParent.has(edge.from) ? "assign" : "perParent");
        if (mode === "perParent" && !existing.has(edge.to)) perParent.add(edge.from);
        // An edge to a missing card gets a stand-in table, so the reader reports the missing card.
        const targetTable = edge.targetTable ?? tableOf.get(edge.to) ?? String(edge.to);
        return { ...edge, id: edge.id ?? `e${String(index + 1)}`, targetTable, mode };
    });
}

/** A link between cards says its two cards and the relationship; it links every record with every record unless it says mode "turn". */
function completeAssociations(associations: unknown): unknown {
    if (!Array.isArray(associations)) return associations;
    return associations.map((link: unknown, index) => (isObject(link) ? { ...link, id: link.id ?? `a${String(index + 1)}`, mode: link.mode ?? "all" } : link));
}

/**
 * Cards without a position go to the column of their plan level, so parents stand left of their children; a column stacks its
 * cards without overlap. Cards for existing records stand in a first column of their own, and the levels move one column right.
 */
function layOut(scenario: Scenario, placed: ReadonlySet<string>): Scenario {
    const lookupRows = (nodeId: string) => scenario.edges.filter((edge) => edge.from === nodeId).length;
    const fieldRows = (nodeId: string) => Object.keys(scenario.nodes.find((n) => n.id === nodeId)?.fields ?? {}).length;
    const positions = new Map<string, { x: number; y: number }>();
    const stack = (nodeIds: readonly string[], column: number) => {
        let y = CANVAS_MARGIN;
        for (const nodeId of nodeIds) {
            positions.set(nodeId, { x: CANVAS_MARGIN + column * COLUMN_SPACING, y });
            y += CARD_HEIGHT + lookupRows(nodeId) * LOOKUP_ROW_HEIGHT + fieldRows(nodeId) * FIELD_ROW_HEIGHT + CARD_GAP;
        }
    };
    const existing = scenario.nodes.filter((n) => n.existing).map((n) => n.id);
    const shift = existing.length > 0 ? 1 : 0;
    stack(existing, 0);
    buildPlan(scenario).forEach((level, column) =>
        stack(
            level.map((step) => step.nodeId),
            column + shift,
        ),
    );
    const nodes = scenario.nodes.map((node) => {
        const position = positions.get(node.id);
        return placed.has(node.id) || !position ? node : { ...node, position };
    });
    return { ...scenario, nodes };
}

/**
 * Reads a plan or a whole collection file; a collection contributes its first scenario. Ids that
 * the AI left out are numbered in input order (cards n1, n2 …, edges e1, e2 …), and error paths
 * name them the same way.
 */
export function readAgentPlan(input: unknown): AgentPlanResult {
    if (!isObject(input)) return { ok: false, error: "plan must be an object with the lists nodes and edges" };
    const isCollection = input.format === "tdg-collection";
    const { nodes, placed } = Array.isArray(input.nodes) ? completeNodes(input.nodes) : { nodes: input.nodes, placed: new Set<string>() };
    const document = isCollection
        ? input
        : {
              format: "tdg-collection",
              version: 1,
              name: typeof input.name === "string" && input.name.trim() ? input.name : DEFAULT_NAME,
              scenarios: [
                  {
                      id: "s1",
                      name: DEFAULT_NAME,
                      nodes,
                      edges: completeEdges(input.edges, Array.isArray(nodes) ? nodes : []),
                      associations: completeAssociations(input.associations),
                      // Checked by parseCollection: a language or factor the tool does not know is an error, not ignored.
                      locale: input.locale,
                      scale: input.scale,
                      edgeCases: input.edgeCases,
                  },
              ],
          };
    const parsed = parseCollection(JSON.stringify(document));
    if (!parsed.ok) return { ok: false, error: parsed.detail.replace("collection.scenarios[0]", "plan") };
    const [scenario] = parsed.collection.scenarios;
    if (!scenario) return { ok: false, error: "plan has no scenario" };
    if (scenario.nodes.length === 0) return { ok: false, error: "plan.nodes must hold at least one card" };
    return { ok: true, name: parsed.collection.name, scenario: layOut(scenario, isCollection ? new Set(scenario.nodes.map((n) => n.id)) : placed) };
}
