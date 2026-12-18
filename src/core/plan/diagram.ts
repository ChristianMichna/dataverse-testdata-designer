/**
 * The plan as a picture for people who do not have the tool: the cards and the lookups between them as Mermaid text,
 * as a standalone SVG, and as a few sentences. A plain model is built first (names as the user sees them), the three
 * outputs read it. Words that belong to a language (for each, records …) come in from the caller.
 */
import { recordTotals } from "./planner";
import type { PlanNode, Scenario } from "./model";

interface DiagramCard {
    id: string;
    label: string;
    /** The table's display name. */
    table: string;
    /** Records the run creates for the card (1 for a card for an existing record). */
    records: number;
    /** "column = value" of a card for an existing record. */
    existing: string | null;
    status: string | null;
    x: number;
    y: number;
}

interface DiagramLink {
    from: string;
    to: string;
    column: string;
    mode: "perParent" | "assign";
}

interface DiagramAssociation {
    from: string;
    to: string;
    relationship: string;
    mode: "all" | "turn";
}

export interface Diagram {
    name: string;
    cards: DiagramCard[];
    links: DiagramLink[];
    associations: DiagramAssociation[];
}

/** How the user's words for things are looked up; the plan holds logical names and ids. */
export interface DiagramNames {
    label(nodeId: string): string;
    table(table: string): string;
    column(nodeId: string, column: string): string;
    status(node: PlanNode): string | null;
    existing(node: PlanNode): string | null;
}

/** The words of the outputs, in the language of the tool. */
export interface DiagramWords {
    records(count: number): string;
    existingRecord: string;
    forEach: string;
    spreadAcross: string;
    linkAll: string;
    linkTurn: string;
    /** "{child} points to {parent} through {column}" in a sentence. */
    linkSentence(child: string, parent: string, column: string, mode: string): string;
    associationSentence(from: string, to: string, relationship: string, mode: string): string;
}

export function buildDiagram(scenario: Scenario, names: DiagramNames): Diagram {
    const totals = recordTotals(scenario);
    return {
        name: scenario.name,
        cards: scenario.nodes.map((node) => ({
            id: node.id,
            label: names.label(node.id),
            table: names.table(node.table),
            records: node.existing ? 1 : (totals.get(node.id) ?? 0),
            existing: node.existing ? names.existing(node) : null,
            status: names.status(node),
            x: node.position.x,
            y: node.position.y,
        })),
        links: scenario.edges.map((e) => ({ from: e.from, to: e.to, column: names.column(e.from, e.column), mode: e.mode })),
        associations: (scenario.associations ?? []).map((a) => ({ from: a.from, to: a.to, relationship: a.relationship, mode: a.mode })),
    };
}

const modeWord = (mode: DiagramLink["mode"], words: DiagramWords) => (mode === "perParent" ? words.forEach : words.spreadAcross);
const associationWord = (mode: DiagramAssociation["mode"], words: DiagramWords) => (mode === "all" ? words.linkAll : words.linkTurn);

/** The text of a card: its label, the records, and what is special about it. */
function cardLines(card: DiagramCard, words: DiagramWords): string[] {
    const second = card.existing ? `${words.existingRecord}: ${card.existing}` : words.records(card.records);
    return [card.label, card.label === card.table ? "" : card.table, second, card.status ?? ""].filter((line) => line !== "");
}

/** Mermaid flowchart text: a card is a box, a lookup an arrow from the child to its parent. */
export function toMermaid(diagram: Diagram, words: DiagramWords): string {
    // Mermaid treats quotes and angle brackets in labels as syntax.
    const text = (value: string) => value.replace(/["<>]/g, (c) => `#${c === '"' ? "quot" : c === "<" ? "lt" : "gt"};`);
    const key = new Map(diagram.cards.map((c, i) => [c.id, `c${String(i + 1)}`]));
    const lines = ["flowchart LR"];
    for (const card of diagram.cards) lines.push(`    ${key.get(card.id) ?? ""}["${cardLines(card, words).map(text).join("<br/>")}"]`);
    const arrow = (fromId: string, toId: string, label: string, how: string) => {
        const [from, to] = [key.get(fromId), key.get(toId)];
        if (from && to) lines.push(`    ${from} ${how}|"${text(label)}"| ${to}`);
    };
    for (const link of diagram.links) arrow(link.from, link.to, `${link.column}, ${modeWord(link.mode, words)}`, "-->");
    for (const a of diagram.associations) arrow(a.from, a.to, `${a.relationship}, ${associationWord(a.mode, words)}`, "<-.->");
    return `${lines.join("\n")}\n`;
}

/** A few sentences: the cards, then what points to what. */
export function toDescription(diagram: Diagram, words: DiagramWords): string {
    const label = new Map(diagram.cards.map((c) => [c.id, c.label]));
    const name = (id: string) => label.get(id) ?? id;
    return [
        diagram.name,
        "",
        ...diagram.cards.map((c) => `- ${cardLines(c, words).join(", ")}`),
        "",
        ...diagram.links.map((l) => `- ${words.linkSentence(name(l.from), name(l.to), l.column, modeWord(l.mode, words))}`),
        ...diagram.associations.map((a) => `- ${words.associationSentence(name(a.from), name(a.to), a.relationship, associationWord(a.mode, words))}`),
    ]
        .join("\n")
        .trim()
        .concat("\n");
}

/** The colours of an SVG, as the caller reads them from the theme (this module has no colours of its own). */
export interface DiagramPalette {
    background: string;
    surface: string;
    line: string;
    ink: string;
    muted: string;
    accent: string;
}

const MIN_CARD_WIDTH = 220;
/** An average width of a character at the SVG's font size; cards grow to hold their longest line. */
const CHAR_WIDTH = 7.4;
const LINE_HEIGHT = 18;
const PADDING = 12;
const MARGIN = 40;
/** Distance between links that join the same two cards. */
const PARALLEL_GAP = 28;
/** The canvas leaves less room between cards than the link labels need, so the picture spreads them out. */
const SPREAD_X = 1.6;
const SPREAD_Y = 1.25;

// eslint-disable-next-line no-control-regex -- control characters (except tab and line breaks) are not allowed in XML at all
const XML_FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const escapeXml = (value: string) =>
    value.replace(XML_FORBIDDEN, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c] ?? c);

/**
 * A standalone SVG at the positions of the cards on the canvas. A join is a curve from the facing edge of one card to the
 * facing edge of the other: from the right edge of the card on the left to the left edge of the card on the right.
 * A lookup has its arrowhead at the parent, an N:N link is dotted with an arrowhead at both ends.
 */
export function toSvg(diagram: Diagram, words: DiagramWords, palette: DiagramPalette): string {
    const boxes = diagram.cards.map((card) => {
        const lines = cardLines(card, words);
        const width = Math.max(MIN_CARD_WIDTH, Math.max(0, ...lines.map((l) => l.length)) * CHAR_WIDTH + PADDING * 2);
        return { card, lines, width, height: PADDING * 2 + lines.length * LINE_HEIGHT };
    });
    const minX = boxes.length > 0 ? Math.min(...boxes.map((b) => b.card.x)) : 0;
    const minY = boxes.length > 0 ? Math.min(...boxes.map((b) => b.card.y)) : 0;
    const place = new Map(
        boxes.map((b) => [b.card.id, { x: (b.card.x - minX) * SPREAD_X + MARGIN, y: (b.card.y - minY) * SPREAD_Y + MARGIN, width: b.width, height: b.height }]),
    );
    const width = Math.max(0, ...[...place.values()].map((p) => p.x + p.width)) + MARGIN;
    const height = Math.max(0, ...[...place.values()].map((p) => p.y + p.height)) + MARGIN;
    const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="diagram-title" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}" font-family="system-ui, sans-serif" font-size="13">`,
        `<title id="diagram-title">${escapeXml(diagram.name)}</title>`,
        `<defs><marker id="diagram-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${escapeXml(palette.accent)}"/></marker></defs>`,
        `<rect width="100%" height="100%" fill="${escapeXml(palette.background)}"/>`,
    ];
    // Links between the same two cards (several lookups, a lookup and an N:N link) are drawn side by side, not on top of each other.
    const joins = [
        ...diagram.links.map((l) => ({ from: l.from, to: l.to, label: `${l.column}, ${modeWord(l.mode, words)}`, dashed: false })),
        ...diagram.associations.map((a) => ({ from: a.from, to: a.to, label: `${a.relationship}, ${associationWord(a.mode, words)}`, dashed: true })),
    ];
    const pairKey = (j: { from: string; to: string }) => [j.from, j.to].sort().join("|");
    const sameCards = (j: { from: string; to: string }) => joins.filter((o) => pairKey(o) === pairKey(j));
    const labels: string[] = [];
    for (const join of joins) {
        const a = place.get(join.from);
        const b = place.get(join.to);
        if (!a || !b) continue;
        const group = sameCards(join);
        // Keep the offset on the cards' edges, however many links join the same two cards.
        const room = Math.min(a.height, b.height) / 2 - PADDING / 2;
        const shift = Math.max(-room, Math.min(room, (group.indexOf(join) - (group.length - 1) / 2) * PARALLEL_GAP));
        const overlap = a.x < b.x + b.width && b.x < a.x + a.width;
        let path: string;
        let middle: [number, number];
        if (overlap) {
            // Cards above each other: from the bottom edge of the upper card to the top edge of the lower one.
            const down = a.y + a.height / 2 <= b.y + b.height / 2;
            const [x1, x2] = [a.x + a.width / 2 + shift, b.x + b.width / 2 + shift];
            const [y1, y2] = down ? [a.y + a.height, b.y] : [a.y, b.y + b.height];
            const bend = (down ? 1 : -1) * Math.max(40, Math.abs(y1 - y2) / 2);
            path = `M${String(x1)} ${String(y1)} C${String(x1)} ${String(y1 + bend)} ${String(x2)} ${String(y2 - bend)} ${String(x2)} ${String(y2)}`;
            middle = [(x1 + x2) / 2, (y1 + y2) / 2];
        } else {
            // Leave the first card on the side that faces the second one.
            const toTheRight = a.x < b.x;
            const [x1, x2] = toTheRight ? [a.x + a.width, b.x] : [a.x, b.x + b.width];
            const [y1, y2] = [a.y + a.height / 2 + shift, b.y + b.height / 2 + shift];
            const bend = (toTheRight ? 1 : -1) * Math.max(40, Math.abs(x1 - x2) / 2);
            path = `M${String(x1)} ${String(y1)} C${String(x1 + bend)} ${String(y1)} ${String(x2 - bend)} ${String(y2)} ${String(x2)} ${String(y2)}`;
            middle = [(x1 + x2) / 2, (y1 + y2) / 2];
        }
        const markers = `${join.dashed ? ' marker-start="url(#diagram-arrow)"' : ""} marker-end="url(#diagram-arrow)"`;
        parts.push(
            `<path d="${path}" fill="none" stroke="${escapeXml(palette.accent)}" stroke-width="1.5"${join.dashed ? ' stroke-dasharray="6 4"' : ""}${markers}/>`,
        );
        labels.push(
            `<text x="${String(middle[0])}" y="${String(middle[1] - 6)}" text-anchor="middle" fill="${escapeXml(palette.muted)}" font-size="11" stroke="${escapeXml(palette.background)}" stroke-width="4" paint-order="stroke">${escapeXml(join.label)}</text>`,
        );
    }
    for (const { card, lines } of boxes) {
        const at = place.get(card.id);
        if (!at) continue;
        parts.push(
            `<rect x="${String(at.x)}" y="${String(at.y)}" width="${String(at.width)}" height="${String(at.height)}" fill="${escapeXml(palette.surface)}" stroke="${escapeXml(palette.line)}" stroke-width="1.5"/>`,
        );
        lines.forEach((line, i) =>
            parts.push(
                `<text x="${String(at.x + PADDING)}" y="${String(at.y + PADDING + LINE_HEIGHT * (i + 1) - 5)}" fill="${escapeXml(i === 0 ? palette.ink : palette.muted)}"${i === 0 ? ' font-weight="600"' : ""}>${escapeXml(line)}</text>`,
            ),
        );
    }
    // Labels last, so a card never hides one.
    parts.push(...labels, "</svg>");
    return `${parts.join("\n")}\n`;
}
