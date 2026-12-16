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
        expect(parseCollection("not json")).toMatchObject({ ok: false });
        expect(broken((c) => (c.format = "postman"))).toEqual({ ok: false, error: 'collection.format must be "tdg-collection"' });
        expect(broken((c) => (c.version = 2))).toEqual({ ok: false, error: "collection.version 2 is not supported" });
        const scenario = (c: Record<string, unknown>) => (c.scenarios as Array<Record<string, unknown[]>>)[0] as Record<string, Array<Record<string, unknown>>>;
        expect(broken((c) => ((scenario(c).nodes as Array<Record<string, unknown>>)[0]!.count = 0))).toEqual({
            ok: false,
            error: "collection.scenarios[0].nodes[0].count must be a whole number of at least 1",
        });
        expect(broken((c) => ((scenario(c).edges as Array<Record<string, unknown>>)[0]!.to = "n9"))).toEqual({
            ok: false,
            error: 'collection.scenarios[0].edges[0] points to the unknown node "n9"',
        });
        expect(broken((c) => ((scenario(c).edges as Array<Record<string, unknown>>)[1]!.column = "new_kundeid"))).toEqual({
            ok: false,
            error: "collection.scenarios[0].edges binds a lookup column twice",
        });
    });
});
