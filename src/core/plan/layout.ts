/**
 * Automatic layout of the cards ("Tidy up").
 *
 * The rule, left to right:
 *  - Parents stand left of their children. A parent is a card a lookup points to (so a card with a lookup is the child),
 *    and the card of an existing record is always a parent. A many-to-many link counts as one too: its `from` card is the
 *    parent. A link that would close a cycle (only possible through such links) is ignored.
 *  - A card sits one column right of its deepest parent (longest path from a card without parents).
 *  - Inside a column the cards are ordered to keep links from crossing (barycenter heuristic: a few sweeps that sort each
 *    column by the mean height of its linked cards), then each card is moved towards the mean height of its linked cards
 *    as far as the cards above and below it allow (isotonic regression, so cards never overlap).
 *  - Separate groups of linked cards are stacked, one under the other, each starting in the first column.
 *  - Cards without any link go to a band of their own below, in rows.
 *
 * Only the order of the cards in the scenario, their sizes and the top left corner of the group decide the result, never
 * their current positions, so tidying is deterministic and tidying twice changes nothing. Sizes are the measured ones
 * when the canvas knows them, else estimated from the rows of the card.
 *
 * Only the left-to-right direction exists: the ports of a card are on its left edge (the lookups) and right edge (the
 * target of the links) and cannot move, so a top-to-bottom layout would route every link against its ports.
 */
import type { PlanNode, Position, Scenario } from "./model";

export interface CardSize {
    width: number;
    height: number;
}

/** Measured sizes by card id; either side may be missing and is then estimated. */
export type CardSizes = Readonly<Record<string, Partial<CardSize> | undefined>>;

/** The width of a card (`.card` in app.css). */
const CARD_WIDTH = 240;
/** Space between two columns: wide enough for the vertical piece of a link and its label. */
const COLUMN_GAP = 112;
/** Space between two cards of a column. */
const ROW_GAP = 32;
/** Space between two groups of linked cards, and between them and the band of cards without links. */
const BAND_GAP = 64;
/** A card moved next to its partner stays where it is when it is already this far from its parents (smallest and largest gap). */
const NEAR_GAP = { min: 48, max: COLUMN_GAP + 96 };
/** How often the ordering sweeps through the columns; a few are enough for the sizes of plan this tool is made for. */
const SWEEPS = 4;
/** How often the cards are moved towards the middle of their neighbours. */
const RELAXATIONS = 6;

/** The height of a card's parts, as drawn by TableCard (see app.css). */
const CARD_HEAD = 54;
const CARD_ROWS_PADDING = 10;
const CARD_ROW = 22;
const CARD_STATUS = 32;

/** What a card measures before it was drawn: header, one row per bound lookup and chosen field, the status line. */
export function estimateCardSize(scenario: Scenario, node: PlanNode): CardSize {
    const lookups = scenario.edges.filter((e) => e.from === node.id).length;
    const rows = lookups + Object.keys(node.fields).length + (node.existing ? 1 : 0);
    return { width: CARD_WIDTH, height: CARD_HEAD + (rows > 0 ? CARD_ROWS_PADDING + rows * CARD_ROW : 0) + (node.status ? CARD_STATUS : 0) };
}

function sizeOf(scenario: Scenario, node: PlanNode, sizes: CardSizes | undefined): CardSize {
    const estimate = estimateCardSize(scenario, node);
    const known = sizes?.[node.id];
    const width = known?.width;
    const height = known?.height;
    return { width: width !== undefined && width > 0 ? width : estimate.width, height: height !== undefined && height > 0 ? height : estimate.height };
}

interface Link {
    parent: string;
    child: string;
}

/** The links among `ids` as parent and child, without duplicates, self-links and links that would close a cycle. */
function linksOf(scenario: Scenario, ids: ReadonlySet<string>): Link[] {
    const wanted: Link[] = [
        ...scenario.edges.map((e) => ({ parent: e.to, child: e.from })),
        ...(scenario.associations ?? []).map((a) => ({ parent: a.from, child: a.to })),
    ];
    const children = new Map<string, Set<string>>();
    const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
        if (from === target) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        return [...(children.get(from) ?? [])].some((next) => reaches(next, target, seen));
    };
    const kept: Link[] = [];
    for (const link of wanted) {
        if (!ids.has(link.parent) || !ids.has(link.child) || link.parent === link.child) continue;
        if (children.get(link.parent)?.has(link.child)) continue;
        // The child already leads to the parent: this link would close a loop.
        if (reaches(link.child, link.parent)) continue;
        children.set(link.parent, (children.get(link.parent) ?? new Set()).add(link.child));
        kept.push(link);
    }
    return kept;
}

/** Cards that belong together through any link, each group in the order of its first card; cards of a group in scenario order. */
function groupsOf(order: readonly string[], links: readonly Link[]): string[][] {
    const root = new Map(order.map((id) => [id, id]));
    const find = (id: string): string => {
        const up = root.get(id) ?? id;
        return up === id ? id : find(up);
    };
    for (const { parent, child } of links) root.set(find(parent), find(child));
    const groups = new Map<string, string[]>();
    for (const id of order) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
    return [...groups.values()];
}

/** The isotonic regression behind the vertical placement: tops closest to `wanted` that keep the cards in order, `gap` apart. */
function spreadOut(wanted: readonly number[], heights: readonly number[]): number[] {
    const offsets: number[] = [];
    let offset = 0;
    for (const h of heights) {
        offsets.push(offset);
        offset += h + ROW_GAP;
    }
    // Pool adjacent violators on the wishes with the offsets taken out: blocks of cards that have to move together.
    const blocks: Array<{ sum: number; count: number }> = [];
    wanted.forEach((top, i) => {
        blocks.push({ sum: top - (offsets[i] ?? 0), count: 1 });
        for (;;) {
            const last = blocks.at(-1);
            const before = blocks.at(-2);
            if (!last || !before || before.sum / before.count <= last.sum / last.count) break;
            blocks.splice(-2, 2, { sum: before.sum + last.sum, count: before.count + last.count });
        }
    });
    return blocks.flatMap((b) => Array.from({ length: b.count }, () => b.sum / b.count)).map((shift, i) => shift + (offsets[i] ?? 0));
}

interface Group {
    /** Column of each card. */
    level: Map<string, number>;
    /** Top of each card within the group, the group's top being 0. */
    top: Map<string, number>;
    height: number;
}

/** Columns and rows of one group of linked cards. */
function arrange(group: readonly string[], links: readonly Link[], heightOf: (id: string) => number): Group {
    const parentsOf = new Map<string, string[]>(group.map((id) => [id, []]));
    const childrenOf = new Map<string, string[]>(group.map((id) => [id, []]));
    for (const { parent, child } of links) {
        if (!parentsOf.has(child) || !childrenOf.has(parent)) continue;
        parentsOf.get(child)?.push(parent);
        childrenOf.get(parent)?.push(child);
    }
    const level = new Map<string, number>();
    const levelOf = (id: string): number => {
        const known = level.get(id);
        if (known !== undefined) return known;
        const value = Math.max(-1, ...(parentsOf.get(id) ?? []).map(levelOf)) + 1;
        level.set(id, value);
        return value;
    };
    group.forEach(levelOf);
    const columns: string[][] = [];
    for (const id of group) (columns[level.get(id) ?? 0] ??= []).push(id);

    const neighbours = (id: string) => [...(parentsOf.get(id) ?? []), ...(childrenOf.get(id) ?? [])];
    const top = new Map<string, number>();
    const centre = (id: string) => (top.get(id) ?? 0) + heightOf(id) / 2;
    const mean = (ids: readonly string[], fallback: number) => (ids.length === 0 ? fallback : ids.reduce((sum, id) => sum + centre(id), 0) / ids.length);
    const stack = (column: readonly string[]) => {
        let y = 0;
        for (const id of column) {
            top.set(id, y);
            y += heightOf(id) + ROW_GAP;
        }
    };
    columns.forEach(stack);

    // Order: sort each column by the mean height of the linked cards in the neighbouring columns, down and up.
    const sweep = (column: string[], towards: (id: string) => string[]) => {
        const keys = new Map(column.map((id) => [id, mean(towards(id), centre(id))]));
        column.sort((a, b) => (keys.get(a) ?? 0) - (keys.get(b) ?? 0));
        stack(column);
    };
    for (let i = 0; i < SWEEPS; i++) {
        for (let c = 1; c < columns.length; c++) sweep(columns[c] ?? [], (id) => parentsOf.get(id) ?? []);
        for (let c = columns.length - 2; c >= 0; c--) sweep(columns[c] ?? [], (id) => childrenOf.get(id) ?? []);
    }

    // Place: every card towards the middle of its neighbours, as far as the cards in its column let it.
    const place = (column: readonly string[]) => {
        const wanted = column.map((id) => mean(neighbours(id), centre(id)) - heightOf(id) / 2);
        spreadOut(wanted, column.map(heightOf)).forEach((y, i) => top.set(column[i] ?? "", y));
    };
    for (let i = 0; i < RELAXATIONS; i++) {
        const forwards = i % 2 === 0;
        const order = columns.map((_, c) => c);
        for (const c of forwards ? order : order.reverse()) place(columns[c] ?? []);
    }
    const first = Math.min(...group.map((id) => top.get(id) ?? 0));
    for (const id of group) top.set(id, (top.get(id) ?? 0) - first);
    return { level, top, height: Math.max(...group.map((id) => (top.get(id) ?? 0) + heightOf(id))) };
}

export interface TidyOptions {
    sizes?: CardSizes;
    /**
     * Arrange only these cards among themselves (only the links among them count), starting at their current top left
     * corner and moved down past any other card in the way. The other cards stay where they are.
     */
    only?: readonly string[];
}

const boxOf = (position: Position, size: CardSize) => ({ left: position.x, top: position.y, right: position.x + size.width, bottom: position.y + size.height });
type Box = ReturnType<typeof boxOf>;
const overlaps = (a: Box, b: Box, margin: number) =>
    a.left < b.right + margin && b.left < a.right + margin && a.top < b.bottom + margin && b.top < a.bottom + margin;

/** The new position of every card that is arranged (all cards, or the ones in `only`). Cards that do not exist are skipped. */
export function tidyLayout(scenario: Scenario, options: TidyOptions = {}): Record<string, Position> {
    const { sizes, only } = options;
    const chosen = only ? new Set(only) : null;
    const nodes = scenario.nodes.filter((n) => !chosen || chosen.has(n.id));
    if (nodes.length === 0) return {};
    const size = new Map(nodes.map((n) => [n.id, sizeOf(scenario, n, sizes)]));
    const widthOf = (id: string) => size.get(id)?.width ?? CARD_WIDTH;
    const heightOf = (id: string) => size.get(id)?.height ?? 0;
    const order = nodes.map((n) => n.id);
    const origin: Position = { x: Math.min(...nodes.map((n) => n.position.x)), y: Math.min(...nodes.map((n) => n.position.y)) };
    const links = linksOf(scenario, new Set(order));
    const linked = new Set(links.flatMap((l) => [l.parent, l.child]));
    const groups = groupsOf(
        order.filter((id) => linked.has(id)),
        links,
    ).map((ids) => ({ ids, ...arrange(ids, links, heightOf) }));

    // Columns have the width of their widest card, in every group, so the groups line up.
    const columnWidth: number[] = [];
    for (const g of groups) for (const id of g.ids) columnWidth[g.level.get(id) ?? 0] = Math.max(columnWidth[g.level.get(id) ?? 0] ?? 0, widthOf(id));
    const columnX: number[] = [];
    columnWidth.reduce((x, width, c) => {
        columnX[c] = x;
        return x + width + COLUMN_GAP;
    }, 0);
    const mainWidth = Math.max(0, ...columnWidth.map((w, c) => (columnX[c] ?? 0) + w));

    const placed = new Map<string, Position>();
    let y = 0;
    for (const g of groups) {
        for (const id of g.ids) placed.set(id, { x: columnX[g.level.get(id) ?? 0] ?? 0, y: y + (g.top.get(id) ?? 0) });
        y += g.height + BAND_GAP;
    }
    // Cards without links: a band of rows below the groups, as wide as they are (at least four cards).
    const loose = order.filter((id) => !linked.has(id));
    const bandWidth = Math.max(mainWidth, 4 * CARD_WIDTH + 3 * ROW_GAP);
    let x = 0;
    let rowHeight = 0;
    for (const id of loose) {
        if (x > 0 && x + widthOf(id) > bandWidth) {
            y += rowHeight + ROW_GAP;
            x = 0;
            rowHeight = 0;
        }
        placed.set(id, { x, y });
        x += widthOf(id) + ROW_GAP;
        rowHeight = Math.max(rowHeight, heightOf(id));
    }

    let shift = { x: origin.x, y: origin.y };
    if (chosen) {
        // Down past the cards that stay, until the group stands free.
        const staying = scenario.nodes.filter((n) => !chosen.has(n.id)).map((n) => boxOf(n.position, sizeOf(scenario, n, sizes)));
        for (let moved = true; moved;) {
            moved = false;
            for (const [id, p] of placed) {
                const mine = boxOf({ x: p.x + shift.x, y: p.y + shift.y }, size.get(id) ?? { width: CARD_WIDTH, height: 0 });
                const blocker = staying.find((b) => overlaps(mine, b, ROW_GAP / 2));
                if (!blocker) continue;
                shift = { ...shift, y: shift.y + blocker.bottom + ROW_GAP - mine.top };
                moved = true;
                break;
            }
        }
    }
    return Object.fromEntries([...placed].map(([id, p]) => [id, { x: p.x + shift.x, y: p.y + shift.y }]));
}

/** The scenario with the cards arranged (see tidyLayout); a card that was arranged is no longer one the user placed by hand. */
export function tidyUp(scenario: Scenario, options: TidyOptions = {}): Scenario {
    const positions = tidyLayout(scenario, options);
    return {
        ...scenario,
        nodes: scenario.nodes.map((n) => {
            const position = positions[n.id];
            if (!position) return n;
            const arranged: PlanNode = { ...n, position };
            delete arranged.placedByHand;
            return arranged;
        }),
    };
}

/** The cards a card's lookups and links point to (its parents), in scenario order. */
function parentsOf(scenario: Scenario, nodeId: string): string[] {
    const ids = new Set([
        ...scenario.edges.filter((e) => e.from === nodeId).map((e) => e.to),
        ...(scenario.associations ?? []).filter((a) => a.to === nodeId).map((a) => a.from),
    ]);
    return scenario.nodes.filter((n) => ids.has(n.id) && n.id !== nodeId).map((n) => n.id);
}

/**
 * Moves a card that was just linked next to its partner (the card it points to now): one column right of its parents,
 * at the partner's height or the first free place below it. A card the user placed by hand, and one that already stands a
 * column's distance right of its parents, stays where it is.
 */
export function moveBesidePartner(scenario: Scenario, nodeId: string, partnerId: string, sizes?: CardSizes): Scenario {
    const node = scenario.nodes.find((n) => n.id === nodeId);
    const partner = scenario.nodes.find((n) => n.id === partnerId);
    if (!node || !partner || node.placedByHand) return scenario;
    const parents = parentsOf(scenario, nodeId).flatMap((id) => scenario.nodes.filter((n) => n.id === id));
    const parentsRight = Math.max(...parents.map((p) => p.position.x + sizeOf(scenario, p, sizes).width));
    const distance = node.position.x - parentsRight;
    if (distance >= NEAR_GAP.min && distance <= NEAR_GAP.max) return scenario;
    const mine = sizeOf(scenario, node, sizes);
    const x = parentsRight + COLUMN_GAP;
    const others = scenario.nodes.filter((n) => n.id !== nodeId).map((n) => boxOf(n.position, sizeOf(scenario, n, sizes)));
    let y = partner.position.y;
    for (
        let blocker = others.find((b) => overlaps(boxOf({ x, y }, mine), b, ROW_GAP / 2));
        blocker;
        blocker = others.find((b) => overlaps(boxOf({ x, y }, mine), b, ROW_GAP / 2))
    ) {
        y = blocker.bottom + ROW_GAP;
    }
    return { ...scenario, nodes: scenario.nodes.map((n) => (n.id === nodeId ? { ...n, position: { x, y } } : n)) };
}
