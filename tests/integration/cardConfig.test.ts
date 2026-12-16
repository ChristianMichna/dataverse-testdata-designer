/**
 * Configuring a card with the real column metadata of the demo environment: fixed values,
 * patterns and the target status. Refused values never reach the plan.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type ColumnInfo } from "../../src/core/metadata";
import { addNode, editableKind, emptyScenario, setField, setStatus, statusChoices, type Scenario } from "../../src/core/plan";

const columns: Record<string, ColumnInfo[]> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage", "salesorder"]) columns[table] = (await loadTableDetail(client, table)).columns;
});

const column = (table: string, name: string) => {
    const found = columns[table]?.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

function card(table: string): Scenario {
    return addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario;
}

describe("field values", () => {
    it("tells which columns take a value and how it is entered", () => {
        const kinds = (table: string, names: string[]) => names.map((n) => editableKind(column(table, n)));
        expect(kinds("contact", ["lastname", "description", "birthdate", "donotemail", "gendercode"])).toEqual(["text", "text", "date", "boolean", "choice"]);
        expect(kinds("new_anfrage", ["new_wahrscheinlichkeit", "new_volumen"])).toEqual(["number", "number"]);
        // Lookups are set by edges, status on the card, read-only and system columns not at all.
        expect(kinds("contact", ["parentcustomerid", "statuscode", "statecode", "fullname", "contactid"])).toEqual([null, null, null, null, null]);
    });

    it("keeps a fixed value or a pattern that fits the column", () => {
        let s = card("contact");
        const set = (name: string, setting: Parameters<typeof setField>[3]) => {
            const result = setField(s, "n1", column("contact", name), setting);
            if (!result.ok) throw new Error(result.error);
            s = result.scenario;
        };
        set("lastname", { kind: "pattern", pattern: "Müller {n}" });
        set("gendercode", { kind: "fixed", value: 2 });
        set("donotemail", { kind: "fixed", value: true });
        set("birthdate", { kind: "fixed", value: "1990-05-17" });
        expect(s.nodes[0]?.fields).toEqual({
            lastname: { kind: "pattern", pattern: "Müller {n}" },
            gendercode: { kind: "fixed", value: 2 },
            donotemail: { kind: "fixed", value: true },
            birthdate: { kind: "fixed", value: "1990-05-17" },
        });
        set("gendercode", null);
        expect(Object.keys(s.nodes[0]?.fields ?? {})).toEqual(["lastname", "donotemail", "birthdate"]);
    });

    it("refuses values the column cannot hold", () => {
        const s = card("new_anfrage");
        const refused = (name: string, value: string | number | boolean) => setField(s, "n1", column("new_anfrage", name), { kind: "fixed", value });
        expect(refused("new_name", "x".repeat(201))).toEqual({ ok: false, error: "invalid-value" });
        expect(refused("new_wahrscheinlichkeit", 101)).toEqual({ ok: false, error: "invalid-value" });
        expect(refused("new_kanal", 42)).toEqual({ ok: false, error: "invalid-value" });
        expect(refused("new_eingang", "17.05.2026")).toEqual({ ok: false, error: "invalid-value" });
        expect(refused("new_eingang", "2026-02-30")).toEqual({ ok: false, error: "invalid-value" });
        expect(refused("new_name", 12)).toEqual({ ok: false, error: "invalid-value" });
        expect(setField(s, "n1", column("new_anfrage", "new_kundeid"), { kind: "fixed", value: "x" })).toEqual({ ok: false, error: "not-editable" });
        expect(setField(s, "n1", column("new_anfrage", "new_kanal"), { kind: "pattern", pattern: "Kanal {n}" })).toEqual({
            ok: false,
            error: "invalid-value",
        });
    });
});

describe("target status", () => {
    it("offers every status reason with its status", () => {
        expect(statusChoices(columns.salesorder ?? []).map((c) => `${c.stateLabel}: ${c.reasonLabel}`)).toEqual([
            "Aktiv: Neu",
            "Aktiv: Ausstehend",
            "Übermittelt: In Bearbeitung",
            "Storniert: Kein Geld",
            "Erfüllt: Vollständig",
            "Erfüllt: Teilweise",
            "In Rechnung gestellt: In Rechnung gestellt",
        ]);
    });

    it("sets a valid pair and refuses a reason of another status", () => {
        const s = card("salesorder");
        const result = setStatus(s, "n1", { state: 3, reason: 100002 }, columns.salesorder ?? []);
        expect(result.ok && result.scenario.nodes[0]?.status).toEqual({ state: 3, reason: 100002 });
        expect(setStatus(s, "n1", { state: 0, reason: 100002 }, columns.salesorder ?? [])).toEqual({ ok: false, error: "invalid-status" });
        const reset = result.ok ? setStatus(result.scenario, "n1", null, columns.salesorder ?? []) : result;
        expect(reset.ok && reset.scenario.nodes[0]?.status).toBeNull();
    });
});
