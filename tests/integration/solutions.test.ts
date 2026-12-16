/**
 * Solutions as a way to narrow the table list: which solutions the tool offers and which tables
 * each one contains, end to end through the core against the fake environment.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { loadSolutions, loadSolutionTables, loadTableCatalog } from "../../src/core/metadata";

async function solutionIds() {
    const solutions = await loadSolutions(createFakeDataverseClient());
    const id = (uniqueName: string) => {
        const found = solutions.find((s) => s.uniqueName === uniqueName);
        if (!found) throw new Error(`solution ${uniqueName} missing`);
        return found.id;
    };
    return { solutions, id };
}

describe("solutions", () => {
    it("offers the visible solutions, unmanaged first, each group by name", async () => {
        const { solutions } = await solutionIds();
        expect(solutions.map((s) => s.uniqueName)).toEqual(["new_anfragen", "new_kampagnen", "new_leer", "msdynce_sales"]);
        expect(solutions.map((s) => s.isManaged)).toEqual([false, false, false, true]);
        expect(solutions[0]?.displayName).toBe("Anfragen-Verwaltung");
    });

    it("leaves out hidden solutions and the Default solution, which contains everything", async () => {
        const { solutions } = await solutionIds();
        expect(solutions.map((s) => s.uniqueName)).not.toContain("Default");
        expect(solutions.map((s) => s.uniqueName)).not.toContain("Active");
    });

    it("offers nothing for an environment that lists no solutions", async () => {
        const client = createFakeDataverseClient({ ...demoEnvironment, solutions: undefined, solutionComponents: undefined });
        expect(await loadSolutions(client)).toEqual([]);
    });

    it("names the tables of a solution by logical name, whatever other components it holds", async () => {
        const client = createFakeDataverseClient();
        const { id } = await solutionIds();
        const catalog = await loadTableCatalog(client);
        const tables = await loadSolutionTables(client, id("new_anfragen"), catalog);
        // The solution also holds a column of "contact" (another component type); that does not add the table.
        expect([...tables].sort()).toEqual(["account", "new_anfrage", "new_anfrage_product", "new_kampagnenkanal"]);
    });

    it("returns no tables for a solution without any", async () => {
        const client = createFakeDataverseClient();
        const { id } = await solutionIds();
        expect((await loadSolutionTables(client, id("new_leer"), await loadTableCatalog(client))).size).toBe(0);
    });

    it("refuses a solution id that is not a GUID, so nothing odd reaches the query", async () => {
        const client = createFakeDataverseClient();
        const before = client.requests.length;
        await expect(loadSolutionTables(client, "x' or 1 eq 1", [])).rejects.toThrow(/solution/i);
        expect(client.requests.length).toBe(before);
    });
});
