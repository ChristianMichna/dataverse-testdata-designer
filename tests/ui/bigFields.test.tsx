/**
 * The fields tab for a table with hundreds of columns (account has about 400 in a real org). Only the rows near
 * the viewport are drawn; every column stays reachable by scrolling and by search, and values stay editable.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { App } from "../../src/ui/App";
import { withWideTable } from "../support/bigEnvironment";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

const WIDE = 400;
const ACCOUNT_COLUMNS = demoEnvironment.attributes.account?.filter((a) => a.AttributeOf == null).length ?? 0;

async function renderWideAccount() {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient(withWideTable("account", WIDE))}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    const list = await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await within(list).findByRole("button", { name: /^Firma/, pressed: false }));
    const grid = await screen.findByRole("table", { name: /^Spalten von/ });
    return { user, grid, list };
}

const rows = (grid: HTMLElement) => within(grid).getAllByRole("row").slice(1);
/** The display names the user reads in the second cell of each drawn row. */
const shown = (grid: HTMLElement) => rows(grid).map((r) => within(r).getAllByRole("cell")[1]?.textContent);

/** The container that scrolls the table (the one with the `fields-scroll` role in the layout: the grid's parent). */
const scroller = (grid: HTMLElement) => grid.parentElement as HTMLElement;
const scrollToEnd = (grid: HTMLElement) => {
    scroller(grid).scrollTop = 1_000_000;
    fireEvent.scroll(scroller(grid));
};

describe("fields tab with hundreds of columns", () => {
    it("draws only the rows around the viewport, but announces every column", async () => {
        const { grid } = await renderWideAccount();
        expect(rows(grid).length).toBeLessThan(60);
        expect(Number(grid.getAttribute("aria-rowcount"))).toBe(ACCOUNT_COLUMNS + WIDE + 1);
        expect(screen.getByRole("tab", { name: /Spalten/ }).textContent).toContain(String(ACCOUNT_COLUMNS + WIDE));
    });

    it("reveals the other columns while scrolling and drops the ones left behind", async () => {
        const { grid } = await renderWideAccount();
        scrollToEnd(grid);
        expect(shown(grid)).toContain(`Wide column ${String(WIDE - 1).padStart(4, "0")}`);
        expect(shown(grid)).not.toContain("Firmenname");
        expect(rows(grid).length).toBeLessThan(60);
        expect(Number(rows(grid).at(-1)?.getAttribute("aria-rowindex"))).toBe(ACCOUNT_COLUMNS + WIDE + 1);
    });

    it("finds a column far down by search and goes back to the top when the search is cleared", async () => {
        const { user, grid } = await renderWideAccount();
        scrollToEnd(grid);
        const search = screen.getByRole("searchbox", { name: "Spalte suchen" });
        await user.type(search, "Wide column 0300");
        expect(shown(grid)).toEqual(["Wide column 0300"]);
        await user.clear(search);
        expect(shown(grid)).toContain("Firmenname");
    });

    it("keeps values of a card editable for the rows that are drawn", async () => {
        const { user, grid, list } = await renderWideAccount();
        await user.click(within(list).getByRole("button", { name: /Firma zur Fläche hinzufügen/ }));
        const input = await within(grid).findByRole("textbox", { name: /Wert für Firmenname/ });
        await user.type(input, "Acme");
        await user.tab();
        expect(within(grid).getByRole<HTMLInputElement>("textbox", { name: /Wert für Firmenname/ }).value).toBe("Acme");
    });

    it("keeps a typed value when its row is scrolled out of the window before the field is left", async () => {
        const { user, grid, list } = await renderWideAccount();
        await user.click(within(list).getByRole("button", { name: /Firma zur Fläche hinzufügen/ }));
        await user.type(await within(grid).findByRole("textbox", { name: /Wert für Firmenname/ }), "Acme");
        scrollToEnd(grid);
        expect(within(grid).queryByRole("textbox", { name: /Wert für Firmenname/ })).toBeNull();
        scroller(grid).scrollTop = 0;
        fireEvent.scroll(scroller(grid));
        expect(within(grid).getByRole<HTMLInputElement>("textbox", { name: /Wert für Firmenname/ }).value).toBe("Acme");
    });
});
