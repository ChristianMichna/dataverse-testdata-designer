/**
 * A run of more than 1000 records is allowed but worth a warning: counts multiply along lookups, so it is easy to get there by accident.
 */
import { describe, expect, it } from "vitest";
import { addNode, emptyScenario, MANY_RECORDS_WARNING_THRESHOLD, planWarnings, setCount, setScale, totalRecords, type Scenario } from "../../src/core/plan";

const cards = (...counts: number[]): Scenario =>
    counts.reduce((s, count, i) => setCount(addNode(s, "contact", { x: i * 10, y: 0 }).scenario, `n${i + 1}`, count), emptyScenario());

describe("plan warnings", () => {
    it("warn above the threshold, not at it", () => {
        expect(MANY_RECORDS_WARNING_THRESHOLD).toBe(1000);
        expect(planWarnings(cards(1000))).toEqual([]);
        expect(planWarnings(cards(1000, 1))).toEqual([{ kind: "warning", code: "many-records", records: 1001 }]);
    });

    it("count the whole run: all cards together, and the plan factor", () => {
        expect(planWarnings(cards(400, 400, 100))).toEqual([]);
        expect(planWarnings(cards(400, 400, 201))).toHaveLength(1);
        const scaled = setScale(cards(30, 30), 20);
        expect(totalRecords(scaled)).toBe(1200);
        expect(planWarnings(scaled)).toEqual([{ kind: "warning", code: "many-records", records: 1200 }]);
    });

    it("do not count a card for an existing record", () => {
        expect(planWarnings(cards(10))).toEqual([]);
    });
});
