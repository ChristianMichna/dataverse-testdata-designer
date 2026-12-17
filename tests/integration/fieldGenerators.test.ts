/**
 * More ways to fill a column than one fixed value: a weighted list, a running sequence, a random value in
 * a range, a category of fake data, and a value taken from the parent record. The same settings are typed
 * in the field box on a card and written to collection files.
 */
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import {
    addNode,
    connect,
    createCollection,
    emptyScenario,
    fitsColumn,
    formatSetting,
    parseCollection,
    parseSetting,
    serializeCollection,
    setCount,
    setField,
    validateScenario,
    type FieldSetting,
    type Scenario,
} from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["account", "contact", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
});

const column = (table: string, name: string): ColumnInfo => {
    const found = tables[table]?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`${table}.${name} missing`);
    return found;
};

function ok(result: { ok: true; scenario: Scenario } | { ok: false; error: string }): Scenario {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

/** One account card with `count` records and the setting on `name` of `table`'s column. */
function oneCard(table: string, name: string, setting: FieldSetting, count = 10): Scenario {
    const s = setCount(addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario, "n1", count);
    return ok(setField(s, "n1", column(table, name), setting));
}

const valuesOf = (s: Scenario, name: string, seed = 1) => previewRun(s, tables, { seed, now }).records.map((r) => r.values[name]);
const issuesOf = (s: Scenario) => validateScenario(s, tables, []).map((i) => `${i.code}:${i.column ?? ""}`);

const list = (...items: Array<[string | number, number?]>): FieldSetting => ({
    kind: "list",
    items: items.map(([value, weight = 1]) => ({ value, weight })),
});

describe("a list of values", () => {
    it("picks only listed values and the same ones for the same seed", () => {
        const s = oneCard("account", "name", list(["Alpha"], ["Beta"], ["Gamma"]), 40);
        const values = valuesOf(s, "name").map((v) => String(v).replace(/^TDG-[A-Z0-9]+-/, ""));
        expect(new Set(values)).toEqual(new Set(["Alpha", "Beta", "Gamma"]));
        expect(valuesOf(s, "name", 5)).toEqual(valuesOf(s, "name", 5));
    });

    it("follows the weights", () => {
        const s = oneCard("account", "numberofemployees", list([1, 9], [2, 1]), 1000);
        const values = valuesOf(s, "numberofemployees");
        const ones = values.filter((v) => v === 1).length;
        expect(ones).toBeGreaterThan(800);
        expect(ones).toBeLessThan(980);
    });

    it("picks among the options of a choice column", () => {
        const s = oneCard("new_anfrage", "new_kanal", list([100000001, 3], [100000003, 1]), 60);
        expect(new Set(valuesOf(s, "new_kanal"))).toEqual(new Set([100000001, 100000003]));
    });

    it("refuses what cannot work: no items, no weight, a value the column cannot hold", () => {
        const kanal = column("new_anfrage", "new_kanal");
        expect(fitsColumn(kanal, list())).toBe(false);
        expect(fitsColumn(kanal, list([100000001, 0]))).toBe(false);
        expect(fitsColumn(kanal, list([100000001], [42]))).toBe(false);
        expect(fitsColumn(kanal, list([100000001], [100000002]))).toBe(true);
        expect(fitsColumn(column("account", "numberofemployees"), list(["many"]))).toBe(false);
    });
});

describe("a sequence", () => {
    it("counts up from the start by the step", () => {
        const s = oneCard("account", "numberofemployees", { kind: "sequence", start: 100, step: 5 }, 4);
        expect(valuesOf(s, "numberofemployees")).toEqual([100, 105, 110, 115]);
    });

    it("also counts down and in fractions", () => {
        expect(valuesOf(oneCard("account", "numberofemployees", { kind: "sequence", start: 10, step: -2 }, 3), "numberofemployees")).toEqual([10, 8, 6]);
        expect(valuesOf(oneCard("new_anfrage", "new_entfernung", { kind: "sequence", start: 0.1, step: 0.1 }, 3), "new_entfernung")).toEqual([0.1, 0.2, 0.3]);
    });

    it("is only for number columns and must stay inside the column's range for the last record", () => {
        expect(fitsColumn(column("account", "name"), { kind: "sequence", start: 1, step: 1 })).toBe(false);
        expect(fitsColumn(column("account", "numberofemployees"), { kind: "sequence", start: 1, step: 0.5 })).toBe(false);
        const tooFar = oneCard("account", "numberofemployees", { kind: "sequence", start: 999_999_990, step: 5 }, 10);
        expect(issuesOf(tooFar)).toContain("invalid-value:numberofemployees");
        expect(issuesOf(setCount(tooFar, "n1", 2))).not.toContain("invalid-value:numberofemployees");
    });
});

describe("a range", () => {
    it("draws whole numbers from the range, ends included, for every seed", () => {
        fc.assert(
            fc.property(fc.integer(), (seed) => {
                const s = oneCard("account", "numberofemployees", { kind: "range", min: 10, max: 12 }, 30);
                const values = valuesOf(s, "numberofemployees", seed);
                expect(values.every((v) => typeof v === "number" && v >= 10 && v <= 12)).toBe(true);
            }),
            { numRuns: 30 },
        );
        expect(new Set(valuesOf(oneCard("account", "numberofemployees", { kind: "range", min: 10, max: 12 }, 60), "numberofemployees"))).toEqual(
            new Set([10, 11, 12]),
        );
    });

    it("draws decimals within the range and rounds to the column's precision", () => {
        const s = oneCard("new_anfrage", "new_wahrscheinlichkeit", { kind: "range", min: 0.5, max: 1.5 }, 50);
        for (const value of valuesOf(s, "new_wahrscheinlichkeit")) {
            expect(value).toBeGreaterThanOrEqual(0.5);
            expect(value).toBeLessThanOrEqual(1.5);
            expect(Number(String(value))).toBe(Number(Number(value).toFixed(2)));
        }
    });

    it("draws dates between two dates, also relative to the day of the run", () => {
        const relative = oneCard("new_anfrage", "new_eingang", { kind: "range", min: "today-30d", max: "today" }, 60);
        const dates = valuesOf(relative, "new_eingang").map(String);
        expect(dates.every((d) => d >= "2026-11-16" && d <= "2026-12-16")).toBe(true);
        expect(new Set(dates).size).toBeGreaterThan(10);
        const fixed = oneCard("new_anfrage", "new_eingang", { kind: "range", min: "2026-01-01", max: "2026-01-03" }, 40);
        expect(new Set(valuesOf(fixed, "new_eingang"))).toEqual(new Set(["2026-01-01", "2026-01-02", "2026-01-03"]));
    });

    it("takes the ends in either order", () => {
        const s = oneCard("account", "numberofemployees", { kind: "range", min: 12, max: 10 }, 30);
        expect(valuesOf(s, "numberofemployees").every((v) => typeof v === "number" && v >= 10 && v <= 12)).toBe(true);
    });

    it("refuses ends the column cannot hold and a range on text", () => {
        expect(fitsColumn(column("account", "numberofemployees"), { kind: "range", min: 1.5, max: 3 })).toBe(false);
        expect(fitsColumn(column("account", "numberofemployees"), { kind: "range", min: 1, max: 2_000_000_000 })).toBe(false);
        expect(fitsColumn(column("new_anfrage", "new_eingang"), { kind: "range", min: "soon", max: "today" })).toBe(false);
        expect(fitsColumn(column("account", "name"), { kind: "range", min: 1, max: 2 })).toBe(false);
    });
});

describe("a category of fake data", () => {
    it("fills a column with that kind of value whatever the column is called", () => {
        const s = oneCard("account", "name", { kind: "faker", category: "city" }, 30);
        const names = valuesOf(s, "name").map((v) => String(v).replace(/^TDG-[A-Z0-9]+-/, ""));
        expect(names.every((n) => n.length > 0 && !/\d/.test(n))).toBe(true);
    });

    it("keeps e-mail addresses and phone numbers in the reserved ranges", () => {
        const mail = valuesOf(oneCard("account", "emailaddress1", { kind: "faker", category: "email" }, 20), "emailaddress1");
        expect(mail.every((v) => /@([a-z0-9-]+\.)?example\.invalid$/.test(String(v)))).toBe(true);
        const phone = valuesOf(oneCard("account", "telephone1", { kind: "faker", category: "phone" }, 5), "telephone1");
        expect(phone.every((v) => String(v).startsWith("030 23125 "))).toBe(true);
    });

    it("follows the language of the plan", () => {
        const s = { ...oneCard("account", "telephone1", { kind: "faker", category: "phone" }, 3), locale: "fr" as const };
        expect(valuesOf(s, "telephone1").every((v) => String(v).startsWith("01 99 00 "))).toBe(true);
    });

    it("is only for text columns, and only for known categories", () => {
        expect(fitsColumn(column("account", "numberofemployees"), { kind: "faker", category: "city" })).toBe(false);
        expect(fitsColumn(column("account", "name"), { kind: "faker", category: "nonsense" as never })).toBe(false);
    });
});

describe("a value from the parent record", () => {
    /** Two contacts with a last name each, and three inquiries per contact named after their contact. */
    function inquiries(pattern: string, mode: "perParent" | "assign" = "perParent"): Scenario {
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
        s = ok(setField(s, "n1", column("contact", "lastname"), { kind: "pattern", pattern: "Meier {n}" }));
        s = setCount(addNode(s, "new_anfrage", { x: 300, y: 0 }).scenario, "n2", mode === "perParent" ? 3 : 4);
        s = ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
        const edges = s.edges.map((e) => ({ ...e, mode }));
        return ok(setField({ ...s, edges }, "n2", column("new_anfrage", "new_name"), { kind: "pattern", pattern }));
    }

    const names = (s: Scenario) =>
        previewRun(s, tables, { seed: 3, now })
            .records.filter((r) => r.nodeId === "n2")
            .map((r) => String(r.values.new_name).replace(/^TDG-[A-Z0-9]+-/, ""));

    it("puts the value of the parent that the record points to into a pattern", () => {
        expect(names(inquiries("Anfrage von {new_kundeid.lastname} ({n})"))).toEqual([
            "Anfrage von Meier 1 (1)",
            "Anfrage von Meier 1 (2)",
            "Anfrage von Meier 1 (3)",
            "Anfrage von Meier 2 (4)",
            "Anfrage von Meier 2 (5)",
            "Anfrage von Meier 2 (6)",
        ]);
    });

    it("follows the parent a record is handed out to", () => {
        expect(names(inquiries("{new_kundeid.lastname}", "assign"))).toEqual(["Meier 1", "Meier 2", "Meier 1", "Meier 2"]);
    });

    it("reports a reference that cannot be resolved", () => {
        expect(issuesOf(inquiries("{new_kundeid.lastname}"))).not.toContain("bad-reference:new_name");
        // No such lookup on the card, a parent column the plan never fills, and a column the table does not have.
        expect(issuesOf(inquiries("{new_vermittlerid.lastname}"))).toContain("bad-reference:new_name");
        expect(issuesOf(inquiries("{new_kundeid.telephone1}"))).toContain("bad-reference:new_name");
        expect(issuesOf(inquiries("{new_kundeid.nope}"))).toContain("bad-reference:new_name");
    });

    it("does not count the reference against the length of the column", () => {
        expect(fitsColumn(column("new_anfrage", "new_name"), { kind: "pattern", pattern: `{new_kundeid.lastname}${"x".repeat(150)}` })).toBe(true);
    });
});

describe("how a setting is typed and written", () => {
    const roundTrip: Array<[string, string, FieldSetting, string]> = [
        ["account", "name", list(["Open"], ["Won", 3], ["Lost", 2]), "Open | Won*3 | Lost*2"],
        ["account", "numberofemployees", list([5], [10, 4]), "5 | 10*4"],
        ["account", "numberofemployees", { kind: "sequence", start: 100, step: 5 }, "seq(100, 5)"],
        ["account", "numberofemployees", { kind: "range", min: 10, max: 99 }, "range(10, 99)"],
        ["new_anfrage", "new_eingang", { kind: "range", min: "today-30d", max: "today+7d" }, "range(today-30d, today+7d)"],
        ["account", "name", { kind: "faker", category: "company" }, "faker(company)"],
        ["account", "name", { kind: "pattern", pattern: "{new_kundeid.lastname}-{n}" }, "{new_kundeid.lastname}-{n}"],
    ];

    it.each(roundTrip)("%s.%s: %j is shown as %s and read back", (table, name, setting, text) => {
        expect(formatSetting(setting)).toBe(text);
        expect(parseSetting(column(table, name), text)).toEqual(setting);
    });

    it("keeps the plain cases as they were", () => {
        expect(parseSetting(column("account", "name"), "Müller")).toEqual({ kind: "fixed", value: "Müller" });
        expect(parseSetting(column("account", "name"), "Müller {n}")).toEqual({ kind: "pattern", pattern: "Müller {n}" });
        expect(parseSetting(column("account", "numberofemployees"), "42")).toEqual({ kind: "fixed", value: 42 });
        expect(parseSetting(column("account", "name"), "")).toBeNull();
        // A sequence on a text column is not one: the text stays as typed.
        expect(parseSetting(column("account", "name"), "seq(1, 2)")).toEqual({ kind: "fixed", value: "seq(1, 2)" });
        // Not a category: stays text, and the column's own check decides.
        expect(parseSetting(column("account", "name"), "faker(nonsense)")).toEqual({ kind: "fixed", value: "faker(nonsense)" });
    });

    it("keeps text that is no number as typed in a number column, so it is flagged and survives a file", () => {
        const employees = column("account", "numberofemployees");
        for (const text of ["abc", "1,5", "0x10", "1e3", "5*3", "seq(1,2,3)"]) {
            const setting = parseSetting(employees, text);
            expect(setting).toEqual({ kind: "fixed", value: text });
            expect(formatSetting(setting ?? undefined)).toBe(text);
            expect(fitsColumn(employees, setting ?? { kind: "generated" })).toBe(false);
        }
        expect(parseSetting(employees, "-2.5")).toEqual({ kind: "fixed", value: -2.5 });
        // A card with such a value is flagged, and its file can still be opened.
        const card = oneCard("account", "numberofemployees", { kind: "generated" });
        const flagged = { ...card, nodes: card.nodes.map((n) => ({ ...n, fields: { numberofemployees: { kind: "fixed" as const, value: "abc" } } })) };
        expect(issuesOf(flagged)).toContain("invalid-value:numberofemployees");
        expect(parseCollection(serializeCollection(createCollection("Test", [flagged]))).ok).toBe(true);
    });

    it("reads a text with {n} or a parent value as a pattern even when it has a pipe", () => {
        expect(parseSetting(column("account", "name"), "Müller {n} | Meier")).toEqual({ kind: "pattern", pattern: "Müller {n} | Meier" });
        expect(parseSetting(column("account", "name"), "{new_kundeid.lastname} | x")).toEqual({ kind: "pattern", pattern: "{new_kundeid.lastname} | x" });
    });

    it("never turns what was typed into something else for any list of words", () => {
        fc.assert(
            fc.property(
                fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,8}[A-Za-z]$/), { minLength: 2, maxLength: 5 }),
                fc.array(fc.integer({ min: 1, max: 9 })),
                (words, weights) => {
                    const setting: FieldSetting = {
                        kind: "list",
                        items: words.map((value, i) => ({ value, weight: weights[i] ?? 1 })),
                    };
                    expect(parseSetting(column("account", "name"), formatSetting(setting))).toEqual(setting);
                },
            ),
            { numRuns: 50 },
        );
    });

    it("survives a collection file, and a damaged setting is refused", () => {
        const s = oneCard("account", "numberofemployees", list([5], [10, 4]));
        const text = serializeCollection(createCollection("Test", [s]));
        const back = parseCollection(text);
        expect(back.ok && back.collection.scenarios[0]).toEqual(s);

        const broken = (field: unknown) => {
            const copy = JSON.parse(text) as { scenarios: Array<{ nodes: Array<{ fields: Record<string, unknown> }> }> };
            const node = copy.scenarios[0]?.nodes[0];
            if (node) node.fields.numberofemployees = field;
            return parseCollection(JSON.stringify(copy));
        };
        expect(broken({ kind: "list", items: "no" }).ok).toBe(false);
        expect(broken({ kind: "list", items: [{ value: {} }] }).ok).toBe(false);
        expect(broken({ kind: "sequence", start: "1", step: 1 }).ok).toBe(false);
        expect(broken({ kind: "range", min: 1 }).ok).toBe(false);
        expect(broken({ kind: "faker", category: 3 }).ok).toBe(false);
        // A weight is optional in a file somebody wrote by hand.
        const light = broken({ kind: "list", items: [{ value: 7 }] });
        expect(light.ok && light.collection.scenarios[0]?.nodes[0]?.fields.numberofemployees).toEqual(list([7]));
    });
});
