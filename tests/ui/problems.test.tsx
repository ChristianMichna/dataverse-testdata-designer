/**
 * The "Probleme" tab: what would make a run fail, named per card, and the plan size in the plan bar.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { DataverseClient } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";
import { bindLookup } from "../support/lookups";
import { editCard } from "../support/inspector";

async function setup(client: DataverseClient = createFakeDataverseClient()) {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={client}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const problemsTab = () => screen.getByRole("tab", { name: /^Probleme/ });
    return { user, add, card, problemsTab };
}

describe("problems tab", () => {
    it("lists required lookups that are not bound and clears them once bound", async () => {
        const { user, add, problemsTab } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        await within(await editCard(user, "Anfrage")).findByRole("combobox", { name: "Verweis hinzufügen" });
        expect(problemsTab().textContent).toBe("Probleme1");

        await user.click(problemsTab());
        const list = screen.getByRole("list", { name: "Probleme" });
        expect(within(list).getByRole("listitem").textContent).toContain("Anfrage: Der Pflicht-Verweis „Kunde“ ist nicht belegt.");

        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
        expect(problemsTab().textContent).toBe("Probleme0");
        expect(screen.getByText("Keine Probleme. Der Plan kann laufen.")).toBeTruthy();
    });

    it("reports nothing for a card whose metadata is still loading", async () => {
        const fake = createFakeDataverseClient();
        let release = () => {};
        const gate = new Promise<void>((resolve) => (release = resolve));
        const slow: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (url.includes("'new_anfrage'")) await gate;
                return fake.getJson(url);
            },
        };
        const { user, add, card, problemsTab } = await setup(slow);
        await add("Anfrage");
        await card("Anfrage");
        expect(problemsTab().textContent).toBe("Probleme0");
        release();
        await within(await editCard(user, "Anfrage")).findByRole("combobox", { name: "Status" });
        expect(problemsTab().textContent).toBe("Probleme1");
    });

    it("selects the card of a problem", async () => {
        const { user, add, problemsTab } = await setup();
        await add("Anfrage");
        await add("Kontakt");
        await within(await editCard(user, "Anfrage")).findByRole("combobox", { name: "Verweis hinzufügen" });
        await user.click(problemsTab());
        await user.click(within(screen.getByRole("list", { name: "Probleme" })).getByRole("button", { name: /Kunde/ }));
        await user.click(screen.getByRole("tab", { name: /^Spalten/ }));
        expect(await screen.findByRole("table", { name: "Spalten von Anfrage" })).toBeTruthy();
    });

    it("shows how many records the plan creates", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        await bindLookup(user, anfrage, "Kunde", "Kontakt");
        const count = within(await editCard(user, "Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "2{Enter}");
        const perParent = within(await editCard(user, "Anfrage")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(perParent);
        await user.type(perParent, "3{Enter}");
        expect(screen.getByText(/2 Karten · 1 Verweis · 8 Datensätze/)).toBeTruthy();
    });

    it("tells in the inspector when the lookups of a card could not be loaded", async () => {
        const fake = createFakeDataverseClient();
        const offline: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: (url) => (url.includes("'contact'") ? Promise.reject(new Error("offline")) : fake.getJson(url)),
        };
        const { user, add } = await setup(offline);
        await add("Kontakt");
        expect(within(await editCard(user, "Kontakt")).getByText("Verweise konnten nicht geladen werden.")).toBeTruthy();
    });
});
