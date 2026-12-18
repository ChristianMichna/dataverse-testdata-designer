/**
 * Starting a run: the confirmation names the environment and what gets created, the "Lauf" tab
 * shows the progress and every failed record. Writes go to the fake writer.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";
import { editCard } from "../support/inspector";

async function setup() {
    const user = userEvent.setup();
    const writer = createFakeDataverseWriter();
    const { clipboard, copied } = memoryClipboard();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={writer}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    const startButton = () => screen.getByRole("button", { name: "Lauf starten" });
    /** Adds a contact card with `count` records and waits until its metadata is there. */
    const addContacts = async (count = 3) => {
        await add("Kontakt");
        const input = within(await editCard(user, "Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(input);
        await user.type(input, `${String(count)}{Enter}`);
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
    };
    return { user, writer, add, card, startButton, addContacts, copied };
}

describe("run", () => {
    it("cannot start without records, and says why", async () => {
        const { user, startButton } = await setup();
        expect(startButton().getAttribute("aria-disabled")).toBe("true");
        expect(startButton().getAttribute("aria-describedby")).toBeTruthy();
        expect(screen.getByRole("tooltip").textContent).toBe("Noch keine Karten.");
        await user.click(startButton());
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("cannot start while the plan has problems, names how many, and opens the Problems tab on a click", async () => {
        const { user, add, startButton } = await setup();
        await add("Anfrage");
        await within(await editCard(user, "Anfrage")).findByRole("combobox", { name: "Status" });
        expect(startButton().getAttribute("aria-disabled")).toBe("true");
        expect(screen.getByRole("tooltip").textContent).toBe("1 Problem: Probleme öffnen");
        // Still focusable, so a keyboard user can reach the reason.
        startButton().focus();
        expect(document.activeElement).toBe(startButton());

        await user.click(startButton());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByRole("tab", { name: /Probleme/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("can start once the plan is ready: no reason is shown", async () => {
        const { addContacts, startButton } = await setup();
        await addContacts();
        expect(startButton().getAttribute("aria-disabled")).toBe("false");
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("asks before writing, naming the environment and the records per card", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        expect(dialog.textContent).toContain("Contoso DEV (Demo)");
        expect(within(dialog).getByRole("button", { name: /Kontakt/ }).textContent).toBe("Kontakt3");
        await user.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
        expect(writer.records.size).toBe(0);
    });

    it("shows the environment stage like the header and the run prefix with a copy button", async () => {
        const { user, startButton, addContacts, copied } = await setup();
        await addContacts();
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        // "Dev" in the header and in the dialog: the same chip, so the environment is clear at the moment of decision.
        expect(screen.getAllByText("Dev")).toHaveLength(2);
        expect(within(dialog).getByText("Dev")).toBeTruthy();
        const prefix = /TDG-[2-9A-HJ-NP-Z]{5}-/.exec(within(dialog).getByText(/^TDG-/).textContent)?.[0] ?? "";
        expect(prefix).not.toBe("");

        await user.click(within(dialog).getByRole("button", { name: "Lauf-Präfix kopieren" }));
        expect(copied).toEqual([prefix]);
        expect(await within(dialog).findByRole("button", { name: "Kopiert" })).toBeTruthy();

        // The prefix shown is the one the run then writes.
        await user.click(within(dialog).getByRole("button", { name: "Anlegen" }));
        await screen.findByText("3 von 3 angelegt");
        expect(screen.getByText(/^Lauf-ID/).textContent).toBe(`Lauf-ID ${prefix.slice(4, -1)}`);
    });

    it("puts the focus on Abbrechen, not on a card in the list", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Abbrechen" }));
    });

    it("lists the records of a card by name once it is expanded, collapsed at first", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        // The prefix is named once; no record name is listed before its card is expanded.
        expect(
            within(dialog)
                .queryAllByRole("listitem")
                .filter((li) => li.textContent.startsWith("TDG-")),
        ).toHaveLength(0);
        const card = within(dialog).getByRole("button", { name: /Kontakt/, expanded: false });
        await user.click(card);

        expect(card.getAttribute("aria-expanded")).toBe("true");
        const names = within(dialog)
            .getAllByRole("listitem")
            .map((li) => li.textContent)
            .filter((text) => text.startsWith("TDG-"));
        expect(names).toHaveLength(3);
        expect(new Set(names).size).toBe(3);
        await user.click(card);
        expect(within(dialog).queryByText(names[0] ?? "")).toBeNull();
    });

    it("lists exactly the names the run then creates", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        await addContacts(150);
        await user.click(startButton());
        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        await user.click(within(dialog).getByRole("button", { name: /Kontakt/ }));
        const listed = within(dialog)
            .getAllByRole("listitem")
            .map((li) => li.textContent)
            .filter((text) => text.startsWith("TDG-"));
        await user.click(within(dialog).getByRole("button", { name: "Anlegen" }));

        expect(await screen.findByText("150 von 150 angelegt")).toBeTruthy();
        const created = [...writer.records.values()].map((r) => String(r.values.lastname));
        expect(listed).toHaveLength(100);
        expect(created.slice(0, 100)).toEqual(listed);
    });

    it("lists only the first records of a large card and says how many more there are", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts(150);
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        await user.click(within(dialog).getByRole("button", { name: /Kontakt/ }));
        const names = within(dialog)
            .getAllByRole("listitem")
            .filter((li) => li.textContent.startsWith("TDG-"));
        expect(names).toHaveLength(100);
        expect(within(dialog).getByText("… und 50 weitere")).toBeTruthy();
    });

    it("names the table next to the alias of a card, so the confirmation says what gets created", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        await user.type(within(await editCard(user, "Kontakt")).getByRole("textbox", { name: "Name der Karte" }), "inactive{Enter}");
        await user.click(startButton());

        const dialog = screen.getByRole("dialog", { name: "Datensätze anlegen?" });
        expect(within(dialog).getByRole("button", { name: /inactive/ }).textContent).toBe("inactive (Kontakt)3");
    });

    it("creates the records and shows the run in the Lauf tab", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));

        expect(screen.getByRole("tab", { name: /^Lauf/ }).getAttribute("aria-selected")).toBe("true");
        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        const runId = /Lauf-ID ([2-9A-HJ-NP-Z]{5})/.exec(screen.getByText(/^Lauf-ID/).textContent)?.[1];
        expect(writer.records.size).toBe(3);
        for (const record of writer.records.values()) expect(record.values.lastname).toMatch(new RegExp(`^TDG-${runId ?? "?"}-`));
    });

    it("reports progress as a progress bar and names the records it created", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText("3 von 3 angelegt");

        const bar = screen.getByRole("progressbar", { name: "Fortschritt des Laufs" });
        expect(bar.getAttribute("value")).toBe("3");
        expect(bar.getAttribute("max")).toBe("3");
        const created = within(screen.getByRole("list", { name: "Zuletzt angelegt" })).getAllByRole("listitem");
        expect(created).toHaveLength(3);
        for (const item of created) expect(item.textContent).toMatch(/^TDG-[2-9A-HJ-NP-Z]{5}-/);
        expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
    });

    it("offers to clean up the finished run, which opens the Aufräumen tab", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        expect(screen.queryByRole("button", { name: "Diesen Lauf aufräumen" })).toBeNull();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText("3 von 3 angelegt");
        await user.click(screen.getByRole("button", { name: "Diesen Lauf aufräumen" }));
        expect(screen.getByRole("tab", { name: /^Aufräumen/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("rolls a new run id for the next run once a run has started", async () => {
        const { user, startButton, addContacts } = await setup();
        await addContacts();
        await user.click(screen.getByRole("tab", { name: /^Datenvorschau/ }));
        const before = screen.getByText(/^Lauf-ID/).textContent;
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await screen.findByText("3 von 3 angelegt");
        const ran = screen.getByText(/^Lauf-ID/).textContent;
        await user.click(screen.getByRole("tab", { name: /^Datenvorschau/ }));
        expect(ran).toBe(before);
        expect(screen.getByText(/^Lauf-ID/).textContent).not.toBe(before);
    });

    it("lists a failed record with the message from Dataverse", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        writer.failNext("contact", "Der Datensatz ist gesperrt.");
        await addContacts();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));

        expect(await screen.findByText("2 von 3 angelegt")).toBeTruthy();
        const failures = screen.getByRole("list", { name: "Fehler" });
        expect(within(failures).getByRole("listitem").textContent).toContain("Der Datensatz ist gesperrt.");
    });

    it("says what probably happened and what to do for a failure it knows, and shows the card of the record", async () => {
        const { user, writer, add, startButton, addContacts } = await setup();
        writer.failNext("contact", "Principal user (Id=1b0c, type=8), is missing prvCreateContact privilege (Id=2f3a)");
        await addContacts();
        await add("Firma");
        // The company card is the one in the inspector; the failed record belongs to the contact card.
        const inspector = await editCard(user, "Firma");
        expect(within(inspector).queryByText("contact")).toBeNull();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));

        const failures = await screen.findByRole("list", { name: "Fehler" });
        expect(within(failures).getByText(/fehlt ein Recht/)).toBeTruthy();
        await user.click(within(failures).getByRole("button", { name: "Karte von Kontakt 1 zeigen" }));
        expect(await within(await screen.findByRole("complementary", { name: "Inspector" })).findByText("contact")).toBeTruthy();
    });

    it("shows a failure it does not know as it is, without a hint", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        writer.failNext("contact", "Der Datensatz ist gesperrt.");
        await addContacts();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        const failures = await screen.findByRole("list", { name: "Fehler" });
        expect(within(failures).getByRole("listitem").textContent).toBe("Kontakt 1: Der Datensatz ist gesperrt.Karte zeigen");
    });

    it("aborts a running run: the requests in flight finish, no new ones start", async () => {
        const { user, writer, startButton, addContacts } = await setup();
        // 1000 records go in ten requests, four at a time: the four in flight finish, the other six never start.
        await addContacts(1000);
        const release = writer.hold();
        await user.click(startButton());
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await user.click(await screen.findByRole("button", { name: "Lauf abbrechen" }));
        release();

        expect(await screen.findByText("Abgebrochen")).toBeTruthy();
        expect(writer.records.size).toBe(400);
        expect(screen.getByRole("status").textContent).toBe("400 von 1000 angelegt");
    });
});
