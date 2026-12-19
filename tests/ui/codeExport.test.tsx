/** The plan as code: saved from the Code menu through the file dialog, or from the File menu when the plan bar is narrow. German texts. */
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
    return { choose, saved };
}

describe("export of a plan as code", () => {
    it.each([
        ["Als JavaScript speichern", /\.mjs$/],
        ["Als TypeScript speichern", /\.ts$/],
        ["Als C# speichern", /\.cs$/],
    ])("%s creates the three companies in a file for that language", async (entry, extension) => {
        const { choose, saved } = await setup();
        await choose(entry);
        expect(saved).toHaveLength(1);
        expect(saved[0]?.name).toMatch(extension);
        expect(saved[0]?.content).toContain('"accounts"');
        expect(saved[0]?.content).toContain("TDG-");
        expect(saved[0]?.content).toContain("3 records");
    });

    it("writes the records the preview shows", async () => {
        const { choose, saved } = await setup();
        const user = userEvent.setup();
        await user.click(screen.getByRole("tab", { name: /^Datenvorschau/ }));
        const table = await screen.findByRole("table", { name: "Vorschau von Firma" });
        const names = within(table)
            .getAllByRole("cell")
            .map((cell) => cell.textContent)
            .filter((text) => /^TDG-[A-Z2-9]{5}-/.test(text))
            .map((text) => text.replace(/^TDG-[A-Z2-9]{5}-/, ""));
        await choose("Als TypeScript speichern");
        expect(names).toHaveLength(3);
        for (const name of names) expect(saved[0]?.content).toContain(name);
    });
});
