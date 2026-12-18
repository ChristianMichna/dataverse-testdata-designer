/** "Aus Datensatz": a plan from an existing record, put on the canvas in place of the current one. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { pick } from "../support/pick";

async function openDialog() {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(screen.getByRole("button", { name: "Aus Datensatz" }));
    const dialog = screen.getByRole("dialog", { name: "Plan aus einem Datensatz ableiten" });
    await pick(user, within(dialog).getByRole("combobox", { name: "Tabelle" }), "Anfrage (new_anfrage)");
    return { user, dialog };
}

describe("derive a plan from a record", () => {
    it("puts the record and the record its lookup points to on the canvas", async () => {
        const { user, dialog } = await openDialog();
        await user.type(within(dialog).getByRole("textbox", { name: "Wert" }), "Anfrage Beispiel");
        await user.click(within(dialog).getByRole("button", { name: "Plan ableiten" }));

        const canvas = within(screen.getByRole("main", { name: "Plan" }));
        expect(await canvas.findByRole("group", { name: "Karte Anfrage" })).toBeTruthy();
        const contact = await canvas.findByRole("group", { name: "Karte Kontakt" });
        expect(within(contact).getByText("vorhanden")).toBeTruthy();
        expect(within(contact).getByText("Erika Beispiel")).toBeTruthy();
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Sammlung" }).value).toBe("Anfrage: Anfrage Beispiel");
    });

    it("says what is wrong and leaves the canvas alone when no record has the value", async () => {
        const { user, dialog } = await openDialog();
        await user.type(within(dialog).getByRole("textbox", { name: "Wert" }), "Gibt es nicht");
        await user.click(within(dialog).getByRole("button", { name: "Plan ableiten" }));
        expect(await within(dialog).findByText("Kein Datensatz in new_anfrage hat new_name = Gibt es nicht.")).toBeTruthy();
        expect(within(screen.getByRole("main", { name: "Plan" })).queryByRole("group", { name: "Karte Anfrage" })).toBeNull();
    });

    it("lets a choice column be picked from its options instead of typed", async () => {
        const { user, dialog } = await openDialog();
        await pick(user, within(dialog).getByRole("combobox", { name: "Datensatz finden über" }), "Kanal (new_kanal)");
        expect(within(dialog).queryByRole("textbox", { name: "Wert" })).toBeNull();
        await pick(user, within(dialog).getByRole("combobox", { name: "Wert" }), "Messe");
        await user.click(within(dialog).getByRole("button", { name: "Plan ableiten" }));
        expect(await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Karte Anfrage" })).toBeTruthy();
    });

    // A modal dialog is drawn in the top layer, above everything else on the page: a list drawn outside it opens behind it, unseen.
    it("opens a dropdown list inside the dialog, so it is not hidden behind it, and Escape closes only the list", async () => {
        const { user, dialog } = await openDialog();
        const table = within(dialog).getByRole("combobox", { name: "Tabelle" });
        await user.click(table);
        const list = screen.getByRole("listbox", { name: "Tabelle" });
        expect(dialog.contains(list)).toBe(true);

        await user.keyboard("{Escape}");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(dialog.hasAttribute("open")).toBe(true);
        expect(document.activeElement).toBe(table);
    });

    it("says a typed value does not fit the column and does not read until it does", async () => {
        const { user, dialog } = await openDialog();
        await pick(user, within(dialog).getByRole("combobox", { name: "Datensatz finden über" }), "Wahrscheinlichkeit (new_wahrscheinlichkeit)");
        await user.type(within(dialog).getByRole("textbox", { name: "Wert" }), "viel");
        expect(within(dialog).getByText("Dieser Wert passt nicht zur Spalte.")).toBeTruthy();
        expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Plan ableiten" }).getAttribute("aria-disabled")).toBe("true");
    });
});
