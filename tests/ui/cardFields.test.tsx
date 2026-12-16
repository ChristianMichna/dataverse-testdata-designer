/**
 * Adding fields to a card by hand: the card shows only the fields the user added, the fields
 * tab shows the same values, and only these fields reach the exported plan.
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
    const addField = async (name: string, field: string) =>
        pick(user, await within(await card(name)).findByRole("combobox", { name: "Feld hinzufügen" }), field);
    return { user, add, card, exported, addField };
}

describe("fields on a card", () => {
    it("shows no field row until the user adds one, and nothing is written for a card without fields", async () => {
        const { add, card, exported } = await setup();
        await add("Kontakt");
        const kontakt = await card("Kontakt");
        await within(kontakt).findByRole("combobox", { name: "Feld hinzufügen" });
        expect(within(kontakt).queryByRole("list", { name: "Felder der Karte" })).toBeNull();
        expect((await exported())?.fields).toEqual({});
    });

    it("adds a field with an automatic value, then sets a value on the card", async () => {
        const { user, add, card, exported, addField } = await setup();
        await add("Kontakt");
        await addField("Kontakt", "Beschreibung (description)");

        const rows = within(await card("Kontakt")).getByRole("list", { name: "Felder der Karte" });
        const value = within(rows).getByRole<HTMLInputElement>("textbox", { name: "Wert für Beschreibung" });
        expect(value.placeholder).toBe("automatisch");
        expect((await exported())?.fields).toEqual({ description: { kind: "generated" } });

        await user.type(value, "Testkontakt {{n}{Enter}");
        expect((await exported())?.fields).toEqual({ description: { kind: "pattern", pattern: "Testkontakt {n}" } });

        // Emptying the value goes back to automatic; the field stays on the card.
        await user.clear(value);
        await user.tab();
        expect((await exported())?.fields).toEqual({ description: { kind: "generated" } });
    });

    it("offers each column once, and only columns that take a value", async () => {
        const { user, add, card, addField } = await setup();
        await add("Kontakt");
        await addField("Kontakt", "Beschreibung (description)");
        await user.click(within(await card("Kontakt")).getByRole("combobox", { name: "Feld hinzufügen" }));
        const names = screen.getAllByRole("option").map((o) => o.textContent);
        expect(names).not.toContain("Beschreibung (description)");
        expect(names).toContain("Geburtstag (birthdate)");
        // Lookups are added as lookups, the status on the card, ids and read-only columns are not set by hand.
        expect(names.join("|")).not.toMatch(/parentcustomerid|statuscode|contactid|fullname/);
    });

    it("keeps card and fields tab in step in both directions", async () => {
        const { user, add, card, exported, addField } = await setup();
        await add("Kontakt");
        await addField("Kontakt", "Geburtstag (birthdate)");

        const table = await screen.findByRole("table", { name: "Felder von Kontakt" });
        const tabValue = within(table).getByLabelText<HTMLInputElement>("Wert für Geburtstag");
        // An empty date shows "automatisch" like a text field does, not the browser's date mask.
        expect(tabValue.placeholder).toBe("automatisch");
        // Leaving an empty date field goes back to the text with "automatisch".
        await user.click(tabValue);
        expect(tabValue.type).toBe("date");
        await user.tab();
        expect(tabValue.type).toBe("text");
        await user.type(tabValue, "1990-05-17{Enter}");
        expect(within(await card("Kontakt")).getByLabelText<HTMLInputElement>("Wert für Geburtstag").value).toBe("1990-05-17");

        // A value typed in the tab puts the column on the card too.
        await user.type(within(table).getByRole("textbox", { name: "Wert für Vorname" }), "Anna{Enter}");
        expect(within(within(await card("Kontakt")).getByRole("list", { name: "Felder der Karte" })).getAllByRole("listitem")).toHaveLength(2);
        expect((await exported())?.fields).toEqual({
            birthdate: { kind: "fixed", value: "1990-05-17" },
            firstname: { kind: "fixed", value: "Anna" },
        });
    });

    it("removes a field from the card, and with it from the plan", async () => {
        const { user, add, card, exported, addField } = await setup();
        await add("Kontakt");
        await addField("Kontakt", "Beschreibung (description)");
        await addField("Kontakt", "Geburtstag (birthdate)");
        await user.click(within(await card("Kontakt")).getByRole("button", { name: "Feld Beschreibung entfernen" }));
        expect((await exported())?.fields).toEqual({ birthdate: { kind: "generated" } });
    });

    it("moves the focus to the new row's value, and back to the add field list after a removal", async () => {
        const { user, add, card, addField } = await setup();
        await add("Kontakt");
        await addField("Kontakt", "Beschreibung (description)");
        expect(document.activeElement).toBe(within(await card("Kontakt")).getByRole("textbox", { name: "Wert für Beschreibung" }));

        await user.click(within(await card("Kontakt")).getByRole("button", { name: "Feld Beschreibung entfernen" }));
        expect(document.activeElement).toBe(within(await card("Kontakt")).getByRole("combobox", { name: "Feld hinzufügen" }));
    });
});
