/**
 * Linking the records of two cards through a many-to-many relationship, in the inspector: which cards can be
 * linked is read from the metadata, the link is part of the exported plan, and a run reports the pairs it linked.
 */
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

async function setup(openWith: string | null = null, writer = createFakeDataverseWriter()) {
    const user = userEvent.setup();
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
    if (openWith === null)
        for (const table of ["Anfrage", "Produkt", "Kontakt"]) await user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.associations;
    };
    return { user, exported };
}

describe("many-to-many links in the inspector", () => {
    it("offers the cards a relationship reaches, links them and writes the link to the plan", async () => {
        const { user, exported } = await setup();
        expect(within(await editCard(user, "Kontakt")).queryByRole("combobox", { name: "Verknüpfen mit" })).toBeNull();
        const inspector = await editCard(user, "Anfrage");
        expect(await exported()).toBeUndefined();
        await pick(user, within(inspector).getByRole("combobox", { name: "Verknüpfen mit" }), "Produkt (new_anfrage_product)");

        const list = within(await editCard(user, "Anfrage")).getByRole("list", { name: "N:N-Verknüpfungen" });
        expect(within(list).getByText("Produkt")).toBeTruthy();
        expect(await exported()).toEqual([{ id: "a1", from: "n1", to: "n2", relationship: "new_anfrage_product", mode: "all" }]);
        // Linked once: the other card no longer offers the same link.
        expect(within(await editCard(user, "Produkt")).queryByRole("combobox", { name: "Verknüpfen mit" })).toBeNull();
        expect(within(within(await editCard(user, "Produkt")).getByRole("list", { name: "N:N-Verknüpfungen" })).getByText("Anfrage")).toBeTruthy();
    });

    it("lets the records take turns, and takes the link off again", async () => {
        const { user, exported } = await setup();
        await pick(user, within(await editCard(user, "Anfrage")).getByRole("combobox", { name: "Verknüpfen mit" }), "Produkt (new_anfrage_product)");
        await pick(user, within(await editCard(user, "Anfrage")).getByRole("combobox", { name: "Art der Verknüpfung mit Produkt" }), "abwechselnd");
        expect((await exported())?.[0]?.mode).toBe("turn");
        await user.click(within(await editCard(user, "Anfrage")).getByRole("button", { name: "Verknüpfung mit Produkt entfernen" }));
        expect(await exported()).toBeUndefined();
    });

    it("explains the dotted line of a link on the canvas in the legend", async () => {
        const node = (id: string, table: string, y: number) => ({ id, table, alias: null, count: 1, position: { x: y, y: 0 }, fields: {}, status: null });
        const collection = JSON.stringify({
            format: "tdg-collection",
            version: 1,
            name: "Links",
            scenarios: [
                {
                    id: "s1",
                    name: "Szenario 1",
                    nodes: [node("n2", "new_anfrage", 0), node("n3", "product", 400)],
                    edges: [],
                    associations: [{ id: "a1", from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }],
                },
            ],
        });
        const { user } = await setup(collection);
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await screen.findByRole("group", { name: "Karte Anfrage" });
        const terms = screen.getAllByRole("term").map((t) => t.textContent);
        expect(terms).toContain("Mehrfach-Verknüpfung");
        expect(terms).not.toContain("Verteilt");
    });

    it("reports a refused link in the run tab as a link that failed, not as a status that was not set", async () => {
        const node = (id: string, table: string, y: number) => ({ id, table, alias: null, count: 1, position: { x: 0, y }, fields: {}, status: null });
        const collection = JSON.stringify({
            format: "tdg-collection",
            version: 1,
            name: "Links",
            scenarios: [
                {
                    id: "s1",
                    name: "Szenario 1",
                    nodes: [node("n1", "contact", 0), node("n2", "new_anfrage", 200), node("n3", "product", 400)],
                    edges: [{ id: "e1", from: "n2", to: "n1", column: "new_kundeid", targetTable: "contact", mode: "perParent" }],
                    associations: [{ id: "a1", from: "n2", to: "n3", relationship: "new_anfrage_product", mode: "all" }],
                },
            ],
        });
        const writer = createFakeDataverseWriter();
        writer.failNext("new_anfrage", "Refused", "associate");
        const { user } = await setup(collection, writer);
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await screen.findByRole("group", { name: "Karte Anfrage" });
        await user.click(await screen.findByRole("button", { name: "Lauf starten" }));
        await user.click(within(screen.getByRole("dialog", { name: "Datensätze anlegen?" })).getByRole("button", { name: "Anlegen" }));
        const failure = await screen.findByText(/Verknüpfung mit Produkt 1 über new_anfrage_product fehlgeschlagen: .*Refused/);
        expect(failure.textContent).not.toContain("Status nicht gesetzt");
    });
});
