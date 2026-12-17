/**
 * Many-to-many relationships: a link between records of two cards through a relationship that has a table of its
 * own (an inquiry and its products, a user and their roles). The plan names the relationship, the run creates
 * all records first and then associates the pairs.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    associate,
    associationPairs,
    connect,
    createCollection,
    disassociate,
    emptyScenario,
    markExisting,
    parseCollection,
    removeNode,
    serializeCollection,
    setCount,
    setExistingFilter,
    totalRecords,
    validateScenario,
    type CommandResult,
    type Scenario,
} from "../../src/core/plan";
import { executeRun, type RunEvent } from "../../src/core/run";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage", "product"]) tables[table] = await loadTableDetail(client, table);
});

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};

const withoutAssociations = (s: Scenario): Scenario => ({ ...s, associations: undefined });

/** The first association of a plan that has one. */
function first(s: Scenario) {
    const [link] = s.associations ?? [];
    if (!link) throw new Error("no association");
    return link;
}

/** `inquiries` inquiries (with their customer) and `products` products, to be linked through new_anfrage_product. */
function plan(inquiries: number, products: number, mode: "all" | "turn" = "all"): Scenario {
    let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
    s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", inquiries);
    s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    s = setCount(addNode(s, "product", { x: 300, y: 200 }).scenario, "n3", products);
    return ok(associate(s, { from: "n2", to: "n3", relationship: "new_anfrage_product", mode }, tables));
}

async function run(s: Scenario) {
    const writer = createFakeDataverseWriter();
    const events: RunEvent[] = [];
    const result = await executeRun(s, tables, writer, { seed: 1, now, client: createFakeDataverseClient(), onEvent: (e) => events.push(e) });
    return { result, writer, events };
}

describe("the many-to-many relationships of a table", () => {
    it("are read from the metadata, from either side", () => {
        expect(tables.new_anfrage?.manyToMany).toEqual([{ relationship: "new_anfrage_product", otherTable: "product" }]);
        expect(tables.product?.manyToMany).toEqual([{ relationship: "new_anfrage_product", otherTable: "new_anfrage" }]);
        expect(tables.contact?.manyToMany).toEqual([]);
    });
});

describe("associating two cards", () => {
    it("links the records of the cards without creating anything more", () => {
        const s = plan(2, 3);
        expect(s.associations).toEqual([{ id: "a1", from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }]);
        expect(totalRecords(s)).toBe(1 + 2 + 3);
    });

    it("can be named from either side, and the other side is then the same link", () => {
        const bare = withoutAssociations(plan(1, 1));
        const fromProduct = ok(associate(bare, { from: "n3", to: "n2", relationship: "new_anfrage_product", mode: "all" }, tables));
        expect(fromProduct.associations).toHaveLength(1);
        expect(associate(fromProduct, { from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }, tables)).toEqual({
            ok: false,
            error: "already-associated",
        });
    });

    it("refuses what the metadata does not allow", () => {
        const s = plan(1, 1);
        const bare = withoutAssociations(s);
        const refuse = (from: string, to: string, relationship: string) => associate(bare, { from, to, relationship, mode: "all" }, tables);
        expect(refuse("n2", "n3", "no_such_relationship")).toEqual({ ok: false, error: "no-relationship" });
        expect(refuse("n1", "n3", "new_anfrage_product")).toEqual({ ok: false, error: "no-relationship" });
        expect(refuse("n2", "n2", "new_anfrage_product")).toEqual({ ok: false, error: "self-reference" });
        expect(refuse("n2", "n9", "new_anfrage_product")).toEqual({ ok: false, error: "unknown-node" });
        expect(associate(s, { from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "turn" }, tables)).toEqual({
            ok: false,
            error: "already-associated",
        });
    });

    it("pairs every record with every record, or hands them out in turn", () => {
        const all = plan(2, 3);
        expect(associationPairs(all, first(all))).toHaveLength(6);
        const turn = plan(5, 2, "turn");
        expect(associationPairs(turn, first(turn))).toEqual([
            { from: 1, to: 1 },
            { from: 2, to: 2 },
            { from: 3, to: 1 },
            { from: 4, to: 2 },
            { from: 5, to: 1 },
        ]);
    });

    it("goes away with the card or when it is taken off", () => {
        const s = plan(1, 1);
        expect(removeNode(s, "n3").associations ?? []).toEqual([]);
        expect(disassociate(s, "a1").associations ?? []).toEqual([]);
    });

    it("is checked against the metadata of the environment, and limited", () => {
        expect(validateScenario(plan(2, 2), tables, [])).toEqual([]);
        const foreign = { ...plan(1, 1), associations: [{ id: "a1", from: "n2", to: "n3", relationship: "gone", mode: "all" as const }] };
        expect(validateScenario(foreign, tables, [])).toEqual([{ nodeId: "n2", code: "unknown-relationship", column: "gone" }]);
        expect(validateScenario(plan(200, 200), tables, []).map((i) => i.code)).toContain("too-many-associations");
    });
});

describe("running a plan with associations", () => {
    it("creates every record first, then associates each pair", async () => {
        const { result, writer } = await run(plan(2, 3));
        expect(result).toMatchObject({ created: 6, failed: 0, skipped: 0, associated: 6 });
        // The records were created in batches, and the ids from those batches reach the links.
        expect(writer.requests.some((r) => r.method === "createMany")).toBe(true);
        expect(writer.associations).toHaveLength(6);
        expect(writer.associations[0]).toMatchObject({ table: "new_anfrage", relationship: "new_anfrage_product", otherTable: "product" });
    });

    it("leaves out a pair when one of its records was not created (the failed record is the one reported)", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("product", "Boom");
        const events: RunEvent[] = [];
        const result = await executeRun(plan(1, 2), tables, writer, { seed: 1, now, onEvent: (e) => events.push(e) });
        expect(result).toMatchObject({ associated: 1, failed: 1 });
        expect(writer.associations).toHaveLength(1);
    });

    it("reports an association the environment refuses and goes on with the others", async () => {
        const writer = createFakeDataverseWriter();
        writer.failNext("new_anfrage", "Refused", "associate");
        const events: RunEvent[] = [];
        const result = await executeRun(plan(1, 2), tables, writer, { seed: 1, now, onEvent: (e) => events.push(e) });
        expect(result).toMatchObject({ created: 4, associated: 1, failed: 1 });
        expect(events.flatMap((e) => (e.outcome === "failed" ? [e.message] : []))).toEqual([expect.stringContaining("Refused") as string]);
    });

    it("can link new records to a record that already exists", async () => {
        let s = ok(markExisting(addNode(emptyScenario(), "product", { x: 0, y: 0 }).scenario, "n1", true));
        const column = tables.product?.columns.find((c) => c.logicalName === "name");
        if (!column) throw new Error("product.name missing");
        s = ok(setExistingFilter(s, "n1", column, "Standardprodukt"));
        s = setCount(addNode(s, "contact", { x: 300, y: 0 }).scenario, "n2", 1);
        s = setCount(addNode(s, "new_anfrage", { x: 300, y: 100 }).scenario, "n3", 2);
        s = ok(connect(s, { from: "n3", column: "new_kundeid", to: "n2" }, tables.new_anfrage?.lookups ?? []));
        s = ok(associate(s, { from: "n3", to: "n1", relationship: "new_anfrage_product", mode: "all" }, tables));
        const { result, writer } = await run(s);
        expect(result).toMatchObject({ created: 3, failed: 0, associated: 2 });
        expect(writer.associations.map((a) => a.otherId)).toEqual(Array(2).fill("00000000-0000-4000-8000-0000000000e1"));
    });
});

describe("associations in a collection file", () => {
    it("survive a round trip, and a plan without them writes nothing new", () => {
        const s = plan(1, 1);
        const back = parseCollection(serializeCollection(createCollection("T", [s])));
        expect(back.ok && back.collection.scenarios[0]).toEqual(s);
        const plain = JSON.parse(serializeCollection(createCollection("T", [emptyScenario()]))) as { scenarios: Array<Record<string, unknown>> };
        expect("associations" in (plain.scenarios[0] ?? {})).toBe(false);
    });

    it("refuses an association that names a card that is not there", () => {
        const file = JSON.parse(serializeCollection(createCollection("T", [plan(1, 1)]))) as { scenarios: Array<{ associations: Array<{ to: string }> }> };
        const bad = file.scenarios[0]?.associations[0];
        if (bad) bad.to = "n9";
        expect(parseCollection(JSON.stringify(file)).ok).toBe(false);
    });

    it("gives up on a relationship after ten refused links instead of failing every pair", async () => {
        const writer = createFakeDataverseWriter();
        for (let i = 0; i < 30; i++) writer.failNext("new_anfrage", "Refused", "associate");
        const events: RunEvent[] = [];
        const result = await executeRun(plan(5, 5), tables, writer, { seed: 1, now, onEvent: (e) => events.push(e) });
        // One entry says why the rest was not tried.
        expect(events.filter((e) => e.outcome === "skipped")).toEqual([
            expect.objectContaining({ link: expect.objectContaining({ relationship: "new_anfrage_product" }) as unknown }),
        ]);
        // Links already under way (up to four) still finish and fail; every other pair is skipped.
        expect(result.associated).toBe(0);
        expect(result.failed).toBeGreaterThanOrEqual(10);
        expect(result.failed).toBeLessThan(15);
        expect(result.failed + result.skipped).toBe(25);
    });

    it("refuses a file that links the same two cards through the same relationship twice, in either direction", () => {
        const s = plan(1, 1);
        const doubled = {
            ...s,
            associations: [...(s.associations ?? []), { id: "a2", from: "n3", to: "n2", relationship: "new_anfrage_product", mode: "all" as const }],
        };
        const parsed = parseCollection(serializeCollection(createCollection("Doppelt", [doubled])));
        expect(parsed).toMatchObject({ ok: false, detail: expect.stringContaining("again") as unknown });
    });
});
