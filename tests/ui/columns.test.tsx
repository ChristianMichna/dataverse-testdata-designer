/**
 * The "Spalten" tab of the dock: the columns and lookups of the table picked in the explorer.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { DataverseClient } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";

async function pickTable(name: string, client: DataverseClient = createFakeDataverseClient()) {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={client}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    const list = await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await within(list).findByRole("button", { name: new RegExp(`^${name}`), pressed: false }));
    return { user };
}

/** Rows of the fields table as "logical name | type | required" for compact assertions. */
async function fieldRows() {
    const grid = await screen.findByRole("table", { name: /^Spalten von/ });
    return within(grid)
        .getAllByRole("row")
        .slice(1)
        .map((row) => {
            const [logical, , type, required] = within(row)
                .getAllByRole("cell")
                .map((c) => c.textContent);
            return `${logical} | ${type} | ${required}`;
        });
}

describe("fields dock", () => {
    it("invites to pick a table before one is selected", async () => {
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
        expect(await screen.findByText("Wähle links eine Tabelle, um ihre Spalten zu sehen.")).toBeTruthy();
    });

    it("lists the columns of the picked table with type and required level", async () => {
        await pickTable("Kontakt");
        expect(screen.getByRole("tab", { name: /Spalten/ }).getAttribute("aria-selected")).toBe("true");
        const rows = await fieldRows();
        expect(rows).toContain("lastname | Text (50) | Pflicht");
        expect(rows).toContain("contactid | ID | ");
        expect(rows).toContain("emailaddress1 | E-Mail (100) | ");
        expect(rows).toContain("birthdate | Datum | ");
        expect(rows).toContain("parentcustomerid | Kunde → Firma, Kontakt | ");
        expect(rows.some((r) => r.startsWith("parentcustomeridname"))).toBe(false);
    });

    it("shows every lookup to the same table separately", async () => {
        await pickTable("Anfrage");
        const rows = await fieldRows();
        expect(rows.filter((r) => r.includes("Lookup → Kontakt"))).toHaveLength(3);
        expect(screen.getByRole("tab", { name: /Spalten/ }).textContent).toBe(`Spalten${rows.length}`);
    });

    it("names the status reasons with the state they belong to", async () => {
        await pickTable("Kontakt");
        const grid = await screen.findByRole("table", { name: "Spalten von Kontakt" });
        const status = within(grid).getByText("statuscode").closest("tr");
        expect(status?.textContent).toContain("Aktiv (Aktiv), Inaktiv (Inaktiv)");
    });

    it("puts the value of the selected card right after the names, and the rules last", async () => {
        const { user } = await pickTable("Kontakt");
        await user.click(screen.getByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        const grid = await screen.findByRole("table", { name: "Spalten von Kontakt" });
        await within(grid).findAllByRole("textbox");
        expect(
            within(grid)
                .getAllByRole("columnheader")
                .map((h) => h.textContent),
        ).toEqual(["Spalte", "Anzeigename", "Wert", "Typ", "Pflicht", "Regeln"]);
        // The rules are an icon with a tooltip for the mouse; the text stays for screen readers.
        const status = within(grid).getByText("statuscode").closest("tr")!;
        expect(within(status).getByTitle(/Aktiv \(Aktiv\)/)).toBeTruthy();
    });

    it("filters by required columns, lookups and search text", async () => {
        const { user } = await pickTable("Anfrage");
        await user.click(screen.getByRole("button", { name: "Pflicht" }));
        expect((await fieldRows()).every((r) => r.endsWith("Pflicht"))).toBe(true);

        await user.click(screen.getByRole("button", { name: "Lookups" }));
        expect((await fieldRows()).every((r) => r.includes("→"))).toBe(true);

        await user.click(screen.getByRole("button", { name: "Alle" }));
        await user.type(screen.getByRole("searchbox", { name: "Spalte suchen" }), "vermittler");
        expect((await fieldRows()).map((r) => r.split(" | ")[0])).toEqual(["new_vermittlerid"]);
    });

    it("shows a readable error and retries the table", async () => {
        let fail = true;
        const fake = createFakeDataverseClient();
        const flaky: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (fail && url.includes("LogicalName='contact'")) throw new Error("Zeitüberschreitung");
                return fake.getJson(url);
            },
        };
        const { user } = await pickTable("Kontakt", flaky);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("Die Spalten konnten nicht geladen werden.");
        fail = false;
        await user.click(within(alert).getByRole("button", { name: "Erneut laden" }));
        expect(await fieldRows()).toContain("lastname | Text (50) | Pflicht");
    });
});
