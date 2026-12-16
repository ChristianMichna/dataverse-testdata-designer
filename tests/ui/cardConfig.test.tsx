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
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes[0];
    };
    return { user, add, card, exported };
}

describe("card configuration", () => {
    it("names a card with an alias", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        const name = within(await card("Kontakt")).getByRole("textbox", { name: "Name der Karte" });
        await user.type(name, "Kunde{Enter}");
        expect(await card("Kunde")).toBeTruthy();
    });

    it("sets the status the records end in", async () => {
        const { user, add, card, exported } = await setup();
        await add("Auftrag");
        const status = within(await card("Auftrag")).getByRole("combobox", { name: "Status" });
        await pick(user, status, "Erfüllt: Vollständig");
        expect((await exported())?.status).toEqual({ state: 3, reason: 100001 });
        await pick(user, status, "Standard");
        expect((await exported())?.status).toBeNull();
    });

    it("sets column values of the selected card in the fields tab", async () => {
        const { user, add, exported } = await setup();
        await add("Kontakt");
        const fields = await screen.findByRole("table", { name: "Felder von Kontakt" });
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
        const fields = await screen.findByRole("table", { name: "Felder von Kontakt" });
        const lastname = within(fields).getByRole<HTMLInputElement>("textbox", { name: "Wert für Nachname" });
        await user.type(lastname, `${"x".repeat(51)}{Enter}`);
        expect((await screen.findByRole("alert")).textContent).toContain("Der Wert passt nicht zu dieser Spalte.");
        expect(lastname.value).toBe("");
    });

    it("shows no value column for a table that is not on the canvas", async () => {
        const { user } = await setup();
        await user.click(await screen.findByRole("button", { name: /^Firma/, pressed: false }));
        const fields = await screen.findByRole("table", { name: "Felder von Firma" });
        expect(within(fields).queryByRole("columnheader", { name: "Wert" })).toBeNull();
    });

    it("puts back the default name when the collection name is cleared", async () => {
        const { user } = await setup();
        const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" });
        await user.clear(name);
        await user.tab();
        expect(name.value).toBe("Neue Collection");
    });

    it("shows the count as a multiplier, per parent record once the card is linked, apart from the columns", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await card("Anfrage");
        const count = within(anfrage).getByRole("spinbutton", { name: "Anzahl" });
        expect(count.closest("label")?.textContent).toContain("Datensätze");
        await bindLookup(user, anfrage, "Kunde", "Kontakt");
        const badge = count.closest("label");
        expect(badge?.textContent).toContain("je Kontakt");
        expect(badge?.title).toBe("Wie viele Datensätze für jeden Datensatz von Kontakt angelegt werden.");
        // The columns of the record have a heading of their own, below the controls.
        expect(within(anfrage).getByText("Spalten jedes Datensatzes")).toBeTruthy();
    });
});
