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
import { memoryPreferences } from "../support/memoryPreferences";
import { editCard } from "../support/inspector";

async function setup(preferences = memoryPreferences().preferences, writer = createFakeDataverseWriter(), board = memoryClipboard()) {
    const user = userEvent.setup();
    const { clipboard, copied } = board;
    const view = render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={writer}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={clipboard}
            preferences={preferences}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const addContacts = async (count: number) => {
        await add("Kontakt");
        const input = within(await editCard(user, "Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(input);
        await user.type(input, `${String(count)}{Enter}`);
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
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
    return { user, writer, view, addContacts, run, entries, openLog, copied };
}

describe("run log tab", () => {
    it("tells that there is no run yet", async () => {
        const { openLog } = await setup();
        await openLog();
        expect(screen.getByText(/Noch kein Lauf/)).toBeTruthy();
    });

    it("shows what a run created, with a link to each record in the environment", async () => {
        const { user, writer, addContacts, run, entries, openLog, copied } = await setup();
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
        // The generator may give two records the same name, so the record is picked by its position and identified by the id shown beside it.
        const [first] = records as [HTMLElement];
        const id = first.querySelector("code")?.textContent ?? "";
        expect([...writer.records.keys()]).toContain(id);
        await user.click(within(first).getByRole("button", { name: /^Link zu .* kopieren$/ }));
        expect(copied).toEqual([`https://contoso-dev.crm4.dynamics.com/main.aspx?pagetype=entityrecord&etn=contact&id=${id}`]);
        expect((await screen.findByRole("status")).textContent).toBe("Link kopiert");
    });

    it("tells when the link could not be copied", async () => {
        const board = memoryClipboard();
        board.clipboard.copyText = () => Promise.reject(new Error("Kein Zugriff."));
        const { user, addContacts, run, openLog } = await setup(memoryPreferences().preferences, createFakeDataverseWriter(), board);
        await addContacts(1);
        await run();
        await openLog();
        await user.click(await screen.findByRole("button", { name: /^Link zu .* kopieren$/ }));
        expect((await screen.findByRole("alert")).textContent).toBe("Der Link konnte nicht kopiert werden: Kein Zugriff.");
    });

    it("marks an aborted run", async () => {
        const writer = createFakeDataverseWriter();
        const { user, addContacts, openLog } = await setup(memoryPreferences().preferences, writer);
        await addContacts(8);
        const release = writer.hold();
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await user.click(await screen.findByRole("button", { name: "Lauf abbrechen" }));
        release();
        await screen.findByText("Abgebrochen");
        await openLog();
        expect(within((await screen.findAllByRole("button", { name: /^Lauf [2-9A-Z]{5}/ }))[0] as HTMLElement).getByText("Abgebrochen")).toBeTruthy();
    });

    it("shows an interrupted run of an unknown environment without links, and says how many records are not listed", async () => {
        const entry = {
            runId: "ABCDE",
            at: "2026-12-16T09:00:00.000Z",
            environment: null,
            outcome: "error",
            error: "Out of memory",
            created: 3,
            failed: 0,
            skipped: 0,
            cards: [
                {
                    nodeId: "n1",
                    table: "contact",
                    alias: null,
                    status: null,
                    createdCount: 3,
                    created: [{ number: 1, id: "id-1", name: "TDG-ABCDE-Test" }],
                    failed: [],
                    skipped: 0,
                },
            ],
        };
        const { openLog } = await setup(memoryPreferences({ runLog: [entry] }).preferences);
        await openLog();
        const head = await screen.findByRole("button", { name: /^Lauf ABCDE/ });
        expect(head.textContent).toContain("Umgebung unbekannt");
        expect(head.textContent).toContain("Unterbrochen");
        expect(screen.getByText("Der Lauf wurde unterbrochen: Out of memory")).toBeTruthy();
        expect(screen.getByText("TDG-ABCDE-Test")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /^Link zu/ })).toBeNull();
        expect(screen.getByText("und 2 weitere")).toBeTruthy();
    });

    it("keeps working when the host throws instead of rejecting while the saved runs are read", async () => {
        const throwing = {
            get: () => {
                throw new Error("Keine Einstellungen.");
            },
            set: () => Promise.resolve(),
        };
        const { openLog } = await setup(throwing);
        await openLog();
        expect((await screen.findByRole("alert")).textContent).toContain("Keine Einstellungen.");
    });

    it("tells when the saved runs could not be read", async () => {
        const unreadable = { get: () => Promise.reject(new Error("Gesperrt")), set: () => Promise.resolve() };
        const { openLog } = await setup(unreadable);
        await openLog();
        expect((await screen.findByRole("alert")).textContent).toContain("konnten nicht gelesen werden");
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
        const { preferences } = memoryPreferences();
        const first = await setup(preferences);
        await first.addContacts(1);
        const runId = await first.run();
        await screen.findByRole("tab", { name: /^Letzte Läufe\s*1$/ });
        first.view.unmount();

        const again = await setup(preferences);
        await again.openLog();
        expect(await screen.findByRole("button", { name: new RegExp(`^Lauf ${runId}`) })).toBeTruthy();
    });

    it("names what went wrong in a run", async () => {
        const writer = createFakeDataverseWriter();
        const { addContacts, run, entries, openLog } = await setup(memoryPreferences().preferences, writer);
        await addContacts(2);
        writer.failNext("contact", "Ein Plug-in hat abgelehnt.");
        await run();
        await openLog();

        const [entry] = entries() as [HTMLElement];
        expect(entry.textContent).toContain("1 angelegt");
        expect(entry.textContent).toContain("1 fehlgeschlagen");
        // A plug-in is a class the tool knows, so the failure comes with what to do.
        expect(within(within(entry).getByRole("list", { name: "Fehler" })).getByRole("listitem").textContent).toBe(
            "Kontakt 1: Ein Plug-in hat abgelehnt.Eigene Logik auf dieser Tabelle (ein Plug-in oder eine Geschäftsregel) hat den Datensatz abgelehnt. Lies ihre Meldung, passe die Werte an oder überspringe eigene Plug-ins in der Bestätigung.",
        );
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
