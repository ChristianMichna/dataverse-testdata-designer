/**
 * Configuring cards: alias, target status and column values in the fields tab. The export
 * shows what reached the plan.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";
import { bindLookup } from "../support/lookups";
import { editCard } from "../support/inspector";
import { pick } from "../support/pick";

async function setup() {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes[0];
    };
    return { user, add, card, exported };
}

describe("card configuration", () => {
    it("names a card with an alias", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        const name = within(await editCard(user, "Kontakt")).getByRole("textbox", { name: "Name der Karte" });
        await user.type(name, "Kunde{Enter}");
        expect(await card("Kunde")).toBeTruthy();
    });

    it("marks required lookups with a word, shows long targets in a tooltip and says when a table has no lookups", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        const lookups = within(anfrage).getByRole("list", { name: "Verweise" });
        const kunde = within(lookups)
            .getAllByRole("listitem")
            .find((li) => li.textContent.startsWith("Kunde"))!;
        const vermittler = within(lookups)
            .getAllByRole("listitem")
            .find((li) => li.textContent.startsWith("Vermittler"));
        expect(within(kunde).getByText("Pflicht")).toBeTruthy();
        expect(vermittler === undefined || within(vermittler).queryByText("Pflicht") === null).toBe(true);
        await bindLookup(user, anfrage, "Kunde", "Kontakt");
        expect(within(kunde).getByTitle("→ Kontakt")).toBeTruthy();

        expect(within(anfrage).queryByText("Diese Tabelle hat keine Verweise.")).toBeNull();

        await add("Team");
        expect(await within(await editCard(user, "Team")).findByText("Diese Tabelle hat keine Verweise.")).toBeTruthy();
    });

    it("sets the status the records end in", async () => {
        const { user, add, exported } = await setup();
        await add("Auftrag");
        const status = within(await editCard(user, "Auftrag")).getByRole("combobox", { name: "Status" });
        await pick(user, status, "Erfüllt: Vollständig");
        expect((await exported())?.status).toEqual({ state: 3, reason: 100001 });
        await pick(user, status, "Standard");
        expect((await exported())?.status).toBeNull();
    });

    it("sets column values of the selected card in the fields tab", async () => {
        const { user, add, exported } = await setup();
        await add("Kontakt");
        const fields = await screen.findByRole("table", { name: "Spalten von Kontakt" });
        await user.type(within(fields).getByRole("textbox", { name: "Wert für Nachname" }), "Müller {{n}{Enter}");
        await pick(user, within(fields).getByRole("combobox", { name: "Wert für Geschlecht" }), "Weiblich");
        expect((await exported())?.fields).toEqual({
            lastname: { kind: "pattern", pattern: "Müller {n}" },
            gendercode: { kind: "fixed", value: 2 },
        });
        expect(within(fields).queryByRole("textbox", { name: "Wert für Firmenname" })).toBeNull();
    });

    it("explains a value the column cannot hold and shows what the plan keeps", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        const fields = await screen.findByRole("table", { name: "Spalten von Kontakt" });
        const lastname = within(fields).getByRole<HTMLInputElement>("textbox", { name: "Wert für Nachname" });
        await user.type(lastname, `${"x".repeat(51)}{Enter}`);
        expect((await screen.findByRole("alert")).textContent).toContain("Der Wert passt nicht zu dieser Spalte.");
        expect(lastname.value).toBe("");
    });

    it("shows no value column for a table that is not on the canvas", async () => {
        const { user } = await setup();
        await user.click(await screen.findByRole("button", { name: /^Firma/, pressed: false }));
        const fields = await screen.findByRole("table", { name: "Spalten von Firma" });
        expect(within(fields).queryByRole("columnheader", { name: "Wert" })).toBeNull();
    });

    it("puts back the default name when the collection name is cleared", async () => {
        const { user } = await setup();
        const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Sammlung" });
        await user.clear(name);
        await user.tab();
        expect(name.value).toBe("Neue Sammlung");
    });

    it("says the limit of the count and shows when a value was corrected", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        expect(within(inspector).getByText("1 bis 1.000")).toBeTruthy();
        expect(count.getAttribute("aria-describedby")).toBe(within(inspector).getByText("1 bis 1.000").id);

        await user.clear(count);
        await user.type(count, "5000{Enter}");
        expect(count).toHaveProperty("value", "1000");
        expect(within(inspector).getByRole("status").textContent).toBe("„5000“ liegt außerhalb des Limits, übernommen wurde 1.000.");

        await user.clear(count);
        await user.type(count, "12{Enter}");
        expect(within(inspector).queryByRole("status")).toBeNull();
        expect(within(inspector).getByText("1 bis 1.000")).toBeTruthy();
    });

    it("drops the hint about a corrected count when the change is undone or another card is chosen", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await add("Firma");
        const inspector = await editCard(user, "Kontakt");
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "5000{Enter}");
        expect(within(inspector).getByRole("status")).toBeTruthy();
        await user.keyboard("{Control>}z{/Control}");
        expect(within(inspector).queryByRole("status")).toBeNull();

        await user.clear(count);
        await user.type(count, "5000{Enter}");
        expect(within(inspector).getByRole("status")).toBeTruthy();
        await editCard(user, "Firma");
        expect(within(inspector).queryByRole("status")).toBeNull();
        await editCard(user, "Kontakt");
        expect(within(inspector).queryByRole("status")).toBeNull();
    });

    it("writes the unit of the count in the singular for one record", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        expect(within(inspector).getByText("Datensatz")).toBeTruthy();
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "2{Enter}");
        expect(within(inspector).getByText("Datensätze")).toBeTruthy();
        expect(within(await card("Kontakt")).getByTitle("Wie viele Datensätze diese Karte anlegt.").textContent).toBe("×2Datensätze");
    });

    it("shows the count as a multiplier on the card, per parent record once linked, and edits it in the inspector", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        const inspector = await editCard(user, "Anfrage");
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        const total = within(await card("Anfrage")).getByTitle("Wie viele Datensätze diese Karte anlegt.");
        expect(total.textContent).toBe("×1Datensatz");
        await bindLookup(user, inspector, "Kunde", "Kontakt");
        const perParent = within(await card("Anfrage")).getByTitle("Legt Datensätze für jeden Datensatz von Kontakt an.");
        expect(perParent.textContent).toBe("×1je Kontakt");
        await user.clear(count);
        await user.type(count, "4{Enter}");
        expect(perParent.textContent).toBe("×4je Kontakt");
        // The card has no inputs; its columns have a heading of their own.
        expect(within(await card("Anfrage")).queryByRole("spinbutton")).toBeNull();
        expect(within(await card("Anfrage")).getByRole("list", { name: "Verweise und Felder jedes Datensatzes" })).toBeTruthy();
    });

    it("asks for a card in the inspector until one is selected, and follows the selection", async () => {
        const { user, add } = await setup();
        const inspector = screen.getByRole("complementary", { name: "Inspector" });
        expect(inspector.textContent).toContain("Wähle eine Karte");
        await add("Kontakt");
        await add("Anfrage");
        expect(within(inspector).getByText("new_anfrage")).toBeTruthy();
        await editCard(user, "Kontakt");
        expect(within(inspector).getByText("contact")).toBeTruthy();
        expect(inspector.textContent).not.toContain("Wähle eine Karte");
    });
});
