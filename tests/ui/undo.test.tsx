/**
 * Undo and redo on the canvas: keyboard shortcuts, the offer after removing a card, and the keys that delete cards.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard, focusCard } from "../support/inspector";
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
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const cards = () => within(canvas()).queryAllByRole("group", { name: /^Karte/ });
    return { user, add, cards };
}

afterEach(() => {
    vi.useRealTimers();
});

describe("undo and redo", () => {
    it("brings back a removed card with Ctrl+Z and removes it again with Ctrl+Shift+Z", async () => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        await user.click(await within(await screen.findByRole("group", { name: "Karte Kontakt" })).findByRole("button", { name: "Karte entfernen" }));
        expect(cards()).toHaveLength(0);

        await user.keyboard("{Control>}z{/Control}");
        expect(cards()).toHaveLength(1);
        await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
        expect(cards()).toHaveLength(0);
        await user.keyboard("{Control>}z{/Control}");
        await user.keyboard("{Control>}z{/Control}");
        expect(cards()).toHaveLength(0);
        await user.keyboard("{Control>}y{/Control}");
        expect(cards()).toHaveLength(1);
    });

    it("offers to restore after a card was removed", async () => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        await user.click(await within(await screen.findByRole("group", { name: "Karte Kontakt" })).findByRole("button", { name: "Karte entfernen" }));
        expect(screen.getByText("Karte entfernt")).toBeTruthy();

        await user.click(screen.getByRole("button", { name: "Wiederherstellen" }));
        expect(cards()).toHaveLength(1);
        expect(screen.queryByText("Karte entfernt")).toBeNull();
    });

    it("offers to restore again for a later removal after the first offer timed out", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { user, add } = await setup();
        const remove = async (name: string) =>
            user.click(await within(await screen.findByRole("group", { name: `Karte ${name}` })).findByRole("button", { name: "Karte entfernen" }));
        await add("Kontakt");
        await remove("Kontakt");
        expect(screen.getByText("Karte entfernt")).toBeTruthy();
        act(() => {
            vi.advanceTimersByTime(9000);
        });
        expect(screen.queryByText("Karte entfernt")).toBeNull();

        // A change in between starts the count of removals over in the plan's history; the next removal must still be announced.
        await add("Anfrage");
        await remove("Anfrage");
        expect(screen.getByText("Karte entfernt")).toBeTruthy();
    });

    it("has undo and redo buttons in the canvas tools that follow the history", async () => {
        const { user, add, cards } = await setup();
        expect(screen.getByRole("button", { name: "Rückgängig" })).toHaveProperty("disabled", true);
        await add("Kontakt");
        await user.click(screen.getByRole("button", { name: "Rückgängig" }));
        expect(cards()).toHaveLength(0);
        expect(screen.getByRole("button", { name: "Wiederholen" })).toHaveProperty("disabled", false);
        await user.click(screen.getByRole("button", { name: "Wiederholen" }));
        expect(cards()).toHaveLength(1);
    });

    it("leaves Ctrl+Z to the field while typing in one", async () => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        await within(inspector).findByRole("combobox", { name: "Status" });
        await user.click(within(inspector).getByRole("textbox", { name: "Name der Karte" }));
        await user.keyboard("{Control>}z{/Control}");
        expect(cards()).toHaveLength(1);
    });

    it("undoes a changed count", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "7{Enter}");
        expect(within(await editCard(user, "Kontakt")).getByRole<HTMLInputElement>("spinbutton", { name: "Anzahl" }).value).toBe("7");
        focusCard("Kontakt");
        await user.keyboard("{Control>}z{/Control}");
        expect(within(screen.getByRole("complementary", { name: "Inspector" })).getByRole<HTMLInputElement>("spinbutton", { name: "Anzahl" }).value).toBe("1");
    });
});

describe("deleting cards with the keyboard", () => {
    it.each(["{Delete}", "{Backspace}"])("removes the selected card with %s", async (key) => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        await editCard(user, "Kontakt");
        focusCard("Kontakt");
        await user.keyboard(key);
        expect(cards()).toHaveLength(0);
    });

    it("keeps the card when Backspace is pressed in the inspector's field", async () => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        await user.click(within(inspector).getByRole("textbox", { name: "Name der Karte" }));
        await user.keyboard("{Backspace}{Delete}");
        expect(cards()).toHaveLength(1);
    });
});

describe("keys behind an open dialog", () => {
    it("leave the cards alone while the run confirmation is open", async () => {
        const { user, add, cards } = await setup();
        await add("Kontakt");
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        expect(await screen.findByRole("dialog")).toBeTruthy();

        await user.keyboard("{Delete}{Backspace}");
        expect(cards()).toHaveLength(1);
        // Copy, paste and duplicate would add cards; undo would take the only card away.
        await user.keyboard("{Control>}c{/Control}{Control>}v{/Control}{Control>}d{/Control}");
        expect(cards()).toHaveLength(1);
        await user.keyboard("{Control>}z{/Control}");
        expect(cards()).toHaveLength(1);

        // Closed again, the same keys work.
        await user.click(screen.getByRole("button", { name: "Abbrechen" }));
        await editCard(user, "Kontakt");
        focusCard("Kontakt");
        await user.keyboard("{Delete}");
        expect(cards()).toHaveLength(0);
    });
});
