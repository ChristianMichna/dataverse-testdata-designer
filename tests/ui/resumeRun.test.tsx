/**
 * A run that had failed records or was aborted can be continued from the run tab: after a confirmation that names the
 * environment, only what is missing is created. German texts.
 */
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

async function setup(count = 3) {
    const user = userEvent.setup();
    const writer = createFakeDataverseWriter();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={writer}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
    const input = within(await editCard(user, "Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
    await user.clear(input);
    await user.type(input, `${String(count)}{Enter}`);
    await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
    const run = async () => {
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
    };
    return { user, writer, run };
}

describe("continuing a run", () => {
    it("is offered after a failed record, names the environment, and creates only the missing record", async () => {
        const { user, writer, run } = await setup();
        writer.failNext("contact", "Der Datensatz ist gesperrt.");
        await run();
        expect(await screen.findByText("2 von 3 angelegt")).toBeTruthy();

        await user.click(screen.getByRole("button", { name: "Lauf fortsetzen" }));
        const dialog = within(await screen.findByRole("dialog"));
        expect(dialog.getByText("Contoso DEV (Demo)")).toBeTruthy();
        expect(dialog.getByText(/1 Datensatz ist noch nicht vollständig/)).toBeTruthy();
        await user.click(dialog.getByRole("button", { name: "Fortsetzen" }));

        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        expect(writer.records.size).toBe(3);
        expect(screen.queryByRole("list", { name: "Fehler" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Lauf fortsetzen" })).toBeNull();
    });

    it("is not offered after a run that created everything", async () => {
        const { run } = await setup();
        await run();
        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Lauf fortsetzen" })).toBeNull();
    });

    it("creates nothing when the confirmation is cancelled", async () => {
        const { user, writer, run } = await setup();
        writer.failNext("contact", "Der Datensatz ist gesperrt.");
        await run();
        await screen.findByText("2 von 3 angelegt");
        await user.click(screen.getByRole("button", { name: "Lauf fortsetzen" }));
        await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Abbrechen" }));
        expect(writer.records.size).toBe(2);
        expect(screen.getByRole("button", { name: "Lauf fortsetzen" })).toBeTruthy();
    });
});
