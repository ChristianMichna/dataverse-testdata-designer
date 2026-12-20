/**
 * Tidy up on the canvas: the button next to "Ansicht einpassen", Ctrl+Shift+L, and the canvas menu (right click, Shift+F10).
 * The positions are read from the exported collection, which is what the user keeps. What the arranged plan looks like in
 * a real layout is checked in a browser (jsdom has none).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { editCard, focusCard } from "../support/inspector";
import { bindLookup } from "../support/lookups";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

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
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    /** Where the cards are, by their order of adding. */
    const positions = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        const collection = JSON.parse(saved.at(-1)?.content ?? "") as Collection;
        return (collection.scenarios[0]?.nodes ?? []).map((n) => n.position);
    };
    return { user, add, canvas, positions };
}

/** Anfrage, Kontakt, Anfrage with both requests pointing to the contact: the first one stood left of its contact. */
async function linkedPlan() {
    const s = await setup();
    await s.add("Anfrage");
    await s.add("Kontakt");
    await s.add("Anfrage");
    await bindLookup(s.user, await editCard(s.user, "Anfrage (1)"), "Kunde", "Kontakt");
    await bindLookup(s.user, await editCard(s.user, "Anfrage (2)"), "Kunde", "Kontakt");
    return s;
}

describe("tidy up", () => {
    it("is a labelled button next to the view buttons that needs two cards", async () => {
        const { user, add } = await setup();
        const button = screen.getByRole<HTMLButtonElement>("button", { name: "Aufräumen" });
        expect(button.disabled).toBe(true);
        expect(button.title).toContain("Strg+Umschalt+L");
        await add("Kontakt");
        expect(button.disabled).toBe(true);
        await add("Anfrage");
        expect(button.disabled).toBe(false);
        await user.click(button);
    });

    it("is a command of the palette (Ctrl+K) once there are two cards", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await user.keyboard("{Control>}k{/Control}anordnen");
        expect(within(screen.getByRole("dialog", { name: "Befehlspalette" })).queryByRole("option")).toBeNull();
        await user.keyboard("{Escape}");
        await add("Anfrage");
        await user.keyboard("{Control>}k{/Control}anordnen");
        expect(within(screen.getByRole("dialog", { name: "Befehlspalette" })).getAllByRole("option")).toHaveLength(1);
    });

    it("arranges the cards from the palette like the button does", async () => {
        const { user, positions } = await linkedPlan();
        const before = await positions();
        await user.keyboard("{Control>}k{/Control}anordnen{Enter}");
        const arranged = await positions();
        expect(arranged).not.toEqual(before);
        await user.keyboard("{Control>}z{/Control}");
        expect(await positions()).toEqual(before);
        // The button gives the very same arrangement.
        await user.click(screen.getByRole("button", { name: "Aufräumen" }));
        expect(await positions()).toEqual(arranged);
    });

    it("puts parents left of their children in one undo step", async () => {
        const { user, positions } = await linkedPlan();
        await user.click(screen.getByRole("button", { name: "Aufräumen" }));
        const [first, contact, second] = await positions();
        expect(contact?.x).toBeLessThan(first?.x ?? 0);
        expect(second?.x).toBe(first?.x);
        expect(second?.y).not.toBe(first?.y);

        await user.keyboard("{Control>}z{/Control}");
        expect(await positions()).not.toEqual([first, contact, second]);
        await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
        expect(await positions()).toEqual([first, contact, second]);
    });

    it("tidies with Ctrl+Shift+L, but not while typing in a field", async () => {
        const { user, positions } = await linkedPlan();
        const before = await positions();
        // The count field of the inspector: the keys belong to the field.
        const inspector = await editCard(user, "Anfrage (2)");
        await user.click(within(inspector).getByRole("spinbutton", { name: "Anzahl" }));
        await user.keyboard("{Control>}{Shift>}l{/Shift}{/Control}");
        expect(await positions()).toEqual(before);

        focusCard("Anfrage (2)");
        await user.keyboard("{Control>}{Shift>}l{/Shift}{/Control}");
        expect(await positions()).not.toEqual(before);
    });

    it("does nothing behind an open menu and leaves the menu open", async () => {
        const { user, positions } = await linkedPlan();
        const before = await positions();
        fireEvent.contextMenu(screen.getByRole("group", { name: "Karte Kontakt" }));
        await screen.findByRole("menu", { name: "Befehle der Fläche" });
        // Whether the focus is in the menu or somewhere else on the page.
        await user.keyboard("{Control>}{Shift>}l{/Shift}{/Control}");
        fireEvent.keyDown(document.body, { key: "L", ctrlKey: true, shiftKey: true });
        expect(screen.getByRole("menu", { name: "Befehle der Fläche" })).toBeTruthy();
        await user.keyboard("{Escape}");
        expect(await positions()).toEqual(before);
    });
});

describe("canvas menu", () => {
    it("opens with Shift+F10 on the canvas, moves with the arrows and closes with Escape, giving the focus back", async () => {
        const { user, add, canvas } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        canvas().focus();
        await user.keyboard("{Shift>}{F10}{/Shift}");
        const menu = await screen.findByRole("menu", { name: "Befehle der Fläche" });
        const items = within(menu).getAllByRole("menuitem");
        expect(items.map((i) => i.textContent)).toEqual(["AufräumenStrg+Umschalt+L", "Ansicht einpassen", "Alles auswählenStrg+A"]);
        expect(document.activeElement).toBe(items[0]);
        await user.keyboard("{ArrowDown}");
        expect(document.activeElement).toBe(items[1]);
        await user.keyboard("{End}");
        expect(document.activeElement).toBe(items[2]);
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(canvas());
    });

    it("opens with the context menu key on a card, and Escape returns to the card while Tab goes on from it", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        focusCard("Kontakt");
        await user.keyboard("{ContextMenu}");
        expect(await screen.findByRole("menu", { name: "Befehle der Fläche" })).toBeTruthy();
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("menu")).toBeNull();
        const card = screen.getByRole("group", { name: "Karte Kontakt" });
        expect(document.activeElement?.contains(card)).toBe(true);

        // Tab closes the menu as well; the focus then moves on from the card, it is not lost to the page.
        await user.keyboard("{ContextMenu}");
        await screen.findByRole("menu");
        await user.keyboard("{Tab}");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
    });

    it("tidies from the menu, with the mouse", async () => {
        const { user, positions } = await linkedPlan();
        const before = await positions();
        fireEvent.contextMenu(screen.getByRole("group", { name: "Karte Kontakt" }));
        await user.click(await screen.findByRole("menuitem", { name: /^Aufräumen/ }));
        expect(screen.queryByRole("menu")).toBeNull();
        expect(await positions()).not.toEqual(before);
    });

    it("offers to tidy the selection only when several cards are selected, and can select all", async () => {
        const { user, add, canvas } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        canvas().focus();
        await user.keyboard("{Shift>}{F10}{/Shift}");
        expect(screen.queryByRole("menuitem", { name: /^Auswahl aufräumen/ })).toBeNull();
        await user.click(await screen.findByRole("menuitem", { name: /^Alles auswählen/ }));

        canvas().focus();
        await user.keyboard("{Shift>}{F10}{/Shift}");
        expect(await screen.findByRole("menuitem", { name: "Auswahl aufräumen (2)" })).toBeTruthy();
    });

    it("has nothing to offer on an empty canvas", async () => {
        const { user, canvas } = await setup();
        canvas().focus();
        await user.keyboard("{Shift>}{F10}{/Shift}");
        expect(screen.queryByRole("menu")).toBeNull();
    });
});
