/**
 * "For each" or "spread": the choice on a link says which lookups multiply a card's records, what that makes of the
 * total, and the card's lookup rows say in words what each lookup does. German texts; the plan is built through the
 * same controls a user has.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { bindLookup } from "../support/lookups";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { installRemeasure } from "../support/remeasure";

let restore = () => {};
afterEach(() => restore());

async function setup() {
    const measure = installRemeasure();
    restore = measure.restore;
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
    /** Picks the link of a lookup on the canvas and returns what the inspector shows for it. */
    const pickLink = async (child: string, parent: string, lookup: string) => {
        measure.remeasure();
        await user.click(await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: `Verweis ${child} → ${parent} (${lookup})` }));
        return screen.findByRole("complementary", { name: "Inspector" });
    };
    return { user, add, card, addCard, planSize, exportedEdges, pickLink };
}

/** The radio of a link's choice by its name, in the inspector element. */
const radio = (panel: HTMLElement, name: string) => within(panel).getByRole<HTMLInputElement>("radio", { name });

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

    it("makes the first bound lookup the one the card is created for each record of, and the others spread across", async () => {
        const { inspector, pickLink } = await requests();
        const lookups = within(await inspector()).getByRole("list", { name: "Verweise" });
        const row = (name: string) =>
            within(lookups)
                .getAllByRole("listitem")
                .find((li) => li.textContent.startsWith(name));
        expect(row("Kunde")?.textContent).toContain("Legt 1 Datensatz für jeden Datensatz von Kunden an.");
        expect(row("Kunde")?.textContent).toContain("je");
        expect(row("Ansprechpartner")?.textContent).toContain("Die Datensätze nutzen die 3 Datensätze von Makler der Reihe nach.");
        expect(row("Ansprechpartner")?.textContent).toContain("verteilt");

        const kunde = await pickLink("Anfrage", "Kunden", "Kunde");
        expect(radio(kunde, "Je Kunden: 1 × Anfrage").checked).toBe(true);
        expect(within(kunde).getByRole("status").textContent).toContain("Erzeugt 2 Datensätze");
        const makler = await pickLink("Anfrage", "Makler", "Ansprechpartner");
        expect(radio(makler, "Anfrage verteilt").checked).toBe(true);
    });

    it("opens the choice from the lookup row of the card", async () => {
        const { user, inspector } = await requests();
        await user.click(within(await inspector()).getByRole("button", { name: "Ansprechpartner ändern: je Datensatz oder verteilt" }));
        const panel = within(screen.getByRole("complementary", { name: "Inspector" }));
        expect(panel.getByRole("group", { name: "Wie viele Anfrage pro Makler?" })).toBeTruthy();
        expect(panel.getByText("Anfrage → Makler")).toBeTruthy();
    });

    it("offers no choice for a lookup to an existing record", async () => {
        const { user, add } = await setup();
        await add("Kontakt");
        await user.click(within(await editCard(user, "Kontakt")).getByRole("checkbox", { name: "Vorhandenen Datensatz verwenden" }));
        await add("Anfrage");
        await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
        const lookups = within(await editCard(user, "Anfrage")).getByRole("list", { name: "Verweise" });
        expect(within(lookups).getByText(/→ Kontakt/)).toBeTruthy();
        expect(within(lookups).queryByRole("button", { name: /ändern/ })).toBeNull();
    });

    it("changes the plan and the total when one is switched", async () => {
        const { user, inspector, planSize, card, pickLink } = await requests();
        expect(planSize()).toContain("7 Datensätze");
        // Both multiply: 2 * 3.
        await user.click(radio(await pickLink("Anfrage", "Makler", "Ansprechpartner"), "Je Makler: 1 × Anfrage"));
        expect(within(screen.getByRole("complementary", { name: "Inspector" })).getByRole("status").textContent).toContain("Erzeugt 6 Datensätze");
        expect(planSize()).toContain("11 Datensätze");
        expect(within(await card("Anfrage")).getByTitle("Legt Datensätze für jede Kombination aus Kunden und Makler an.").textContent).toBe(
            "×1je Kunden × Makler",
        );
        expect(
            within(await inspector()).getByText("Legt 1 Datensatz für jeden Datensatz von Makler an, in jeder Kombination mit den anderen „je“-Verweisen."),
        ).toBeTruthy();

        // Only the brokers: 3.
        await user.click(radio(await pickLink("Anfrage", "Kunden", "Kunde"), "Anfrage verteilt"));
        expect(planSize()).toContain("8 Datensätze");
        expect(within(screen.getByRole("complementary", { name: "Inspector" })).getByRole("status").textContent).toContain("Erzeugt 3 Datensätze");
    });

    it("lets the user choose none: the count is a fixed total and every lookup spreads", async () => {
        const { user, planSize, card, exportedEdges, pickLink } = await requests();
        await user.click(radio(await pickLink("Anfrage", "Kunden", "Kunde"), "1 × Anfrage insgesamt, verteilt"));
        expect(planSize()).toContain("6 Datensätze");
        expect(within(await card("Anfrage")).getByTitle("Wie viele Datensätze diese Karte anlegt.").textContent).toBe("×1Datensatz");
        expect(await exportedEdges()).toEqual([
            ["new_kundeid", "assign"],
            ["new_ansprechpartnerid", "assign"],
        ]);
    });

    it("saves several choices in the collection file as the modes of the edges", async () => {
        const { user, exportedEdges, pickLink } = await requests();
        await user.click(radio(await pickLink("Anfrage", "Makler", "Ansprechpartner"), "Je Makler: 1 × Anfrage"));
        expect(await exportedEdges()).toEqual([
            ["new_kundeid", "perParent"],
            ["new_ansprechpartnerid", "perParent"],
        ]);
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
    async function shared(count: number) {
        const s = await setup();
        await s.addCard("Firma", 2, "Firmen");
        await s.addCard("Kontakt", count, "Kunden");
        await bindLookup(s.user, await editCard(s.user, "Kunden"), "Firmenname", "Firmen");
        await s.addCard("Kontakt", count === 2 ? 3 : count, "Makler");
        await bindLookup(s.user, await editCard(s.user, "Makler"), "Firmenname", "Firmen");
        await s.add("Anfrage");
        await bindLookup(s.user, await editCard(s.user, "Anfrage"), "Kunde", "Kunden");
        await bindLookup(s.user, await editCard(s.user, "Anfrage"), "Ansprechpartner", "Makler");
        await s.user.click(radio(await s.pickLink("Anfrage", "Makler", "Ansprechpartner"), "Je Makler: 1 × Anfrage"));
        return { ...s, panel: within(screen.getByRole("complementary", { name: "Inspector" })) };
    }

    it("says that only matching combinations are created, and shows their real number", async () => {
        const { panel, planSize } = await shared(2);
        // 2 firms with 2 customers and 3 brokers each: 2 * 2 * 3 = 12 matching combinations, not 4 * 6 = 24.
        expect(panel.getByRole("status").textContent).toContain("Erzeugt 12 Datensätze");
        expect(panel.getByText("Es werden nur Kombinationen angelegt, deren Datensätze zum selben Datensatz von Firmen gehören.")).toBeTruthy();
        expect(planSize()).toContain(`${String(2 + 4 + 6 + 12)} Datensätze`);
    });

    it('says "more than" instead of a number once the card is over the limit per card', async () => {
        const { panel } = await shared(1000);
        // 2 firms with 1,000 customers and 1,000 brokers each would match 2,000,000 times.
        expect(panel.getByRole("status").textContent).toContain("Erzeugt mehr als 10.000 Datensätze");
    });
});
