/**
 * The confirmation before a run warns about plug-ins, workflows and flows on the tables the run writes to,
 * and can skip the custom plug-ins for the run.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup(table: string) {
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
    await user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
    await within(await editCard(user, table)).findByRole("combobox", { name: "Status" });
    await user.click(screen.getByRole("button", { name: "Lauf starten" }));
    return { user, writer, dialog: screen.getByRole("dialog", { name: "Datensätze anlegen?" }) };
}

describe("automation warning in the run confirmation", () => {
    it("names the automation on the table and sends the bypass header only when asked to", async () => {
        const { user, writer, dialog } = await setup("Kontakt");
        expect(await within(dialog).findByText("Kontakt: 1 Plug-in-Schritt, 1 Cloud-Flow")).toBeTruthy();
        await user.click(within(dialog).getByRole("checkbox", { name: "Eigene Plug-ins für diesen Lauf überspringen" }));
        await user.click(within(dialog).getByRole("button", { name: "Anlegen" }));
        await screen.findByText(/^\d+ von \d+ angelegt$/);
        expect(writer.requests.length).toBeGreaterThan(0);
        expect(writer.requests.every((r) => r.headers?.["MSCRM.BypassCustomPluginExecution"] === "true")).toBe(true);
    });

    it("runs without the header when the box stays off", async () => {
        const { user, writer, dialog } = await setup("Kontakt");
        await within(dialog).findByText("Kontakt: 1 Plug-in-Schritt, 1 Cloud-Flow");
        await user.click(within(dialog).getByRole("button", { name: "Anlegen" }));
        await screen.findByText(/^\d+ von \d+ angelegt$/);
        expect(writer.requests.every((r) => r.headers === undefined)).toBe(true);
    });

    it("shows no warning for a table without automation", async () => {
        const { dialog } = await setup("Firma");
        // The run waits for the check: once "Anlegen" can be pressed, the check has answered.
        await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Anlegen" }).disabled).toBe(false));
        expect(within(dialog).queryByText(/Automatisierung/)).toBeNull();
        expect(within(dialog).queryByRole("checkbox")).toBeNull();
    });
});
