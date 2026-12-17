/**
 * Keyboard operation: the dock tabs and the table list each have one tab stop and arrow keys, F6 and Enter on a card
 * move between the areas, Delete only acts on the canvas, and the window's tab order reads canvas, inspector, dock.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard, focusCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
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
    const list = await screen.findByRole("list", { name: "Tabellen" });
    await within(list).findByRole("button", { name: "Kontakt zur Fläche hinzufügen" });
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    const cards = () => within(canvas()).queryAllByRole("group", { name: /^Karte/ });
    /** The table rows, in list order. */
    const rows = () =>
        within(list)
            .getAllByRole("listitem")
            .map((li) => within(li).getAllByRole("button")[0]!);
    const row = (name: string) => rows().find((r) => r.textContent.startsWith(name))!;
    return { user, list, canvas, cards, rows, row };
}

describe("the table list", () => {
    it("is one tab stop and moves between rows with the arrow keys, Home and End", async () => {
        const { user, list, rows } = await setup();
        expect(
            within(list)
                .getAllByRole("button")
                .filter((b) => b.tabIndex === 0),
        ).toHaveLength(1);

        rows()[0]!.focus();
        await user.keyboard("{ArrowDown}");
        expect(document.activeElement).toBe(rows()[1]);
        await user.keyboard("{ArrowUp}{ArrowUp}");
        expect(document.activeElement).toBe(rows()[0]);
        await user.keyboard("{End}");
        expect(document.activeElement).toBe(rows().at(-1));
        await user.keyboard("{Home}");
        expect(document.activeElement).toBe(rows()[0]);

        // The row focused last is where Tab comes back to, and Tab leaves the list instead of walking through the rows.
        await user.keyboard("{ArrowDown}{ArrowDown}");
        const third = rows()[2];
        expect(
            within(list)
                .getAllByRole("button")
                .filter((b) => b.tabIndex === 0),
        ).toEqual([third]);
        await user.tab();
        expect(list.contains(document.activeElement)).toBe(false);
    });

    it("puts the table on the canvas with Enter or +, and only shows its columns with Space", async () => {
        const { user, cards, row } = await setup();
        row("Kontakt").focus();
        await user.keyboard(" ");
        expect(row("Kontakt").getAttribute("aria-pressed")).toBe("true");
        expect(cards()).toHaveLength(0);

        await user.keyboard("{Enter}");
        await waitFor(() => expect(cards()).toHaveLength(1));
        row("Firma").focus();
        await user.keyboard("+");
        await waitFor(() => expect(cards()).toHaveLength(2));
    });

    it("puts the table on the canvas with a double click", async () => {
        const { user, cards, row } = await setup();
        await user.dblClick(row("Kontakt"));
        await waitFor(() => expect(cards()).toHaveLength(1));
    });
});

describe("the dock tabs", () => {
    it("follow the ARIA tab pattern: the selected tab is the tab stop, the arrows select the next tab", async () => {
        const { user } = await setup();
        const tabs = () => screen.getAllByRole("tab");
        const selected = () => tabs().find((t) => t.getAttribute("aria-selected") === "true")!;
        expect(tabs().filter((t) => t.tabIndex === 0)).toEqual([selected()]);
        expect(selected().textContent).toMatch(/^Spalten/);

        selected().focus();
        await user.keyboard("{ArrowRight}");
        expect(selected().textContent).toMatch(/^Probleme/);
        expect(document.activeElement).toBe(selected());
        expect(tabs().filter((t) => t.tabIndex === 0)).toEqual([selected()]);

        await user.keyboard("{End}");
        expect(selected().textContent).toMatch(/^Sammlungen/);
        await user.keyboard("{ArrowRight}");
        expect(selected().textContent).toMatch(/^Spalten/);
        await user.keyboard("{ArrowLeft}");
        expect(selected().textContent).toMatch(/^Sammlungen/);
        await user.keyboard("{Home}");
        expect(selected().textContent).toMatch(/^Spalten/);
        expect(document.activeElement).toBe(selected());
    });
});

describe("moving between the areas", () => {
    it("moves the focus from a card to the inspector with Enter", async () => {
        const { user, row } = await setup();
        await user.dblClick(row("Kontakt"));
        const inspector = await editCard(user, "Kontakt");
        await waitFor(() => expect(document.activeElement).toBe(within(inspector).getByRole("spinbutton", { name: "Anzahl" })));
    });

    it("walks through the areas with F6 and back with Shift+F6", async () => {
        const { user, canvas, row } = await setup();
        await user.dblClick(row("Kontakt"));
        await editCard(user, "Kontakt");
        const inspector = screen.getByRole("complementary", { name: "Inspector" });
        const list = screen.getByRole("list", { name: "Tabellen" });

        row("Firma").focus();
        await user.keyboard("{F6}");
        expect(canvas().contains(document.activeElement)).toBe(true);
        await user.keyboard("{F6}");
        expect(inspector.contains(document.activeElement)).toBe(true);
        await user.keyboard("{F6}");
        expect(document.activeElement).toBe(screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true"));
        await user.keyboard("{F6}");
        expect(list.contains(document.activeElement)).toBe(true);
        await user.keyboard("{Shift>}{F6}{/Shift}");
        expect(screen.getAllByRole("tab")).toContain(document.activeElement);
    });

    it("reads canvas, inspector, bottom area in the tab order", async () => {
        await setup();
        const follows = (a: HTMLElement, b: HTMLElement) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const canvas = screen.getByRole("main", { name: "Plan" });
        const inspector = screen.getByRole("complementary", { name: "Inspector" });
        const dock = screen.getByRole("region", { name: "Dock" });
        expect(follows(canvas, inspector)).toBe(true);
        expect(follows(inspector, dock)).toBe(true);
    });
});

describe("Delete and Backspace", () => {
    it.each(["{Delete}", "{Backspace}"])("do not remove the selected card while the focus is on a dock tab (%s)", async (key) => {
        const { user, cards, row } = await setup();
        await user.dblClick(row("Kontakt"));
        await editCard(user, "Kontakt");
        expect(cards()).toHaveLength(1);

        screen.getByRole("tab", { name: /^Probleme/ }).focus();
        await user.keyboard(key);
        expect(cards()).toHaveLength(1);

        row("Firma").focus();
        await user.keyboard(key);
        expect(cards()).toHaveLength(1);

        focusCard("Kontakt");
        await user.keyboard(key);
        expect(cards()).toHaveLength(0);
    });
});

describe("restoring a removed card", () => {
    it("moves the focus to the canvas instead of letting it fall to the page", async () => {
        const { user, canvas, cards, row } = await setup();
        await user.dblClick(row("Kontakt"));
        await user.click(await within(await screen.findByRole("group", { name: "Karte Kontakt" })).findByRole("button", { name: "Karte entfernen" }));
        expect(cards()).toHaveLength(0);

        await user.click(screen.getByRole("button", { name: "Wiederherstellen" }));
        await waitFor(() => expect(canvas().contains(document.activeElement)).toBe(true));
        expect(document.activeElement).not.toBe(document.body);
        expect(cards()).toHaveLength(1);
    });
});
