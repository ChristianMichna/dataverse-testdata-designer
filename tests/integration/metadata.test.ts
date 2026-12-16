/**
 * Metadata explorer, end to end through the core against the fake environment:
 * the same OData requests the tool sends to PPTB, normalised into the model the UI uses.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableCatalog, loadTableDetail, searchTables } from "../../src/core/metadata";
import type { ColumnInfo, TableDetail } from "../../src/core/metadata";

function column(detail: TableDetail, name: string): ColumnInfo {
    const c = detail.columns.find((x) => x.logicalName === name);
    if (!c) throw new Error(`column ${name} missing`);
    return c;
}

describe("table catalog", () => {
    it("lists every public table sorted by display name and hides private ones", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        const names = catalog.map((t) => t.displayName);
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "de")));
        expect(catalog.map((t) => t.logicalName)).not.toContain("msdyn_privateconfig");
        expect(catalog.map((t) => t.logicalName)).toContain("new_anfrage");
    });

    it("falls back to the logical name when a table has no display name", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        expect(catalog.find((t) => t.logicalName === "new_kampagnenkanal")?.displayName).toBe("new_kampagnenkanal");
    });

    it("uses a label in another language when the user's language has none", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        expect(catalog.find((t) => t.logicalName === "pricelevel")?.displayName).toBe("Price List");
    });

    it("shows display names in the requested language, not the one of the Dataverse user", async () => {
        const german = await loadTableCatalog(createFakeDataverseClient(), 1031);
        const english = await loadTableCatalog(createFakeDataverseClient(), 1033);
        expect(german.find((t) => t.logicalName === "contact")?.displayName).toBe("Kontakt");
        expect(english.find((t) => t.logicalName === "contact")?.displayName).toBe("Contact");
        expect(english.map((t) => t.displayName)).toEqual([...english.map((t) => t.displayName)].sort((a, b) => a.localeCompare(b, "de")));
    });

    it("falls back to the user's label when the requested language has none", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient(), 1036);
        expect(catalog.find((t) => t.logicalName === "contact")?.displayName).toBe("Kontakt");
        expect(catalog.find((t) => t.logicalName === "pricelevel")?.displayName).toBe("Price List");
    });

    it("flags custom, activity and intersect tables", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        const byName = new Map(catalog.map((t) => [t.logicalName, t]));
        expect(byName.get("new_anfrage")).toMatchObject({ isCustom: true, isActivity: false, entitySetName: "new_anfrages", primaryNameColumn: "new_name" });
        expect(byName.get("task")).toMatchObject({ isActivity: true, primaryIdColumn: "activityid" });
        expect(byName.get("new_anfrage_product")).toMatchObject({ isIntersect: true, primaryNameColumn: null });
        expect(byName.get("contact")).toMatchObject({ isCustom: false, primaryNameColumn: "fullname" });
    });

    it("loads with a single request", async () => {
        const client = createFakeDataverseClient();
        await loadTableCatalog(client);
        expect(client.requests).toHaveLength(1);
    });
});

describe("table search", () => {
    it("finds tables by display name, logical name and schema name, best match first", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        expect(searchTables(catalog, "kont")[0]?.logicalName).toBe("contact");
        expect(searchTables(catalog, "account")[0]?.logicalName).toBe("account");
        expect(searchTables(catalog, "new_anf")[0]?.logicalName).toBe("new_anfrage");
        expect(
            searchTables(catalog, "Anfrage")
                .map((t) => t.logicalName)
                .slice(0, 2),
        ).toEqual(["new_anfrage", "new_anfrage_product"]);
    });

    it("ignores case and accents", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        expect(searchTables(catalog, "AUFTRAG")[0]?.logicalName).toBe("salesorder");
        const [first] = catalog;
        if (!first) throw new Error("demo catalog is empty");
        const withUmlaut = [...catalog, { ...first, logicalName: "new_uebergabe", schemaName: "new_Uebergabe", displayName: "Übergabe" }];
        expect(searchTables(withUmlaut, "uberg").map((t) => t.logicalName)).toEqual(["new_uebergabe"]);
        expect(searchTables(catalog, "zzz")).toEqual([]);
    });

    it("returns the whole catalog for an empty query", async () => {
        const catalog = await loadTableCatalog(createFakeDataverseClient());
        expect(searchTables(catalog, "  ")).toEqual(catalog);
    });
});

describe("table detail", () => {
    it("shows column names in the requested language", async () => {
        const german = await loadTableDetail(createFakeDataverseClient(), "contact", 1031);
        const english = await loadTableDetail(createFakeDataverseClient(), "contact", 1033);
        expect(german.columns.find((c) => c.logicalName === "lastname")?.displayName).toBe("Nachname");
        expect(english.columns.find((c) => c.logicalName === "lastname")?.displayName).toBe("Last Name");
    });

    it("keeps several lookups to the same table apart, each with its own navigation property", async () => {
        const detail = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
        const toContact = detail.lookups.filter((l) => l.targets.some((t) => t.table === "contact"));
        expect(toContact.map((l) => [l.column, l.targets[0]?.navigationProperty])).toEqual([
            ["new_ansprechpartnerid", "new_AnsprechpartnerId"],
            ["new_kundeid", "new_KundeId"],
            ["new_vermittlerid", "new_VermittlerId"],
        ]);
        expect(detail.lookups.find((l) => l.column === "new_kundeid")).toMatchObject({ displayName: "Kunde", requiredLevel: "required", type: "lookup" });
    });

    it("resolves polymorphic customer and owner lookups to every target", async () => {
        const order = await loadTableDetail(createFakeDataverseClient(), "salesorder");
        const customer = order.lookups.find((l) => l.column === "customerid");
        expect(customer?.type).toBe("customer");
        expect(customer?.targets.map((t) => [t.table, t.navigationProperty])).toEqual([
            ["account", "customerid_account"],
            ["contact", "customerid_contact"],
        ]);
        const owner = order.lookups.find((l) => l.column === "ownerid");
        expect(owner?.targets.map((t) => [t.table, t.navigationProperty])).toEqual([
            ["systemuser", "ownerid"],
            ["team", "ownerid"],
        ]);
    });

    it("reads the constraints a generator needs for each column type", async () => {
        const detail = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
        expect(column(detail, "new_name")).toMatchObject({ type: "text", maxLength: 200, isPrimaryName: true, requiredLevel: "required" });
        expect(column(detail, "new_beschreibung")).toMatchObject({ type: "memo", maxLength: 2000 });
        expect(column(detail, "new_wahrscheinlichkeit")).toMatchObject({ type: "decimal", min: 0, max: 100, precision: 2 });
        expect(column(detail, "new_entfernung")).toMatchObject({ type: "double", min: 0, max: 20000, precision: 1 });
        expect(column(detail, "new_volumen")).toMatchObject({ type: "money", precision: 2 });
        expect(column(detail, "new_eingang")).toMatchObject({ type: "datetime", dateOnly: true });
        expect(column(detail, "new_kanal")).toMatchObject({
            type: "choice",
            options: [
                { value: 100000000, label: "Webformular" },
                { value: 100000001, label: "Telefon" },
                { value: 100000002, label: "E-Mail" },
                { value: 100000003, label: "Messe" },
            ],
        });
        expect(column(detail, "new_interessen")).toMatchObject({ type: "choices" });
        expect(column(detail, "new_kundeid")).toMatchObject({ type: "lookup", targets: ["contact"] });
        expect(column(detail, "new_kundeidname")).toMatchObject({ attributeOf: "new_kundeid", isValidForCreate: false });
    });

    it("maps every status reason to its state", async () => {
        const detail = await loadTableDetail(createFakeDataverseClient(), "salesorder");
        const status = column(detail, "statuscode");
        expect(status.type).toBe("status");
        if (status.type !== "status") return;
        expect(status.options.find((o) => o.label === "Vollständig")).toEqual({ value: 100001, label: "Vollständig", state: 3, transitions: null });
        expect(column(detail, "statecode")).toMatchObject({ type: "state", isValidForCreate: false });
    });

    it("reads enforced status transitions and the default reason of each state", async () => {
        const detail = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
        expect(detail.table.enforceStateTransitions).toBe(true);
        const status = column(detail, "statuscode");
        const state = column(detail, "statecode");
        expect(status.type === "status" && status.options.find((o) => o.value === 1)?.transitions).toEqual([100000000, 100000001]);
        expect(state.type === "state" && state.options.map((o) => [o.value, o.defaultReason])).toEqual([
            [0, 1],
            [1, 2],
        ]);
    });

    it("reads options of global choices and labels of yes/no columns", async () => {
        const account = await loadTableDetail(createFakeDataverseClient(), "account");
        expect(column(account, "industrycode")).toMatchObject({
            type: "choice",
            options: [
                { value: 1, label: "Buchhaltung" },
                { value: 2, label: "Landwirtschaft" },
                { value: 3, label: "Bauwesen" },
            ],
        });
        expect(column(account, "emailaddress1")).toMatchObject({ type: "text", format: "Email" });
        const contact = await loadTableDetail(createFakeDataverseClient(), "contact");
        expect(column(contact, "donotemail")).toMatchObject({
            type: "boolean",
            trueOption: { value: 1, label: "Nicht zulassen" },
            falseOption: { value: 0, label: "Zulassen" },
        });
    });

    it("lists the lookups on other tables that point here", async () => {
        const contact = await loadTableDetail(createFakeDataverseClient(), "contact");
        const refs = contact.referencedBy.map((r) => `${r.table}.${r.column}`);
        expect(refs).toEqual(
            expect.arrayContaining([
                "account.primarycontactid",
                "new_anfrage.new_kundeid",
                "new_anfrage.new_ansprechpartnerid",
                "new_anfrage.new_vermittlerid",
                "salesorder.customerid",
            ]),
        );
    });

    it("gives a clear error for a table that does not exist", async () => {
        await expect(loadTableDetail(createFakeDataverseClient(), "tdg_nope")).rejects.toThrow(/tdg_nope/);
    });

    it("never puts anything but a logical name into the metadata URL", async () => {
        const client = createFakeDataverseClient();
        for (const name of ["contact')?$select=x&a='", "contact/../EntityDefinitions", "contact#", "con tact", "", "1contact"]) {
            await expect(loadTableDetail(client, name)).rejects.toThrow(/not a valid table name/);
        }
        expect(client.requests).toEqual([]);
    });

    it("normalises every table of the demo environment without unknown column types", async () => {
        const client = createFakeDataverseClient();
        const catalog = await loadTableCatalog(client);
        for (const table of catalog) {
            const detail = await loadTableDetail(client, table.logicalName);
            expect(
                detail.columns.filter((c) => c.type === "other").map((c) => c.logicalName),
                table.logicalName,
            ).toEqual(detail.columns.filter((c) => c.rawType === "EntityNameType").map((c) => c.logicalName));
            for (const lookup of detail.lookups) {
                expect(lookup.targets.length, `${table.logicalName}.${lookup.column}`).toBeGreaterThan(0);
                for (const t of lookup.targets) expect(t.navigationProperty, `${table.logicalName}.${lookup.column}`).not.toBe("");
            }
        }
    });
});
