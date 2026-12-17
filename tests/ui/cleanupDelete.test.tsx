/** Cleaning up from the cleanup tab: both buttons ask first, name the environment, and Cancel changes nothing. */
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

async function setupAfterRun() {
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
    await user.click(await screen.findByRole("button", { name: "Firma zur Fläche hinzufügen" }));
    await within(await editCard(user, "Firma")).findByRole("combobox", { name: "Status" });
    await user.click(screen.getByRole("button", { name: "Lauf starten" }));
    const confirm = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
    await waitFor(() => expect(within(confirm).getByRole<HTMLButtonElement>("button", { name: "Anlegen" }).disabled).toBe(false));
    await user.click(within(confirm).getByRole("button", { name: "Anlegen" }));
    await screen.findByText(/^\d+ von \d+ angelegt$/);
    await user.click(screen.getByRole("tab", { name: /^Aufräumen/ }));
    return { user, writer };
}

describe("cleaning up from the tool", () => {
    it("deletes the records of the last run only after the confirmation, and Cancel changes nothing", async () => {
        const { user, writer } = await setupAfterRun();
        const records = writer.records.size;
        expect(records).toBeGreaterThan(0);
        await user.click(screen.getByRole("button", { name: "Datensätze des letzten Laufs jetzt löschen" }));
        const dialog = screen.getByRole("dialog", { name: "Datensätze löschen?" });
        expect(within(dialog).getByText("Contoso DEV (Demo)")).toBeTruthy();
        // Enter alone must never delete: the focus is on Cancel.
        expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Abbrechen" }));
        await user.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
        expect(writer.records.size).toBe(records);

        await user.click(screen.getByRole("button", { name: "Datensätze des letzten Laufs jetzt löschen" }));
        await user.click(within(screen.getByRole("dialog", { name: "Datensätze löschen?" })).getByRole("button", { name: "Löschen" }));
        expect(await screen.findByText(new RegExp(`^${String(records)} Datens(?:atz|ätze) gelöscht\\.`))).toBeTruthy();
        expect(writer.records.size).toBe(0);
        // Nothing is left to delete, so the button is gone.
        expect(screen.queryByRole("button", { name: "Datensätze des letzten Laufs jetzt löschen" })).toBeNull();
    });

    it("creates the bulk-delete job after the confirmation and says where to follow it", async () => {
        const { user, writer } = await setupAfterRun();
        await user.click(screen.getByRole("button", { name: "Massenlöschauftrag anlegen" }));
        expect(writer.bulkDeleteJobs).toEqual([]);
        await user.click(within(screen.getByRole("dialog", { name: "Massenlöschauftrag anlegen?" })).getByRole("button", { name: "Auftrag anlegen" }));
        expect(await screen.findByText(/^Auftrag „Testdata cleanup \w+“ wurde angelegt/)).toBeTruthy();
        expect(writer.bulkDeleteJobs).toHaveLength(1);
        expect(writer.bulkDeleteJobs[0]?.queries.map((q) => q.table)).toEqual(["account"]);
    });
});
