/**
 * A plan derived from an existing record: the record as a card with its values, its lookups as cards for existing
 * records (or copies), read through the same client as the designer and completed by the reader an AI plan goes through.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { checkPlan, readAgentPlan } from "../../src/core/agent";
import { derivePlanFromRecord } from "../../src/core/derive";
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
        if (!result.ok) throw new Error(result.error);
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
            if (!result.ok) throw new Error(result.error);
            const read = readAgentPlan(result.plan);
            if (!read.ok) throw new Error(read.error);
            expect((await checkPlan(client, read.scenario, { seed: 1, now })).problems).toEqual([]);
        }
    });

    it("says when no record, or more than one, has the value", async () => {
        expect(await derivePlanFromRecord(client, loadDetail, { table: "contact", column: "lastname", value: "Gibt es nicht", copyParents: false })).toEqual({
            ok: false,
            error: "No contact record with lastname = Gibt es nicht was found.",
        });
        const twins = createFakeDataverseClient({
            ...(await import("../../src/adapters/fake/fixtures/demoEnvironment")).demoEnvironment,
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
        expect(result).toMatchObject({ ok: false, error: expect.stringContaining("More than one contact record") as unknown });
    });

    it("refuses a column a record cannot be found by", async () => {
        const result = await derivePlanFromRecord(client, loadDetail, { table: "contact", column: "contactid", value: "x", copyParents: false });
        expect(result).toMatchObject({ ok: false });
    });
});
