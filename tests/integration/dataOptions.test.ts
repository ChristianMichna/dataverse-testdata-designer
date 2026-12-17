/**
 * What makes the generated data safe and repeatable: addresses that reach nobody, the language of
 * the fake data, dates relative to the day of the run and a factor for the number of records.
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
    MAX_SCALE,
    parseCollection,
    serializeCollection,
    setCount,
    setField,
    setLocale,
    setScale,
    totalRecords,
    validateScenario,
    type Scenario,
} from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "account", "task", "new_anfrage"]) tables[table] = await loadTableDetail(client, table);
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

/** An account card with the contact columns that hold addresses, all filled automatically. */
function accountWithAddresses(count = 20): Scenario {
    let s = setCount(addNode(emptyScenario(), "account", { x: 0, y: 0 }).scenario, "n1", count);
    for (const name of ["emailaddress1", "telephone1", "websiteurl"]) s = ok(setField(s, "n1", column("account", name), { kind: "generated" }));
    return s;
}

describe("addresses that reach nobody", () => {
    it("generates e-mail addresses, phone numbers and web addresses from reserved ranges, for every seed and language", () => {
        fc.assert(
            fc.property(fc.integer(), fc.constantFrom("de", "en", "fr"), (seed, locale) => {
                const s = setLocale(accountWithAddresses(5), locale);
                for (const { values } of previewRun(s, tables, { seed, now }).records) {
                    expect(values.emailaddress1).toMatch(/^[^@\s]+@[a-z0-9-]+\.example\.invalid$|^[^@\s]+@example\.invalid$/);
                    expect(values.websiteurl).toMatch(/^https:\/\/([a-z0-9-]+\.)?example\.invalid(\/\S*)?$/);
                }
            }),
            { numRuns: 60 },
        );
    });

    it("uses numbers that the telephone authorities keep for fiction", () => {
        const phone = (locale: "de" | "en" | "fr") => {
            const s = setLocale(accountWithAddresses(10), locale);
            return previewRun(s, tables, { seed: 5, now }).records.map((r) => String(r.values.telephone1));
        };
        expect(phone("de").every((p) => /^030 23125 \d{3}$/.test(p))).toBe(true);
        expect(phone("en").every((p) => /^\+1 555 01\d{2}$/.test(p))).toBe(true);
        expect(phone("fr").every((p) => /^01 99 00 \d{2} \d{2}$/.test(p))).toBe(true);
    });

    it("keeps names with umlauts and accents readable in the address", () => {
        const addresses = previewRun(accountWithAddresses(300), tables, { seed: 4, now }).records.map((r) => String(r.values.emailaddress1));
        // "Müller" becomes muller, "Weiß" becomes weiss; a letter never turns into a hyphen inside a name.
        expect(addresses.every((a) => /^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+(-[a-z0-9]+)*@example\.invalid$/.test(a))).toBe(true);
        // "Müller" is not cut at the umlaut: no part of a name is a single letter.
        expect(addresses.some((a) => /(^|[.-])[a-z]($|[.@-])/.test(a.split("@")[0] ?? ""))).toBe(false);
    });

    it("never cuts into the reserved domain when a column is short, and leaves out what cannot fit", () => {
        const withLength = (lengths: Record<string, number>): Record<string, TableDetail> => ({
            ...tables,
            account: {
                ...tables.account!,
                columns: tables.account!.columns.map((c) => (c.type === "text" && c.logicalName in lengths ? { ...c, maxLength: lengths[c.logicalName]! } : c)),
            },
        });
        for (const length of [12, 17, 20, 25, 40]) {
            const small = withLength({ emailaddress1: length, websiteurl: length });
            for (const { values } of previewRun(accountWithAddresses(30), small, { seed: 6, now }).records) {
                if (values.emailaddress1 !== undefined) expect(String(values.emailaddress1)).toMatch(/^[a-z0-9.-]+@example\.invalid$/);
                if (values.websiteurl !== undefined) expect(String(values.websiteurl)).toMatch(/^https:\/\/[a-z0-9.-]+\.example\.invalid$/);
                expect(String(values.emailaddress1 ?? "").length).toBeLessThanOrEqual(length);
                expect(String(values.websiteurl ?? "").length).toBeLessThanOrEqual(length);
            }
        }
        // A phone number is never cut: it is there whole or not at all.
        const phones = previewRun(accountWithAddresses(5), withLength({ telephone1: 8 }), { seed: 6, now }).records;
        for (const { values } of phones) expect(values.telephone1).toBeUndefined();
    });

    it("keeps generated values inside the column", () => {
        const s = accountWithAddresses(30);
        for (const { values } of previewRun(s, tables, { seed: 9, now }).records) {
            for (const [name, value] of Object.entries(values)) {
                expect(fitsColumn(column("account", name), { kind: "fixed", value }), name).toBe(true);
            }
        }
    });
});

describe("language of the fake data", () => {
    const names = (locale: string | undefined) => {
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 15);
        s = ok(setField(s, "n1", column("contact", "firstname"), { kind: "generated" }));
        if (locale) s = setLocale(s, locale);
        return previewRun(s, tables, { seed: 11, now }).records.map((r) => String(r.values.firstname));
    };

    it("is German unless the plan says otherwise, as before", () => {
        expect(names(undefined)).toEqual(names("de"));
    });

    it("changes the values with the language and keeps them for the same language and seed", () => {
        expect(names("fr")).not.toEqual(names("de"));
        expect(names("en")).toEqual(names("en"));
    });

    it("ignores a language the tool does not know", () => {
        expect(names("klingon")).toEqual(names("de"));
    });

    it("is saved with the collection, and a collection without it stays as before", () => {
        const plain = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        expect(serializeCollection(createCollection("c", [plain]))).not.toContain("locale");
        const french = setLocale(plain, "fr");
        const parsed = parseCollection(serializeCollection(createCollection("c", [french])));
        expect(parsed.ok && parsed.collection.scenarios[0]?.locale).toBe("fr");
    });

    it("refuses a file with an unknown language", () => {
        const file = JSON.parse(serializeCollection(createCollection("c", [emptyScenario()]))) as { scenarios: Array<Record<string, unknown>> };
        file.scenarios[0]!.locale = "klingon";
        expect(parseCollection(JSON.stringify(file))).toMatchObject({ ok: false, error: "invalid-content" });
    });
});

describe("dates relative to the day of the run", () => {
    const dateOf = (table: string, columnName: string, value: string) => {
        let s = addNode(emptyScenario(), table, { x: 0, y: 0 }).scenario;
        s = ok(setField(s, "n1", column(table, columnName), { kind: "fixed", value }));
        return previewRun(s, tables, { seed: 1, now }).records[0]?.values[columnName];
    };

    it("counts days, weeks, months and years from today in a date column", () => {
        expect(dateOf("contact", "birthdate", "today")).toBe("2026-12-16");
        expect(dateOf("contact", "birthdate", "today+14d")).toBe("2026-12-30");
        expect(dateOf("contact", "birthdate", "today-2w")).toBe("2026-12-02");
        expect(dateOf("contact", "birthdate", "today-3m")).toBe("2026-09-16");
        expect(dateOf("contact", "birthdate", "today+1y")).toBe("2027-12-16");
        expect(dateOf("contact", "birthdate", "today-30y")).toBe("1996-12-16");
    });

    it("ends a month that is too short on its last day", () => {
        const end = new Date("2027-01-31T09:00:00Z");
        let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        s = ok(setField(s, "n1", column("contact", "birthdate"), { kind: "fixed", value: "today+1m" }));
        expect(previewRun(s, tables, { seed: 1, now: end }).records[0]?.values.birthdate).toBe("2027-02-28");
    });

    it("counts months backwards and across a leap day", () => {
        const from = (day: string, value: string) => {
            let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
            s = ok(setField(s, "n1", column("contact", "birthdate"), { kind: "fixed", value }));
            return previewRun(s, tables, { seed: 1, now: new Date(`${day}T09:00:00Z`) }).records[0]?.values.birthdate;
        };
        expect(from("2027-03-31", "today-1m")).toBe("2027-02-28");
        expect(from("2028-02-29", "today+1y")).toBe("2029-02-28");
        expect(from("2028-02-29", "today-12m")).toBe("2027-02-28");
        expect(from("2026-01-15", "today-14m")).toBe("2024-11-15");
    });

    it("keeps the time of day in a date and time column", () => {
        expect(dateOf("task", "scheduledend", "now")).toBe("2026-12-16T09:00");
        expect(dateOf("task", "scheduledend", "now+3h")).toBe("2026-12-16T12:00");
        expect(dateOf("task", "scheduledend", "today+1d")).toBe("2026-12-17T00:00");
    });

    it("accepts only what it can resolve", () => {
        const birthdate = column("contact", "birthdate");
        const fits = (value: string) => fitsColumn(birthdate, { kind: "fixed", value });
        expect(["today", "today+14d", "today-1y", "now+2h", "2026-02-03"].map(fits)).toEqual([true, true, true, true, true]);
        expect(["tomorrow", "today+d", "today+3x", "today +3d", "today+3d ", "2026-02-30", "today+99999999d"].map(fits)).toEqual([
            false,
            false,
            false,
            false,
            false,
            false,
            false,
        ]);
    });

    it("keeps working in the collection file", () => {
        let s = addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario;
        s = ok(setField(s, "n1", column("contact", "birthdate"), { kind: "fixed", value: "today+7d" }));
        const parsed = parseCollection(serializeCollection(createCollection("c", [s])));
        expect(parsed.ok && parsed.collection.scenarios[0]).toEqual(s);
    });
});

describe("factor for the number of records", () => {
    /** Two contacts, each with three requests. */
    function chain(): Scenario {
        let s = setCount(addNode(emptyScenario(), "contact", { x: 0, y: 0 }).scenario, "n1", 2);
        s = setCount(addNode(s, "new_anfrage", { x: 0, y: 0 }).scenario, "n2", 3);
        return ok(connect(s, { from: "n2", column: "new_kundeid", to: "n1" }, tables.new_anfrage?.lookups ?? []));
    }

    it("multiplies the cards that are not created per parent, so a chain grows by the same factor", () => {
        expect(totalRecords(chain())).toBe(2 + 6);
        expect(totalRecords(setScale(chain(), 10))).toBe(20 + 60);
    });

    it("leaves the plan as it is at factor 1 and never changes the counts on the cards", () => {
        const scaled = setScale(chain(), 25);
        expect(scaled.nodes.map((n) => n.count)).toEqual([2, 3]);
        expect(setScale(scaled, 1)).toEqual(chain());
    });

    it("creates the records of the scaled plan in the preview", () => {
        const { records } = previewRun(setScale(chain(), 4), tables, { seed: 2, now });
        expect(records.filter((r) => r.nodeId === "n1")).toHaveLength(8);
        expect(records.filter((r) => r.nodeId === "n2")).toHaveLength(24);
    });

    it("warns when the factor makes a card too big", () => {
        const big = setScale(setCount(chain(), "n1", 500), 40);
        expect(validateScenario(big, tables, []).map((i) => i.code)).toContain("too-many-records");
    });

    it("takes whole numbers from 1 up to the largest factor only", () => {
        const s = chain();
        expect(setScale(s, 0)).toEqual(s);
        expect(setScale(s, 2.5)).toEqual(s);
        expect(setScale(s, MAX_SCALE + 1)).toEqual(s);
        expect(setScale(s, MAX_SCALE).scale).toBe(MAX_SCALE);
    });

    it("is saved with the collection and read back the same", () => {
        const parsed = parseCollection(serializeCollection(createCollection("c", [setScale(chain(), 12)])));
        expect(parsed.ok && parsed.collection.scenarios[0]?.scale).toBe(12);
    });

    it("refuses a file with a factor out of range", () => {
        const file = JSON.parse(serializeCollection(createCollection("c", [chain()]))) as { scenarios: Array<Record<string, unknown>> };
        for (const bad of [0, -1, 1.5, MAX_SCALE + 1, "3"]) {
            file.scenarios[0]!.scale = bad;
            expect(parseCollection(JSON.stringify(file))).toMatchObject({ ok: false, error: "invalid-content" });
        }
    });
});
