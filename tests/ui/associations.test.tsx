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
    for (const table of ["Anfrage", "Produkt", "Kontakt"]) await user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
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
});
