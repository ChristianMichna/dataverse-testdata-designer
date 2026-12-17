/**
 * A plan derived from an existing record: the record as a card with its values, its lookups as cards for existing
 * records (or copies), read through the same client as the designer and completed by the reader an AI plan goes through.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { checkPlan, readAgentPlan } from "../../src/core/agent";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { A, relationship } from "../../src/adapters/fake/fixtures/rawBuilders";
import { derivePlanFromRecord, parseSearchValue } from "../../src/core/derive";
import { loadTableDetail } from "../../src/core/metadata";

const client = createFakeDataverseClient();
const details = new Map<string, ReturnType<typeof loadTableDetail>>();
const loadDetail = (table: string) => {
    let detail = details.get(table);
    if (!detail) details.set(table, (detail = loadTableDetail(client, table)));
    return detail;
};
const now = new Date("2026-12-17T10:00:00Z");

describe("derive a plan from a record", () => {
    it("makes a card of the record with its values and points its lookups at the records they name", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, {
            table: "new_anfrage",
            column: "new_name",
            value: "Anfrage Beispiel",
            copyParents: false,
        });
        expect(result).toMatchObject({ ok: true, name: "Anfrage: Anfrage Beispiel" });
        if (!result.ok) return;
        expect(result.plan.nodes).toEqual([
            { id: "n1", table: "new_anfrage", count: 1, fields: { new_name: "Anfrage Beispiel", new_kanal: 100000003 } },
            { id: "n2", table: "contact", existing: { column: "fullname", value: "Erika Beispiel" } },
        ]);
        expect(result.plan.edges).toEqual([{ from: "n1", to: "n2", column: "new_kundeid" }]);
    });

    it("copies the records the lookups point to when asked", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, {
            table: "new_anfrage",
            column: "new_name",
            value: "Anfrage Beispiel",
            copyParents: true,
        });
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        expect(result.plan.nodes[1]).toMatchObject({
            id: "n2",
            table: "contact",
            count: 1,
            fields: { firstname: "Erika", lastname: "Beispiel", emailaddress1: "erika@example.invalid" },
        });
        expect(result.plan.nodes[1]).not.toHaveProperty("existing");
    });

    it("gives a plan the reader accepts and the check passes, ready to run", async () => {
        for (const copyParents of [false, true]) {
            const result = await derivePlanFromRecord(client, loadDetail, { table: "new_anfrage", column: "new_name", value: "Anfrage Beispiel", copyParents });
            if (!result.ok) throw new Error(JSON.stringify(result.failure));
            const read = readAgentPlan(result.plan);
            if (!read.ok) throw new Error(read.error);
            expect((await checkPlan(client, read.scenario, { seed: 1, now })).problems).toEqual([]);
        }
    });

    it("says when no record, or more than one, has the value", async () => {
        expect(await derivePlanFromRecord(client, loadDetail, { table: "contact", column: "lastname", value: "Gibt es nicht", copyParents: false })).toEqual({
            ok: false,
            failure: { kind: "notFound", table: "contact", column: "lastname", value: "Gibt es nicht" },
        });
        const twins = createFakeDataverseClient({
            ...demoEnvironment,
            records: {
                contact: [
                    { contactid: "a", lastname: "Gleich" },
                    { contactid: "b", lastname: "Gleich" },
                ],
            },
        });
        const result = await derivePlanFromRecord(twins, (table) => loadTableDetail(twins, table), {
            table: "contact",
            column: "lastname",
            value: "Gleich",
            copyParents: false,
        });
        expect(result).toEqual({ ok: false, failure: { kind: "ambiguous", table: "contact", column: "lastname", value: "Gleich" } });
    });

    it("refuses a column a record cannot be found by", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, { table: "contact", column: "contactid", value: "x", copyParents: false });
        expect(result).toEqual({ ok: false, failure: { kind: "column", column: "contactid" } });
    });

    it("follows a lookup that points to an account as well as one that points to a contact (a customer lookup)", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, { table: "contact", column: "lastname", value: "Beispiel", copyParents: false });
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        expect(result.plan.nodes[1]).toEqual({ id: "n2", table: "account", existing: { column: "name", value: "Beispiel GmbH" } });
        expect(result.plan.edges).toEqual([{ from: "n1", to: "n2", column: "parentcustomerid" }]);
    });
});

/** The demo environment with more requests: a read-only lookup, a shared parent, a status, an id nobody has. */
describe("derive a plan from records with more to them", () => {
    const erika = "00000000-0000-4000-8000-0000000000f1";
    const withRequests = (rows: Array<Record<string, unknown>>) =>
        createFakeDataverseClient({
            ...demoEnvironment,
            attributes: {
                ...demoEnvironment.attributes,
                new_anfrage: [
                    ...(demoEnvironment.attributes.new_anfrage ?? []),
                    A.lookup("createdby", "Erstellt von", ["contact"], { create: false, update: false }),
                ],
            },
            relationships: [
                ...demoEnvironment.relationships,
                relationship({
                    schemaName: "contact_new_anfrage_createdby",
                    referencingEntity: "new_anfrage",
                    referencingAttribute: "createdby",
                    referencedEntity: "contact",
                    referencedAttribute: "contactid",
                    referencingNav: "createdby",
                    referencedNav: "contact_new_anfrage_createdby",
                }),
            ],
            records: { ...demoEnvironment.records, new_anfrage: rows },
        });
    const derive = (env: ReturnType<typeof withRequests>, value: string, copyParents = false) =>
        derivePlanFromRecord(env, (table) => loadTableDetail(env, table), { table: "new_anfrage", column: "new_name", value, copyParents });

    it("leaves out a lookup a record cannot be created with, such as the user who created it", async () => {
        const env = withRequests([{ new_anfrageid: "r1", new_name: "A1", _new_kundeid_value: erika, _createdby_value: erika, statecode: 0, statuscode: 1 }]);
        const result = await derive(env, "A1");
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        expect(result.plan.edges).toEqual([{ from: "n1", to: "n2", column: "new_kundeid" }]);
        expect(result.plan.nodes).toHaveLength(2);
    });

    it("makes one card of a record that two lookups point to", async () => {
        const env = withRequests([
            { new_anfrageid: "r1", new_name: "A2", _new_kundeid_value: erika, _new_vermittlerid_value: erika, statecode: 0, statuscode: 1 },
        ]);
        for (const copyParents of [false, true]) {
            const result = await derive(env, "A2", copyParents);
            if (!result.ok) throw new Error(JSON.stringify(result.failure));
            expect(result.plan.nodes).toHaveLength(2);
            expect(result.plan.edges).toEqual([
                { from: "n1", to: "n2", column: "new_kundeid" },
                { from: "n1", to: "n2", column: "new_vermittlerid" },
            ]);
        }
    });

    it("keeps the status of a record that is closed, and of an active one that is not in the first reason", async () => {
        const env = withRequests([
            { new_anfrageid: "r1", new_name: "Zu", _new_kundeid_value: erika, statecode: 1, statuscode: 100000001 },
            { new_anfrageid: "r2", new_name: "Läuft", _new_kundeid_value: erika, statecode: 0, statuscode: 100000000 },
            { new_anfrageid: "r3", new_name: "Neu", _new_kundeid_value: erika, statecode: 0, statuscode: 1 },
        ]);
        const statusOf = async (name: string) => {
            const result = await derive(env, name);
            if (!result.ok) throw new Error(JSON.stringify(result.failure));
            return result.plan.nodes[0]?.status;
        };
        expect(await statusOf("Zu")).toEqual({ state: 1, reason: 100000001 });
        expect(await statusOf("Läuft")).toEqual({ state: 0, reason: 100000000 });
        expect(await statusOf("Neu")).toBeUndefined();
    });

    it("leaves out a lookup whose record is gone", async () => {
        const env = withRequests([
            { new_anfrageid: "r1", new_name: "Waise", _new_kundeid_value: "00000000-0000-4000-8000-00000000dead", statecode: 0, statuscode: 1 },
        ]);
        const result = await derive(env, "Waise");
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        expect(result.plan.edges).toEqual([]);
        expect(result.plan.nodes).toHaveLength(1);
    });

    it("finds a record by a choice column", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, { table: "new_anfrage", column: "new_kanal", value: 100000003, copyParents: false });
        expect(result).toMatchObject({ ok: true });
    });
});

describe("the value typed for the search column", () => {
    const columns = async () => (await loadDetail("new_anfrage")).columns;
    const column = async (name: string) => {
        const found = (await columns()).find((c) => c.logicalName === name);
        if (!found) throw new Error(name);
        return found;
    };

    it("is read as the kind of the column", async () => {
        expect(parseSearchValue(await column("new_name"), " 42 ")).toBe("42");
        expect(parseSearchValue(await column("new_kanal"), "100000003")).toBe(100000003);
        const flag = (await loadDetail("contact")).columns.find((c) => c.logicalName === "donotemail");
        if (!flag) throw new Error("donotemail");
        expect(parseSearchValue(flag, "true")).toBe(true);
        expect(parseSearchValue(flag, "false")).toBe(false);
    });

    it("is refused when it does not fit", async () => {
        expect(parseSearchValue(await column("new_name"), "  ")).toBeNull();
        expect(parseSearchValue(await column("new_kanal"), "Messe")).toBeNull();
        expect(parseSearchValue(await column("new_kanal"), "7")).toBeNull();
        const flag = (await loadDetail("contact")).columns.find((c) => c.logicalName === "donotemail");
        if (!flag) throw new Error("donotemail");
        expect(parseSearchValue(flag, "ja")).toBeNull();
    });
});
