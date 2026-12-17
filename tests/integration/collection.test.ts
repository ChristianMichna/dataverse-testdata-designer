/**
 * The collection file format: stable output, strict input.
 */
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type ColumnInfo } from "../../src/core/metadata";
import {
    addNode,
    connect,
    createCollection,
    emptyScenario,
    parseCollection,
    serializeCollection,
    setAlias,
    setCount,
    setField,
    setStatus,
    type CommandResult,
    type Scenario,
} from "../../src/core/plan";

const golden = readFileSync(new URL("../golden/collection.v1.json", import.meta.url), "utf8");

let anfrageColumns: ColumnInfo[] = [];

beforeAll(async () => {
    anfrageColumns = (await loadTableDetail(createFakeDataverseClient(), "new_anfrage")).columns;
});

function must(result: CommandResult): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

const anfrageColumn = (name: string) => anfrageColumns.find((c) => c.logicalName === name) as ColumnInfo;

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
        s = must(connect(s, { from: "n3", column, to }, lookups));
    }
    s = must(setField(s, "n3", anfrageColumn("new_name"), { kind: "pattern", pattern: "Anfrage {n}" }));
    s = must(setField(s, "n3", anfrageColumn("new_kanal"), { kind: "fixed", value: 100000003 }));
    return must(setStatus(s, "n3", { state: 1, reason: 100000001 }, anfrageColumns));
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
                    fields: fc.dictionary(
                        fc.string({ minLength: 1 }),
                        fc.oneof(
                            fc.record({
                                kind: fc.constant("fixed" as const),
                                value: fc.oneof(
                                    fc.string(),
                                    fc.boolean(),
                                    fc.double({ noNaN: true, noDefaultInfinity: true }).map((v) => (Object.is(v, -0) ? 0 : v)),
                                ),
                            }),
                            fc.record({ kind: fc.constant("pattern" as const), pattern: fc.string({ minLength: 1 }) }),
                        ),
                    ),
                    status: fc.option(fc.record({ state: fc.nat(), reason: fc.nat() })),
                }),
                { maxLength: 8 },
            )
            .map((specs) =>
                specs.reduce((s, spec, i) => {
                    const added = addNode(s, spec.table, { x: i * 10, y: i * 20 }).scenario;
                    const named = setAlias(setCount(added, `n${i + 1}`, spec.count), `n${i + 1}`, spec.alias ?? "");
                    // Values are checked against metadata by the commands; the file format only has to keep them.
                    return { ...named, nodes: named.nodes.map((n) => (n.id === `n${i + 1}` ? { ...n, fields: spec.fields, status: spec.status } : n)) };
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
        expect(broken((c) => (nodes(c)[0]!.table = "contact')?$top=1&x='"))).toEqual(
            invalid("collection.scenarios[0].nodes[0].table must be a table logical name (letters, digits and _)"),
        );
        expect(broken((c) => (edges(c)[0]!.column = "a/b"))).toEqual(
            invalid("collection.scenarios[0].edges[0].column must be a column logical name (letters, digits and _)"),
        );
        expect(broken((c) => (edges(c)[0]!.targetTable = "contact?x"))).toEqual(
            invalid("collection.scenarios[0].edges[0].targetTable must be a table logical name (letters, digits and _)"),
        );
        expect(broken((c) => (edges(c)[0]!.to = "n9"))).toEqual(invalid('collection.scenarios[0].edges[0] points to the unknown node "n9"'));
        expect(broken((c) => (edges(c)[1]!.column = "new_kundeid"))).toEqual(invalid("collection.scenarios[0].edges binds a lookup column twice"));
        expect(broken((c) => (nodes(c)[2]!.fields = { new_name: { kind: "random" } }))).toEqual(
            invalid(
                'collection.scenarios[0].nodes[2].fields.new_name.kind must be "fixed", "pattern", "list", "sequence", "range", "faker", "file" or "generated"',
            ),
        );
        expect(broken((c) => (nodes(c)[2]!.status = { state: 1, reason: "x" }))).toEqual(
            invalid("collection.scenarios[0].nodes[2].status.reason must be a number"),
        );
    });

    it("reads files written before cards had fields and a status", () => {
        const json = JSON.parse(golden) as { scenarios: Array<{ nodes: Array<Record<string, unknown>> }> };
        for (const node of json.scenarios[0]!.nodes) {
            delete node.fields;
            delete node.status;
        }
        const parsed = parseCollection(JSON.stringify(json));
        expect(parsed.ok && parsed.collection.scenarios[0]?.nodes.map((n) => [n.fields, n.status])).toEqual([
            [{}, null],
            [{}, null],
            [{}, null],
        ]);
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
        // Several "for each" lookups on one card are allowed (see multipliers.test.ts).
        expect(withEdges([], (e) => (e[1]!.mode = "perParent"))).toBe("accepted");
    });
});
