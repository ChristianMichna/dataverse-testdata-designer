/**
 * The "Aufräumen" tab: the FetchXML per table for D365 bulk-delete jobs, in delete order, for the
 * last run or for every run, ready to copy.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { bindLookup } from "../support/lookups";
import { memoryFiles } from "../support/memoryFiles";
import { editCard } from "../support/inspector";

async function setup() {
    const user = userEvent.setup();
    const { clipboard, copied } = memoryClipboard();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const openCleanup = () => user.click(screen.getByRole("tab", { name: /^Aufräumen/ }));
    const steps = () => within(screen.getByRole("list", { name: "Löschreihenfolge" })).getAllByRole("listitem");
    return { user, copied, add, card, openCleanup, steps };
}

describe("cleanup tab", () => {
    it("invites to add cards first", async () => {
        const { openCleanup } = await setup();
        await openCleanup();
        expect(screen.getByText("Noch keine Karten auf der Fläche.")).toBeTruthy();
    });

    it("lists the tables in delete order with a query for every run before the first run", async () => {
        const { user, add, openCleanup, steps } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
        await openCleanup();

        expect(steps().map((li) => within(li).getByRole("heading").textContent)).toEqual(["1. Anfrage", "2. Kontakt"]);
        expect(steps()[1]?.textContent).toContain('value="TDG-%"');
    });

    it("says its scope before the first run and shows the steps for D365", async () => {
        const { add, openCleanup } = await setup();
        await add("Kontakt");
        await openCleanup();

        expect(screen.getByText("Umfang: alle Läufe, Namen beginnen mit TDG-%")).toBeTruthy();
        const help = screen.getByText("So führst du das in Dynamics 365 aus");
        expect(within(help.closest("details") as HTMLElement).getAllByRole("listitem")).toHaveLength(4);
    });

    it("copies every query at once, in delete order", async () => {
        const { user, copied, add, openCleanup } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
        await openCleanup();
        await user.click(screen.getByRole("button", { name: "Alle FetchXML-Abfragen kopieren" }));

        expect(copied).toHaveLength(1);
        expect(copied[0]).toMatch(/^<!-- 1\. new_anfrage -->\n<fetch>[\s\S]*<!-- 2\. contact -->\n<fetch>/);
        expect(screen.getByRole("button", { name: "Alle FetchXML-Abfragen kopieren" }).textContent).toBe("Kopiert");
    });

    it("narrows the queries to the last run and copies one", async () => {
        const { user, copied, add, openCleanup, steps } = await setup();
        await add("Kontakt");
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText("1 von 1 angelegt");
        const runId = /Lauf-ID ([2-9A-HJ-NP-Z]{5})/.exec(screen.getByText(/^Lauf-ID/).textContent)?.[1] ?? "?";
        await openCleanup();

        expect(screen.getByRole("radio", { name: `Letzter Lauf ${runId}` })).toHaveProperty("checked", true);
        expect(screen.getByText(`Umfang: nur dieser Lauf, Namen beginnen mit TDG-${runId}-%`)).toBeTruthy();
        await user.click(within(steps()[0] as HTMLElement).getByRole("button", { name: "FetchXML für Kontakt kopieren" }));
        expect(copied).toEqual([expect.stringContaining(`value="TDG-${runId}-%"`)]);
        await user.click(screen.getByRole("radio", { name: "Alle Läufe" }));
        expect(steps()[0]?.textContent).toContain('value="TDG-%"');
        expect(within(steps()[0] as HTMLElement).getByRole("button").textContent).toBe("Kopieren");
    });

    it("keeps the queries of the last run when the plan changes afterwards", async () => {
        const { user, add, card, openCleanup, steps } = await setup();
        await add("Kontakt");
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText("1 von 1 angelegt");
        await user.click(within(await card("Kontakt")).getByRole("button", { name: /entfernen/ }));
        await openCleanup();

        expect(steps().map((li) => within(li).getByRole("heading").textContent)).toEqual(["1. Kontakt"]);
    });
});
