/** The plan as Mermaid text, SVG and a short description, for people who do not have the tool. */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    buildDiagram,
    connect,
    emptyScenario,
    markExisting,
    safeFileName,
    setCount,
    toDescription,
    toMermaid,
    toSvg,
    type DiagramNames,
    type DiagramWords,
    type DiagramPalette,
    type Scenario,
} from "../../src/core/plan";

const names: DiagramNames = {
    label: (id) => ({ n1: "Firma", n2: "Kontakt", n3: "Preisliste" })[id] ?? id,
    table: (table) => ({ account: "Konto", contact: "Kontakt", pricelevel: "Preisliste" })[table] ?? table,
    column: (_id, column) => ({ parentcustomerid: "Firma (parentcustomerid)" })[column] ?? column,
    status: (node) => (node.status ? "Status: Inaktiv" : null),
    existing: (node) => (node.existing ? `${String(node.existing.column)} = ${String(node.existing.value)}` : null),
};
const words: DiagramWords = {
    records: (n) => `${String(n)} Datensätze`,
    existingRecord: "vorhandener Datensatz",
    forEach: "je",
    spreadAcross: "verteilt",
    linkAll: "alle",
    linkTurn: "der Reihe nach",
    linkSentence: (child, parent, column, mode) => `${child} zeigt über ${column} auf ${parent} (${mode})`,
    associationSentence: (from, to, relationship, mode) => `${from} und ${to} sind über ${relationship} verknüpft (${mode})`,
};
const palette: DiagramPalette = { background: "#fff", surface: "#eee", line: "#999", ink: "#111", muted: "#666", accent: "#c30" };

let contact: TableDetail | undefined;
beforeAll(async () => {
    contact = await loadTableDetail(createFakeDataverseClient(), "contact");
});

function plan(): Scenario {
    let s = setCount(addNode(emptyScenario(), "account", { x: 0, y: 0 }).scenario, "n1", 5);
    s = setCount(addNode(s, "contact", { x: 400, y: 100 }).scenario, "n2", 20);
    const linked = connect(s, { from: "n2", column: "parentcustomerid", to: "n1" }, contact?.lookups ?? []);
    if (!linked.ok) throw new Error(linked.error);
    return { ...linked.scenario, name: "Firmen mit Kontakten" };
}

const emptyDiagram = () => buildDiagram({ ...emptyScenario(), name: "Leer" }, names);

describe("the plan as a diagram", () => {
    it("is Mermaid text with a box per card and an arrow per lookup", () => {
        expect(toMermaid(buildDiagram(plan(), names), words)).toBe(
            [
                "flowchart LR",
                '    c1["Firma<br/>Konto<br/>5 Datensätze"]',
                '    c2["Kontakt<br/>100 Datensätze"]',
                '    c2 -->|"Firma (parentcustomerid), je"| c1',
                "",
            ].join("\n"),
        );
    });

    it("keeps quotes and angle brackets in names out of the Mermaid syntax", () => {
        const diagram = buildDiagram(plan(), { ...names, label: (id) => (id === "n1" ? 'A "B" <C>' : "Kontakt") });
        expect(toMermaid(diagram, words)).toContain('c1["A #quot;B#quot; #lt;C#gt;<br/>Konto<br/>5 Datensätze"]');
    });

    it("says what a card for an existing record is, and its status", () => {
        let s = setCount(addNode(emptyScenario(), "pricelevel", { x: 0, y: 0 }).scenario, "n1", 1);
        const existing = markExisting(s, "n1", true);
        if (!existing.ok) throw new Error(existing.error);
        s = {
            ...existing.scenario,
            nodes: existing.scenario.nodes.map((n) => ({ ...n, existing: { column: "name", value: "Standard" }, status: { state: 1, reason: 2 } })),
        };
        const text = toDescription(buildDiagram(s, names), words);
        expect(text).toContain("- Firma, Preisliste, vorhandener Datensatz: name = Standard, Status: Inaktiv");
    });

    it("is a description with a line per card and per lookup", () => {
        expect(toDescription(buildDiagram(plan(), names), words)).toBe(
            [
                "Firmen mit Kontakten",
                "",
                "- Firma, Konto, 5 Datensätze",
                "- Kontakt, 100 Datensätze",
                "",
                "- Kontakt zeigt über Firma (parentcustomerid) auf Firma (je)",
                "",
            ].join("\n"),
        );
    });

    it("is an SVG that holds every card and link label and escapes what is not text", () => {
        const diagram = buildDiagram(plan(), { ...names, label: (id) => (id === "n1" ? "Müller & Söhne <GmbH>" : "Kontakt") });
        const svg = toSvg(diagram, words, palette);
        expect(svg.startsWith("<svg xmlns=")).toBe(true);
        expect(svg).toContain("Müller &amp; Söhne &lt;GmbH&gt;");
        expect(svg).toContain("Firma (parentcustomerid), je");
        expect(svg).toContain("100 Datensätze");
        expect(svg).toContain('fill="#c30"');
        // One rectangle for the background and one for each card.
        expect(svg.match(/<rect /g)).toHaveLength(3);
    });

    it("draws links between the same two cards side by side, so their labels do not print on top of each other", () => {
        const diagram = buildDiagram(plan(), names);
        const twice = { ...diagram, links: [...diagram.links, { from: "n2", to: "n1", column: "Zweite Spalte", mode: "assign" as const }] };
        const svg = toSvg(twice, words, palette);
        const labelY = (text: string) => Number(new RegExp(`<text x="[^"]+" y="([^"]+)"[^>]*>${text}`).exec(svg)?.[1]);
        expect(labelY("Firma \\(parentcustomerid\\), je")).not.toBe(labelY("Zweite Spalte, verteilt"));
    });

    it("widens a card for its longest line", () => {
        const long = buildDiagram(plan(), { ...names, label: (id) => (id === "n1" ? "Eine sehr lange Bezeichnung einer Karte mit viel Text" : "Kontakt") });
        const widths = (svg: string) => [...svg.matchAll(/<rect x="[^"]+" y="[^"]+" width="([^"]+)"/g)].map((m) => Number(m[1]));
        expect(Math.max(...widths(toSvg(long, words, palette)))).toBeGreaterThan(Math.max(...widths(toSvg(buildDiagram(plan(), names), words, palette))));
    });

    it("shows a many-to-many link as a dotted arrow, a dotted curve and a sentence", () => {
        const diagram = { ...buildDiagram(plan(), names), associations: [{ from: "n1", to: "n2", relationship: "new_a_b", mode: "turn" as const }] };
        expect(toMermaid(diagram, words)).toContain('    c1 <-.->|"new_a_b, der Reihe nach"| c2');
        expect(toSvg(diagram, words, palette)).toContain('stroke-dasharray="6 4"');
        expect(toDescription(diagram, words)).toContain("- Firma und Kontakt sind über new_a_b verknüpft (der Reihe nach)");
    });

    describe("the geometry of a join", () => {
        const pathOf = (svg: string) => {
            const numbers = [...(/<path d="([^"]+)" fill="none"/.exec(svg)?.[1] ?? "").matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
            return { xs: numbers.filter((_, i) => i % 2 === 0), start: numbers.slice(0, 2), end: numbers.slice(-2) };
        };
        const rects = (svg: string) =>
            [...svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)].map((m) => ({ x: Number(m[1]), width: Number(m[3]) }));
        const widthOf = (svg: string) => Number(/ width="([^"]+)" height/.exec(svg)?.[1]);
        const withCards = (move: (x: number) => number) => {
            const base = buildDiagram(plan(), names);
            return { ...base, cards: base.cards.map((c) => ({ ...c, x: move(c.x) })) };
        };

        it("runs an N:N link from the right edge of the card on the left to the left edge of the card on the right, inside the picture", () => {
            const diagram = {
                ...buildDiagram(plan(), names),
                links: [],
                associations: [{ from: "n1", to: "n2", relationship: "new_a_b", mode: "all" as const }],
            };
            const svg = toSvg(diagram, words, palette);
            const [first, second] = rects(svg);
            const { xs, start, end } = pathOf(svg);
            expect(start[0]).toBe((first?.x ?? 0) + (first?.width ?? 0));
            expect(end[0]).toBe(second?.x);
            expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
            expect(Math.max(...xs)).toBeLessThanOrEqual(widthOf(svg));
            expect(svg).toContain('marker-start="url(#diagram-arrow)"');
        });

        it("turns around when the child stands left of its parent", () => {
            const diagram = buildDiagram(plan(), names);
            const left = { ...diagram, cards: diagram.cards.map((c) => ({ ...c, x: c.id === "n2" ? 0 : 400 })) };
            const svg = toSvg(left, words, palette);
            const { xs, start, end } = pathOf(svg);
            const [parent, child] = rects(svg);
            expect(start[0]).toBe((child?.x ?? 0) + (child?.width ?? 0));
            expect(end[0]).toBe(parent?.x);
            expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
            expect(Math.max(...xs)).toBeLessThanOrEqual(widthOf(svg));
        });

        it("joins cards above each other at their facing edges", () => {
            const base = buildDiagram(plan(), names);
            const stacked = { ...base, cards: base.cards.map((c) => ({ ...c, x: 0, y: c.id === "n1" ? 400 : 0 })) };
            const svg = toSvg(stacked, words, palette);
            const { xs, start, end } = pathOf(svg);
            const ys = [...svg.matchAll(/<rect x="[^"]+" y="([^"]+)" width="[^"]+" height="([^"]+)"/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
            const [parent, child] = ys;
            // The child (n2) is above its parent (n1): it leaves by its bottom edge and enters the parent's top edge.
            expect(start[1]).toBe((child?.[0] ?? 0) + (child?.[1] ?? 0));
            expect(end[1]).toBe(parent?.[0]);
            expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
        });

        it("keeps the offset of many joins between two cards on the cards", () => {
            const base = buildDiagram(plan(), names);
            const many = {
                ...base,
                links: Array.from({ length: 6 }, (_, i) => ({ from: "n2", to: "n1", column: `Spalte ${String(i)}`, mode: "assign" as const })),
            };
            const svg = toSvg(many, words, palette);
            const [first, second] = [...svg.matchAll(/<rect x="[^"]+" y="([^"]+)" width="[^"]+" height="([^"]+)"/g)].map(
                (m) => [Number(m[1]), Number(m[2])] as const,
            );
            for (const m of svg.matchAll(/<path d="M[\d.]+ ([\d.]+) C[^"]*? ([\d.]+)" fill="none"/g)) {
                const [y1, y2] = [Number(m[1]), Number(m[2])];
                expect(y1).toBeGreaterThan(second?.[0] ?? 0);
                expect(y1).toBeLessThan((second?.[0] ?? 0) + (second?.[1] ?? 0));
                expect(y2).toBeGreaterThan(first?.[0] ?? 0);
                expect(y2).toBeLessThan((first?.[0] ?? 0) + (first?.[1] ?? 0));
            }
        });

        it("draws labels after the cards, so a card never hides one", () => {
            const svg = toSvg(buildDiagram(plan(), names), words, palette);
            expect(svg.lastIndexOf("<rect ")).toBeLessThan(svg.indexOf("Firma (parentcustomerid), je"));
        });

        it("starts the picture at the cards, not at the origin of the canvas", () => {
            const svg = toSvg(
                withCards((x) => x + 5000),
                words,
                palette,
            );
            expect(widthOf(svg)).toBe(
                widthOf(
                    toSvg(
                        withCards((x) => x),
                        words,
                        palette,
                    ),
                ),
            );
        });
    });

    it("leaves characters out that XML does not allow", () => {
        const svg = toSvg(buildDiagram(plan(), { ...names, label: (id) => (id === "n1" ? "Fir\u0001ma" : "Kontakt") }), words, palette);
        expect(svg).not.toContain("\u0001");
        expect(svg).toContain(">Firma<");
    });

    it("is valid for a plan without cards", () => {
        expect(toMermaid(emptyDiagram(), words)).toBe("flowchart LR\n");
        expect(toDescription(emptyDiagram(), words)).toBe("Leer\n");
        const svg = toSvg(emptyDiagram(), words, palette);
        expect(svg).toContain('width="40" height="40"');
        expect(svg).not.toContain("NaN");
    });

    it("keeps quotes and ampersands in colours and names out of the SVG's syntax", () => {
        const svg = toSvg(buildDiagram(plan(), names), words, { ...palette, accent: 'red" onload="x&y' });
        expect(svg).toContain('fill="red&quot; onload=&quot;x&amp;y"');
    });
});

describe("a name as a file name", () => {
    it.each([
        ["Firmen: Kontakte?", "Firmen- Kontakte-"],
        ["Plan.", "Plan"],
        ["", "plan"],
        ["  ", "plan"],
        ["CON", "CON-"],
        ["nul.txt", "nul.txt-"],
        ["a".repeat(300), "a".repeat(100)],
        [`${"a".repeat(99)}.b`, "a".repeat(99)],
    ])("%j becomes %j", (name, expected) => {
        expect(safeFileName(name)).toBe(expected);
    });
});
