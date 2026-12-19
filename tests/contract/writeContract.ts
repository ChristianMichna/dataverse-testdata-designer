/**
 * The write contract: how Dataverse answers the create and update requests a run sends.
 * Runs against the fake writer and, opt-in, a live environment, so the fake's rules for
 * bindings and status changes cannot drift from the real service.
 *
 * Live runs create a few records with the prefix TDG-CONTR- in standard tables (account, contact,
 * opportunity, task, salesorder, quote, incident, lead, knowledgearticle) and delete them again afterwards; close
 * activities go with the record they close. Tests for tables the environment lacks (no Sales or Customer Service
 * app installed) are skipped with a note and show as skipped, not as passed.
 */
import { afterEach, describe, expect, it, type TestContext } from "vitest";
import type { DataverseClient, DataverseWriter } from "../../src/core/ports";
import { readBackUrl, rollupUrl } from "../../src/core/run/readBack";

export interface WriteTarget {
    writer: DataverseWriter;
    /** The tool's read side, which can read what the writer created (the read-back after a run). */
    client: DataverseClient;
    /** Deletes a record the test created. Test support only, the tool itself never deletes. */
    remove(table: string, id: string): Promise<void>;
    /** One column of a record the test created. Test support only. */
    read(table: string, id: string, column: string): Promise<unknown>;
    /** How many records of the table have exactly this value in the column. Test support only. */
    countWhere(table: string, column: string, value: string): Promise<number>;
    /** Whether the environment has the table. Left out where every table is there (the fake). */
    hasTable?(table: string): Promise<boolean>;
}

/** A table that usually has a rollup column, with the smallest record that can be created in it. */
interface RollupCandidate {
    table: string;
    set: string;
    record: Record<string, unknown>;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The user and the team the fake environment starts with. */
const USER = "00000000-0000-4000-8000-0000000000b1";
const TEAM = "00000000-0000-4000-8000-0000000000c1";
const MISSING_ID = "00000000-0000-0000-0000-00000000c0de";

export function describeWriteContract(name: string, createTarget: () => Promise<WriteTarget>): void {
    describe(`Dataverse write contract: ${name}`, () => {
        const created: Array<{ table: string; id: string; target: WriteTarget }> = [];

        /** The target, or a skip with a note when the environment lacks a table the test needs (e.g. no Sales app installed). */
        async function targetWith(context: TestContext, ...tables: string[]) {
            const target = await createTarget();
            for (const table of tables) {
                if (target.hasTable && !(await target.hasTable(table))) context.skip(`table '${table}' is not installed in this environment`);
            }
            return target;
        }

        async function create(target: WriteTarget, table: string, record: Record<string, unknown>) {
            const id = await target.writer.create(table, record);
            created.unshift({ table, id, target });
            return id;
        }

        afterEach(async () => {
            // Children first, so no lookup blocks a delete.
            for (const { table, id, target } of created.splice(0)) await target.remove(table, id);
        });

        it("reads a created record back by its id with only the columns asked for (the read-back after a run)", async () => {
            const target = await createTarget();
            const id = await create(target, "account", { name: "TDG-CONTR-Lesen" });
            const row = (await target.client.getJson(`accounts(${id})?$select=name`)) as Record<string, unknown>;
            expect(row).toMatchObject({ accountid: id, name: "TDG-CONTR-Lesen" });
            expect(
                Object.keys(row)
                    .filter((k) => !k.startsWith("@"))
                    .sort(),
            ).toEqual(["accountid", "name"]);
        });

        it("tells which columns are calculated or rollup (SourceType) and recalculates a rollup column of a created record", async (context) => {
            const target = await createTarget();
            // Tables that usually have a rollup column, each with the smallest record that can be created. Which of them does depends on the
            // installed apps: knowledgearticle (views, rating) is in every environment with Knowledge, account.opendeals comes with Sales.
            const candidates: RollupCandidate[] = [
                { table: "account", set: "accounts", record: { name: "TDG-CONTR-Rollup" } },
                { table: "knowledgearticle", set: "knowledgearticles", record: { title: "TDG-CONTR-Rollup", content: "<p>x</p>" } },
            ];
            let found: (RollupCandidate & { column: string }) | undefined;
            for (const candidate of candidates) {
                if (target.hasTable && !(await target.hasTable(candidate.table))) continue;
                // Where there is no hasTable (the fake, which has only the demo tables) a missing table answers "Could not find an entity"; any other error is a real failure.
                const attributes = (await target.client
                    .getJson(`EntityDefinitions(LogicalName='${candidate.table}')/Attributes?$select=LogicalName,SourceType`)
                    .catch((error: unknown) => {
                        if (!target.hasTable && error instanceof Error && error.message.includes("Could not find an entity")) return null;
                        throw error;
                    })) as { value: Array<{ LogicalName: string; SourceType: number | null }> } | null;
                if (!attributes) continue;
                // Every column answers SourceType: a number, or null for an ordinary column.
                for (const a of attributes.value)
                    expect(a.SourceType === null || typeof a.SourceType === "number", `${candidate.table}.${a.LogicalName}`).toBe(true);
                const rollup = attributes.value.find((a) => a.SourceType === 2);
                // Keep scanning after the first hit: the shape is asserted for every candidate.
                if (rollup && !found) found = { ...candidate, column: rollup.LogicalName };
            }
            if (!found) return context.skip(`none of ${candidates.map((c) => c.table).join(" and ")} has a rollup column in this environment`);
            const id = await create(target, found.table, found.record);
            // The values are only read: null before the first calculation, a number after it.
            const plain = (await target.client.getJson(readBackUrl(found.set, id, [found.column]))) as Record<string, unknown>;
            expect(plain).toHaveProperty(found.column);
            // The answer is the record with the recalculated column (and its `_date` and `_state` companions).
            const recalculated = (await target.client.getJson(rollupUrl(found.set, id, found.column))) as Record<string, unknown>;
            expect(recalculated).toMatchObject({ [`${found.table}id`]: id });
            expect(recalculated).toHaveProperty(found.column);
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

        it("creates a note with an attachment and a task for a contact, bound through the lookups that point to many tables", async () => {
            const target = await createTarget();
            const contact = await create(target, "contact", { lastname: "TDG-CONTR-Kontakt" });
            const note = await create(target, "annotation", {
                subject: "TDG-CONTR-Notiz",
                filename: "testdata-1.txt",
                mimetype: "text/plain",
                // "Testdata" as base64
                documentbody: "VGVzdGRhdGE=",
                "objectid_contact@odata.bind": `/contacts(${contact})`,
            });
            const task = await create(target, "task", { subject: "TDG-CONTR-Aufgabe", "regardingobjectid_contact_task@odata.bind": `/contacts(${contact})` });
            expect([note, task]).toEqual([expect.stringMatching(GUID), expect.stringMatching(GUID)]);
        });

        it("rejects a picture that is not a base64 image", async () => {
            const target = await createTarget();
            await expect(target.writer.create("contact", { lastname: "TDG-CONTR-Kontakt", entityimage: "kein bild" })).rejects.toThrow();
        });

        it("rejects a binding to a record that does not exist", async () => {
            const target = await createTarget();
            await expect(
                target.writer.create("contact", { lastname: "TDG-CONTR-Kontakt", "parentcustomerid_account@odata.bind": `/accounts(${MISSING_ID})` }),
            ).rejects.toThrow();
        });

        it("rejects a link through a relationship that does not connect the two tables, or to a record that does not exist", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            const link = { table: "account", id: account, relationship: "teammembership_association", otherTable: "systemuser", otherId: MISSING_ID };
            await expect(target.writer.associate(link)).rejects.toThrow();
            await expect(target.writer.associate({ ...link, relationship: "no_such_relationship" })).rejects.toThrow();
        });

        it("links two records through a many-to-many relationship and rejects the same link twice, in either direction", async (context) => {
            const target = await createTarget();
            // Needs a user and a team to link; the live environment's own are not touched by a test, so it is only run where they are seeded.
            if (target.hasTable) context.skip("not run live: it needs a seeded user and team (unverified live)");
            const { writer } = target;
            const link = { table: "team", id: TEAM, relationship: "teammembership_association", otherTable: "systemuser", otherId: USER };
            await writer.associate(link);
            await expect(writer.associate(link)).rejects.toThrow();
            await expect(
                writer.associate({ table: "systemuser", id: USER, relationship: "teammembership_association", otherTable: "team", otherId: TEAM }),
            ).rejects.toThrow();
        });

        it("deletes a record, and rejects deleting it again", async () => {
            const target = await createTarget();
            const id = await target.writer.create("account", { name: "TDG-CONTR-Firma" });
            await target.writer.delete("account", id);
            await expect(target.writer.delete("account", id)).rejects.toThrow();
        });

        it("rejects a column the table does not have", async () => {
            const target = await createTarget();
            await expect(target.writer.create("account", { name: "TDG-CONTR-Firma", tdg_gibtesnicht: "x" })).rejects.toThrow();
        });

        it("takes a plain date for a date-only column and UTC date-times for user-local columns", async () => {
            const target = await createTarget();
            expect(await create(target, "contact", { lastname: "TDG-CONTR-Kontakt", birthdate: "1990-05-17" })).toMatch(GUID);
            expect(await create(target, "task", { subject: "TDG-CONTR-Aufgabe", scheduledend: "2026-12-16T10:30:00Z" })).toMatch(GUID);
        });

        it("takes a UTC date-time for a user-local date column of an opportunity", async (context) => {
            const target = await targetWith(context, "opportunity");
            expect(await create(target, "opportunity", { name: "TDG-CONTR-Chance", estimatedclosedate: "2026-12-16T00:00:00Z" })).toMatch(GUID);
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

        for (const [message, reason] of [
            ["FulfillSalesOrder", 100001],
            ["CancelSalesOrder", 4],
        ] as const)
            it(`closes an order with ${message} and an order close activity`, async (context) => {
                const target = await targetWith(context, "salesorder");
                const order = await create(target, "salesorder", { name: "TDG-CONTR-Auftrag", "customerid_account@odata.bind": await customer(target) });
                const parameters = { OrderClose: closeActivity("orderclose", "salesorder", "salesorders", order), Status: reason };
                await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
            });

        for (const [table, state, reason, nameColumn] of [
            ["salesorder", 3, 100001, "name"],
            ["salesorder", 2, 4, "name"],
            ["opportunity", 1, 3, "name"],
            ["opportunity", 2, 4, "name"],
            ["incident", 1, 5, "title"],
        ] as const)
            it(`rejects an update of ${table} to state ${state}, which only its message reaches`, async (context) => {
                const target = await targetWith(context, table);
                const customerBind = table === "opportunity" ? {} : { "customerid_account@odata.bind": await customer(target) };
                const id = await create(target, table, { [nameColumn]: "TDG-CONTR-Sonderstatus", ...customerBind });
                await expect(target.writer.update(table, id, { statecode: state, statuscode: reason })).rejects.toThrow();
            });

        for (const [message, reason] of [
            ["WinQuote", 4],
            ["CloseQuote", 5],
        ] as const)
            it(`activates a quote and closes it with ${message}`, async (context) => {
                const target = await targetWith(context, "quote");
                const quote = await create(target, "quote", { name: "TDG-CONTR-Angebot", "customerid_account@odata.bind": await customer(target) });
                await target.writer.update("quote", quote, { statecode: 1 });
                const parameters = { QuoteClose: closeActivity("quoteclose", "quote", "quotes", quote), Status: reason };
                await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
            });

        for (const [message, reason] of [
            ["WinOpportunity", 3],
            ["LoseOpportunity", 4],
        ] as const)
            it(`closes an opportunity with ${message}`, async (context) => {
                const target = await targetWith(context, "opportunity");
                const opportunity = await create(target, "opportunity", { name: "TDG-CONTR-Chance" });
                const parameters = { OpportunityClose: closeActivity("opportunityclose", "opportunity", "opportunities", opportunity), Status: reason };
                await expect(target.writer.execute({ name: message, parameters })).resolves.toBeUndefined();
            });

        it("resolves a case with CloseIncident and a case resolution", async (context) => {
            const target = await targetWith(context, "incident");
            const incident = await create(target, "incident", { title: "TDG-CONTR-Fall", "customerid_account@odata.bind": await customer(target) });
            const parameters = { IncidentResolution: closeActivity("incidentresolution", "incident", "incidents", incident), Status: 5 };
            await expect(target.writer.execute({ name: "CloseIncident", parameters })).resolves.toBeUndefined();
        });

        it("qualifies a lead without follow-up records", async (context) => {
            const target = await targetWith(context, "lead");
            const lead = await create(target, "lead", { lastname: "TDG-CONTR-Lead" });
            const parameters = { CreateAccount: false, CreateContact: false, CreateOpportunity: false, Status: 3 };
            await expect(target.writer.execute({ name: "QualifyLead", bound: { table: "lead", id: lead }, parameters })).resolves.toBeUndefined();
        });

        it("rejects a status reason that belongs to another state", async () => {
            const target = await createTarget();
            const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
            await expect(target.writer.update("account", account, { statecode: 0, statuscode: 2 })).rejects.toThrow();
        });
        describe("many records at once", () => {
            /** The target, or a skip when the host cannot create and update many records in one request. */
            async function batchTarget(context: TestContext) {
                const target = await createTarget();
                if (!target.writer.createMany || !target.writer.updateMany) context.skip("this host has no createMany and updateMany");
                return target;
            }

            async function createMany(target: WriteTarget, table: string, records: Array<Record<string, unknown>>) {
                const ids = (await target.writer.createMany?.(table, records)) ?? [];
                for (const id of ids) created.unshift({ table, id, target });
                return ids;
            }

            it("creates the records in one request and returns their ids in the order they were sent", async (context) => {
                const target = await batchTarget(context);
                const names = ["TDG-CONTR-Reihe-1", "TDG-CONTR-Reihe-2", "TDG-CONTR-Reihe-3"];
                const ids = await createMany(
                    target,
                    "account",
                    names.map((name) => ({ name })),
                );
                expect(ids).toHaveLength(3);
                for (const id of ids) expect(id).toMatch(GUID);
                expect(await Promise.all(ids.map((id) => target.read("account", id, "name")))).toEqual(names);
            });

            it("creates none of the records when one of them is rejected", async (context) => {
                const target = await batchTarget(context);
                await expect(
                    target.writer.createMany?.("account", [{ name: "TDG-CONTR-AllesOderNichts" }, { name: "TDG-CONTR-AllesOderNichts", tdg_gibtesnicht: "x" }]),
                ).rejects.toThrow();
                expect(await target.countWhere("account", "name", "TDG-CONTR-AllesOderNichts")).toBe(0);
            });

            it("takes records with different columns in one request", async (context) => {
                const target = await batchTarget(context);
                const ids = await createMany(target, "account", [
                    { name: "TDG-CONTR-Misch-1" },
                    { name: "TDG-CONTR-Misch-2", telephone1: "+49 30 1234567", statuscode: 1 },
                ]);
                expect(ids).toHaveLength(2);
                expect(await target.read("account", ids[1] ?? "", "telephone1")).toBe("+49 30 1234567");
            });

            it("binds the records to a record that exists", async (context) => {
                const target = await batchTarget(context);
                const account = await create(target, "account", { name: "TDG-CONTR-Firma" });
                const bind = { "parentcustomerid_account@odata.bind": `/accounts(${account})` };
                const ids = await createMany(target, "contact", [
                    { lastname: "TDG-CONTR-Kontakt-1", ...bind },
                    { lastname: "TDG-CONTR-Kontakt-2", ...bind },
                ]);
                expect(ids).toHaveLength(2);
            });

            it("updates the records in one request", async (context) => {
                const target = await batchTarget(context);
                const ids = await createMany(target, "account", [{ name: "TDG-CONTR-Update-1" }, { name: "TDG-CONTR-Update-2" }]);
                await target.writer.updateMany?.(
                    "account",
                    ids.map((accountid) => ({ accountid, statecode: 1, statuscode: 2 })),
                );
                expect(await Promise.all(ids.map((id) => target.read("account", id, "statecode")))).toEqual([1, 1]);
            });

            it("rejects an update of a record that does not exist", async (context) => {
                const target = await batchTarget(context);
                await expect(target.writer.updateMany?.("account", [{ accountid: MISSING_ID, statecode: 1, statuscode: 2 }])).rejects.toThrow();
            });
        });
    });
}
