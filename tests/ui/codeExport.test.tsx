/** The plan as code: copied to the clipboard from the Code menu (from the File menu when the plan bar is narrow). German texts. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles();
    const { clipboard, copied } = memoryClipboard();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={files}
            clipboard={clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await screen.findByRole("button", { name: "Firma zur Fläche hinzufügen" }));
    const input = within(await editCard(user, "Firma")).getByRole("spinbutton", { name: "Anzahl" });
    await user.clear(input);
    await user.type(input, "3{Enter}");
    await within(await editCard(user, "Firma")).findByRole("combobox", { name: "Status" });
    /** Chooses an entry of the Code menu, wherever the plan bar keeps it at this width. */
    const choose = async (name: string) => {
        const menu = screen.queryByRole("button", { name: "Code" }) ?? screen.getByRole("button", { name: "Datei" });
        await user.click(menu);
        await user.click(await screen.findByRole("menuitem", { name }));
    };
    return { choose, saved, copied };
}

describe("export of a plan as code", () => {
    it.each([
        ["JavaScript-Code kopieren", "export async function createTestData(environmentUrl, token"],
        ["TypeScript-Code kopieren", "export async function createTestData(environmentUrl: string, token: string"],
        ["C#-Code kopieren", "public static class NeueSammlungData"],
    ])("%s puts the three companies on the clipboard", async (entry, signature) => {
        const { choose, copied } = await setup();
        await choose(entry);
        expect(copied).toHaveLength(1);
        expect(copied[0]).toContain(signature);
        expect(copied[0]).toContain('"accounts"');
        expect(copied[0]).toContain("3 records");
    });

    it("saves no file and says that the code is on the clipboard, for a short while", async () => {
        const { choose, saved } = await setup();
        await choose("TypeScript-Code kopieren");
        expect(saved).toEqual([]);
        expect(screen.getByRole("status").textContent).toBe("Code in die Zwischenablage kopiert. Füge ihn in VS Code oder Visual Studio in eine Datei ein.");
    });

    it("tells before the click that the code goes to the clipboard", async () => {
        await setup();
        expect(screen.getByRole("button", { name: "Code" }).title).toBe("Kopiert den Code in die Zwischenablage, zum Einfügen in VS Code oder Visual Studio");
    });

    it("copies the records the preview shows", async () => {
        const { choose, copied } = await setup();
        const user = userEvent.setup();
        await user.click(screen.getByRole("tab", { name: /^Datenvorschau/ }));
        const table = await screen.findByRole("table", { name: "Vorschau von Firma" });
        const names = within(table)
            .getAllByRole("cell")
            .map((cell) => cell.textContent)
            .filter((text) => /^TDG-[A-Z2-9]{5}-/.test(text))
            .map((text) => text.replace(/^TDG-[A-Z2-9]{5}-/, ""));
        await choose("TypeScript-Code kopieren");
        expect(names).toHaveLength(3);
        for (const name of names) expect(copied[0]).toContain(name);
    });
});
