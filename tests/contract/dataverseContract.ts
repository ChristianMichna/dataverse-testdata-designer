/**
 * The Dataverse contract: behaviour every DataverseClient must show, whether it is the
 * in-memory fake or a live environment. The same suite runs against both, so the fake
 * cannot silently drift away from the real Web API.
 *
 * Only facts that hold in every Dynamics 365 CE environment are asserted here
 * (for example that the contact table exists with a polymorphic parentcustomerid).
 */
import { describe, expect, it } from "vitest";
import type { DataverseClient } from "../../src/core/ports";

type Json = Record<string, unknown>;

async function collection(client: DataverseClient, url: string): Promise<Json[]> {
    const result = (await client.getJson(url)) as { value?: unknown };
    expect(Array.isArray(result.value), `${url} should return a collection`).toBe(true);
    return result.value as Json[];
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

        it("returns one object for a single attribute", async () => {
            const client = await createClient();
            const col = (await client.getJson("EntityDefinitions(LogicalName='contact')/Attributes(LogicalName='lastname')?$select=LogicalName")) as Json;
            expect(col.LogicalName).toBe("lastname");
            expect(col.value).toBeUndefined();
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
    });
}
