/**
 * The write contract: how Dataverse answers the create and update requests a run sends.
 * Runs against the fake writer and, opt-in, a live environment, so the fake's rules for
 * bindings and status changes cannot drift from the real service.
 *
 * Live runs create a few records with the prefix TDG-CONTR- in the standard tables account,
 * contact, opportunity and task and delete them again afterwards.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { DataverseWriter } from "../../src/core/ports";

export interface WriteTarget {
    writer: DataverseWriter;
    /** Deletes a record the test created. Test support only, the tool itself never deletes. */
    remove(table: string, id: string): Promise<void>;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING_ID = "00000000-0000-0000-0000-00000000c0de";

export function describeWriteContract(name: string, createTarget: () => Promise<WriteTarget>): void {
    describe(`Dataverse write contract: ${name}`, () => {
        const created: Array<{ table: string; id: string; target: WriteTarget }> = [];

        async function create(target: WriteTarget, table: string, record: Record<string, unknown>) {
            const id = await target.writer.create(table, record);
            created.unshift({ table, id, target });
            return id;
        }

        afterEach(async () => {
            // Children first, so no lookup blocks a delete.
            for (const { table, id, target } of created.splice(0)) await target.remove(table, id);
        });

        it("creates a record and returns its id", async () => {
            const target = await createTarget();
            expect(await create(target, "account", { name: "TDG-CONTR-Firma" })).toMatch(GUID);
        });

        it("binds a polymorphic lookup through its navigation property and the target's entity set", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            const contact = await create(target, "contact", { lastname: "TDG-CONTR-Kontakt", "parentcustomerid_account@odata.bind": `/accounts(${account})` });
            expect(contact).toMatch(GUID);
        });

        it("rejects a binding to a record that does not exist", async () => {
            const target = await createTarget();
            await expect(
                target.writer.create("contact", { lastname: "TDG-CONTR-Kontakt", "parentcustomerid_account@odata.bind": `/accounts(${MISSING_ID})` }),
            ).rejects.toThrow();
        });

        it("rejects a column the table does not have", async () => {
            const target = await createTarget();
            await expect(target.writer.create("account", { name: "TDG-CONTR-Firma", tdg_gibtesnicht: "x" })).rejects.toThrow();
        });

        it("takes a plain date for a date-only column and UTC date-times for user-local columns", async () => {
            const target = await createTarget();
            expect(await create(target, "contact", { lastname: "TDG-CONTR-Kontakt", birthdate: "1990-05-17" })).toMatch(GUID);
            expect(await create(target, "opportunity", { name: "TDG-CONTR-Chance", estimatedclosedate: "2026-12-16T00:00:00Z" })).toMatch(GUID);
            expect(await create(target, "task", { subject: "TDG-CONTR-Aufgabe", scheduledend: "2026-12-16T10:30:00Z" })).toMatch(GUID);
        });

        it("rejects a time on a column with the date-only behaviour", async () => {
            const target = await createTarget();
            await expect(target.writer.create("contact", { lastname: "TDG-CONTR-Kontakt", birthdate: "1990-05-17T10:00:00Z" })).rejects.toThrow();
        });

        it("creates a record with a status reason of the active state", async () => {
            const target = await createTarget();
            expect(await create(target, "account", { name: "TDG-CONTR-Firma", statuscode: 1 })).toMatch(GUID);
        });

        it("moves a record to the inactive state with an update", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            await expect(target.writer.update("account", account, { statecode: 1, statuscode: 2 })).resolves.toBeUndefined();
        });

        it("rejects a status reason that belongs to another state", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            await expect(target.writer.update("account", account, { statecode: 0, statuscode: 2 })).rejects.toThrow();
        });
    });
}
