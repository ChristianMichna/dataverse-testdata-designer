/**
 * The data preview: which records a run would create, with generated values, lookups and the
 * run prefix, computed without touching Dataverse.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createRunId, previewRun } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, connect, emptyScenario, setCount, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage", "salesorder"]) tables[table] = await loadTableDetail(client, table);
});

function plan(): Scenario {
    let s = emptyScenario();
    s = setCount(addNode(s, "contact", { x: 0, y: 0 }).scenario, "n1", 2);
    s = setCount(addNode(s, "contact", { x: 0, y: 0 }).scenario, "n2", 3);
    s = setCount(addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario, "n3", 2);
    for (const [column, to] of [
        ["new_kundeid", "n1"],
        ["new_vermittlerid", "n2"],
    ] as const) {
        const result = connect(s, { from: "n3", column, to }, tables.new_anfrage?.lookups ?? []);
        if (!result.ok) throw new Error(result.error);
        s = result.scenario;
    }
    return {
        ...s,
        nodes: s.nodes.map((n) =>
            n.id === "n3" ? { ...n, fields: { new_name: { kind: "pattern", pattern: "Anfrage {n}" }, new_kanal: { kind: "fixed", value: 100000003 } } } : n,
        ),
    };
}

describe("data preview", () => {
    it("creates parents first, links children per parent and hands out assigned records in turn", () => {
        const { records } = previewRun(plan(), tables, { seed: 7, now });
        const anfragen = records.filter((r) => r.nodeId === "n3");
        expect(records.map((r) => `${r.nodeId}#${r.number}`)).toEqual(["n1#1", "n1#2", "n2#1", "n2#2", "n2#3", "n3#1", "n3#2", "n3#3", "n3#4"]);
        expect(anfragen.map((r) => [r.links.new_kundeid?.number, r.links.new_vermittlerid?.number])).toEqual([
            [1, 1],
            [1, 2],
            [2, 3],
            [2, 1],
        ]);
    });

    it("writes the run prefix, patterns, fixed values and generated required values", () => {
        const { runId, records } = previewRun(plan(), tables, { seed: 7, now });
        expect(runId).toMatch(/^[2-9A-HJ-NP-Z]{5}$/);
        const anfrage = records.find((r) => r.nodeId === "n3" && r.number === 2);
        expect(anfrage?.values).toMatchObject({ new_name: `TDG-${runId}-Anfrage 2`, new_kanal: 100000003 });
        // contact: fullname is computed, so the required lastname carries the prefix.
        const contact = records.find((r) => r.nodeId === "n1");
        expect(contact?.values.lastname).toMatch(new RegExp(`^TDG-${runId}-\\S`));
        expect(Object.keys(contact?.values ?? {})).toEqual(["lastname"]);
    });

    it("gives the same records for the same seed and other values for another seed", () => {
        const first = previewRun(plan(), tables, { seed: 42, now });
        expect(previewRun(plan(), tables, { seed: 42, now })).toEqual(first);
        expect(previewRun(plan(), tables, { seed: 43, now }).records).not.toEqual(first.records);
    });

    it("keeps a card's values when another card is added", () => {
        const before = previewRun(plan(), tables, { seed: 5, now });
        const more = addNode(plan(), "salesorder", { x: 0, y: 0 }).scenario;
        const after = previewRun(more, tables, { seed: 5, now });
        const valuesOf = (r: typeof before) => r.records.filter((x) => x.nodeId === "n1").map((x) => x.values.lastname?.toString().slice(10));
        expect(valuesOf(after)).toEqual(valuesOf(before));
    });

    it("leaves out cards whose metadata is missing", () => {
        const s = addNode(emptyScenario(), "new_kampagne", { x: 0, y: 0 }).scenario;
        expect(previewRun(s, tables, { seed: 1, now }).records).toEqual([]);
    });
});

describe("run id", () => {
    it("uses five characters without look-alikes", () => {
        const ids = Array.from({ length: 200 }, (_, seed) => createRunId(seed));
        for (const id of ids) expect(id).toMatch(/^[2-9A-HJ-NP-Z]{5}$/);
        expect(new Set(ids).size).toBeGreaterThan(190);
    });
});
