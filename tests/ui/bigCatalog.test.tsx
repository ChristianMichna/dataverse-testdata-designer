/**
 * The explorer in an environment of real size. A Dataverse org holds thousands of tables; the list must
 * stay cheap to draw and to search, while every table stays reachable by scrolling and by search.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { App } from "../../src/ui/App";
import { withManyTables } from "../support/bigEnvironment";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

const TABLES = 3000;

async function renderBigApp() {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient(withManyTables(TABLES))}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    const list = await screen.findByRole("list", { name: "Tabellen" });
    await within(list).findByText("Kontakt");
    return { user, list };
}

const rows = (list: HTMLElement) => within(list).getAllByRole("listitem");
/** The display names the user reads in the list. */
const shown = (list: HTMLElement) => rows(list).map((li) => within(li).getAllByRole("button")[0]?.querySelector(".name")?.textContent);

const scrollToEnd = (list: HTMLElement) => {
    list.scrollTop = 1_000_000;
    fireEvent.scroll(list);
};

describe("explorer with thousands of tables", () => {
    it("draws only the rows around the viewport, but counts every table", async () => {
        const { list } = await renderBigApp();
        expect(rows(list).length).toBeLessThan(60);
        expect(screen.getByRole("button", { name: /Alle/ }).textContent).toContain(String(TABLES + demoEnvironment.entityDefinitions.length - 2));
    });

    it("reveals the other tables while scrolling and drops the ones left behind", async () => {
        const { list } = await renderBigApp();
        expect(shown(list)).toContain("Kontakt");
        scrollToEnd(list);
        expect(shown(list)).toContain(`Zeta Table ${TABLES - 1}`);
        expect(shown(list)).not.toContain("Kontakt");
        expect(rows(list).length).toBeLessThan(60);
    });

    it("tells assistive technology how long the list really is and where the drawn rows sit", async () => {
        const { list } = await renderBigApp();
        const total = Number(rows(list)[0]?.getAttribute("aria-setsize"));
        expect(total).toBe(TABLES + demoEnvironment.entityDefinitions.length - 2);
        scrollToEnd(list);
        const last = rows(list).at(-1);
        expect(last?.getAttribute("aria-posinset")).toBe(String(total));
        expect(Number(rows(list)[0]?.getAttribute("aria-posinset"))).toBeGreaterThan(total - 60);
    });

    it("finds a table far outside the viewport by search and starts at the top again", async () => {
        const { user, list } = await renderBigApp();
        scrollToEnd(list);
        const search = screen.getByRole("searchbox", { name: "Tabelle suchen" });
        await user.type(search, "Zeta Table 1234");
        expect(shown(list)).toEqual(["Zeta Table 1234"]);
        await user.clear(search);
        expect(shown(list)).toContain("Firma");
    });

    it("starts at the top again when the filter changes", async () => {
        const { user, list } = await renderBigApp();
        scrollToEnd(list);
        await user.click(screen.getByRole("button", { name: /Eigene/ }));
        expect(shown(list)).toContain("Anfrage");
    });

    it("keeps adding a table from the list to the canvas working for rows in the window", async () => {
        const { user, list } = await renderBigApp();
        await user.click(within(rows(list)[0]!).getByRole("button", { name: /zur Fläche hinzufügen/ }));
        expect(await screen.findByRole("group", { name: /Karte/ })).toBeTruthy();
    });
});
