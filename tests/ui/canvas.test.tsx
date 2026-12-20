/**
 * Designing a plan on the canvas: adding cards, counts, lookups, removing, export and import.
 * Mouse dragging of cards and edges is React Flow's job; the drop of a table from the
 * explorer and every keyboard path are tested here.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";
import { bindLookup, openLookup } from "../support/lookups";
import { editCard } from "../support/inspector";
import { pick } from "../support/pick";

const golden = readFileSync(resolve("tests/golden/collection.v1.json"), "utf8");

async function setup(openWith: string | null = null) {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles(openWith);
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(canvas()).findByRole("group", { name: `Karte ${name}` });
    return { user, saved, canvas, add, card };
}

describe("canvas", () => {
    it("adds a table from the explorer and shows its fields", async () => {
        const { add, card } = await setup();
        await add("Kontakt");
        expect(await card("Kontakt")).toBeTruthy();
        expect(await screen.findByRole("table", { name: "Spalten von Kontakt" })).toBeTruthy();
    });

    it("adds a table dropped from the explorer", async () => {
        const { card } = await setup();
        fireEvent.drop(screen.getByText(/Zieh eine Tabelle aus der Liste hierher/), {
            clientX: 200,
            clientY: 150,
            dataTransfer: { getData: (type: string) => (type === "application/x-tdg-table" ? "account" : ""), types: ["application/x-tdg-table"] },
        });
        expect(await card("Firma")).toBeTruthy();
    });

    it("sets how many records a card creates", async () => {
        const { user, add, saved } = await setup();
        await add("Kontakt");
        const count = within(await editCard(user, "Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "12");
        await user.tab();
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        expect(JSON.parse(saved[0]?.content ?? "")).toMatchObject({ scenarios: [{ nodes: [{ count: 12 }] }] });
    });

    it("puts a refused count back to what the plan holds", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        const count = within(await editCard(user, "Kontakt")).getByRole<HTMLInputElement>("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "0");
        await user.tab();
        expect(count.value).toBe("1");
        await user.clear(count);
        await user.type(count, "5000");
        await user.tab();
        await user.clear(count);
        await user.type(count, "5000");
        await user.tab();
        expect(count.value).toBe("1000");
    });

    it("binds several lookups of one card to different cards of the same table", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        await bindLookup(user, anfrage, "Kunde", "Kontakt (1)");
        await bindLookup(user, anfrage, "Vermittler", "Kontakt (2)");
        const rows = within(anfrage).getByRole("list", { name: "Verweise" });
        expect(
            within(rows)
                .getAllByRole("listitem")
                .map((li) => li.textContent),
        ).toEqual([expect.stringMatching(/^Kunde.*→ Kontakt \(1\)/), expect.stringContaining("Vermittler → Kontakt (2)")]);

        // The card on the canvas shows the same two links as rows.
        expect(within(await card("Anfrage")).getByText("→ Kontakt (2)")).toBeTruthy();

        await user.click(within(rows).getByRole("button", { name: "Verweis Vermittler lösen" }));
        expect(within(rows).getAllByRole("listitem")).toHaveLength(1);
    });

    it("opens a lookup before any card fits it and offers only fitting cards once they exist", async () => {
        const { user, add } = await setup();
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        await openLookup(user, anfrage, "Vermittler");
        const rows = within(anfrage).getByRole("list", { name: "Verweise" });
        const row = within(rows).getAllByRole("listitem")[1] as HTMLElement;
        expect(row.textContent).toContain("Vermittler");
        expect(within(row).getByText("Erst Karte hinzufügen: Kontakt")).toBeTruthy();
        expect(within(row).queryByRole("combobox")).toBeNull();

        // A table that the lookup cannot point to does not become a target; a fitting one does.
        await add("Auftrag");
        expect(within(await editCard(user, "Anfrage")).queryByRole("combobox", { name: "Ziel von Vermittler" })).toBeNull();
        await add("Kontakt");
        const panel = await editCard(user, "Anfrage");
        await pick(user, await within(panel).findByRole("combobox", { name: "Ziel von Vermittler" }), "Kontakt");
        expect(within(panel).getByRole("list", { name: "Verweise" }).textContent).toContain("Vermittler → Kontakt");
        // A lookup is open once; it no longer shows up in the list to open.
        await user.click(within(panel).getByRole("combobox", { name: "Verweis hinzufügen" }));
        expect(screen.queryByRole("option", { name: "Vermittler" })).toBeNull();
        expect(screen.getByRole("option", { name: "Ansprechpartner" })).toBeTruthy();
    });

    it("closes an open lookup without a target", async () => {
        const { user, add } = await setup();
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        await openLookup(user, anfrage, "Vermittler");
        await user.click(within(anfrage).getByRole("button", { name: "Verweis Vermittler lösen" }));
        expect(within(anfrage).queryByRole("combobox", { name: "Ziel von Vermittler" })).toBeNull();
    });

    it("opens a required lookup on its own, so it cannot be forgotten, and keeps it open when it is unbound", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        const rows = await within(anfrage).findByRole("list", { name: "Verweise" });
        expect(within(rows).getAllByRole("listitem")).toHaveLength(1);
        // An empty required row cannot be closed; it is unbound instead once it has a target.
        expect(within(rows).queryByRole("button", { name: "Verweis Kunde lösen" })).toBeNull();
        await pick(user, within(rows).getByRole("combobox", { name: "Ziel von Kunde" }), "Kontakt");
        await user.click(within(rows).getByRole("button", { name: "Verweis Kunde lösen" }));
        expect(within(rows).getByRole("combobox", { name: "Ziel von Kunde" })).toBeTruthy();
        expect(within(rows).queryByRole("button", { name: "Verweis Kunde lösen" })).toBeNull();
    });

    it("moves the focus to the opened lookup, and back to the add lookup list after closing it", async () => {
        const { user, add } = await setup();
        await add("Anfrage");
        const anfrage = await editCard(user, "Anfrage");
        await openLookup(user, anfrage, "Vermittler");
        // No card fits yet, so the row has no dropdown; its close button takes the focus.
        expect(document.activeElement).toBe(within(anfrage).getByRole("button", { name: "Verweis Vermittler lösen" }));
        await user.click(within(anfrage).getByRole("button", { name: "Verweis Vermittler lösen" }));
        expect(document.activeElement).toBe(within(anfrage).getByRole("combobox", { name: "Verweis hinzufügen" }));
    });

    it("removes a card", async () => {
        const { user, add, card, canvas } = await setup();
        await add("Kontakt");
        await user.click(within(await card("Kontakt")).getByRole("button", { name: "Karte entfernen" }));
        expect(within(canvas()).queryByRole("group", { name: "Karte Kontakt" })).toBeNull();
    });

    it("exports the plan and imports a collection file", async () => {
        const { user, add, saved, card } = await setup(golden);
        await add("Kontakt");
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        expect(saved[0]?.name).toBe("Neue Sammlung.tdg.json");

        await user.click(screen.getByRole("button", { name: "Importieren" }));
        // The drawn plan is unsaved, so the import asks before it replaces it.
        await user.click(screen.getByRole("button", { name: "Verwerfen und importieren" }));
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Sammlung" }).value).toBe("Vertrieb");
        expect(await card("Kunde")).toBeTruthy();
        expect(await card("Vermittler")).toBeTruthy();
        expect(await card("Anfrage")).toBeTruthy();
    });

    it("offers to save before an import replaces unsaved changes", async () => {
        const { user, add, saved, card } = await setup(golden);
        await add("Kontakt");
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await user.click(screen.getByRole("button", { name: "Speichern und importieren" }));

        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Sammlung" }).value).toBe("Vertrieb");
        expect(await card("Kunde")).toBeTruthy();
        expect(saved).toEqual([]);
        // The plan that was replaced went to the library first.
        await user.click(screen.getByRole("tab", { name: /^Sammlungen/ }));
        expect(await screen.findByRole("listitem", { name: "Neue Sammlung" })).toBeTruthy();
    });

    it("marks unsaved changes with a compact marker next to the name that still carries the words", async () => {
        const { user, add } = await setup();
        expect(screen.queryByText("Ungespeicherte Änderungen")).toBeNull();
        await add("Kontakt");
        expect(screen.getByTitle("Ungespeicherte Änderungen")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect(screen.queryByTitle("Ungespeicherte Änderungen")).toBeNull();
    });

    it("gives the ports of a card names, and the canvas a button that shows every card", async () => {
        const { add, card } = await setup();
        const fit = screen.getByRole("button", { name: "Ansicht einpassen" });
        expect(fit).toHaveProperty("disabled", true);
        await add("Anfrage");
        const anfrage = await card("Anfrage");
        expect(within(anfrage).getByRole("img", { name: "Verweisziel von Anfrage" })).toBeTruthy();
        expect(within(anfrage).getByRole("img", { name: "Verweisanfang von Anfrage" })).toBeTruthy();
        expect(await within(anfrage).findByRole("img", { name: "Anschluss des Verweises Kunde" })).toBeTruthy();
        expect(fit).toHaveProperty("disabled", false);
        expect(fit.getAttribute("title")).toBe("Alle Karten anzeigen");
    });

    it("explains a file that is not a collection", async () => {
        const { user } = await setup('{"format":"postman"}');
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        expect((await screen.findByRole("alert")).textContent).toContain("Die Datei ist keine Testdata-Sammlung.");
    });

    it("shows a lookup the environment does not know and lets the user remove it", async () => {
        const collection = JSON.parse(golden) as { scenarios: Array<{ edges: Array<{ column: string }> }> };
        collection.scenarios[0]!.edges[1]!.column = "new_altervermittlerid";
        const { user } = await setup(JSON.stringify(collection));
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        const bound = within(await editCard(user, "Anfrage")).getByRole("list", { name: "Verweise" });
        const unknown = await within(bound).findByText("unbekannt");
        expect(unknown.closest("li")?.textContent).toContain("new_altervermittlerid → Vermittler");

        await user.click(within(bound).getByRole("button", { name: "Verweis new_altervermittlerid lösen" }));
        expect(screen.getByText(/^3 Karten · 1 Verweis · /)).toBeTruthy();
    });
});
