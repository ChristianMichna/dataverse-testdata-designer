/** A card for an existing record: switched on in the inspector, found by a column and a value, used by a run. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { pick } from "../support/pick";

async function setup(openWith: string | null = null) {
    const user = userEvent.setup();
    const writer = createFakeDataverseWriter();
    const { files, saved } = memoryFiles(openWith);
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={writer}
            hostMode="light"
            locale="de"
            files={files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes ?? [];
    };
    return { user, writer, add, exported };
}

/** Three quotes that use the price list called "Standardpreisliste". */
const COLLECTION = JSON.stringify({
    format: "tdg-collection",
    version: 1,
    name: "Angebote",
    scenarios: [
        {
            id: "s1",
            name: "Szenario 1",
            nodes: [
                {
                    id: "n1",
                    table: "pricelevel",
                    alias: null,
                    count: 1,
                    position: { x: 0, y: 0 },
                    fields: {},
                    status: null,
                    existing: { column: "name", value: "Standardpreisliste" },
                },
                { id: "n2", table: "quote", alias: null, count: 3, position: { x: 300, y: 0 }, fields: {}, status: null },
            ],
            edges: [{ id: "e1", from: "n2", to: "n1", column: "pricelevelid", targetTable: "pricelevel", mode: "perParent" }],
        },
    ],
});

describe("existing record on a card", () => {
    it("is switched on in the inspector and found by a column and a value", async () => {
        const { user, add, exported } = await setup();
        await add("Price List");
        const inspector = await editCard(user, "Price List");
        await user.click(within(inspector).getByRole("checkbox", { name: "Vorhandenen Datensatz verwenden" }));
        // Without lookups, count and status: only how it is found.
        expect(within(inspector).queryByRole("spinbutton", { name: "Anzahl" })).toBeNull();
        await pick(user, within(inspector).getByRole("combobox", { name: "Suchen nach" }), "Name (name)");
        await user.type(within(inspector).getByLabelText("Wert für Name"), "Standardpreisliste{Enter}");

        const card = within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: "Karte Price List" });
        expect(within(card).getByText("vorhanden")).toBeTruthy();
        expect(within(card).getByText("Standardpreisliste")).toBeTruthy();
        expect((await exported())[0]).toMatchObject({ count: 1, existing: { column: "name", value: "Standardpreisliste" } });
    });

    it("can be a pool of several records, handed out in turn or by chance", async () => {
        const { user, add, exported } = await setup();
        await add("Price List");
        const inspector = await editCard(user, "Price List");
        await user.click(within(inspector).getByRole("checkbox", { name: "Vorhandenen Datensatz verwenden" }));
        await pick(user, within(inspector).getByRole("combobox", { name: "Suchen nach" }), "Name (name)");
        await user.type(within(inspector).getByLabelText("Wert für Name"), "Standardpreisliste{Enter}");
        // One record until the pool size says more; the order is only asked for then.
        const size = within(inspector).getByRole<HTMLInputElement>("spinbutton", { name: "Datensätze" });
        expect(size.value).toBe("1");
        expect(within(inspector).queryByRole("combobox", { name: "Vergabe" })).toBeNull();
        await user.clear(size);
        await user.type(size, "3{Enter}");
        const card = within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: "Karte Price List" });
        expect(within(card).getByText("Pool aus 3")).toBeTruthy();
        await pick(user, within(inspector).getByRole("combobox", { name: "Vergabe" }), "Zufällig");
        expect((await exported())[0]).toMatchObject({ existing: { column: "name", value: "Standardpreisliste", pool: { size: 3, order: "random" } } });
        // Back to one record: the pool goes away.
        await user.clear(size);
        await user.type(size, "1{Enter}");
        expect(((await exported())[0] as { existing?: object }).existing).not.toHaveProperty("pool");
    });

    it("searches for the text as typed, even when it looks like a list or a function", async () => {
        const { user, add, exported } = await setup();
        await add("Price List");
        const inspector = await editCard(user, "Price List");
        await user.click(within(inspector).getByRole("checkbox", { name: "Vorhandenen Datensatz verwenden" }));
        await pick(user, within(inspector).getByRole("combobox", { name: "Suchen nach" }), "Name (name)");
        await user.type(within(inspector).getByLabelText("Wert für Name"), "Standard | Euro{Enter}");
        expect((await exported())[0]).toMatchObject({ existing: { column: "name", value: "Standard | Euro" } });
    });

    it("says what is missing while the card does not name a record yet", async () => {
        const { user, add } = await setup();
        await add("Price List");
        await user.click(within(await editCard(user, "Price List")).getByRole("checkbox", { name: "Vorhandenen Datensatz verwenden" }));
        const card = within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: "Karte Price List" });
        expect(within(card).getByText("noch nicht gewählt")).toBeTruthy();
        // Nothing can run while the card does not say which record it means.
        expect(screen.getByRole("button", { name: "Lauf starten" }).getAttribute("aria-disabled")).toBe("true");
    });

    it("is not created: the run shows it as existing, creates the quotes and binds them to the price list", async () => {
        const { user, writer } = await setup(COLLECTION);
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await screen.findByRole("group", { name: "Karte Price List" });
        await user.click(await screen.findByRole("button", { name: "Lauf starten" }));
        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        expect(within(dialog).getByText("vorhanden")).toBeTruthy();
        expect(dialog.textContent).toContain("3 Datensätze");
        await user.click(within(dialog).getByRole("button", { name: "Anlegen" }));

        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        // Only the quotes are created, in one request.
        expect(writer.requests.map((r) => [r.method, r.table, r.size])).toEqual([["createMany", "quote", 3]]);
    });

    it("shows a record that cannot be found as a failure and creates nothing", async () => {
        const { user, writer } = await setup(COLLECTION.replace("Standardpreisliste", "Gibt es nicht"));
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await screen.findByRole("group", { name: "Karte Price List" });
        await user.click(await screen.findByRole("button", { name: "Lauf starten" }));
        await user.click(within(screen.getByRole("dialog", { name: "Datensätze anlegen?" })).getByRole("button", { name: "Anlegen" }));

        expect(await screen.findByText(/No pricelevel record with name = Gibt es nicht/)).toBeTruthy();
        expect(writer.requests).toEqual([]);
    });
});
