/** Which language the tool speaks: English, unless the user saved another language the tool has. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CATALOGS, chooseLocale } from "../../src/ui/i18n";

describe("chooseLocale", () => {
    it("starts in English for everyone, whatever the system language is", () => {
        expect(chooseLocale(undefined)).toBe("en");
    });

    it("keeps a language the user chose and the tool speaks", () => {
        expect(chooseLocale("de")).toBe("de");
        expect(chooseLocale("en")).toBe("en");
    });

    it("ignores a saved value that is not a language of the tool", () => {
        expect(chooseLocale("fr")).toBe("en");
        expect(chooseLocale("")).toBe("en");
        expect(chooseLocale(7)).toBe("en");
        expect(chooseLocale(null)).toBe("en");
        expect(chooseLocale("__proto__")).toBe("en");
    });

    it("always answers with a language that has a catalog", () => {
        fc.assert(
            fc.property(fc.anything(), (saved) => {
                expect(Object.keys(CATALOGS)).toContain(chooseLocale(saved));
            }),
        );
    });
});
