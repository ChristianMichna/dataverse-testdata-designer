/**
 * The write contract: how Dataverse answers the create and update requests a run sends.
 * Runs against the fake writer and, opt-in, a live environment, so the fake's rules for
 * bindings and status changes cannot drift from the real service.
 *
 * Live runs create a few records with the prefix TDG-CONTR- in standard tables (account, contact,
 * opportunity, task, salesorder, quote, incident, lead) and delete them again afterwards; close
 * activities go with the record they close.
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

        /** An account as customer for orders, quotes and cases. */
        async function customer(target: WriteTarget) {
            return `/accounts(${await create(target, "account", { name: "TDG-CONTR-Kunde" })})`;
        }

        const closeActivity = (activity: string, table: string, entitySet: string, id: string) => ({
            "@odata.type": `Microsoft.Dynamics.CRM.${activity}`,
            subject: "TDG-CONTR-Abschluss",
            [`${table}id@odata.bind`]: `/${entitySet}(${id})`,
        });

        it.each([
            ["FulfillSalesOrder", 100001],
            ["CancelSalesOrder", 4],
        ])("closes an order with %s and an order close activity", async (message, reason) => {
            const target = await createTarget();
            const order = await create(target, "salesorder", { name: "TDG-CONTR-Auftrag", "customerid_account@odata.bind": await customer(target) });
            const parameters = { OrderClose: closeActivity("orderclose", "salesorder", "salesorders", order), Status: reason };
            await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
        });

        it.each([
            ["salesorder", "name", 3, 100001],
            ["salesorder", "name", 2, 4],
            ["opportunity", "name", 1, 3],
            ["opportunity", "name", 2, 4],
            ["incident", "title", 1, 5],
        ])("rejects an update of %s to state %i, which only its message reaches", async (table, nameColumn, state, reason) => {
            const target = await createTarget();
            const customerBind = table === "opportunity" ? {} : { "customerid_account@odata.bind": await customer(target) };
            const id = await create(target, table, { [nameColumn]: "TDG-CONTR-Sonderstatus", ...customerBind });
            await expect(target.writer.update(table, id, { statecode: state, statuscode: reason })).rejects.toThrow();
        });

        it.each([
            ["WinQuote", 4],
            ["CloseQuote", 5],
        ])("activates a quote and closes it with %s", async (message, reason) => {
            const target = await createTarget();
            const quote = await create(target, "quote", { name: "TDG-CONTR-Angebot", "customerid_account@odata.bind": await customer(target) });
            await target.writer.update("quote", quote, { statecode: 1 });
            const parameters = { QuoteClose: closeActivity("quoteclose", "quote", "quotes", quote), Status: reason };
            await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
        });

        it.each([
            ["WinOpportunity", 3],
            ["LoseOpportunity", 4],
        ])("closes an opportunity with %s", async (message, reason) => {
            const target = await createTarget();
            const opportunity = await create(target, "opportunity", { name: "TDG-CONTR-Chance" });
            const parameters = { OpportunityClose: closeActivity("opportunityclose", "opportunity", "opportunities", opportunity), Status: reason };
            await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
        });

        it("resolves a case with CloseIncident and a case resolution", async () => {
            const target = await createTarget();
            const incident = await create(target, "incident", { title: "TDG-CONTR-Fall", "customerid_account@odata.bind": await customer(target) });
            const parameters = { IncidentResolution: closeActivity("incidentresolution", "incident", "incidents", incident), Status: 5 };
            await expect(target.writer.execute({ name: "CloseIncident", parameters })).resolves.toBeUndefined();
        });

        it("qualifies a lead without follow-up records", async () => {
            const target = await createTarget();
            const lead = await create(target, "lead", { lastname: "TDG-CONTR-Lead" });
            const parameters = { CreateAccount: false, CreateContact: false, CreateOpportunity: false, Status: 3 };
            await expect(target.writer.execute({ name: "QualifyLead", bound: { table: "lead", id: lead }, parameters })).resolves.toBeUndefined();
        });

        it("rejects a status reason that belongs to another state", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            await expect(target.writer.update("account", account, { statecode: 0, statuscode: 2 })).rejects.toThrow();
        });
    });
}
