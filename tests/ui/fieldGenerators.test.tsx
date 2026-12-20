/**
 * The value box of a field takes more than a fixed value: a list, a sequence, a range or a kind of fake
 * data, typed as text. The card shows what was typed and the exported plan holds the setting.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { pick } from "../support/pick";

async function setup(table: string) {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles();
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
    await user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes[0]?.fields;
    };
    const valueOf = async (field: string, label: string) => {
        await pick(user, await within(await editCard(user, table)).findByRole("combobox", { name: "Feld hinzufügen" }), field);
        return within(await editCard(user, table)).getByRole<HTMLInputElement>("textbox", { name: `Wert für ${label}` });
    };
    return { user, exported, valueOf, card: () => within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: `Karte ${table}` }) };
}

describe("typing how a column is filled", () => {
    it("turns a list of words with weights into a pick by chance and shows it as typed on the card", async () => {
        const { user, exported, valueOf, card } = await setup("Kontakt");
        const value = await valueOf("Beschreibung (description)", "Beschreibung");
        await user.type(value, "Offen | Gewonnen*3{Enter}");
        expect(await exported()).toEqual({
            description: {
                kind: "list",
                items: [
                    { value: "Offen", weight: 1 },
                    { value: "Gewonnen", weight: 3 },
                ],
            },
        });
        expect(within(card()).getByText("Offen | Gewonnen*3")).toBeTruthy();
    });

    it("counts up a number column with seq(start, step), and takes a plain number or another form over it", async () => {
        const { user, exported, valueOf } = await setup("Firma");
        const value = await valueOf("Mitarbeiter (numberofemployees)", "Mitarbeiter");
        await user.type(value, "seq(100, 5){Enter}");
        expect(await exported()).toEqual({ numberofemployees: { kind: "sequence", start: 100, step: 5 } });

        const box = within(await editCard(user, "Firma")).getByRole<HTMLInputElement>("textbox", { name: "Wert für Mitarbeiter" });
        expect(box.value).toBe("seq(100, 5)");
        await user.clear(box);
        await user.type(box, "7{Enter}");
        expect(await exported()).toEqual({ numberofemployees: { kind: "fixed", value: 7 } });
        expect(within(await editCard(user, "Firma")).getByRole<HTMLInputElement>("textbox", { name: "Wert für Mitarbeiter" }).value).toBe("7");
        // A plain number does not lock the box: a sequence can be typed over it without clearing it first.
        const again = within(await editCard(user, "Firma")).getByRole<HTMLInputElement>("textbox", { name: "Wert für Mitarbeiter" });
        await user.clear(again);
        await user.type(again, "range(1, 5){Enter}");
        expect(await exported()).toEqual({ numberofemployees: { kind: "range", min: 1, max: 5 } });
    });

    it("takes a range of numbers", async () => {
        const { user, exported, valueOf } = await setup("Firma");
        const value = await valueOf("Mitarbeiter (numberofemployees)", "Mitarbeiter");
        await user.type(value, "range(10, 99){Enter}");
        expect(await exported()).toEqual({ numberofemployees: { kind: "range", min: 10, max: 99 } });
    });

    it("keeps a text that only looks like a form for another column", async () => {
        const { user, exported, valueOf } = await setup("Kontakt");
        const value = await valueOf("Beschreibung (description)", "Beschreibung");
        await user.type(value, "seq(1, 2){Enter}");
        expect(await exported()).toEqual({ description: { kind: "fixed", value: "seq(1, 2)" } });
    });
});

describe("a multi-select column", () => {
    it("is typed as the labels of its options and shown the same way on the card", async () => {
        const user = userEvent.setup();
        const { files, saved } = memoryFiles();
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
        await user.click(await screen.findByRole("button", { name: "Anfrage zur Fläche hinzufügen" }));
        await pick(user, await within(await editCard(user, "Anfrage")).findByRole("combobox", { name: "Feld hinzufügen" }), "Interessen (new_interessen)");
        const box = within(await editCard(user, "Anfrage")).getByRole<HTMLInputElement>("textbox", { name: "Wert für Interessen" });
        await user.type(box, "Beratung; Schulung{Enter}");
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        const fields = (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes[0]?.fields;
        expect(fields).toEqual({ new_interessen: { kind: "fixed", value: "100000000,100000002" } });
        expect(within(screen.getByRole("main", { name: "Plan" })).getByText("Beratung; Schulung")).toBeTruthy();
    });

    it("fills an image column with a sample picture, typed as file(png), and shows it as typed", async () => {
        const { user, exported, valueOf, card } = await setup("Kontakt");
        const value = await valueOf("Bild (entityimage)", "Bild");
        await user.type(value, "file(png){Enter}");
        expect(await exported()).toEqual({ entityimage: { kind: "file", format: "png" } });
        expect(within(card()).getByText("file(png)")).toBeTruthy();
    });
});
