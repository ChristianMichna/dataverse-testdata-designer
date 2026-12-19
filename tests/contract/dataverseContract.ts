/**
 * The Dataverse contract: behaviour every DataverseClient must show, whether it is the
 * in-memory fake or a live environment. The same suite runs against both, so the fake
 * cannot silently drift away from the real Web API.
 *
 * Only facts that hold in every Dynamics 365 CE environment are asserted here
 * (for example that the contact table exists with a polymorphic parentcustomerid).
 */
import { describe, expect, it } from "vitest";
import { loadTableCatalog, loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import type { DataverseClient } from "../../src/core/ports";
import { cloudFlowsUrl, existingRecordUrl, pluginStepsUrl, recordsUrl, workflowsUrl } from "../../src/core/run";

type Json = Record<string, unknown>;

async function collection(client: DataverseClient, url: string): Promise<Json[]> {
    const result = (await client.getJson(url)) as { value?: unknown };
    expect(Array.isArray(result.value), `${url} should return a collection`).toBe(true);
    return result.value as Json[];
}

function column<T extends ColumnInfo["type"]>(detail: TableDetail, name: string, type: T): ColumnInfo & { type: T } {
    const found = detail.columns.find((c) => c.logicalName === name);
    expect(found?.type, `${detail.table.logicalName}.${name}`).toBe(type);
    return found as ColumnInfo & { type: T };
}

function ownKeys(item: Json): string[] {
    // Annotations ("@odata.type") and MetadataId are always returned by Dataverse.
    return Object.keys(item).filter((k) => !k.startsWith("@") && k !== "MetadataId");
}

export function describeDataverseContract(name: string, createClient: () => Promise<DataverseClient>): void {
    describe(`Dataverse contract: ${name}`, () => {
        it("knows the environment it talks to", async () => {
            const client = await createClient();
            const env = await client.getEnvironment();
            expect(env?.url).toMatch(/^https:\/\//);
        });

        it("returns exactly the selected properties of every table", async () => {
            const client = await createClient();
            const tables = await collection(client, "EntityDefinitions?$select=LogicalName,EntitySetName,IsPrivate");
            expect(tables.length).toBeGreaterThan(5);
            for (const t of tables) expect(ownKeys(t).sort()).toEqual(["EntitySetName", "IsPrivate", "LogicalName"]);
            expect(tables.map((t) => t.LogicalName)).toContain("contact");
        });

        it("returns labels as Label objects", async () => {
            const client = await createClient();
            const tables = await collection(client, "EntityDefinitions?$select=LogicalName,DisplayName");
            const contact = tables.find((t) => t.LogicalName === "contact") as Json;
            const display = contact.DisplayName as { LocalizedLabels: unknown[]; UserLocalizedLabel: { Label: string } | null };
            expect(Array.isArray(display.LocalizedLabels)).toBe(true);
            expect(typeof display.UserLocalizedLabel?.Label).toBe("string");
        });

        it("rejects a property that only exists on a derived attribute type", async () => {
            const client = await createClient();
            await expect(client.getJson("EntityDefinitions(LogicalName='contact')/Attributes?$select=LogicalName,MaxLength")).rejects.toThrow();
        });

        it("returns base attribute properties for every column", async () => {
            const client = await createClient();
            const cols = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/Attributes?$select=LogicalName,AttributeTypeName,RequiredLevel,AttributeOf,IsValidForCreate",
            );
            const lastname = cols.find((c) => c.LogicalName === "lastname") as Json;
            expect(lastname.AttributeTypeName).toEqual({ Value: "StringType" });
            expect((lastname.RequiredLevel as Json).Value).toBe("ApplicationRequired");
            const helper = cols.find((c) => c.LogicalName === "parentcustomeridname") as Json;
            expect(helper.AttributeOf).toBe("parentcustomerid");
        });

        it("filters a cast path to that attribute type and adds its properties", async () => {
            const client = await createClient();
            const cols = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/Attributes/Microsoft.Dynamics.CRM.StringAttributeMetadata?$select=LogicalName,MaxLength",
            );
            expect(cols.length).toBeGreaterThan(2);
            for (const c of cols) expect(typeof c.MaxLength).toBe("number");
            expect(cols.map((c) => c.LogicalName)).not.toContain("parentcustomerid");
        });

        it("returns lookup targets, polymorphic ones included", async () => {
            const client = await createClient();
            const cols = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/Attributes/Microsoft.Dynamics.CRM.LookupAttributeMetadata?$select=LogicalName,Targets",
            );
            const customer = cols.find((c) => c.LogicalName === "parentcustomerid") as Json;
            expect((customer.Targets as string[]).sort()).toEqual(["account", "contact"]);
        });

        it("lists many-to-many relationships with the names of both tables", async () => {
            const client = await createClient();
            // Every Dataverse environment has the membership of users in teams.
            const relationships = await collection(
                client,
                "EntityDefinitions(LogicalName='team')/ManyToManyRelationships?$select=SchemaName,Entity1LogicalName,Entity2LogicalName",
            );
            const membership = relationships.find((r) => r.SchemaName === "teammembership_association") as Json;
            expect([membership.Entity1LogicalName, membership.Entity2LogicalName].sort()).toEqual(["systemuser", "team"]);
            for (const r of relationships) expect([r.Entity1LogicalName, r.Entity2LogicalName]).toContain("team");
        });

        it("expands the option set of status columns with their state", async () => {
            const client = await createClient();
            const cols = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/Attributes/Microsoft.Dynamics.CRM.StatusAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)",
            );
            const status = cols.find((c) => c.LogicalName === "statuscode") as Json;
            const optionsList = (status.OptionSet as { Options: Json[] }).Options;
            expect(optionsList.length).toBeGreaterThanOrEqual(2);
            for (const o of optionsList) {
                expect(typeof o.Value).toBe("number");
                expect(typeof o.State).toBe("number");
            }
        });

        it("leaves option sets out unless they are expanded", async () => {
            const client = await createClient();
            const cols = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/Attributes/Microsoft.Dynamics.CRM.StatusAttributeMetadata?$select=LogicalName",
            );
            for (const c of cols) expect(c.OptionSet).toBeUndefined();
        });

        it("names the navigation property of every many-to-one relationship", async () => {
            const client = await createClient();
            const rels = await collection(
                client,
                "EntityDefinitions(LogicalName='contact')/ManyToOneRelationships?$select=SchemaName,ReferencingAttribute,ReferencedEntity,ReferencingEntityNavigationPropertyName",
            );
            const toAccount = rels.find((r) => r.ReferencingAttribute === "parentcustomerid" && r.ReferencedEntity === "account") as Json;
            expect(typeof toAccount.ReferencingEntityNavigationPropertyName).toBe("string");
            expect(toAccount.ReferencingEntityNavigationPropertyName).not.toBe("");
        });

        it("rejects an unknown table", async () => {
            const client = await createClient();
            await expect(client.getJson("EntityDefinitions(LogicalName='tdg_does_not_exist')/Attributes?$select=LogicalName")).rejects.toThrow();
        });

        // The queries the core really sends: a typo or an unsupported property in any of them fails here.
        describe("core metadata queries", () => {
            it("loads the catalog with standard tables", async () => {
                const catalog = await loadTableCatalog(await createClient());
                const contact = catalog.find((t) => t.logicalName === "contact");
                expect(contact).toMatchObject({ entitySetName: "contacts", primaryIdColumn: "contactid", primaryNameColumn: "fullname", isCustom: false });
                expect(contact?.displayName).not.toBe("contact");
            });

            it("loads the contact table with typed columns, states and polymorphic lookups", async () => {
                const contact = await loadTableDetail(await createClient(), "contact");
                expect(contact.table.entitySetName).toBe("contacts");
                expect(contact.columns[0]?.logicalName).toBe("contactid");
                expect(column(contact, "lastname", "text").maxLength).toBeGreaterThan(0);
                expect(column(contact, "description", "memo").maxLength).toBeGreaterThan(0);
                expect(column(contact, "birthdate", "datetime").dateOnly).toBe(true);
                const donotemail = column(contact, "donotemail", "boolean");
                expect([donotemail.trueOption.value, donotemail.falseOption.value]).toEqual([1, 0]);
                expect(column(contact, "gendercode", "choice").options.length).toBeGreaterThanOrEqual(2);
                expect(column(contact, "statecode", "state").options.map((o) => o.value)).toEqual(expect.arrayContaining([0, 1]));
                const statuses = column(contact, "statuscode", "status").options;
                expect(new Set(statuses.map((o) => o.state))).toEqual(new Set([0, 1]));

                const customer = contact.lookups.find((l) => l.column === "parentcustomerid");
                expect(customer?.targets.map((t) => t.table).sort()).toEqual(["account", "contact"]);
                const navigation = customer?.targets.map((t) => t.navigationProperty) ?? [];
                expect(new Set(navigation).size).toBe(2);
                for (const nav of navigation) expect(nav).not.toBe("");
                expect(contact.referencedBy.length).toBeGreaterThan(0);
            });

            it("loads the columns of pictures, notes and activities: an image column, an attachment and lookups that can point to many tables", async () => {
                const client = await createClient();
                const contact = await loadTableDetail(client, "contact");
                expect(contact.columns.find((c) => c.logicalName === "entityimage")?.type).toBe("image");
                const note = await loadTableDetail(client, "annotation");
                for (const name of ["subject", "notetext", "filename", "mimetype", "documentbody"]) {
                    expect(
                        note.columns.find((c) => c.logicalName === name),
                        `annotation.${name}`,
                    ).toBeDefined();
                }
                expect(note.lookups.find((l) => l.column === "objectid")?.targets.map((t) => t.table)).toEqual(expect.arrayContaining(["account", "contact"]));
                const task = await loadTableDetail(client, "task");
                expect(task.lookups.find((l) => l.column === "regardingobjectid")?.targets.map((t) => t.table)).toEqual(
                    expect.arrayContaining(["account", "contact"]),
                );
            });

            it("loads number and money constraints", async () => {
                const account = await loadTableDetail(await createClient(), "account");
                const employees = column(account, "numberofemployees", "integer");
                expect(typeof employees.min).toBe("number");
                expect(typeof employees.max).toBe("number");
                expect(typeof column(account, "revenue", "money").precision).toBe("number");
            });

            it("tells whole-number codes (time zones) and columns on no form apart, so edge cases leave them alone", async () => {
                const contact = await loadTableDetail(await createClient(), "contact");
                // A time zone code only accepts the codes of the zone list: its format is the only hint that -1500..1500 is not a range.
                expect(column(contact, "address1_utcoffset", "integer").format).toBe("TimeZone");
                expect(contact.columns.find((c) => c.logicalName === "lastname")).toMatchObject({ deprecated: false, onForms: true });
                // Plumbing without a form: edge cases found it out the hard way (-1 and 2147483647 are no time zone).
                expect(contact.columns.find((c) => c.logicalName === "utcconversiontimezonecode")?.onForms).toBe(false);
            });
        });

        describe("solutions", () => {
            it("lists solutions with the columns the explorer filter reads", async () => {
                const client = await createClient();
                const solutions = await collection(client, "solutions?$select=solutionid,uniquename,friendlyname,ismanaged&$filter=isvisible eq true");
                expect(solutions.length).toBeGreaterThan(0);
                for (const s of solutions) {
                    expect(typeof s.solutionid).toBe("string");
                    expect(typeof s.uniquename).toBe("string");
                    expect(typeof s.friendlyname).toBe("string");
                    expect(typeof s.ismanaged).toBe("boolean");
                }
            });

            it("lists the table components of a solution as metadata ids of real tables", async () => {
                const client = await createClient();
                const solutions = await collection(client, "solutions?$select=solutionid,uniquename&$filter=isvisible eq true");
                const tableIds = new Set((await collection(client, "EntityDefinitions?$select=LogicalName")).map((t) => t.MetadataId));
                const tableComponentsOf = async (solutionId: unknown) =>
                    (
                        await collection(
                            client,
                            `solutioncomponents?$select=objectid&$filter=_solutionid_value eq ${String(solutionId)} and componenttype eq 1`,
                        )
                    ).map((c) => c.objectid);
                // Every environment has solutions with tables (the system ones); take the first that lists any.
                let objectIds: unknown[] = [];
                for (const s of solutions) {
                    objectIds = await tableComponentsOf(s.solutionid);
                    if (objectIds.length > 0) break;
                }
                expect(objectIds.length, "no visible solution lists a table component").toBeGreaterThan(0);
                for (const id of objectIds) expect(typeof id).toBe("string");
                expect(
                    objectIds.some((id) => tableIds.has(id)),
                    "a table component should be the MetadataId of a table in EntityDefinitions",
                ).toBe(true);
            });
        });

        describe("existing records", () => {
            // Every environment has the solution "Default"; the same query finds the record a card for an existing record stands for.
            it("finds the first record by a text column, whatever the case, and says nothing when there is none", async () => {
                const client = await createClient();
                const find = (value: string | number | boolean, column = "uniquename") =>
                    collection(client, existingRecordUrl("solutions", "solutionid", column, value));
                const [exact] = await find("Default");
                expect(typeof exact?.solutionid).toBe("string");
                expect(await find("DEFAULT")).toEqual([exact]);
                expect(await find("No solution has this name")).toEqual([]);
            });

            it("takes a limit: the first N matches, never more", async () => {
                const client = await createClient();
                // Every environment has several unmanaged solutions (at least Default and Active).
                const two = await collection(client, existingRecordUrl("solutions", "solutionid", "ismanaged", false, 2));
                const one = await collection(client, existingRecordUrl("solutions", "solutionid", "ismanaged", false, 1));
                expect(two).toHaveLength(2);
                expect(one).toHaveLength(1);
            });

            it("takes a quote and other special characters in the value as text", async () => {
                const client = await createClient();
                expect(await collection(client, existingRecordUrl("solutions", "solutionid", "uniquename", "O'Brien & Sons #1 100% +plus"))).toEqual([]);
            });

            it("looks a user up by the name, which a record cannot be created with, and says nothing for a name nobody has", async () => {
                const client = await createClient();
                // Every environment has a user; its name is read first, then searched for.
                const [anyone] = await collection(client, "systemusers?$select=fullname&$top=1");
                const name = String(anyone?.fullname);
                expect(name.length).toBeGreaterThan(0);
                const [found] = await collection(client, existingRecordUrl("systemusers", "systemuserid", "fullname", name));
                expect(typeof found?.systemuserid).toBe("string");
                expect(await collection(client, existingRecordUrl("systemusers", "systemuserid", "fullname", "No user has this name"))).toEqual([]);
                expect(await collection(client, existingRecordUrl("teams", "teamid", "name", "No team has this name"))).toEqual([]);
            });

            it("reads a record by its id, with its lookups as `_<column>_value`, and finds none for an id nobody has", async () => {
                const client = await createClient();
                const none = recordsUrl(
                    "contacts",
                    ["firstname", "lastname", "_parentcustomerid_value"],
                    "contactid",
                    "00000000-0000-0000-0000-00000000c0de",
                    2,
                );
                expect(await collection(client, none)).toEqual([]);
            });

            it("reads the lookup of a record as `_<column>_value`: the id of the record it points to, or null", async () => {
                const client = await createClient();
                const rows = await collection(client, "contacts?$select=contactid,_parentcustomerid_value&$top=2");
                for (const row of rows) {
                    expect(row).toHaveProperty("_parentcustomerid_value");
                    const value = row._parentcustomerid_value;
                    expect(value === null || (typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value))).toBe(true);
                }
            });

            it("reads the plug-in steps, workflows and cloud flows the run warns about", async () => {
                const client = await createClient();
                for (const row of await collection(client, pluginStepsUrl("account"))) {
                    expect(typeof row.name).toBe("string");
                    expect(typeof (row.sdkmessageid as Json).name).toBe("string");
                    expect(typeof (row.ishidden as Json).Value).toBe("boolean");
                }
                for (const row of await collection(client, workflowsUrl("account"))) expect(typeof row.name).toBe("string");
                for (const row of await collection(client, cloudFlowsUrl())) expect(typeof row.name).toBe("string");
            });

            it("filters by a yes/no column and returns at most one record", async () => {
                const client = await createClient();
                const visible = await collection(client, existingRecordUrl("solutions", "solutionid", "isvisible", true));
                expect(visible).toHaveLength(1);
            });
        });

        it("tells whether a table enforces status transitions", async () => {
            const client = await createClient();
            const contact = (await client.getJson("EntityDefinitions(LogicalName='contact')?$select=LogicalName,EnforceStateTransitions")) as Json;
            expect(typeof contact.EnforceStateTransitions).toBe("boolean");
        });

        it("lists the allowed transitions and the default reason with the status options", async () => {
            const client = await createClient();
            const options = (
                (await client.getJson(
                    "EntityDefinitions(LogicalName='contact')/Attributes/Microsoft.Dynamics.CRM.StatusAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)",
                )) as { value: Array<{ OptionSet: { Options: Json[] } }> }
            ).value[0]?.OptionSet.Options;
            expect(options?.length).toBeGreaterThan(0);
            for (const option of options ?? []) {
                const data = option.TransitionData;
                expect(data === null || typeof data === "string", "TransitionData is null or XML").toBe(true);
                if (typeof data === "string" && data.trim()) expect(data).toMatch(/<allowedtransition [^>]*tostatusid="\d+"/);
            }
            const detail = await loadTableDetail(client, "contact");
            const state = column(detail, "statecode", "state");
            expect(state.options.find((o) => o.value === 0)?.defaultReason).toBe(1);
        });
    });
}
