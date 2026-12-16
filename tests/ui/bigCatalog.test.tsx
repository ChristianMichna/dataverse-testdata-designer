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
const names = (list: HTMLElement) => rows(list).map((li) => within(li).getAllByRole("button")[0]?.title);

describe("explorer with thousands of tables", () => {
    it("draws only the rows around the viewport, but counts every table", async () => {
        const { list } = await renderBigApp();
        expect(rows(list).length).toBeLessThan(150);
        expect(screen.getByRole("button", { name: /Alle/ }).textContent).toContain(String(TABLES + 14));
    });

    it("reveals the other tables while scrolling and drops the ones left behind", async () => {
        const { list } = await renderBigApp();
        expect(names(list)).toContain("contact");
        list.scrollTop = 1_000_000;
        fireEvent.scroll(list);
        expect(names(list)).toContain(`new_zeta${TABLES - 1}`);
        expect(names(list)).not.toContain("contact");
        expect(rows(list).length).toBeLessThan(150);
    });

    it("finds a table far outside the viewport by search and starts at the top again", async () => {
        const { user, list } = await renderBigApp();
        list.scrollTop = 1_000_000;
        fireEvent.scroll(list);
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "Zeta Table 1234");
        expect(names(list)).toEqual(["new_zeta1234"]);
        await user.clear(screen.getByRole("searchbox", { name: "Tabelle suchen" }));
        expect(names(list)).toContain("account");
    });

    it("keeps adding a table from the list to the canvas working for rows in the window", async () => {
        const { user, list } = await renderBigApp();
        await user.click(within(rows(list)[0]!).getByRole("button", { name: /zur Fläche hinzufügen/ }));
        expect(await screen.findByRole("group", { name: /Karte/ })).toBeTruthy();
    });
});
