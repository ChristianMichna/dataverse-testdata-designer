/**
 * The "Letzte Läufe" tab: what each run created, kept across restarts of the tool.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memorySettings } from "../support/memorySettings";

async function setup(settings = memorySettings().settings, writer = createFakeDataverseWriter()) {
    const user = userEvent.setup();
    const view = render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={writer}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
            settings={settings}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const addContacts = async (count: number) => {
        await add("Kontakt");
        const input = within(await card("Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(input);
        await user.type(input, `${String(count)}{Enter}`);
        await within(await card("Kontakt")).findByRole("combobox", { name: "Status" });
    };
    const run = async () => {
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText(/^\d+ von \d+ angelegt$/);
        return /Lauf-ID (\S+)/.exec(screen.getByText(/^Lauf-ID/).textContent)?.[1] ?? "";
    };
    /** The runs of the log, newest first (the lists inside a run have list items of their own). */
    const entries = () => {
        const list = screen.getByRole("list", { name: "Letzte Läufe" });
        return within(list)
            .getAllByRole("listitem")
            .filter((item) => item.parentElement === list);
    };
    const openLog = () => user.click(screen.getByRole("tab", { name: /^Letzte Läufe/ }));
    return { user, writer, view, addContacts, run, entries, openLog };
}

describe("run log tab", () => {
    it("tells that there is no run yet", async () => {
        const { openLog } = await setup();
        await openLog();
        expect(screen.getByText(/Noch kein Lauf/)).toBeTruthy();
    });

    it("shows what a run created, with a link to each record in the environment", async () => {
        const { writer, addContacts, run, entries, openLog } = await setup();
        await addContacts(2);
        const runId = await run();
        await openLog();

        expect(await screen.findByRole("tab", { name: /^Letzte Läufe\s*1$/ })).toBeTruthy();
        const [entry] = entries() as [HTMLElement];
        expect(
            within(entry)
                .getByRole("button", { name: new RegExp(`^Lauf ${runId}`) })
                .getAttribute("aria-expanded"),
        ).toBe("true");
        expect(entry.textContent).toContain("Contoso DEV (Demo)");
        expect(entry.textContent).toContain("2 angelegt");

        const records = within(within(entry).getByRole("list", { name: "Kontakt" })).getAllByRole("listitem");
        expect(records).toHaveLength(2);
        const [id, record] = [...writer.records][0] ?? ["", undefined];
        const link = within(entry).getByRole("link", { name: `${String(record?.values.lastname)} in Dynamics öffnen` });
        expect(link.getAttribute("href")).toBe(`https://contoso-dev.crm4.dynamics.com/main.aspx?pagetype=entityrecord&etn=contact&id=${id}`);
        expect(link.getAttribute("rel")).toContain("noopener");
    });

    it("lists the newest run first, opened, and opens an older one on request", async () => {
        const { user, addContacts, run, entries, openLog } = await setup();
        await addContacts(1);
        const first = await run();
        const second = await run();
        await openLog();

        const logged = entries();
        expect(logged.map((e) => /^Lauf ([2-9A-HJ-NP-Z]{5})/.exec(within(e).getAllByRole("button")[0]?.textContent ?? "")?.[1])).toEqual([second, first]);
        const older = within(logged[1] as HTMLElement).getByRole("button", { name: new RegExp(`^Lauf ${first}`) });
        expect(older.getAttribute("aria-expanded")).toBe("false");
        await user.click(older);
        expect(older.getAttribute("aria-expanded")).toBe("true");
        expect(within(logged[1] as HTMLElement).getByRole("list", { name: "Kontakt" })).toBeTruthy();
    });

    it("keeps the runs when the tool is opened again", async () => {
        const { settings } = memorySettings();
        const first = await setup(settings);
        await first.addContacts(1);
        const runId = await first.run();
        await screen.findByRole("tab", { name: /^Letzte Läufe\s*1$/ });
        first.view.unmount();

        const again = await setup(settings);
        await again.openLog();
        expect(await screen.findByRole("button", { name: new RegExp(`^Lauf ${runId}`) })).toBeTruthy();
    });

    it("names what went wrong in a run", async () => {
        const writer = createFakeDataverseWriter();
        const { addContacts, run, entries, openLog } = await setup(memorySettings().settings, writer);
        await addContacts(2);
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run();
        await openLog();

        const [entry] = entries() as [HTMLElement];
        expect(entry.textContent).toContain("1 angelegt");
        expect(entry.textContent).toContain("1 fehlgeschlagen");
        expect(within(within(entry).getByRole("list", { name: "Fehler" })).getByRole("listitem").textContent).toBe("Kontakt 1: Ein Plug-in hat abgelehnt.");
    });

    it("tells when the runs could not be saved", async () => {
        const failing = { get: () => Promise.resolve(undefined), set: () => Promise.reject(new Error("Platte voll")) };
        const { addContacts, run, openLog } = await setup(failing);
        await addContacts(1);
        await run();
        await openLog();
        expect((await screen.findByRole("alert")).textContent).toContain("Platte voll");
        expect(screen.getByRole("list", { name: "Letzte Läufe" })).toBeTruthy();
    });
});
