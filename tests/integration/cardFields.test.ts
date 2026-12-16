/**
 * Fields a user adds to a card by hand. Only these fields (plus required columns, the run prefix,
 * lookups and the status) are written to a record, even when the table has hundreds of columns.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    createCollection,
    emptyScenario,
    parseCollection,
    serializeCollection,
    setField,
    setStatus,
    validateScenario,
    type Scenario,
} from "../../src/core/plan";
import { readAgentPlan } from "../../src/core/agent";
import { executeRun } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account"]) tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** One contact card with three columns chosen by the user: a fixed value, a pattern and an automatic one. */
function threeFields(): Scenario {
    let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
    s = ok(setField(s, "n1", column("contact", "gendercode"), { kind: "fixed", value: 2 }));
    s = ok(setField(s, "n1", column("contact", "firstname"), { kind: "pattern", pattern: "Anna {n}" }));
    return ok(setField(s, "n1", column("contact", "birthdate"), { kind: "generated" }));
}

describe("fields added to a card", () => {
    it("takes an automatic value for any column that takes a value, and for no other", () => {
        const s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        expect(setField(s, "n1", column("contact", "description"), { kind: "generated" }).ok).toBe(true);
        expect(setField(s, "n1", column("contact", "parentcustomerid"), { kind: "generated" })).toEqual({ ok: false, error: "not-editable" });
        expect(setField(s, "n1", column("contact", "fullname"), { kind: "generated" })).toEqual({ ok: false, error: "not-editable" });
    });

    it("generates a value for an automatic field and leaves every other optional column out of the preview", () => {
        const { records } = previewRun(threeFields(), tables, { seed: 3, now });
        const values = records[0]?.values ?? {};
        expect(values.firstname).toBe("Anna 1");
        expect(values.gendercode).toBe(2);
        expect(Object.keys(values).sort()).toEqual(["birthdate", "firstname", "gendercode", "lastname"]);
        expect(String(values.birthdate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // The automatic field is stable for a seed, like every generated value.
        expect(previewRun(threeFields(), tables, { seed: 3, now }).records[0]?.values.birthdate).toBe(values.birthdate);
    });

    it("writes only the card's fields, the required columns and the run prefix to Dataverse", async () => {
        const writer = createFakeDataverseWriter();
        const result = await executeRun(threeFields(), tables, writer, { seed: 3, now });
        expect(result).toMatchObject({ created: 1, failed: 0 });

        const sent = Object.keys(writer.requests[0]?.values ?? {}).sort();
        // lastname is the contact's required name column and carries the run prefix.
        expect(sent).toEqual(["birthdate", "firstname", "gendercode", "lastname"]);
        expect(sent.length).toBeLessThan(tables.contact?.columns.length ?? 0);
    });

    it("changes only the status columns when a record moves to its target status afterwards", async () => {
        const s = ok(setStatus(threeFields(), "n1", { state: 1, reason: 2 }, tables.contact?.columns ?? []));
        const writer = createFakeDataverseWriter();
        await executeRun(s, tables, writer, { seed: 3, now });

        const updates = writer.requests.filter((r) => r.method === "update");
        expect(updates.map((r) => Object.keys(r.values).sort())).toEqual([["statecode", "statuscode"]]);
    });

    it("keeps an automatic field through export and import, and reports one on an unknown column", () => {
        const text = serializeCollection(createCollection("C", [threeFields()]));
        const parsed = parseCollection(text);
        if (!parsed.ok) throw new Error(parsed.error);
        expect(parsed.collection.scenarios[0]?.nodes[0]?.fields.birthdate).toEqual({ kind: "generated" });

        const s = threeFields();
        const broken = { ...s, nodes: s.nodes.map((n) => ({ ...n, fields: { ...n.fields, new_gibt_es_nicht: { kind: "generated" as const } } })) };
        expect(validateScenario(broken, tables, [])).toContainEqual({ nodeId: "n1", code: "unknown-column", column: "new_gibt_es_nicht" });
    });

    it("lets an AI add a field without a value by naming the column as automatic", () => {
        const plan = readAgentPlan({ nodes: [{ table: "contact", fields: { birthdate: { kind: "generated" } } }], edges: [] });
        if (!plan.ok) throw new Error(plan.error);
        expect(plan.scenario.nodes[0]?.fields).toEqual({ birthdate: { kind: "generated" } });
    });

    it("leaves room for the field rows when it lays out cards the AI did not place", () => {
        const fields = Object.fromEntries(["description", "birthdate", "gendercode", "firstname", "emailaddress1"].map((c) => [c, { kind: "generated" }]));
        const plan = readAgentPlan({ nodes: [{ table: "contact", fields }, { table: "contact" }], edges: [] });
        if (!plan.ok) throw new Error(plan.error);
        const [first, second] = plan.scenario.nodes;
        // Same plan level, so the second card stands below the first: a card (about 240 px), its five 28 px field rows and a gap.
        expect((second?.position.y ?? 0) - (first?.position.y ?? 0)).toBeGreaterThanOrEqual(240 + 5 * 28 + 40);
    });
});
