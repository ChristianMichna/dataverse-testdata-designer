/**
 * The confirmation before a run says what the run will cost: requests, time, the share of the allowance and storage.
 * German texts.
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

async function openConfirmation(count: number) {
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
    await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
    const inspector = await editCard(user, "Kontakt");
    const field = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
    await user.clear(field);
    await user.type(field, `${String(count)}{Enter}`);
    await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
    await user.click(screen.getByRole("button", { name: "Lauf starten" }));
    return within(await screen.findByRole("dialog"));
}

describe("the estimate in the confirmation", () => {
    it("tells the requests, the time, the share of the allowance and the storage before anything is created", async () => {
        const dialog = await openConfirmation(250);
        const estimate = dialog.getByText("Schätzung").parentElement as HTMLElement;
        const lines = within(estimate)
            .getAllByRole("listitem")
            .map((li) => li.textContent);
        // 250 contacts go in three requests on a host with batches (the fake has them).
        expect(lines).toEqual([
            "Etwa 3 Anfragen (3 zum Anlegen)",
            expect.stringMatching(/^etwa \d+ Sekunden$|^unter einer Sekunde$/),
            "Unter 1 % der 6.000 Anfragen pro fünf Minuten, die Dataverse erlaubt.",
            "etwa 500 KB Speicher",
        ]);
        expect(within(estimate).getByText(/grobe Schätzung/)).toBeTruthy();
    });

    it("uses the singular for one request", async () => {
        const dialog = await openConfirmation(1);
        expect(dialog.getByText("Etwa 1 Anfrage (1 zum Anlegen)")).toBeTruthy();
    });
});
