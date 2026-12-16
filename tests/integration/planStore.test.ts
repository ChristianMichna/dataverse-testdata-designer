/**
 * The plan store against the fake environment: designing, exporting and importing a plan.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { memoryFiles } from "../support/memoryFiles";

function setup(openWith: string | null = null) {
    const { files, saved } = memoryFiles(openWith);
    const store = createPlanStore(createTableDetails(createFakeDataverseClient()), files);
    return { store, saved };
}

describe("plan store", () => {
    it("adds tables, selects the new node and knows its lookups", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().addTable("new_anfrage");
        const { scenario, selected, lookups } = store.getState();
        expect(scenario.nodes.map((n) => n.table)).toEqual(["contact", "new_anfrage"]);
        expect(selected).toBe("n2");
        expect(lookups.new_anfrage?.map((l) => l.column)).toContain("new_kundeid");
    });

    it("places new nodes without stacking them", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().addTable("account");
        const [a, b] = store.getState().scenario.nodes;
        expect(a?.position).not.toEqual(b?.position);
    });

    it("connects a lookup and reports a refused connection", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().addTable("new_anfrage");
        expect(store.getState().connect("n2", "new_kundeid", "n1")).toBe(true);
        expect(store.getState().scenario.edges).toHaveLength(1);
        expect(store.getState().connect("n1", "parentcustomerid", "n1")).toBe(false);
        expect(store.getState().problem).toBe("self-reference");
        store.getState().disconnect("n2", "new_kundeid");
        expect(store.getState().scenario.edges).toEqual([]);
        expect(store.getState().problem).toBeNull();
    });

    it("exports the plan as a collection file named after the collection", async () => {
        const { store, saved } = setup();
        store.getState().rename("Vertrieb Q1");
        await store.getState().addTable("contact");
        expect(await store.getState().exportCollection()).toBe(true);
        expect(saved[0]?.name).toBe("Vertrieb Q1.tdg.json");
        expect(JSON.parse(saved[0]?.content ?? "")).toMatchObject({
            format: "tdg-collection",
            name: "Vertrieb Q1",
            scenarios: [{ nodes: [{ table: "contact" }] }],
        });
    });

    it("imports a collection and loads the lookups of its tables", async () => {
        const golden = readFileSync(new URL("../golden/collection.v1.json", import.meta.url), "utf8");
        const { store } = setup(golden);
        expect(await store.getState().importCollection()).toEqual({ ok: true });
        const state = store.getState();
        expect(state.name).toBe("Vertrieb");
        expect(state.scenario.nodes).toHaveLength(3);
        expect(state.lookups.new_anfrage?.length).toBeGreaterThan(0);
        expect(state.selected).toBeNull();
    });

    it("keeps the current plan when the file is not a collection or the dialog is cancelled", async () => {
        const broken = setup('{"format":"postman"}');
        await broken.store.getState().addTable("contact");
        expect(await broken.store.getState().importCollection()).toEqual({ ok: false, error: 'collection.format must be "tdg-collection"' });
        expect(broken.store.getState().scenario.nodes).toHaveLength(1);

        const cancelled = setup(null);
        expect(await cancelled.store.getState().importCollection()).toEqual({ ok: false, error: null });
    });

    it("writes back further scenarios of an imported collection", async () => {
        const golden = JSON.parse(readFileSync(new URL("../golden/collection.v1.json", import.meta.url), "utf8")) as {
            scenarios: Array<Record<string, unknown>>;
        };
        const second = { ...golden.scenarios[0], id: "s2", name: "Zweites Szenario" };
        const { store, saved } = setup(JSON.stringify({ ...golden, scenarios: [...golden.scenarios, second] }));
        await store.getState().importCollection();
        await store.getState().exportCollection();
        expect((JSON.parse(saved[0]?.content ?? "") as { scenarios: Array<{ id: string }> }).scenarios.map((s) => s.id)).toEqual(["s1", "s2"]);
    });

    it("marks a table whose metadata cannot be loaded", async () => {
        const { files } = memoryFiles();
        const fake = createFakeDataverseClient();
        const client = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: (url: string) => (url.includes("'contact'") ? Promise.reject(new Error("offline")) : fake.getJson(url)),
        };
        const store = createPlanStore(createTableDetails(client), files);
        await store.getState().addTable("contact");
        expect(store.getState().failedTables).toEqual(["contact"]);
        expect(store.getState().scenario.nodes).toHaveLength(1);
    });
});
