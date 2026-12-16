/**
 * The collection file format: stable output, strict input.
 */
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
    addNode,
    connect,
    createCollection,
    emptyScenario,
    parseCollection,
    serializeCollection,
    setAlias,
    setCount,
    type Scenario,
} from "../../src/core/plan";

const golden = readFileSync(new URL("../golden/collection.v1.json", import.meta.url), "utf8");

/** The plan behind the golden file, built with the commands a user triggers on the canvas. */
function goldenScenario(): Scenario {
    const lookup = (column: string) => ({
        column,
        displayName: column,
        type: "lookup" as const,
        requiredLevel: "none" as const,
        targets: [{ table: "contact", referencedColumn: "contactid", navigationProperty: column, relationship: column }],
    });
    const lookups = [lookup("new_kundeid"), lookup("new_vermittlerid")];
    let s = { ...emptyScenario("Anfrage mit Kontakten") };
    s = addNode(s, "contact", { x: 0, y: 0 }).scenario;
    s = addNode(s, "contact", { x: 0, y: 200 }).scenario;
    s = addNode(s, "new_anfrage", { x: 320, y: 0 }).scenario;
    s = setAlias(setAlias(s, "n1", "Kunde"), "n2", " Vermittler ");
    s = setCount(setCount(s, "n1", 2), "n3", 3);
    for (const [column, to] of [
        ["new_kundeid", "n1"],
        ["new_vermittlerid", "n2"],
    ] as const) {
        const result = connect(s, { from: "n3", column, to }, lookups);
        if (!result.ok) throw new Error(result.error);
        s = result.scenario;
    }
    return s;
}

describe("collection file", () => {
    it("writes the documented version 1 format", () => {
        expect(serializeCollection(createCollection("Vertrieb", [goldenScenario()]))).toBe(golden);
    });

    it("reads the documented version 1 format", () => {
        const parsed = parseCollection(golden);
        expect(parsed).toEqual({ ok: true, collection: createCollection("Vertrieb", [goldenScenario()]) });
    });

    it("reads back every plan it writes", () => {
        const plans = fc
            .array(
                fc.record({
                    table: fc.constantFrom("contact", "account", "new_anfrage"),
                    count: fc.integer({ min: 1, max: 1000 }),
                    alias: fc.option(fc.string({ minLength: 1 })),
                }),
                { maxLength: 8 },
            )
            .map((specs) =>
                specs.reduce((s, spec, i) => {
                    const added = addNode(s, spec.table, { x: i * 10, y: i * 20 }).scenario;
                    return setAlias(setCount(added, `n${i + 1}`, spec.count), `n${i + 1}`, spec.alias ?? "");
                }, emptyScenario()),
            );
        fc.assert(
            fc.property(plans, fc.string({ minLength: 1 }), (scenario, name) => {
                const collection = createCollection(name, [scenario]);
                expect(parseCollection(serializeCollection(collection))).toEqual({ ok: true, collection });
            }),
        );
    });

    it("names the first problem of a broken file", () => {
        const broken = (change: (c: Record<string, unknown>) => void) => {
            const json = JSON.parse(golden) as Record<string, unknown>;
            change(json);
            return parseCollection(JSON.stringify(json));
        };
        expect(parseCollection("not json")).toMatchObject({ ok: false, error: "invalid-json" });
        expect(broken((c) => (c.format = "postman"))).toEqual({ ok: false, error: "wrong-format", detail: 'collection.format must be "tdg-collection"' });
        expect(broken((c) => (c.version = 2))).toEqual({ ok: false, error: "unsupported-version", detail: "collection.version 2 is not supported" });
        const nodes = (c: Record<string, unknown>) => (c.scenarios as Array<{ nodes: Array<Record<string, unknown>> }>)[0]!.nodes;
        const edges = (c: Record<string, unknown>) => (c.scenarios as Array<{ edges: Array<Record<string, unknown>> }>)[0]!.edges;
        const invalid = (detail: string) => ({ ok: false, error: "invalid-content", detail });
        expect(broken((c) => (nodes(c)[0]!.count = 0))).toEqual(invalid("collection.scenarios[0].nodes[0].count must be a whole number from 1 to 1000"));
        expect(broken((c) => (nodes(c)[1]!.count = 100000))).toEqual(invalid("collection.scenarios[0].nodes[1].count must be a whole number from 1 to 1000"));
        expect(broken((c) => (edges(c)[0]!.to = "n9"))).toEqual(invalid('collection.scenarios[0].edges[0] points to the unknown node "n9"'));
        expect(broken((c) => (edges(c)[1]!.column = "new_kundeid"))).toEqual(invalid("collection.scenarios[0].edges binds a lookup column twice"));
    });

    it("refuses a file that breaks the plan rules the canvas keeps", () => {
        const withEdges = (extra: Array<Record<string, unknown>>, change: (edges: Array<Record<string, unknown>>) => void = () => {}) => {
            const json = JSON.parse(golden) as { scenarios: Array<{ edges: Array<Record<string, unknown>> }> };
            const scenario = json.scenarios[0]!;
            scenario.edges.push(...extra);
            change(scenario.edges);
            const result = parseCollection(JSON.stringify(json));
            return result.ok ? "accepted" : `${result.error}: ${result.detail}`;
        };
        const edge = (id: string, from: string, to: string, column: string) => ({ id, from, to, column, targetTable: "contact", mode: "assign" });
        expect(withEdges([edge("e3", "n1", "n1", "parentcustomerid")])).toBe("invalid-content: collection.scenarios[0]: edge e3 points to its own node");
        expect(withEdges([], (e) => (e[0]!.targetTable = "account"))).toContain('edge e1 has targetTable "account" but its node is "contact"');
        expect(withEdges([{ ...edge("e3", "n1", "n3", "new_anfrageid"), targetTable: "new_anfrage" }])).toContain("closes a cycle");
        expect(withEdges([], (e) => (e[1]!.mode = "perParent"))).toContain("node n3 has more than one perParent edge");
    });
});
