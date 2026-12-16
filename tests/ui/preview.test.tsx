/**
 * The "Datenvorschau" tab: the records the selected card would create, with prefix, values and
 * lookups, without writing anything.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryLinks } from "../support/memoryLinks";
import { memorySettings } from "../support/memorySettings";
import { memoryClipboard } from "../support/memoryClipboard";

async function setup() {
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
            settings={memorySettings().settings}
            links={memoryLinks().links}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const openPreview = () => user.click(screen.getByRole("tab", { name: /^Datenvorschau/ }));
    const rows = async (name: string) =>
        within(await screen.findByRole("table", { name: `Vorschau von ${name}` }))
            .getAllByRole("row")
            .slice(1)
            .map((row) =>
                within(row)
                    .getAllByRole("cell")
                    .map((c) => c.textContent),
            );
    return { user, add, card, openPreview, rows };
}

describe("data preview tab", () => {
    it("invites to select a card", async () => {
        const { openPreview } = await setup();
        await openPreview();
        expect(screen.getByText("Wähle eine Karte, um ihre Datensätze zu sehen.")).toBeTruthy();
    });

    it("shows every record of the selected card with the run prefix", async () => {
        const { user, add, card, openPreview, rows } = await setup();
        await add("Kontakt");
        const count = within(await card("Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "3{Enter}");
        await openPreview();
        const runId = /Lauf-ID ([2-9A-HJ-NP-Z]{5})/.exec(screen.getByText(/^Lauf-ID/).textContent)?.[1];
        const contacts = await rows("Kontakt");
        expect(contacts.map((r) => r[0])).toEqual(["1", "2", "3"]);
        for (const row of contacts) expect(row[1]).toMatch(new RegExp(`^TDG-${runId}-`));
    });

    it("names the parent record a lookup points to", async () => {
        const { user, add, card, openPreview, rows } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        await user.selectOptions(await within(await card("Anfrage")).findByRole("combobox", { name: "Verweis hinzufügen" }), "Kunde → Kontakt");
        await openPreview();
        const [first] = await rows("Anfrage");
        expect(first).toContain("Kontakt 1");
        // Choices show their label, not the option value.
        expect(first?.some((cell) => ["Webformular", "Telefon", "E-Mail", "Messe"].includes(cell))).toBe(true);
    });

    it("rolls new values with another seed", async () => {
        const { user, add, openPreview, rows } = await setup();
        await add("Kontakt");
        await openPreview();
        const before = await rows("Kontakt");
        await user.click(screen.getByRole("button", { name: "Neu würfeln" }));
        expect(await rows("Kontakt")).not.toEqual(before);
    });
});
