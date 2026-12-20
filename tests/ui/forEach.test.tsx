/**
 * "Created for each": the inspector says which lookups multiply a card's records, what each choice would make of the
 * total and what every lookup does, in words. German texts; the plan is built through the same controls a user has.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { bindLookup } from "../support/lookups";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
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
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    const card = (name: string) => within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Karte ${name}` });
    /** Adds a card, gives it a count and a canvas name, and returns the inspector once the table's metadata is there. */
    const addCard = async (table: string, count: number, alias: string) => {
        await add(table);
        const inspector = await editCard(user, table);
        const countField = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(countField);
        await user.type(countField, `${String(count)}{Enter}`);
        await user.type(within(inspector).getByRole("textbox", { name: "Name der Karte" }), `${alias}{Enter}`);
        await within(await editCard(user, alias)).findByRole("combobox", { name: "Status" });
    };
    const planSize = () => document.querySelector(".planbar-size")?.textContent ?? "";
    const exportedEdges = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.edges.map((e) => [e.column, e.mode]);
    };
    return { user, add, card, addCard, planSize, exportedEdges };
}

describe("the lookup a card is created for each record of", () => {
    async function requests() {
        const s = await setup();
        await s.addCard("Kontakt", 2, "Kunden");
        await s.addCard("Kontakt", 3, "Makler");
        await s.add("Anfrage");
        await bindLookup(s.user, await editCard(s.user, "Anfrage"), "Kunde", "Kunden");
        await bindLookup(s.user, await editCard(s.user, "Anfrage"), "Ansprechpartner", "Makler");
        return { ...s, inspector: () => editCard(s.user, "Anfrage") };
    }

    it("makes the first bound lookup visible as the one the card is created for each record of, and the others as spread across", async () => {
        const { inspector } = await requests();
        const group = within(await inspector()).getByRole("group", { name: "Angelegt für jeden" });
        expect(within(group).getByRole<HTMLInputElement>("checkbox", { name: "Kunden · Kunde" }).checked).toBe(true);
        expect(within(group).getByRole<HTMLInputElement>("checkbox", { name: "Makler · Ansprechpartner" }).checked).toBe(false);
        expect(group.textContent).toContain("Ergebnis Kunden (2) × 1 = 2 Datensätze");

        const lookups = within(await inspector()).getByRole("list", { name: "Verweise" });
        const row = (name: string) =>
            within(lookups)
                .getAllByRole("listitem")
                .find((li) => li.textContent.startsWith(name));
        expect(row("Kunde")?.textContent).toContain("Legt 1 Datensatz für jeden Datensatz von Kunden an.");
        expect(row("Kunde")?.textContent).toContain("je");
        expect(row("Ansprechpartner")?.textContent).toContain("Die Datensätze nutzen die 3 Datensätze von Makler der Reihe nach.");
        expect(row("Ansprechpartner")?.textContent).toContain("verteilt");
    });

    it("shows what each option would make of the total, and changes the plan when one is switched", async () => {
        const { user, inspector, planSize, card } = await requests();
        expect(planSize()).toContain("7 Datensätze");
        const group = () => within(screen.getByRole("complementary", { name: "Inspector" })).getByRole("group", { name: "Angelegt für jeden" });
        // Switching to the brokers instead: 3 requests; ticking both: 2 * 3.
        const makler = within(group()).getByRole("checkbox", { name: "Makler · Ansprechpartner" });
        expect(makler.getAttribute("aria-describedby")).toBeTruthy();
        expect(document.getElementById(makler.getAttribute("aria-describedby") ?? "")?.textContent).toBe("→ 6 Datensätze");
        const kunden = within(group()).getByRole("checkbox", { name: "Kunden · Kunde" });
        expect(document.getElementById(kunden.getAttribute("aria-describedby") ?? "")?.textContent).toBe("→ 1 Datensatz");

        await user.click(makler);
        expect(group().textContent).toContain("Kunden (2) × Makler (3) × 1 = 6 Datensätze");
        expect(planSize()).toContain("11 Datensätze");
        expect(within(await card("Anfrage")).getByTitle("Legt Datensätze für jede Kombination aus Kunden und Makler an.").textContent).toBe(
            "×1je Kunden × Makler",
        );
        expect(
            within(await inspector()).getByText("Legt 1 Datensatz für jeden Datensatz von Makler an, in jeder Kombination mit den anderen „je“-Verweisen."),
        ).toBeTruthy();

        await user.click(within(group()).getByRole("checkbox", { name: "Kunden · Kunde" }));
        expect(group().textContent).toContain("Makler (3) × 1 = 3 Datensätze");
        expect(planSize()).toContain("8 Datensätze");
    });

    it("lets the user choose none: the count is a fixed total and every lookup spreads", async () => {
        const { user, inspector, planSize, card, exportedEdges } = await requests();
        await user.click(within(await inspector()).getByRole("checkbox", { name: "Kunden · Kunde" }));
        expect(within(await inspector()).getByRole("group", { name: "Angelegt für jeden" }).textContent).toContain(
            "Nichts ist angehakt: feste Anzahl von 1 Datensatz.",
        );
        expect(planSize()).toContain("6 Datensätze");
        expect(within(await card("Anfrage")).getByTitle("Wie viele Datensätze diese Karte anlegt.").textContent).toBe("×1Datensatz");
        expect(await exportedEdges()).toEqual([
            ["new_kundeid", "assign"],
            ["new_ansprechpartnerid", "assign"],
        ]);
    });

    it("saves several choices in the collection file as the modes of the edges", async () => {
        const { user, inspector, exportedEdges } = await requests();
        await user.click(within(await inspector()).getByRole("checkbox", { name: "Makler · Ansprechpartner" }));
        expect(await exportedEdges()).toEqual([
            ["new_kundeid", "perParent"],
            ["new_ansprechpartnerid", "perParent"],
        ]);
    });

    it("comes after count, label and status, so Enter on a card still lands on the count", async () => {
        const { inspector } = await requests();
        const panel = await inspector();
        await waitFor(() => expect(document.activeElement).toBe(within(panel).getByRole("spinbutton", { name: "Anzahl" })));
        const group = within(panel).getByRole("group", { name: "Angelegt für jeden" });
        const follows = (a: HTMLElement, b: HTMLElement) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        for (const control of [within(panel).getByRole("spinbutton", { name: "Anzahl" }), within(panel).getByRole("combobox", { name: "Status" })]) {
            expect(follows(control, group)).toBe(true);
        }
    });

    it("explains the two kinds of link in a legend once the plan has a link", async () => {
        const { add, user } = await setup();
        await add("Kontakt");
        expect(screen.queryByText("Verweislinien")).toBeNull();
        await add("Anfrage");
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
        const legend = screen.getByText("Verweislinien").closest("div") as HTMLElement;
        expect(legend.textContent).toContain("Je");
        expect(legend.textContent).toContain("Verteilt");
        expect(legend.textContent).toContain("jeder Datensatz der Elternkarte bekommt eigene Kinder.");
    });
});

describe('several "for each" lookups whose parents share an ancestor', () => {
    it("says that only matching combinations are created, and shows their real number", async () => {
        const { user, addCard, add, planSize } = await setup();
        await addCard("Firma", 2, "Firmen");
        await addCard("Kontakt", 2, "Kunden");
        await bindLookup(user, await editCard(user, "Kunden"), "Firmenname", "Firmen");
        await addCard("Kontakt", 3, "Makler");
        await bindLookup(user, await editCard(user, "Makler"), "Firmenname", "Firmen");
        await add("Anfrage");
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kunden");
        await bindLookup(user, await editCard(user, "Anfrage"), "Ansprechpartner", "Makler");
        await user.click(within(await editCard(user, "Anfrage")).getByRole("checkbox", { name: "Makler · Ansprechpartner" }));

        const group = within(await editCard(user, "Anfrage")).getByRole("group", { name: "Angelegt für jeden" });
        // 2 firms with 2 customers and 3 brokers each: 2 * 2 * 3 = 12 matching combinations, not 4 * 6 = 24.
        expect(group.textContent).toContain("Kunden (4) × Makler (6), nur passende: 12 Kombinationen × 1 = 12 Datensätze");
        expect(group.textContent).toContain("Es werden nur Kombinationen angelegt, deren Datensätze zum selben Datensatz von Firmen gehören.");
        expect(planSize()).toContain(`${String(2 + 4 + 6 + 12)} Datensätze`);
    });

    it('says "more than" instead of a number once the card is over the limit per card', async () => {
        const { user, addCard, add } = await setup();
        await addCard("Firma", 2, "Firmen");
        await addCard("Kontakt", 1000, "Kunden");
        await bindLookup(user, await editCard(user, "Kunden"), "Firmenname", "Firmen");
        await addCard("Kontakt", 1000, "Makler");
        await bindLookup(user, await editCard(user, "Makler"), "Firmenname", "Firmen");
        await add("Anfrage");
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kunden");
        await bindLookup(user, await editCard(user, "Anfrage"), "Ansprechpartner", "Makler");

        const maklerOption = within(await editCard(user, "Anfrage")).getByRole("checkbox", { name: "Makler · Ansprechpartner" });
        // 2 firms with 1,000 customers and 1,000 brokers each would match 2,000,000 times.
        expect(document.getElementById(maklerOption.getAttribute("aria-describedby") ?? "")?.textContent).toBe("→ mehr als 10.000 Datensätze");
        await user.click(maklerOption);
        const group = within(await editCard(user, "Anfrage")).getByRole("group", { name: "Angelegt für jeden" });
        expect(group.textContent).toContain("Kunden (2.000) × Makler (2.000), nur passende: mehr als 10.000 Datensätze");
    });
});
