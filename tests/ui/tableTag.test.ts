import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { tagNumber } from "../../src/ui/components/TableTag";

describe("table tag colour", () => {
    it("is one of the six pairs and the same every time for a table", () => {
        fc.assert(
            fc.property(fc.string({ minLength: 1 }), (name) => {
                const n = tagNumber(name);
                expect(Number.isInteger(n) && n >= 1 && n <= 6).toBe(true);
                expect(tagNumber(name)).toBe(n);
            }),
        );
    });

    it("does not give every table the same colour", () => {
        const names = ["account", "contact", "lead", "opportunity", "salesorder", "quote", "invoice", "incident"];
        expect(new Set(names.map(tagNumber)).size).toBeGreaterThan(1);
    });
});
