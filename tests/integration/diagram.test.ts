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
});
