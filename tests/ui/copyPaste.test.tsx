/**
 * Copying cards with the keyboard like on a whiteboard: Ctrl+C, Ctrl+V and Ctrl+D act on the selected
 * cards, but never while the user types in a field. Dragging a box and Ctrl+click are React Flow's job
 * and are tried in a real browser; the plan-level behaviour is covered in tests/integration/copyPaste.test.ts.
 */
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
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const cards = () => within(screen.getByRole("main", { name: "Plan" })).queryAllByRole("group", { name: /^Karte / });
    const press = (keys: string) => user.keyboard(keys);
    return { user, add, cards, press };
}

describe("copy and paste with the keyboard", () => {
    it("copies the selected card with Ctrl+C and pastes it with Ctrl+V, again and again", async () => {
        const { add, cards, press } = await setup();
        await add("Kontakt");
        expect(cards()).toHaveLength(1);
        await press("{Control>}c{/Control}");
        await press("{Control>}v{/Control}");
        expect(await screen.findByRole("group", { name: "Karte Kontakt (2)" })).toBeTruthy();
        await press("{Control>}v{/Control}");
        expect(cards()).toHaveLength(3);
        // The pasted card is the selected one, so the fields tab follows it.
        expect(await screen.findByRole("table", { name: "Spalten von Kontakt" })).toBeTruthy();
    });

    it("duplicates the selected card with Ctrl+D and leaves the browser's own shortcut alone", async () => {
        const { add, cards, press } = await setup();
        await add("Kontakt");
        await press("{Control>}d{/Control}");
        expect(cards()).toHaveLength(2);
    });

    it("does not copy or paste while the user types in a field", async () => {
        const { user, add, cards, press } = await setup();
        await add("Kontakt");
        await press("{Control>}c{/Control}");
        const name = within(await screen.findByRole("complementary", { name: "Inspector" })).getByRole("textbox", { name: "Name der Karte" });
        await user.click(name);
        await press("{Control>}v{/Control}");
        expect(cards()).toHaveLength(1);
    });

    it("selects all cards with Ctrl+A so they can be copied together", async () => {
        const { add, cards, press } = await setup();
        await add("Kontakt");
        await add("Firma");
        await press("{Control>}a{/Control}");
        await press("{Control>}d{/Control}");
        expect(cards()).toHaveLength(4);
    });

    it("tells in the inspector which of several selected cards it shows", async () => {
        const { add, press } = await setup();
        await add("Kontakt");
        await add("Firma");
        await press("{Control>}a{/Control}");
        expect((await screen.findByRole("complementary", { name: "Inspector" })).textContent).toContain("2 Karten sind ausgewählt. Angezeigt wird Firma.");
    });
});
