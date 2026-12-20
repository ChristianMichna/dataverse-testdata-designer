/**
 * The settings: language and appearance, changed in the running tool, kept for the next start.
 * The plan on the canvas stays while the language changes.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import type { Locale } from "../../src/ui/i18n";
import type { Appearance } from "../../src/ui/theme/themes";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";

function setup(options: { locale?: Locale; hostMode?: "light" | "dark"; appearance?: Appearance; saved?: Record<string, unknown> } = {}) {
    const user = userEvent.setup();
    const prefs = memoryPreferences(options.saved);
    const files = memoryFiles().files;
    const clipboard = memoryClipboard().clipboard;
    const app = (hostMode: "light" | "dark") => (
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode={hostMode}
            locale={options.locale ?? "en"}
            appearance={options.appearance ?? "auto"}
            files={files}
            clipboard={clipboard}
            preferences={prefs.preferences}
        />
    );
    const view = render(app(options.hostMode ?? "light"));
    /** The host (PPTB) switches its own mode while the tool runs. */
    const setHost = (hostMode: "light" | "dark") => view.rerender(app(hostMode));
    const theme = () => view.container.querySelector("[data-theme]")?.getAttribute("data-theme");
    const openSettings = async () => {
        await user.click(screen.getByRole("button", { name: "Settings" }));
        return screen.getByRole("dialog", { name: "Settings" });
    };
    return { user, saved: prefs.saved, theme, openSettings, setHost };
}

describe("settings", () => {
    it("switches the whole tool to German and keeps the plan and the table names in the new language", async () => {
        const { user, saved, openSettings } = setup();
        await user.click(await screen.findByRole("button", { name: "Add Contact to the canvas" }));
        await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Card Contact" });

        const dialog = await openSettings();
        await user.click(within(dialog).getByRole("radio", { name: "Deutsch" }));

        expect(await screen.findByRole("button", { name: "Lauf starten" })).toBeTruthy();
        expect(await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
        expect(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" })).toBeTruthy();
        expect(saved.get("language")).toBe("de");
    });

    it("names a plan nobody renamed in the new language, and keeps a name the user chose", async () => {
        const { user, openSettings } = setup();
        const name = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^(Collection name|Name der Sammlung)$/ }).value;
        expect(name()).toBe("New collection");
        await user.click(within(await openSettings()).getByRole("radio", { name: "Deutsch" }));
        expect(name()).toBe("Neue Sammlung");
        // The name is no longer in the header as well: the plan bar has the only, editable one.
        expect(within(screen.getByRole("banner")).queryByText("Neue Sammlung")).toBeNull();

        const field = screen.getByRole("textbox", { name: "Name der Sammlung" });
        await user.clear(field);
        await user.type(field, "Vertrieb{Enter}");
        await user.click(screen.getByRole("button", { name: "Einstellungen" }));
        await user.click(within(screen.getByRole("dialog", { name: "Einstellungen" })).getByRole("radio", { name: "English" }));
        expect(name()).toBe("Vertrieb");
    });

    it("marks the language in use in the dialog", async () => {
        const { user } = setup({ locale: "de" });
        await user.click(screen.getByRole("button", { name: "Einstellungen" }));
        const dialog = screen.getByRole("dialog", { name: "Einstellungen" });
        expect(within(dialog).getByRole("radio", { name: "Deutsch" })).toHaveProperty("checked", true);
        expect(within(dialog).getByRole("radio", { name: "English" })).toHaveProperty("checked", false);
    });

    it("shows the host's mode on the dark mode switch until the user flips it, then keeps the choice", async () => {
        const { user, theme, saved, openSettings } = setup({ hostMode: "dark" });
        expect(theme()).toBe("studio-graphit");

        const dialog = await openSettings();
        const dark = within(dialog).getByRole("switch", { name: "Dark mode" });
        expect(dark).toHaveProperty("checked", true);
        expect(within(dialog).queryByRole("radio", { name: "Like PPTB" })).toBeNull();
        await user.click(dark);
        expect(theme()).toBe("studio");
        expect(saved.get("appearance")).toBe("light");
        await user.click(dark);
        expect(theme()).toBe("studio-graphit");
        expect(saved.get("appearance")).toBe("dark");
    });

    it("follows the host's mode on the switch while the user has not chosen, and saves nothing", async () => {
        const { theme, saved, openSettings, setHost } = setup({ hostMode: "light" });
        setHost("dark");
        expect(theme()).toBe("studio-graphit");
        const dialog = await openSettings();
        expect(within(dialog).getByRole("switch", { name: "Dark mode" })).toHaveProperty("checked", true);
        expect(saved.has("appearance")).toBe(false);
    });

    it("starts with the appearance the user chose, whatever the host says", () => {
        const { theme } = setup({ hostMode: "dark", appearance: "light" });
        expect(theme()).toBe("studio");
    });
});
