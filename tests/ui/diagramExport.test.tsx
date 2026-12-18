/** The plan as a diagram: saved as Mermaid text, SVG or a description through the file dialog. German texts. */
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
    /** Chooses an entry of the diagram menu, wherever the plan bar keeps it at this width. */
    const choose = async (name: string) => {
        const menu = screen.queryByRole("button", { name: "Diagramm" }) ?? screen.getByRole("button", { name: "Datei" });
        await user.click(menu);
        await user.click(await screen.findByRole("menuitem", { name }));
    };
    return { choose, saved };
}

describe("export of a diagram", () => {
    it("saves the cards as Mermaid text under the name of the collection", async () => {
        const { choose, saved } = await setup();
        await choose("Als Mermaid-Text speichern");
        expect(saved).toHaveLength(1);
        expect(saved[0]?.name).toMatch(/\.mmd$/);
        expect(saved[0]?.content).toBe('flowchart LR\n    c1["Firma<br/>3 Datensätze"]\n');
    });

    it("saves a picture as SVG that a browser can read", async () => {
        const { choose, saved } = await setup();
        await choose("Als Bild speichern (SVG)");
        const svg = new DOMParser().parseFromString(saved[0]?.content ?? "", "image/svg+xml");
        expect(svg.querySelector("parsererror")).toBeNull();
        expect(svg.querySelectorAll("text").length).toBeGreaterThan(0);
        expect(saved[0]?.name).toMatch(/\.svg$/);
    });

    it("saves a description as text", async () => {
        const { choose, saved } = await setup();
        await choose("Als Beschreibung speichern (Text)");
        expect(saved[0]?.name).toMatch(/\.txt$/);
        expect(saved[0]?.content).toContain("- Firma, 3 Datensätze");
    });
});
