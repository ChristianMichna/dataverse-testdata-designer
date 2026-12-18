/**
 * A card for existing records can be a pool: the first N records that match are handed out to the records that point to
 * the card, in turn or by chance (the same chance for the same seed), instead of all pointing to the first match.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    connect,
    emptyScenario,
    markExisting,
    MAX_POOL,
    parseCollection,
    serializeCollection,
    setCount,
    setExistingFilter,
    setPool,
    type Scenario,
} from "../../src/core/plan";
import { executeRun } from "../../src/core/run";
import { singlesOnly } from "../support/singlesOnly";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-00000000a${String(n).padStart(3, "0")}`;
const contacts = [1, 2, 3, 4].map((n) => ({ contactid: id(n), lastname: "Pool", firstname: `Nr${String(n)}` }));

const environment = { ...demoEnvironment, records: { ...demoEnvironment.records, contact: [...(demoEnvironment.records?.contact ?? []), ...contacts] } };
const world = () => createFakeDataverseClient(environment);

beforeAll(async () => {
    const client = world();
    for (const table of ["contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

function must(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** `count` requests whose customer is taken from a pool of `size` contacts with the last name Pool. */
function requests(size: number, order: "turn" | "random", count: number): Scenario {
    const lastname = tables.contact?.columns.find((c) => c.logicalName === "lastname");
    if (!lastname) throw new Error("no lastname");
    let s = must(markExisting(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", true));
    s = must(setExistingFilter(s, "n1", lastname, "Pool"));
    s = must(setPool(s, "n1", size, order));
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", count);
    return must(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
}

const numbers = (s: Scenario, seed = 1) => previewRun(s, tables, { seed, now }).records.map((r) => r.links.new_kundeid?.number);

describe("a pool of existing records", () => {
    it("hands the records out in turn", () => {
        expect(numbers(requests(3, "turn", 7))).toEqual([1, 2, 3, 1, 2, 3, 1]);
    });

    it("draws by chance, the same for the same seed and different for another", () => {
        const s = requests(4, "random", 60);
        const first = numbers(s, 1);
        expect(numbers(s, 1)).toEqual(first);
        expect(numbers(s, 2)).not.toEqual(first);
        expect(first.every((n) => n !== undefined && n >= 1 && n <= 4)).toBe(true);
        // Every record of the pool is used by 60 requests.
        expect(new Set(first)).toEqual(new Set([1, 2, 3, 4]));
    });

    it("binds each request to a different record of the pool in the run", async () => {
        const writer = createFakeDataverseWriter(environment);
        const result = await executeRun(requests(3, "turn", 4), tables, singlesOnly(writer), { seed: 7, now, client: world() });
        expect(result.failed).toBe(0);
        const bound = writer.requests
            .filter((r) => r.table === "new_anfrage")
            .map((r) => String(r.values["new_KundeId@odata.bind"] ?? r.values["new_kundeid@odata.bind"]));
        expect(bound).toEqual([1, 2, 3, 1].map((n) => `/contacts(${id(n)})`));
    });

    /** The contact each created request points to, in creation order. */
    const boundContacts = (writer: ReturnType<typeof createFakeDataverseWriter>) =>
        writer.requests.filter((r) => r.table === "new_anfrage").map((r) => String(Object.values(r.values).find((v) => String(v).startsWith("/contacts("))));

    it("uses the records found again in turn when fewer exist than asked for", async () => {
        const writer = createFakeDataverseWriter(environment);
        const result = await executeRun(requests(10, "turn", 6), tables, singlesOnly(writer), { seed: 7, now, client: world() });
        expect(result.failed).toBe(0);
        expect(boundContacts(writer)).toEqual([1, 2, 3, 4, 1, 2].map((n) => `/contacts(${id(n)})`));
    });

    it("binds by chance what the preview showed for the same seed", async () => {
        const writer = createFakeDataverseWriter(environment);
        const s = requests(4, "random", 8);
        const result = await executeRun(s, tables, singlesOnly(writer), { seed: 5, now, client: world() });
        expect(result.failed).toBe(0);
        expect(boundContacts(writer)).toEqual(numbers(s, 5).map((n) => `/contacts(${id(n ?? 0)})`));
    });

    it("fails before creating anything when no record matches", async () => {
        const writer = createFakeDataverseWriter(environment);
        const lastname = tables.contact?.columns.find((c) => c.logicalName === "lastname");
        if (!lastname) throw new Error("no lastname");
        const s = must(setExistingFilter(requests(3, "turn", 2), "n1", lastname, "Nobody"));
        const result = await executeRun(s, tables, singlesOnly(writer), { seed: 7, now, client: world() });
        expect(writer.requests).toEqual([]);
        expect(result.failed).toBeGreaterThan(0);
    });

    it("is one record again at size 1, refuses a size over the limit and is kept in the file", () => {
        const s = requests(3, "turn", 2);
        expect(must(setPool(s, "n1", 1, "turn")).nodes[0]?.existing).not.toHaveProperty("pool");
        expect(must(setPool(s, "n1", 9999, "turn")).nodes[0]?.existing?.pool?.size).toBe(MAX_POOL);
        const file = serializeCollection({ format: "tdg-collection", version: 1, name: "x", scenarios: [requests(5, "random", 2)] });
        const back = parseCollection(file);
        expect(back.ok && back.collection.scenarios[0]?.nodes[0]?.existing?.pool).toEqual({ size: 5, order: "random" });
        expect(parseCollection(file.replace('"random"', '"sometimes"')).ok).toBe(false);
        expect(parseCollection(file.replace('"size": 5', '"size": 1')).ok).toBe(false);
        expect(setPool(requests(2, "turn", 1), "n2", 3, "turn")).toEqual({ ok: false, error: "not-existing-record" });
    });
});
