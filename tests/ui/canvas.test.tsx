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
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";

const golden = readFileSync(resolve("tests/golden/collection.v1.json"), "utf8");

async function setup(openWith: string | null = null) {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles(openWith);
    render(<App client={createFakeDataverseClient()} hostMode="light" files={files} />);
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
        expect(await screen.findByRole("table", { name: "Felder von Kontakt" })).toBeTruthy();
    });

    it("adds a table dropped from the explorer", async () => {
        const { canvas, card } = await setup();
        const pane = canvas().querySelector(".react-flow__pane") ?? canvas();
        fireEvent.drop(pane, {
            clientX: 200,
            clientY: 150,
            dataTransfer: { getData: (type: string) => (type === "application/x-tdg-table" ? "account" : ""), types: ["application/x-tdg-table"] },
        });
        expect(await card("Firma")).toBeTruthy();
    });

    it("sets how many records a card creates", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        const count = within(await card("Kontakt")).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "12");
        await user.tab();
        expect((count as HTMLInputElement).value).toBe("12");
    });

    it("binds several lookups of one card to different cards of the same table", async () => {
        const { user, add, card } = await setup();
        await add("Kontakt");
        await add("Kontakt");
        await add("Anfrage");
        const anfrage = await card("Anfrage");
        const choose = () => within(anfrage).getByRole("combobox", { name: "Verweis hinzufügen" });
        await within(anfrage).findByRole("option", { name: "Kunde → Kontakt (1)" });
        await user.selectOptions(choose(), "Kunde → Kontakt (1)");
        await user.selectOptions(choose(), "Vermittler → Kontakt (2)");
        const bound = within(anfrage).getByRole("list", { name: "Verweise" });
        expect(
            within(bound)
                .getAllByRole("listitem")
                .map((li) => li.textContent),
        ).toEqual([expect.stringContaining("Kunde → Kontakt (1)"), expect.stringContaining("Vermittler → Kontakt (2)")]);

        await user.click(within(bound).getByRole("button", { name: "Verweis Kunde lösen" }));
        expect(within(bound).getAllByRole("listitem")).toHaveLength(1);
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
        expect(saved[0]?.name).toBe("Neue Collection.tdg.json");

        await user.click(screen.getByRole("button", { name: "Importieren" }));
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Vertrieb");
        expect(await card("Kunde")).toBeTruthy();
        expect(await card("Vermittler")).toBeTruthy();
        expect(await card("Anfrage")).toBeTruthy();
    });

    it("explains a file that is not a collection", async () => {
        const { user } = await setup('{"format":"postman"}');
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        expect((await screen.findByRole("alert")).textContent).toContain("Die Datei ist keine gültige Collection");
    });
});
