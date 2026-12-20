/**
 * Working with a link on the canvas: click it (or reach it with Tab and press Enter), then Delete removes it, and the
 * inspector names the link and offers the same removal.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard, focusCard } from "../support/inspector";
import { pick } from "../support/pick";
import { bindLookup } from "../support/lookups";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { installRemeasure } from "../support/remeasure";

let restore = () => {};
afterEach(() => restore());

/** Two cards, Anfrage pointing to Kontakt through its Kunde lookup; the link is drawn. */
async function setup() {
    const measure = installRemeasure();
    restore = measure.restore;
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const add = async (name: string) => user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
    await add("Kontakt");
    await add("Anfrage");
    await bindLookup(user, await editCard(user, "Anfrage"), "Kunde", "Kontakt");
    measure.remeasure();
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    const link = () => within(canvas()).findByRole("group", { name: "Verweis Anfrage → Kontakt (Kunde)" });
    const cards = () => within(canvas()).queryAllByRole("group", { name: /^Karte/ });
    const anfrage = () => within(canvas()).getByRole("group", { name: "Karte Anfrage" });
    return { user, add, link, cards, anfrage, remeasure: measure.remeasure };
}

describe("selecting a link", () => {
    it.each(["{Delete}", "{Backspace}"])("removes the lookup with %s and keeps both cards", async (key) => {
        const { user, link, cards, anfrage } = await setup();
        expect(within(anfrage()).getByText("→ Kontakt")).toBeTruthy();
        await user.click(await link());
        await user.keyboard(key);
        await waitFor(() => expect(within(anfrage()).queryByText("→ Kontakt")).toBeNull());
        expect(cards()).toHaveLength(2);
    });

    it("can be undone", async () => {
        const { user, link, anfrage } = await setup();
        await user.click(await link());
        await user.keyboard("{Delete}");
        await waitFor(() => expect(within(anfrage()).queryByText("→ Kontakt")).toBeNull());
        await user.keyboard("{Control>}z{/Control}");
        expect(within(anfrage()).getByText("→ Kontakt")).toBeTruthy();
    });

    it("works from the keyboard: Enter on the focused link, then Delete", async () => {
        const { user, link, anfrage } = await setup();
        (await link()).focus();
        await user.keyboard("{Enter}");
        await user.keyboard("{Delete}");
        await waitFor(() => expect(within(anfrage()).queryByText("→ Kontakt")).toBeNull());
    });

    it("removes the card, not the link, when a card was picked after the link", async () => {
        const { user, link, cards, anfrage } = await setup();
        await user.click(await link());
        await editCard(user, "Kontakt");
        focusCard("Kontakt");
        await user.keyboard("{Delete}");
        expect(cards()).toHaveLength(1);
        expect(within(anfrage()).queryByText("→ Kontakt")).toBeNull();
    });

    it("does not remove the link when Backspace is pressed on a control of the inspector", async () => {
        const { user, link, anfrage } = await setup();
        await user.click(await link());
        const inspector = await screen.findByRole("complementary", { name: "Inspector" });
        within(inspector).getByRole("button", { name: "Verweis entfernen" }).focus();
        await user.keyboard("{Backspace}{Delete}");
        expect(within(anfrage()).getByText("→ Kontakt")).toBeTruthy();
    });
});

describe("the inspector of a link", () => {
    it("names the link and the lookup it is made by", async () => {
        const { user, link } = await setup();
        await user.click(await link());
        const inspector = await screen.findByRole("complementary", { name: "Inspector" });
        expect(within(inspector).getByText("Anfrage → Kontakt")).toBeTruthy();
        expect(within(inspector).getByText("Kunde")).toBeTruthy();
    });

    it("removes the link with its button", async () => {
        const { user, link, anfrage } = await setup();
        await user.click(await link());
        const inspector = await screen.findByRole("complementary", { name: "Inspector" });
        await user.click(within(inspector).getByRole("button", { name: "Verweis entfernen" }));
        await waitFor(() => expect(within(anfrage()).queryByText("→ Kontakt")).toBeNull());
        expect(within(inspector).queryByRole("button", { name: "Verweis entfernen" })).toBeNull();
    });
});

describe("choosing for each or spread on the link", () => {
    /** Kontakt ×2, Anfrage ×3, Anfrage's Kunde pointing to Kontakt. */
    async function counted() {
        const made = await setup();
        const count = async (card: string, value: string) => {
            const field = within(await editCard(made.user, card)).getByRole("spinbutton", { name: "Anzahl" });
            await made.user.clear(field);
            await made.user.type(field, `${value}{Enter}`);
        };
        await count("Kontakt", "2");
        await count("Anfrage", "3");
        await made.user.click(await made.link());
        const inspector = await screen.findByRole("complementary", { name: "Inspector" });
        return { ...made, inspector };
    }

    it("offers two plain choices and shows what each creates", async () => {
        const { inspector } = await counted();
        const group = within(inspector).getByRole("group", { name: "Wie viele Anfrage pro Kontakt?" });
        const each = within(group).getByRole<HTMLInputElement>("radio", { name: "Je Kontakt: 3 × Anfrage" });
        const spread = within(group).getByRole<HTMLInputElement>("radio", { name: "3 × Anfrage insgesamt, verteilt" });
        expect(each.checked).toBe(true);
        expect(spread.checked).toBe(false);
        expect(within(inspector).getByRole("status").textContent).toContain("6 Datensätze");
    });

    it("switches to spread and back, and the canvas says the same", async () => {
        const { user, anfrage, inspector } = await counted();
        expect(within(anfrage()).getByText("je")).toBeTruthy();
        await user.click(within(inspector).getByRole("radio", { name: "3 × Anfrage insgesamt, verteilt" }));
        expect(within(inspector).getByRole("status").textContent).toContain("3 Datensätze");
        expect(within(anfrage()).getByText("verteilt")).toBeTruthy();
        expect(within(inspector).getByRole<HTMLInputElement>("radio", { name: "3 × Anfrage insgesamt, verteilt" }).checked).toBe(true);

        await user.click(within(inspector).getByRole("radio", { name: "Je Kontakt: 3 × Anfrage" }));
        expect(within(inspector).getByRole("status").textContent).toContain("6 Datensätze");
        expect(within(anfrage()).getByText("je")).toBeTruthy();
    });

    it("keeps the link picked through undo and redo of the choice", async () => {
        const { user, inspector } = await counted();
        await user.click(within(inspector).getByRole("radio", { name: "3 × Anfrage insgesamt, verteilt" }));
        await user.click(screen.getByRole("button", { name: "Rückgängig" }));
        expect(within(inspector).getByRole<HTMLInputElement>("radio", { name: "Je Kontakt: 3 × Anfrage" }).checked).toBe(true);
        await user.click(screen.getByRole("button", { name: "Wiederholen" }));
        expect(within(inspector).getByRole<HTMLInputElement>("radio", { name: "3 × Anfrage insgesamt, verteilt" }).checked).toBe(true);
    });

    it("does not claim a total for spread when the card has another for-each lookup", async () => {
        const { user, add, remeasure } = await setup();
        await add("Kontakt");
        await bindLookup(user, await editCard(user, "Anfrage"), "Vermittler", "Kontakt (2)");
        remeasure();
        // Both lookups multiply now: the count is per combination.
        const vermittler = await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Verweis Anfrage → Kontakt (2) (Vermittler)" });
        await user.click(vermittler);
        const inspector = await screen.findByRole("complementary", { name: "Inspector" });
        await user.click(within(inspector).getByRole("radio", { name: /^Je Kontakt \(2\)/ }));
        await user.click(await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Verweis Anfrage → Kontakt (1) (Kunde)" }));
        const group = within(await screen.findByRole("complementary", { name: "Inspector" })).getByRole("group");
        expect(within(group).getByRole("radio", { name: "Anfrage verteilt" })).toBeTruthy();
        expect(within(group).queryByRole("radio", { name: /insgesamt/ })).toBeNull();
        expect(within(group).getByText(/in jeder Kombination/)).toBeTruthy();
    });

    it("is one step of the history", async () => {
        const { user, inspector } = await counted();
        await user.click(within(inspector).getByRole("radio", { name: "3 × Anfrage insgesamt, verteilt" }));
        await user.click(screen.getByRole("button", { name: "Rückgängig" }));
        expect(within(inspector).getByRole<HTMLInputElement>("radio", { name: "Je Kontakt: 3 × Anfrage" }).checked).toBe(true);
    });
});

describe("a many-to-many link", () => {
    it("is picked like a lookup and removed with Delete", async () => {
        const measure = installRemeasure();
        restore = measure.restore;
        const user = userEvent.setup();
        render(
            <App
                invocation={createNoInvocation()}
                client={createFakeDataverseClient()}
                writer={createFakeDataverseWriter()}
                hostMode="light"
                locale="de"
                files={memoryFiles().files}
                clipboard={memoryClipboard().clipboard}
            />,
        );
        await screen.findByRole("list", { name: "Tabellen" });
        for (const table of ["Anfrage", "Produkt"]) await user.click(await screen.findByRole("button", { name: `${table} zur Fläche hinzufügen` }));
        await pick(user, within(await editCard(user, "Anfrage")).getByRole("combobox", { name: "Verknüpfen mit" }), "Produkt (new_anfrage_product)");
        measure.remeasure();

        await user.click(await screen.findByRole("group", { name: "N:N-Verknüpfung Anfrage ↔ Produkt (new_anfrage_product)" }));
        expect(within(await screen.findByRole("complementary", { name: "Inspector" })).getByText("Anfrage ↔ Produkt")).toBeTruthy();
        await user.keyboard("{Delete}");
        await waitFor(() => expect(screen.queryByRole("group", { name: /^N:N-Verknüpfung/ })).toBeNull());
        expect(within(screen.getByRole("main", { name: "Plan" })).queryAllByRole("group", { name: /^Karte/ })).toHaveLength(2);
    });
});
