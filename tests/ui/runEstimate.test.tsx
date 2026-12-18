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
import { de } from "../../src/ui/i18n/de";
import { en } from "../../src/ui/i18n/en";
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
        const estimate = dialog.getByRole("group", { name: "Schätzung" });
        const lines = within(estimate)
            .getAllByRole("listitem")
            .map((li) => li.textContent);
        // 250 contacts go in three requests on a host with batches (the fake has them).
        expect(lines).toEqual([
            "Etwa 3 Anfragen (3 zum Anlegen)",
            "etwa eine Sekunde",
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

describe("the words of the estimate", () => {
    it("say seconds, minutes and hours in the singular and plural, in both languages", () => {
        expect([0.4, 1.2, 30, 70, 600, 7200].map(en.run.estimateTime)).toEqual([
            "under a second",
            "about a second",
            "about 30 seconds",
            "about a minute",
            "about 10 minutes",
            "about 2 hours",
        ]);
        expect([0.4, 1.2, 30, 70, 600, 7200].map(de.run.estimateTime)).toEqual([
            "unter einer Sekunde",
            "etwa eine Sekunde",
            "etwa 30 Sekunden",
            "etwa eine Minute",
            "etwa 10 Minuten",
            "etwa 2 Stunden",
        ]);
    });

    it("write the share of the allowance and the storage for the language", () => {
        expect(en.run.estimateAllowance(0.05, 6000)).toBe("About 5% of the 6,000 requests per five minutes that Dataverse allows.");
        expect(de.run.estimateAllowance(0.005, 6000)).toBe("Unter 1 % der 6.000 Anfragen pro fünf Minuten, die Dataverse erlaubt.");
        expect(en.run.estimateStorage(3 * 1024 * 1024)).toBe("about 3 MB of storage");
        expect(de.run.estimateStorage(100 * 1024)).toBe("etwa 100 KB Speicher");
    });
});
