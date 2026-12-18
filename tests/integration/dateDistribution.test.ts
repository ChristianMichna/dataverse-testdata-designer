/**
 * Dates over time: a range of dates can be spread evenly over the records of a card and kept to working days, so
 * reports, dashboards and ageing see data from the last year instead of everything from today. The column that
 * back-dates a record (overriddencreatedon, settable once on create) takes such a range like any other date column.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { previewRun } from "../../src/core/generate";
import { loadTableDetail, type ColumnInfo, type TableDetail } from "../../src/core/metadata";
import { addNode, fitsColumn, formatSetting, parseCollection, parseSetting, serializeCollection, setCount, setField, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};
// A Wednesday.
const now = new Date("2026-12-16T09:00:00Z");

beforeAll(async () => {
    tables.new_anfrage = await loadTableDetail(createFakeDataverseClient(), "new_anfrage");
});

const column = (name: string): ColumnInfo => {
    const found = tables.new_anfrage?.columns.find((c) => c.logicalName === name);
    if (!found) throw new Error(`no column ${name}`);
    return found;
};

function planWith(text: string, count: number, name = "overriddencreatedon"): Scenario {
    const base = setCount(addNode({ id: "s1", name: "p", nodes: [], edges: [] }, "new_anfrage", { x: 0, y: 0 }).scenario, "n1", count);
    const setting = parseSetting(column(name), text);
    if (!setting) throw new Error("no setting");
    const result = setField(base, "n1", column(name), setting);
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
}

const datesOf = (scenario: Scenario, name = "overriddencreatedon") => previewRun(scenario, tables, { seed: 3, now }).records.map((r) => String(r.values[name]));
const dayOfWeek = (date: string) => new Date(`${date.slice(0, 10)}T00:00Z`).getUTCDay();

describe("dates over time", () => {
    it("spreads the records evenly from the first to the last day of the range", () => {
        const dates = datesOf(planWith("range(2026-01-01, 2026-12-31, spread)", 5));
        expect(dates.map((d) => d.slice(0, 10))).toEqual(["2026-01-01", "2026-04-02", "2026-07-02", "2026-10-01", "2026-12-31"]);
    });

    it("counts relative ends from the moment of the run", () => {
        const dates = datesOf(planWith("range(today-12m, today, spread)", 4));
        expect(dates[0]?.slice(0, 10)).toBe("2025-12-16");
        expect(dates.at(-1)?.slice(0, 10)).toBe("2026-12-16");
    });

    it("keeps the records on working days, inside the range", () => {
        const dates = datesOf(planWith("range(2026-01-01, 2026-12-31, spread, weekdays)", 60));
        expect(dates.every((d) => ![0, 6].includes(dayOfWeek(d)))).toBe(true);
        expect(dates.every((d) => d.slice(0, 10) >= "2026-01-01" && d.slice(0, 10) <= "2026-12-31")).toBe(true);
        // Not all moved to one day: the records still cover the year.
        expect(new Set(dates).size).toBeGreaterThan(30);
    });

    it("leaves the dates as drawn when the range has no working day", () => {
        // Saturday 3 Jan to Sunday 4 Jan 2026 has no working day: the date stays as drawn.
        const dates = datesOf(planWith("range(2026-01-03, 2026-01-04, spread, weekdays)", 2));
        expect(dates.map((d) => d.slice(0, 10))).toEqual(["2026-01-03", "2026-01-04"]);
    });

    it("moves a weekend at the edge of the range to the working day inside it", () => {
        // Sunday 4 Jan to Saturday 10 Jan 2026: the first record becomes Monday, the last Friday.
        const dates = datesOf(planWith("range(2026-01-04, 2026-01-10, spread, weekdays)", 7)).map((d) => d.slice(0, 10));
        expect(dates[0]).toBe("2026-01-05");
        expect(dates.at(-1)).toBe("2026-01-09");
        expect(dates.every((d) => ![0, 6].includes(dayOfWeek(d)))).toBe(true);
    });

    it("keeps the time of day on a date-time column and still moves the weekend", () => {
        const column = { ...tables.new_anfrage!.columns.find((c) => c.logicalName === "overriddencreatedon")!, dateOnly: false } as ColumnInfo;
        const detail: TableDetail = {
            ...tables.new_anfrage!,
            columns: tables.new_anfrage!.columns.map((c) => (c.logicalName === "overriddencreatedon" ? column : c)),
        };
        const setting = parseSetting(column, "range(2026-01-02T08:30, 2026-01-12T08:30, spread, weekdays)");
        if (!setting) throw new Error("no setting");
        const set = setField(
            setCount(addNode({ id: "s1", name: "p", nodes: [], edges: [] }, "new_anfrage", { x: 0, y: 0 }).scenario, "n1", 6),
            "n1",
            column,
            setting,
        );
        if (!set.ok) throw new Error(set.error);
        const scenario = set.scenario;
        const dates = previewRun(scenario, { new_anfrage: detail }, { seed: 3, now }).records.map((r) => String(r.values.overriddencreatedon));
        expect(dates.every((d) => d.endsWith("T08:30") && ![0, 6].includes(dayOfWeek(d)))).toBe(true);
    });

    it("draws by chance within the range without the flags", () => {
        const dates = datesOf(planWith("range(2026-03-01, 2026-03-31)", 40)).map((d) => d.slice(0, 10));
        expect(dates.every((d) => d >= "2026-03-01" && d <= "2026-03-31")).toBe(true);
        expect(new Set(dates).size).toBeGreaterThan(5);
    });

    it("is typed as text, read back the same and kept in the collection file", () => {
        const text = "range(today-12m, today, spread, weekdays)";
        const setting = parseSetting(column("overriddencreatedon"), text);
        expect(setting).toEqual({ kind: "range", min: "today-12m", max: "today", spread: true, weekdays: true });
        expect(formatSetting(setting ?? undefined, column("overriddencreatedon"))).toBe(text);
        const file = serializeCollection({ format: "tdg-collection", version: 1, name: "x", scenarios: [planWith(text, 3)] });
        const back = parseCollection(file);
        expect(back.ok && back.collection.scenarios[0]?.nodes[0]?.fields.overriddencreatedon).toEqual(setting);
        expect(parseCollection(file.replace('"spread": true', '"spread": "yes"')).ok).toBe(false);
    });

    it("refuses the flags on a number column and unknown words on a date column", () => {
        expect(parseSetting(column("overriddencreatedon"), "range(2026-01-01, 2026-02-01, backwards)")).not.toMatchObject({ kind: "range" });
        const number = { ...column("new_kanal") };
        expect(fitsColumn(number, { kind: "range", min: 1, max: 2, spread: true })).toBe(false);
    });
});
