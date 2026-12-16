/** The same app in both languages: every area of the screen speaks the language it was started with. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import type { Locale } from "../../src/ui/i18n";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memoryLinks } from "../support/memoryLinks";
import { memorySettings } from "../support/memorySettings";

async function setup(locale: Locale) {
    const user = userEvent.setup();
    const saved = memoryFiles();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale={locale}
            files={saved.files}
            clipboard={memoryClipboard().clipboard}
            settings={memorySettings().settings}
            links={memoryLinks().links}
        />,
    );
    // The fake environment's table names are environment data and stay German in both languages.
    await screen.findByText("Kontakt");
    return { user, saved };
}

describe("English", () => {
    it("speaks English in the explorer, the canvas, the dock and the run confirmation", async () => {
        const { user } = await setup("en");
        expect(screen.getByRole("heading", { name: "Tables" })).toBeTruthy();
        expect(screen.getByRole("searchbox", { name: "Search tables" })).toBeTruthy();
        expect(screen.getByRole("tab", { name: "Fields" })).toBeTruthy();
        expect(screen.getByRole("tab", { name: "Data preview" })).toBeTruthy();
        expect(screen.getByText("0 cards · 0 links · 0 records")).toBeTruthy();

        await user.click(await screen.findByRole("button", { name: "Add Kontakt to the canvas" }));
        const card = await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Card Kontakt" });
        expect(within(card).getByRole("spinbutton", { name: "Count" })).toBeTruthy();
        expect(screen.getByText("1 card · 0 links · 1 record")).toBeTruthy();

        await within(card).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Start run" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByRole("heading", { name: "Create records?" })).toBeTruthy();
        expect(dialog.textContent).toContain("1 record will be created in");
        expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    });

    it("explains plan problems in English", async () => {
        const { user } = await setup("en");
        await user.click(await screen.findByRole("button", { name: "Add Kontakt to the canvas" }));
        await user.click(await screen.findByRole("button", { name: "Add Anfrage to the canvas" }));
        await within(await screen.findByRole("group", { name: "Card Anfrage" })).findByRole("combobox", { name: "Add lookup" });
        await user.click(screen.getByRole("tab", { name: /^Problems/ }));
        const list = screen.getByRole("list", { name: "Problems" });
        expect(within(list).getByRole("listitem").textContent).toContain("Anfrage: The required lookup “Kunde” is not set.");
    });

    it("names a new collection in English", async () => {
        const { user, saved } = await setup("en");
        await user.click(screen.getByRole("button", { name: "Export" }));
        expect(saved.saved[0]?.name).toBe("New collection.tdg.json");
    });
});

describe("German", () => {
    it("asks for the confirmation in German, with the right singular and plural", async () => {
        const { user } = await setup("de");
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        await within(await screen.findByRole("group", { name: "Karte Kontakt" })).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        expect((await screen.findByRole("dialog")).textContent).toContain("wird 1 Datensatz angelegt.");
    });

    it("still speaks German", async () => {
        const { user } = await setup("de");
        expect(screen.getByRole("heading", { name: "Tabellen" })).toBeTruthy();
        expect(screen.getByText("0 Karten · 0 Verweise · 0 Datensätze")).toBeTruthy();
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        expect(screen.getByText("1 Karte · 0 Verweise · 1 Datensatz")).toBeTruthy();
    });
});
