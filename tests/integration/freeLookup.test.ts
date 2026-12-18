/** Which lookup a new link of a card goes through (the command palette uses it), read from the demo environment's metadata. */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, freeLookupTo, type Scenario } from "../../src/core/plan";

let request: TableDetail;

beforeAll(async () => {
    request = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
});

const build = (...tables: string[]): Scenario => tables.reduce((s, table, i) => addNode(s, table, { x: i * 300, y: 0 }).scenario, emptyScenario());

describe("freeLookupTo", () => {
    it("takes the required lookup first, then the others by name, skipping the ones in use", () => {
        let s = build("contact", "new_anfrage");
        expect(freeLookupTo(s, "n2", "contact", request)?.column).toBe("new_kundeid");
        const bind = (column: string) => {
            const result = connect(s, { from: "n2", column, to: "n1" }, request.lookups);
            if (!result.ok) throw new Error(result.error);
            s = result.scenario;
        };
        bind("new_kundeid");
        expect(freeLookupTo(s, "n2", "contact", request)?.column).toBe("new_ansprechpartnerid");
        bind("new_ansprechpartnerid");
        bind("new_vermittlerid");
        expect(freeLookupTo(s, "n2", "contact", request)).toBeUndefined();
    });

    it("never takes a lookup a record cannot be created with", () => {
        const s = build("new_anfrage");
        const locked: TableDetail = {
            ...request,
            columns: request.columns.map((c) => (c.logicalName.startsWith("new_") ? { ...c, isValidForCreate: false } : c)),
        };
        expect(freeLookupTo(s, "n1", "contact", request)).toBeDefined();
        expect(freeLookupTo(s, "n1", "contact", locked)).toBeUndefined();
    });

    it("offers nothing for a card that is an existing record", () => {
        const s = build("new_anfrage");
        const existing: Scenario = { ...s, nodes: s.nodes.map((n) => ({ ...n, existing: { column: "new_name", value: "x" } })) };
        expect(freeLookupTo(existing, "n1", "contact", request)).toBeUndefined();
    });
});
