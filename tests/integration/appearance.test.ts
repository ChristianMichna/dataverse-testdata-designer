/** The appearance of the tool: like the host unless the user chose light or dark. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chooseAppearance, isDark, themeFor } from "../../src/ui/theme/themes";

describe("chooseAppearance", () => {
    it("follows the host without a saved choice", () => {
        expect(chooseAppearance(undefined)).toBe("auto");
    });

    it("keeps a saved choice", () => {
        expect(chooseAppearance("light")).toBe("light");
        expect(chooseAppearance("dark")).toBe("dark");
        expect(chooseAppearance("auto")).toBe("auto");
    });

    it("ignores anything else", () => {
        fc.assert(
            fc.property(
                fc.anything().filter((v) => v !== "light" && v !== "dark"),
                (saved) => {
                    expect(chooseAppearance(saved)).toBe("auto");
                },
            ),
        );
    });
});

describe("themeFor", () => {
    it("takes the host's mode for auto and the chosen mode otherwise", () => {
        expect(themeFor("auto", "dark")).toBe("studio-graphit");
        expect(themeFor("auto", "light")).toBe("studio");
        expect(themeFor("light", "dark")).toBe("studio");
        expect(themeFor("dark", "light")).toBe("studio-graphit");
    });
});

describe("isDark", () => {
    it("is what the switch shows: the host's mode for auto, the choice otherwise", () => {
        expect(isDark("auto", "dark")).toBe(true);
        expect(isDark("auto", "light")).toBe(false);
        expect(isDark("light", "dark")).toBe(false);
        expect(isDark("dark", "light")).toBe(true);
    });
});
