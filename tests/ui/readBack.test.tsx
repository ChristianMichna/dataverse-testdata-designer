/**
 * After a run: the calculated and rollup columns Dataverse works out itself can be read back from the run tab, with the
 * rollups worked out first on request. German texts. The fake computes nothing, so the values are planted.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

const node = (id: string, table: string, count: number, x: number) => ({ id, table, alias: null, count, position: { x, y: 0 }, fields: {}, status: null });
const collection = (tables: Array<[string, number]>) =>
    JSON.stringify({
        format: "tdg-collection",
        version: 1,
        name: "Anfragen",
        scenarios: [
            {
                id: "s1",
                name: "Szenario 1",
                nodes: tables.map(([table, count], i) => node(`n${String(i + 1)}`, table, count, i * 400)),
                edges: tables.length > 1 ? [{ id: "e1", from: "n2", to: "n1", column: "new_kundeid", targetTable: "contact", mode: "perParent" }] : [],
            },
        ],
    });

async function setup(plan: string) {
    const user = userEvent.setup();
    const writer = createFakeDataverseWriter();
    const client = createFakeDataverseClient(undefined, writer);
    render(
        <App
            invocation={createNoInvocation()}
            client={client}
            writer={writer}
            hostMode="light"
            locale="de"
            files={memoryFiles(plan).files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(screen.getByRole("button", { name: "Importieren" }));
    await screen.findByRole("group", { name: "Karte Kontakt" });
    await user.click(await screen.findByRole("button", { name: "Lauf starten" }));
    await user.click(screen.getByRole("button", { name: "Anlegen" }));
    return { user, writer, client };
}

describe("reading back calculated values", () => {
    it("is not offered for a plan without calculated or rollup columns", async () => {
        await setup(collection([["contact", 2]]));
        expect(await screen.findByText("2 von 2 angelegt")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Werte lesen" })).toBeNull();
    });

    it("shows the first records with the values Dataverse holds, and a dash where it has worked nothing out yet", async () => {
        const { user, writer } = await setup(
            collection([
                ["contact", 1],
                ["new_anfrage", 2],
            ]),
        );
        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        const [first] = [...writer.records].filter(([, r]) => r.table === "new_anfrage");
        writer.compute(first?.[0] ?? "", { new_positionen: 4, new_titel: "Anfrage Beispiel (Messe)" });

        await user.click(screen.getByRole("button", { name: "Werte lesen" }));
        const table = await screen.findByRole("table", { name: "Berechnete Werte von Anfrage" });
        expect(within(table).getByText("Anfrage: die ersten 2 von 2 Datensätzen")).toBeTruthy();
        const rows = within(table).getAllByRole("row").slice(1);
        expect(
            rows.map((r) =>
                within(r)
                    .getAllByRole("cell")
                    .map((c) => c.textContent),
            ),
        ).toEqual([
            ["4", "Anfrage Beispiel (Messe)"],
            ["–", "–"],
        ]);
    });

    it("works the rollups out first when asked", async () => {
        const { user, client } = await setup(
            collection([
                ["contact", 1],
                ["new_anfrage", 1],
            ]),
        );
        expect(await screen.findByText("2 von 2 angelegt")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Rollups neu berechnen, dann lesen" }));
        await screen.findByRole("table", { name: "Berechnete Werte von Anfrage" });
        expect(screen.queryByRole("list", { name: "Datensätze, die nicht gelesen werden konnten" })).toBeNull();
        expect(client.requests.filter((u) => u.startsWith("CalculateRollupField(")).length).toBe(1);
    });

    it("tells which record could not be read, and keeps the rest", async () => {
        const { user, writer } = await setup(
            collection([
                ["contact", 1],
                ["new_anfrage", 2],
            ]),
        );
        expect(await screen.findByText("3 von 3 angelegt")).toBeTruthy();
        const [first] = [...writer.records].filter(([, r]) => r.table === "new_anfrage");
        writer.records.delete(first?.[0] ?? "");
        await user.click(screen.getByRole("button", { name: "Werte lesen" }));
        const problems = await screen.findByRole("list", { name: "Datensätze, die nicht gelesen werden konnten" });
        const [item] = within(problems).getAllByRole("listitem");
        expect(within(problems).getAllByRole("listitem")).toHaveLength(1);
        expect(item?.textContent).toMatch(/^Anfrage, Datensatz 1: Lesen fehlgeschlagen: /);
        const table = screen.getByRole("table", { name: "Berechnete Werte von Anfrage" });
        expect(within(table).getAllByRole("row")).toHaveLength(2);
    });
});
