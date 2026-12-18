/**
 * Plan commands: pure functions from one scenario to the next. The canvas, the keyboard
 * path and later the MCP tools all change a plan only through these.
 */
import { isLookupRequired, type ColumnInfo, type LookupInfo, type TableDetail } from "../metadata";
import { canFindBy, editableKind, fitsColumn, fitsSearchValue, statusChoices } from "./fields";
import {
    DATA_LOCALES,
    DEFAULT_LOCALE,
    MAX_POOL,
    type CommandResult,
    type FieldSetting,
    type PlanAssociation,
    type PlanEdge,
    type PlanNode,
    type Position,
    type Scenario,
    type TargetStatus,
} from "./model";

export const MIN_COUNT = 1;
export const MAX_COUNT = 1000;
/** Largest factor for the number of records; the limit per card still applies to the result. */
export const MAX_SCALE = 1000;

export function emptyScenario(name = "Scenario 1"): Scenario {
    return { id: "s1", name, nodes: [], edges: [] };
}

function nextId(prefix: string, taken: readonly { id: string }[]): string {
    const numbers = taken.map((item) => Number(item.id.slice(prefix.length))).filter(Number.isFinite);
    return `${prefix}${Math.max(0, ...numbers) + 1}`;
}

/** Adds a card; `byHand` says the user chose the position (a drop at a spot), as opposed to the automatic placement. */
export function addNode(scenario: Scenario, table: string, position: Position, byHand = false): { scenario: Scenario; node: PlanNode } {
    const node: PlanNode = {
        id: nextId("n", scenario.nodes),
        table,
        alias: null,
        count: 1,
        position,
        fields: {},
        status: null,
        ...(byHand ? { placedByHand: true as const } : {}),
    };
    return { scenario: { ...scenario, nodes: [...scenario.nodes, node] }, node };
}

/**
 * After edges were removed: a card that lost its last "for each" lookup but still has others lets the first remaining
 * one take over, so "count per parent" never silently turns into "count in total". A card that had none to begin with
 * (the user chose "none") stays as it is.
 */
function keepPerParent(before: readonly PlanEdge[], after: readonly PlanEdge[], nodes: readonly PlanNode[]): PlanEdge[] {
    const existing = new Set(nodes.filter((n) => n.existing).map((n) => n.id));
    const multiplies = (edges: readonly PlanEdge[], from: string) => edges.some((e) => e.from === from && e.mode === "perParent" && !existing.has(e.to));
    return after.map((e) => {
        if (e.mode === "perParent" || existing.has(e.to) || !multiplies(before, e.from) || multiplies(after, e.from)) return e;
        return after.find((o) => o.from === e.from && !existing.has(o.to)) === e ? { ...e, mode: "perParent" } : e;
    });
}

export function removeNode(scenario: Scenario, nodeId: string): Scenario {
    const next: Scenario = {
        ...scenario,
        nodes: scenario.nodes.filter((n) => n.id !== nodeId),
        edges: keepPerParent(
            scenario.edges,
            scenario.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
            scenario.nodes,
        ),
    };
    return withAssociations(
        next,
        (scenario.associations ?? []).filter((a) => a.from !== nodeId && a.to !== nodeId),
    );
}

/** The scenario with these associations; none means the field is absent, like in a file. */
function withAssociations(scenario: Scenario, associations: PlanAssociation[]): Scenario {
    const rest: Scenario = { ...scenario };
    delete rest.associations;
    return associations.length > 0 ? { ...rest, associations } : rest;
}

/** Links the records of two cards through a many-to-many relationship of the table of `from`. */
export function associate(
    scenario: Scenario,
    link: { from: string; to: string; relationship: string; mode: PlanAssociation["mode"] },
    tables: Readonly<Record<string, TableDetail>>,
): CommandResult {
    const from = scenario.nodes.find((n) => n.id === link.from);
    const to = scenario.nodes.find((n) => n.id === link.to);
    if (!from || !to) return { ok: false, error: "unknown-node" };
    if (from.id === to.id) return { ok: false, error: "self-reference" };
    const detail = tables[from.table];
    if (!detail) return { ok: false, error: "metadata-missing" };
    if (!detail.manyToMany.some((m) => m.relationship === link.relationship && m.otherTable === to.table)) return { ok: false, error: "no-relationship" };
    const existing = scenario.associations ?? [];
    // The same relationship between the same two cards is one link, whichever side names it.
    const taken = existing.some(
        (a) => a.relationship === link.relationship && ((a.from === link.from && a.to === link.to) || (a.from === link.to && a.to === link.from)),
    );
    if (taken) return { ok: false, error: "already-associated" };
    return { ok: true, scenario: withAssociations(scenario, [...existing, { ...link, id: nextId("a", existing) }]) };
}

/** Changes how the records of a link are joined. */
export function setAssociationMode(scenario: Scenario, associationId: string, mode: PlanAssociation["mode"]): Scenario {
    return withAssociations(
        scenario,
        (scenario.associations ?? []).map((a) => (a.id === associationId ? { ...a, mode } : a)),
    );
}

/** Takes a link off the plan. */
export function disassociate(scenario: Scenario, associationId: string): Scenario {
    return withAssociations(
        scenario,
        (scenario.associations ?? []).filter((a) => a.id !== associationId),
    );
}

function updateNode(scenario: Scenario, nodeId: string, change: Partial<Omit<PlanNode, "id" | "table">>): Scenario {
    return { ...scenario, nodes: scenario.nodes.map((n) => (n.id === nodeId ? { ...n, ...change } : n)) };
}

/** The user put a card somewhere: it is placed by hand from now on (a card dropped where it already is changes nothing). */
export function moveNode(scenario: Scenario, nodeId: string, position: Position): Scenario {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node || (node.position.x === position.x && node.position.y === position.y)) return scenario;
    return updateNode(scenario, nodeId, { position, placedByHand: true });
}

const isExisting = (scenario: Scenario, nodeId: string) => scenario.nodes.some((n) => n.id === nodeId && n.existing);

/**
 * Makes a card stand for one existing record (or a normal card again). A card with bound lookups cannot become
 * one, because an existing record keeps the lookups it has. Switching on twice changes nothing; switching off
 * gives a plain card with count 1.
 */
export function markExisting(scenario: Scenario, nodeId: string, on: boolean): CommandResult {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, error: "unknown-node" };
    if (on) {
        if (node.existing) return { ok: true, scenario };
        if (scenario.edges.some((e) => e.from === nodeId)) return { ok: false, error: "has-lookups" };
        return { ok: true, scenario: updateNode(scenario, nodeId, { existing: { column: null, value: null }, count: 1, fields: {}, status: null }) };
    }
    const plain = { ...node };
    delete plain.existing;
    return { ok: true, scenario: { ...scenario, nodes: scenario.nodes.map((n) => (n.id === nodeId ? plain : n)) } };
}

/** Names the column and value that find the existing record; a column without a value is a choice not finished yet. Only text, number, yes/no and choice columns can. */
export function setExistingFilter(scenario: Scenario, nodeId: string, column: ColumnInfo, value: string | number | boolean | null): CommandResult {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, error: "unknown-node" };
    if (!node.existing) return { ok: false, error: "not-existing-record" };
    if (!canFindBy(column)) return { ok: false, error: "not-editable" };
    if (value !== null && !fitsSearchValue(column, value)) return { ok: false, error: "invalid-value" };
    return { ok: true, scenario: updateNode(scenario, nodeId, { existing: { ...node.existing, column: column.logicalName, value } }) };
}

/** Makes a card for an existing record a pool of `size` matching records (2 to MAX_POOL), or a single record again (1 or less). */
export function setPool(scenario: Scenario, nodeId: string, size: number, order: "turn" | "random"): CommandResult {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, error: "unknown-node" };
    if (!node.existing) return { ok: false, error: "not-existing-record" };
    const single = { column: node.existing.column, value: node.existing.value };
    const whole = Math.min(MAX_POOL, Math.round(Number.isFinite(size) ? size : 1));
    return { ok: true, scenario: updateNode(scenario, nodeId, { existing: whole >= 2 ? { ...single, pool: { size: whole, order } } : single }) };
}

/** The count a typed number stands for: a whole number from MIN_COUNT to MAX_COUNT; anything that is not a number becomes MIN_COUNT. */
export function clampCount(count: number): number {
    return Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.round(Number.isFinite(count) ? count : MIN_COUNT)));
}

/** Sets how many records the card creates (a card for an existing record stays at 1); the number is corrected by clampCount. */
export function setCount(scenario: Scenario, nodeId: string, count: number): Scenario {
    if (isExisting(scenario, nodeId)) return scenario;
    return updateNode(scenario, nodeId, { count: clampCount(count) });
}

/** Sets the language of the generated values; a language the tool does not know changes nothing. */
export function setLocale(scenario: Scenario, locale: string): Scenario {
    const known = DATA_LOCALES.find((l) => l === locale);
    if (!known) return scenario;
    const next = { ...scenario };
    delete next.locale;
    return known === DEFAULT_LOCALE ? next : { ...next, locale: known };
}

/** Sets the factor for the number of records; anything but a whole number from 1 to MAX_SCALE changes nothing. */
export function setScale(scenario: Scenario, scale: number): Scenario {
    if (!Number.isInteger(scale) || scale < 1 || scale > MAX_SCALE) return scenario;
    const next = { ...scenario };
    delete next.scale;
    return scale === 1 ? next : { ...next, scale };
}

/** Switches the edge-case values on or off; off is the default and is not written. */
export function setEdgeCases(scenario: Scenario, on: boolean): Scenario {
    const next = { ...scenario };
    delete next.edgeCases;
    return on ? { ...next, edgeCases: true } : next;
}

export function setAlias(scenario: Scenario, nodeId: string, alias: string): Scenario {
    return updateNode(scenario, nodeId, { alias: alias.trim() || null });
}

/** Sets the value of one column of a card's records; null goes back to the default. */
export function setField(scenario: Scenario, nodeId: string, column: ColumnInfo, setting: FieldSetting | null): CommandResult {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, error: "unknown-node" };
    if (node.existing) return { ok: false, error: "existing-record" };
    if (!editableKind(column)) return { ok: false, error: "not-editable" };
    if (setting === null) {
        const fields = Object.fromEntries(Object.entries(node.fields).filter(([name]) => name !== column.logicalName));
        return { ok: true, scenario: updateNode(scenario, nodeId, { fields }) };
    }
    if (!fitsColumn(column, setting)) return { ok: false, error: "invalid-value" };
    return { ok: true, scenario: updateNode(scenario, nodeId, { fields: { ...node.fields, [column.logicalName]: setting } }) };
}

/** Takes a column off a card, also one the environment does not know (a plan from another environment). */
export function clearField(scenario: Scenario, nodeId: string, column: string): Scenario {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    if (!node) return scenario;
    return updateNode(scenario, nodeId, { fields: Object.fromEntries(Object.entries(node.fields).filter(([name]) => name !== column)) });
}

/** Sets the status a card's records end in; null keeps the status of a new record. */
export function setStatus(scenario: Scenario, nodeId: string, status: TargetStatus | null, columns: readonly ColumnInfo[]): CommandResult {
    if (!scenario.nodes.some((n) => n.id === nodeId)) return { ok: false, error: "unknown-node" };
    if (isExisting(scenario, nodeId)) return { ok: false, error: "existing-record" };
    if (status && !statusChoices(columns).some((c) => c.state === status.state && c.reason === status.reason)) return { ok: false, error: "invalid-status" };
    return { ok: true, scenario: updateNode(scenario, nodeId, { status }) };
}

/** True when `start` can already reach `goal` by following edges from → to. */
function reaches(edges: readonly PlanEdge[], start: string, goal: string): boolean {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
        const current = stack.pop() as string;
        if (current === goal) return true;
        if (seen.has(current)) continue;
        seen.add(current);
        for (const e of edges) if (e.from === current) stack.push(e.to);
    }
    return false;
}

/**
 * The rules the commands keep, checked on a whole scenario (for imported files). Returns the
 * first broken rule in words, or null. Lookup columns themselves are checked against metadata later.
 */
export function brokenPlanRule(scenario: Scenario): string | null {
    const tableOf = new Map(scenario.nodes.map((n) => [n.id, n.table]));
    for (const n of scenario.nodes) {
        if (n.existing && (n.count !== 1 || n.status !== null || Object.keys(n.fields).length > 0))
            return `node ${n.id} stands for an existing record, so it has no count, fields or status`;
        if (n.existing && scenario.edges.some((e) => e.from === n.id)) return `node ${n.id} stands for an existing record, so its lookups cannot be bound`;
    }
    for (const e of scenario.edges) {
        if (e.from === e.to) return `edge ${e.id} points to its own node`;
        if (tableOf.get(e.to) !== e.targetTable) return `edge ${e.id} has targetTable "${e.targetTable}" but its node is "${tableOf.get(e.to) ?? ""}"`;
        if (
            reaches(
                scenario.edges.filter((o) => o !== e),
                e.to,
                e.from,
            )
        )
            return `edge ${e.id} closes a cycle`;
    }
    const linked = new Set<string>();
    for (const a of scenario.associations ?? []) {
        const key = `${a.relationship}|${[a.from, a.to].sort().join("|")}`;
        if (linked.has(key)) return `association ${a.id} links the same two nodes through ${a.relationship} again`;
        linked.add(key);
    }
    return null;
}

/**
 * Binds the lookup `column` of node `from` to node `to`. Each lookup column holds at most one
 * edge, so binding it again replaces the old edge (and keeps its mode). The first edge of a node to a card that creates
 * records becomes its "for each" lookup, which decides its count per parent; further edges assign records until the user
 * changes that (setMultipliers), so a choice of "none" stays when another lookup is bound. When the last "for each" edge goes, the next one takes over. A lookup to a card for an existing
 * record never multiplies. Cycles are refused because parents are created first.
 */
export function connect(scenario: Scenario, edge: { from: string; column: string; to: string }, lookupsOfFrom: readonly LookupInfo[]): CommandResult {
    const from = scenario.nodes.find((n) => n.id === edge.from);
    const to = scenario.nodes.find((n) => n.id === edge.to);
    if (!from || !to) return { ok: false, error: "unknown-node" };
    if (from.id === to.id) return { ok: false, error: "self-reference" };
    if (from.existing) return { ok: false, error: "existing-record" };
    const lookup = lookupsOfFrom.find((l) => l.column === edge.column);
    if (!lookup) return { ok: false, error: "not-a-lookup" };
    if (!lookup.targets.some((t) => t.table === to.table)) return { ok: false, error: "wrong-target" };

    const others = scenario.edges.filter((e) => !(e.from === from.id && e.column === edge.column));
    if (reaches(others, to.id, from.id)) return { ok: false, error: "cycle" };

    // A new lookup multiplies only on a card that has no other lookup to a card creating records yet: the choice the user made
    // for that card (a lookup ticked, or none) stays, so binding one more lookup never changes the card's count.
    const hasOther = others.some((e) => e.from === from.id && !isExisting(scenario, e.to));
    const replaced = scenario.edges.find((e) => e.from === from.id && e.column === edge.column);
    // A rebound lookup keeps what it did; only a lookup that could not multiply before (it pointed to an existing record) is decided anew.
    const mode: PlanEdge["mode"] = to.existing ? "assign" : replaced && !isExisting(scenario, replaced.to) ? replaced.mode : hasOther ? "assign" : "perParent";
    const next: PlanEdge = {
        id: replaced?.id ?? nextId("e", scenario.edges),
        from: from.id,
        to: to.id,
        column: edge.column,
        targetTable: to.table,
        mode,
    };
    // A rebound column keeps its place, so the order of a node's edges stays what the user built.
    const edges = replaced ? scenario.edges.map((e) => (e === replaced ? next : e)) : [...scenario.edges, next];
    return { ok: true, scenario: { ...scenario, edges } };
}

/**
 * Connects `from` to `to` through the first lookup that can point to `to` and is still free.
 * Used when an edge is drawn on the canvas without naming a column.
 */
export function connectFirstFree(scenario: Scenario, from: string, to: string, lookupsOfFrom: readonly LookupInfo[]): CommandResult {
    const target = scenario.nodes.find((n) => n.id === to);
    if (!target || !scenario.nodes.some((n) => n.id === from)) return { ok: false, error: "unknown-node" };
    const bound = new Set(scenario.edges.filter((e) => e.from === from).map((e) => e.column));
    const free = lookupsOfFrom.find((l) => !bound.has(l.column) && l.targets.some((t) => t.table === target.table));
    if (!free) return { ok: false, error: "no-free-lookup" };
    return connect(scenario, { from, column: free.column, to }, lookupsOfFrom);
}

/**
 * The lookup of card `from` a new link to a card of `targetTable` goes through: one that is free, can point to that
 * table and can be set when a record is created (not `createdby` and the like). A required lookup wins, because the
 * card cannot run without it; otherwise the first by name. Undefined when there is none, or the card is an existing record.
 */
export function freeLookupTo(scenario: Scenario, from: string, targetTable: string, detail: Pick<TableDetail, "lookups" | "columns">): LookupInfo | undefined {
    if (scenario.nodes.find((n) => n.id === from)?.existing) return undefined;
    const bound = new Set(scenario.edges.filter((e) => e.from === from).map((e) => e.column));
    const free = detail.lookups.filter(
        (l) =>
            !bound.has(l.column) && l.targets.some((t) => t.table === targetTable) && detail.columns.find((c) => c.logicalName === l.column)?.isValidForCreate,
    );
    return free.find(isLookupRequired) ?? free[0];
}

export function disconnect(scenario: Scenario, from: string, column: string): Scenario {
    return {
        ...scenario,
        edges: keepPerParent(
            scenario.edges,
            scenario.edges.filter((e) => !(e.from === from && e.column === column)),
            scenario.nodes,
        ),
    };
}

/**
 * Chooses the lookups a card's records are created "for each" parent record of; the card's other bound lookups spread
 * the records of their parents across the card's records in turn. An empty list means no multiplier: the count is a plain total.
 * Only lookups that are bound to a card that creates records can be chosen.
 */
export function setMultipliers(scenario: Scenario, nodeId: string, columns: readonly string[]): CommandResult {
    if (!scenario.nodes.some((n) => n.id === nodeId)) return { ok: false, error: "unknown-node" };
    const bound = scenario.edges.filter((e) => e.from === nodeId);
    const chosen = bound.filter((e) => columns.includes(e.column));
    if (columns.some((c) => !chosen.some((e) => e.column === c))) return { ok: false, error: "not-bound" };
    if (chosen.some((e) => isExisting(scenario, e.to))) return { ok: false, error: "existing-record" };
    const edges = scenario.edges.map((e): PlanEdge => (e.from !== nodeId ? e : { ...e, mode: chosen.includes(e) ? "perParent" : "assign" }));
    return { ok: true, scenario: { ...scenario, edges } };
}

export interface LookupChoice {
    lookup: LookupInfo;
    /** Nodes this lookup may point to. */
    candidates: PlanNode[];
    /** The edge that binds this lookup now, if any. */
    current: PlanEdge | null;
}

/** For each lookup of a node: the nodes it may point to, and the one it points to now. */
export function lookupChoices(scenario: Scenario, nodeId: string, lookups: readonly LookupInfo[]): LookupChoice[] {
    return lookups.map((lookup) => ({
        lookup,
        candidates: scenario.nodes.filter((n) => n.id !== nodeId && lookup.targets.some((t) => t.table === n.table)),
        current: scenario.edges.find((e) => e.from === nodeId && e.column === lookup.column) ?? null,
    }));
}

export interface LookupRow extends Omit<LookupChoice, "lookup"> {
    /** The lookup column; the metadata may not know it (an edge of a plan from another environment). */
    column: string;
    /** Null when the environment has no such lookup. */
    lookup: LookupInfo | null;
    /** A record cannot be created without it; its row is always there and an empty one cannot be closed. */
    required: boolean;
}

/**
 * The lookups a card shows, top to bottom: the required ones (a record cannot be created without them, so they
 * are always there), then the ones the user opened (bound or not, in the order they were opened), then edges
 * the user never opened, such as those of an imported plan. Without metadata only
 * edges have rows. Opened columns the environment does not know and that hold no edge are left out.
 */
export function lookupRows(scenario: Scenario, nodeId: string, lookups: readonly LookupInfo[] | undefined, shown: readonly string[]): LookupRow[] {
    const choices = lookupChoices(scenario, nodeId, lookups ?? []);
    const edges = scenario.edges.filter((e) => e.from === nodeId);
    const required = (lookups ?? []).filter(isLookupRequired).map((l) => l.column);
    const columns = [...new Set([...required, ...shown, ...edges.map((e) => e.column)])];
    return columns.flatMap((column): LookupRow[] => {
        const choice = choices.find((c) => c.lookup.column === column);
        if (choice) return [{ ...choice, column, required: isLookupRequired(choice.lookup) }];
        const edge = edges.find((e) => e.column === column);
        return edge ? [{ column, lookup: null, required: false, candidates: [], current: edge }] : [];
    });
}

/** Cards taken off a plan to put them on it again, here or later: their settings and the lookups they hold. */
export interface CardClip {
    nodes: PlanNode[];
    /** Every edge that starts at a copied card, also those pointing to cards that were not copied. */
    edges: PlanEdge[];
    /** Every many-to-many link that has a copied card on one side, also those to cards that were not copied. */
    associations?: Array<PlanAssociation & { fromTable: string; toTable: string }>;
}

/** Takes the cards with these ids and the edges that start at them. Ids that no card has are ignored. */
export function copyCards(scenario: Scenario, nodeIds: readonly string[]): CardClip {
    const nodes = scenario.nodes.filter((n) => nodeIds.includes(n.id));
    const copied = new Set(nodes.map((n) => n.id));
    const tableOf = (id: string) => scenario.nodes.find((n) => n.id === id)?.table ?? "";
    const associations = (scenario.associations ?? [])
        .filter((a) => copied.has(a.from) || copied.has(a.to))
        .map((a) => ({ ...a, fromTable: tableOf(a.from), toTable: tableOf(a.to) }));
    return { nodes, edges: scenario.edges.filter((e) => copied.has(e.from)), ...(associations.length > 0 ? { associations } : {}) };
}

/**
 * Puts the cards of a clip on the plan under new ids, moved by `offset`. Links between the copied cards
 * point to the copies. A link to a card that was not copied stays if that card is still there (a copied
 * request still points to the same customer), else it is dropped. Nothing ever points to a copy from
 * outside, so no cycle can arise. `copies` pairs every original id of the clip with the id of its copy.
 */
export function pasteCards(scenario: Scenario, clip: CardClip, offset: Position): { scenario: Scenario; copies: Array<{ from: string; to: string }> } {
    // nextId only reads the ids, so the copies made so far are listed as bare ids to keep it from handing one out twice.
    const taken: Array<{ id: string }> = [...scenario.nodes];
    const copies = clip.nodes.map((node) => {
        const to = nextId("n", taken);
        taken.push({ id: to });
        return { from: node.id, to };
    });
    const renamed = new Map(copies.map((c) => [c.from, c.to]));
    const nodes = clip.nodes.map((n, i) => ({
        ...n,
        id: copies[i]?.to ?? n.id,
        fields: { ...n.fields },
        position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
        // A copy lands where the user pastes it (at the mouse or beside the original), so it is placed by hand.
        placedByHand: true as const,
    }));
    const edges: PlanEdge[] = [...scenario.edges];
    // Every edge the copies would have, also those that are dropped: a copy that loses its "for each" lookup lets the next one take over.
    const wished: PlanEdge[] = [...scenario.edges];
    for (const edge of clip.edges) {
        const from = renamed.get(edge.from);
        const to = renamed.get(edge.to) ?? edge.to;
        const stays = renamed.has(edge.to) || scenario.nodes.some((n) => n.id === edge.to && n.table === edge.targetTable);
        if (from === undefined) continue;
        wished.push({ ...edge, id: nextId("e", wished), from, to });
        if (stays) edges.push({ ...edge, id: nextId("e", edges), from, to });
    }
    const allNodes = [...scenario.nodes, ...nodes];
    // A link between copies joins the copies; a link to a card that was not copied stays if that card is still there.
    const associations = [...(scenario.associations ?? [])];
    const survives = (id: string, table: string) => renamed.has(id) || scenario.nodes.some((n) => n.id === id && n.table === table);
    for (const { fromTable, toTable, ...link } of clip.associations ?? []) {
        if (!survives(link.from, fromTable) || !survives(link.to, toTable)) continue;
        associations.push({ ...link, id: nextId("a", associations), from: renamed.get(link.from) ?? link.from, to: renamed.get(link.to) ?? link.to });
    }
    const pasted: Scenario = { ...scenario, nodes: allNodes, edges: keepPerParent(wished, edges, allNodes) };
    return { scenario: withAssociations(pasted, associations), copies };
}
