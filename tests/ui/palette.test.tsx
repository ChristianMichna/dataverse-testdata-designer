/** Strg+K: one box for commands, tables to add and cards to go to; with a card selected, tables that link to it come first. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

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
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const canvas = () => within(screen.getByRole("main", { name: "Plan" }));
    const addFromExplorer = async (table: string) => user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
    const openPalette = async () => {
        await user.keyboard("{Control>}k{/Control}");
        return screen.getByRole("dialog", { name: "Befehlspalette" });
    };
    const optionNames = (dialog: HTMLElement) =>
        within(dialog)
            .getAllByRole("option")
            .map((o) => o.textContent);
    return { user, canvas, addFromExplorer, openPalette, optionNames };
}

describe("command palette", () => {
    it("opens with Ctrl+K, closes with Escape and with Ctrl+K again", async () => {
        const { user, openPalette } = await setup();
        await openPalette();
        expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Befehle, Tabellen und Karten suchen" }));
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("dialog", { name: "Befehlspalette" })).toBeNull();
        await openPalette();
        await user.keyboard("{Control>}k{/Control}");
        expect(screen.queryByRole("dialog", { name: "Befehlspalette" })).toBeNull();
    });

    it("adds the table that was typed to the canvas", async () => {
        const { user, canvas, openPalette } = await setup();
        await openPalette();
        await user.keyboard("kont");
        expect(screen.getByRole("option", { selected: true }).textContent).toContain("Kontakt hinzufügen");
        await user.keyboard("{Enter}");
        expect(await canvas().findByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
        expect(screen.queryByRole("dialog", { name: "Befehlspalette" })).toBeNull();
    });

    it("lists the tables that link to the selected card first, and adds the one picked already linked", async () => {
        const { user, canvas, addFromExplorer, openPalette, optionNames } = await setup();
        await addFromExplorer("Anfrage");
        const dialog = await openPalette();
        expect(within(dialog).getByText("Hinzufügen und mit Anfrage verknüpfen")).toBeTruthy();
        const [first] = optionNames(dialog);
        expect(first).toContain("zeigt auf Anfrage");
        await user.keyboard("auftrag{Enter}");
        const order = await canvas().findByRole("group", { name: "Karte Auftrag" });
        // The lookup to the request shows up on the card, bound to the request.
        expect(within(order).getAllByText("Anfrage").length).toBeGreaterThan(0);
    });

    it("adds a table without the link on Shift+Enter", async () => {
        const { user, canvas, addFromExplorer, openPalette } = await setup();
        await addFromExplorer("Anfrage");
        await openPalette();
        await user.keyboard("auftrag{Shift>}{Enter}{/Shift}");
        const order = await canvas().findByRole("group", { name: "Karte Auftrag" });
        expect(within(order).queryAllByText("Anfrage")).toEqual([]);
    });

    it("offers a table the selected card points to, as a parent", async () => {
        const { user, canvas, addFromExplorer, openPalette, optionNames } = await setup();
        await addFromExplorer("Anfrage");
        const dialog = await openPalette();
        await user.keyboard("kontakt");
        expect(optionNames(dialog)[0]).toContain("Anfrage zeigt darauf");
        await user.keyboard("{Enter}");
        const request = await canvas().findByRole("group", { name: "Karte Anfrage" });
        expect(await canvas().findByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
        expect(within(request).queryByText("nicht verknüpft")).toBeNull();
    });

    it("goes to a card, and runs a command on it", async () => {
        const { user, canvas, addFromExplorer, openPalette } = await setup();
        await addFromExplorer("Kontakt");
        await addFromExplorer("Firma");
        await openPalette();
        await user.keyboard("springen kontakt{Enter}");
        // The card went to is the selected one: deleting the selection takes it, not the newer card.
        await openPalette();
        await user.keyboard("karten löschen{Enter}");
        expect(canvas().queryByRole("group", { name: "Karte Kontakt" })).toBeNull();
        expect(await canvas().findByRole("group", { name: "Karte Firma" })).toBeTruthy();
        await openPalette();
        await user.keyboard("rückgängig{Enter}");
        expect(await canvas().findByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
    });

    it("offers every lookup of a table to the selected card, and links the one picked", async () => {
        const { user, canvas, addFromExplorer, openPalette, optionNames } = await setup();
        await addFromExplorer("Kontakt");
        const dialog = await openPalette();
        await user.keyboard("anfrage");
        const offered = optionNames(dialog).filter((o) => o.includes("zeigt auf Kontakt"));
        expect(offered.map((o) => o.match(/\((\w+)\)/)?.[1]).sort()).toEqual(["new_ansprechpartnerid", "new_kundeid", "new_vermittlerid"]);
        await user.click(within(dialog).getByRole("option", { name: /new_vermittlerid/ }));
        const request = await canvas().findByRole("group", { name: "Karte Anfrage" });
        // Only the lookup that was picked points to the contact.
        const bound = within(request).getAllByText(/→ Kontakt/);
        expect(bound).toHaveLength(1);
        expect(bound[0]?.closest("li")?.textContent).toContain("Vermittler");
    });

    it("tidies the cards up from the palette once there are two", async () => {
        const { user, addFromExplorer, openPalette } = await setup();
        await addFromExplorer("Kontakt");
        let dialog = await openPalette();
        await user.keyboard("anordnen");
        expect(within(dialog).queryByRole("option")).toBeNull();
        await user.keyboard("{Escape}");
        await addFromExplorer("Anfrage");
        dialog = await openPalette();
        await user.keyboard("anordnen");
        expect(within(dialog).getByRole("option", { name: /Karten nach ihren Verknüpfungen anordnen/ })).toBeTruthy();
        await user.keyboard("{Enter}");
        expect(screen.queryByRole("dialog", { name: "Befehlspalette" })).toBeNull();
    });

    it("says when nothing matches, and moves with the arrow keys", async () => {
        const { user, openPalette } = await setup();
        const dialog = await openPalette();
        await user.keyboard("qqqq");
        expect(within(dialog).getByText("Nichts passt.")).toBeTruthy();
        await user.clear(screen.getByRole("combobox", { name: "Befehle, Tabellen und Karten suchen" }));
        const first = screen.getByRole("option", { selected: true }).textContent;
        await user.keyboard("{ArrowDown}");
        expect(screen.getByRole("option", { selected: true }).textContent).not.toBe(first);
        await user.keyboard("{ArrowUp}");
        expect(screen.getByRole("option", { selected: true }).textContent).toBe(first);
    });
});

describe("command palette, lookups a record cannot be created with", () => {
    it("does not offer a table through a lookup that is not settable on create, once the table is known", async () => {
        const { user, addFromExplorer, openPalette, optionNames } = await setup();
        await addFromExplorer("Anfrage");
        await addFromExplorer("Benutzer");
        const dialog = await openPalette();
        await user.keyboard("anfrage");
        // The request is on the plan, so its metadata is known: the user who created it is not settable.
        expect(optionNames(dialog).filter((o) => o.includes("zeigt auf Benutzer"))).toEqual([]);
    });
});
