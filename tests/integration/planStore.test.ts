/**
 * The plan store against the fake environment: designing, exporting and importing a plan.
 */
import { en } from "../../src/ui/i18n/en";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import type { FileStore } from "../../src/core/ports";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

function setup(openWith: string | null = null) {
    const { files, saved } = memoryFiles(openWith);
    const store = createPlanStore(createTableDetails(createFakeDataverseClient()), files, en.defaults);
    return { store, saved };
}

describe("plan store: code", () => {
    it("puts the plan as code on the clipboard and saves no file", async () => {
        const { store, saved } = setup();
        const { clipboard, copied } = memoryClipboard();
        await store.getState().addTable("contact");
        expect(await store.getState().exportCode("typescript", clipboard)).toBe(true);
        expect(copied).toHaveLength(1);
        expect(copied[0]).toContain('create("contacts"');
        expect(saved).toEqual([]);
        expect(store.getState().problem).toBeNull();
    });

    it("refuses a plan that a run would refuse, and says so", async () => {
        const { store } = setup();
        const { clipboard, copied } = memoryClipboard();
        // An inquiry needs its customer: unbound, the run would fail on every record.
        await store.getState().addTable("new_anfrage");
        expect(await store.getState().exportCode("csharp", clipboard)).toBe(false);
        expect(copied).toEqual([]);
        expect(store.getState().problem?.code).toBe("code-blocked");
    });

    it("says so when the clipboard refuses the text", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        const refusing = { copyText: () => Promise.reject(new Error("Document is not focused.")) };
        expect(await store.getState().exportCode("javascript", refusing)).toBe(false);
        expect(store.getState().problem).toEqual({ code: "copy-failed", detail: "Document is not focused." });
    });
});

describe("plan store: code, after a refusal", () => {
    it("forgets the refusal when the next copy works", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().exportCode("javascript", { copyText: () => Promise.reject(new Error("Document is not focused.")) });
        expect(store.getState().problem?.code).toBe("copy-failed");
        expect(await store.getState().exportCode("javascript", memoryClipboard().clipboard)).toBe(true);
        expect(store.getState().problem).toBeNull();
    });
});

describe("plan store", () => {
    it("adds tables, selects the new node and knows their metadata", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().addTable("new_anfrage");
        const { scenario, selected, tables } = store.getState();
        expect(scenario.nodes.map((n) => n.table)).toEqual(["contact", "new_anfrage"]);
        expect(selected).toBe("n2");
        expect(tables.new_anfrage?.lookups.map((l) => l.column)).toContain("new_kundeid");
    });

    it("starts every session with its own seed, so run prefixes do not collide", () => {
        const seeds = new Set(Array.from({ length: 20 }, () => setup().store.getState().seed));
        expect(seeds.size).toBeGreaterThan(18);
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
        expect(store.getState().problem).toEqual({ code: "self-reference", detail: null });
        store.getState().disconnect("n2", "new_kundeid");
        expect(store.getState().scenario.edges).toEqual([]);
        expect(store.getState().problem).toBeNull();
    });

    it("sets column values and the target status from the table's metadata", async () => {
        const { store } = setup();
        await store.getState().addTable("salesorder");
        store.getState().setField("n1", "name", { kind: "pattern", pattern: "Auftrag {n}" });
        store.getState().setStatus("n1", { state: 3, reason: 100001 });
        expect(store.getState().scenario.nodes[0]).toMatchObject({
            fields: { name: { kind: "pattern", pattern: "Auftrag {n}" } },
            status: { state: 3, reason: 100001 },
        });

        store.getState().setField("n1", "ispricelocked", { kind: "fixed", value: "ja" });
        expect(store.getState().problem).toEqual({ code: "invalid-value", detail: null });
        store.getState().setStatus("n1", { state: 0, reason: 100001 });
        expect(store.getState().problem).toEqual({ code: "invalid-status", detail: null });
        expect(store.getState().scenario.nodes[0]?.status).toEqual({ state: 3, reason: 100001 });
    });

    it("refuses lookups and values while a table's metadata is missing", async () => {
        const { files } = memoryFiles();
        const fake = createFakeDataverseClient();
        const client = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: (url: string) => (url.includes("'new_anfrage'") ? Promise.reject(new Error("offline")) : fake.getJson(url)),
        };
        const store = createPlanStore(createTableDetails(client), files, en.defaults);
        await store.getState().addTable("contact");
        await store.getState().addTable("new_anfrage");
        expect(store.getState().connectAny("n2", "n1")).toBe(false);
        expect(store.getState().problem).toEqual({ code: "metadata-missing", detail: null });
        store.getState().setField("n1", "lastname", { kind: "fixed", value: "Müller" });
        expect(store.getState().problem).toBeNull();
        store.getState().setField("n2", "new_name", { kind: "fixed", value: "Anfrage" });
        expect(store.getState().problem).toEqual({ code: "metadata-missing", detail: null });
        expect(store.getState().scenario.nodes[1]?.fields).toEqual({});
    });

    it("exports the plan as a collection file named after the collection", async () => {
        const { store, saved } = setup();
        store.getState().rename("Vertrieb Q1");
        await store.getState().addTable("contact");
        await store.getState().exportCollection();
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
        await store.getState().importCollection();
        const state = store.getState();
        expect(state.name).toBe("Vertrieb");
        expect(state.scenario.nodes).toHaveLength(3);
        expect(state.tables.new_anfrage?.lookups.length).toBeGreaterThan(0);
        expect(state.selected).toBeNull();
    });

    it("keeps the current plan when the file is not a collection or the dialog is cancelled", async () => {
        const broken = setup('{"format":"postman"}');
        await broken.store.getState().addTable("contact");
        await broken.store.getState().importCollection();
        expect(broken.store.getState().problem).toMatchObject({ code: "wrong-format" });
        expect(broken.store.getState().scenario.nodes).toHaveLength(1);
        await broken.store.getState().addTable("account");
        expect(broken.store.getState().problem).toBeNull();

        const cancelled = setup(null);
        await cancelled.store.getState().addTable("contact");
        await cancelled.store.getState().importCollection();
        expect(cancelled.store.getState().problem).toBeNull();
        expect(cancelled.store.getState().scenario.nodes).toHaveLength(1);
    });

    it("reports a file that cannot be saved or opened and keeps the plan", async () => {
        const failing: FileStore = {
            saveText: () => Promise.reject(new Error("disk full")),
            openText: () => Promise.reject(new Error("access denied")),
        };
        const store = createPlanStore(createTableDetails(createFakeDataverseClient()), failing, en.defaults);
        await store.getState().addTable("contact");
        await store.getState().exportCollection();
        expect(store.getState().problem).toEqual({ code: "save-failed", detail: "disk full" });
        await store.getState().importCollection();
        expect(store.getState().problem).toEqual({ code: "open-failed", detail: "access denied" });
        expect(store.getState().scenario.nodes).toHaveLength(1);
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
        const store = createPlanStore(createTableDetails(client), files, en.defaults);
        await store.getState().addTable("contact");
        expect(store.getState().failedTables).toEqual(["contact"]);
        expect(store.getState().scenario.nodes).toHaveLength(1);
    });

    describe("default names", () => {
        const german = { collection: "Neue Sammlung", scenario: "Szenario 1" };

        it("takes the words of a new language as long as the plan still has the default name", () => {
            const { store } = setup();
            store.getState().setDefaults(german);
            expect(store.getState().name).toBe("Neue Sammlung");
            // An emptied name falls back to the default of the language now in use, and so does a new plan.
            store.getState().rename("  ");
            expect(store.getState().name).toBe("Neue Sammlung");
            store.getState().setDefaults(en.defaults);
            expect(store.getState().name).toBe("New collection");
        });

        it("keeps a name the user chose and the name of a saved collection", () => {
            const { store } = setup();
            store.getState().rename("Vertrieb");
            store.getState().setDefaults(german);
            expect(store.getState().name).toBe("Vertrieb");

            const saved = setup().store;
            saved.getState().setSource("entry-1");
            saved.getState().setDefaults(german);
            expect(saved.getState().name).toBe("New collection");
            saved.getState().reset();
            expect(saved.getState().name).toBe("Neue Sammlung");
        });
    });

    describe("language change", () => {
        const lastname = (store: ReturnType<typeof setup>["store"]) =>
            store.getState().tables.contact?.columns.find((c) => c.logicalName === "lastname")?.displayName;

        it("reads the metadata of the cards again in the new language and keeps the plan", async () => {
            const details = createTableDetails(createFakeDataverseClient(), 1031);
            const store = createPlanStore(details, memoryFiles().files, en.defaults);
            await store.getState().addTable("contact");
            expect(lastname(store)).toBe("Nachname");

            details.setLanguage(1033);
            await store.getState().refreshTables();
            expect(lastname(store)).toBe("Last Name");
            expect(store.getState().scenario.nodes).toHaveLength(1);
            expect(store.getState().failedTables).toEqual([]);
        });

        it("ignores a slow load that started in the old language", async () => {
            const inner = createFakeDataverseClient();
            let slow = true;
            const client = {
                getEnvironment: () => inner.getEnvironment(),
                getJson: async (url: string) => {
                    if (slow) await new Promise((resolve) => setTimeout(resolve, 40));
                    return inner.getJson(url);
                },
            };
            const details = createTableDetails(client, 1031);
            const store = createPlanStore(details, memoryFiles().files, en.defaults);
            const adding = store.getState().addTable("contact"); // starts in German, answers late
            details.setLanguage(1033);
            slow = false;
            await store.getState().refreshTables();
            await adding;
            expect(lastname(store)).toBe("Last Name");
        });
    });

    it("opens a lookup on a card without a target, binds it later and closes it again", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        await store.getState().addTable("new_anfrage");
        store.getState().showLookup("n2", "new_kundeid");
        store.getState().showLookup("n2", "new_kundeid");
        expect(store.getState().shownLookups).toEqual({ n2: ["new_kundeid"] });
        expect(store.getState().scenario.edges).toEqual([]);

        // A drag that is not allowed is told apart before it is dropped.
        expect(store.getState().canConnect("n2", "new_kundeid", "n1")).toBe(true);
        expect(store.getState().canConnect("n2", "new_kundeid", "n2")).toBe(false);
        expect(store.getState().canConnect("n2", "new_kundeid", "n9")).toBe(false);
        expect(store.getState().scenario.edges).toEqual([]);

        expect(store.getState().connect("n2", "new_kundeid", "n1")).toBe(true);
        expect(store.getState().shownLookups).toEqual({ n2: ["new_kundeid"] });

        // Closing a bound lookup removes its edge too.
        store.getState().hideLookup("n2", "new_kundeid");
        expect(store.getState().scenario.edges).toEqual([]);
        expect(store.getState().shownLookups).toEqual({});
    });

    it("forgets the opened lookups of a removed card and of a replaced plan", async () => {
        const { store } = setup();
        await store.getState().addTable("new_anfrage");
        store.getState().showLookup("n1", "new_kundeid");
        store.getState().remove("n1");
        expect(store.getState().shownLookups).toEqual({});

        await store.getState().addTable("new_anfrage");
        store.getState().showLookup("n2", "new_kundeid");
        await store.getState().loadPlan("Neu", { id: "s1", name: "S", nodes: [], edges: [] });
        expect(store.getState().shownLookups).toEqual({});
    });

    it("takes a column the environment does not know off a card, even without metadata", async () => {
        const { store } = setup();
        await store.getState().addTable("contact");
        const node = store.getState().scenario.nodes[0];
        if (!node) throw new Error("no card");
        await store.getState().loadPlan("Alt", {
            ...store.getState().scenario,
            nodes: [{ ...node, fields: { new_altfeld: { kind: "generated" }, lastname: { kind: "fixed", value: "Müller" } } }],
        });
        store.getState().setField("n1", "new_altfeld", null);
        expect(store.getState().scenario.nodes[0]?.fields).toEqual({ lastname: { kind: "fixed", value: "Müller" } });
        expect(store.getState().problem).toBeNull();
    });

    describe("a picked link", () => {
        async function withLink() {
            const { store } = setup();
            await store.getState().addTable("contact");
            await store.getState().addTable("new_anfrage");
            store.getState().connect("n2", "new_kundeid", "n1");
            const edge = store.getState().scenario.edges[0];
            if (!edge) throw new Error("no link");
            store.getState().selectLink({ kind: "lookup", edgeId: edge.id });
            return store;
        }

        it("is dropped when a card is picked, and removing it is one step of the history", async () => {
            const store = await withLink();
            expect(store.getState().selection).toEqual([]);
            store.getState().removeLink();
            expect(store.getState().scenario.edges).toEqual([]);
            expect(store.getState().link).toBeNull();
            store.getState().undo();
            expect(store.getState().scenario.edges).toHaveLength(1);
            store.getState().select("n1");
            expect(store.getState().link).toBeNull();
        });

        it("is dropped when another change takes the link off the plan", async () => {
            const store = await withLink();
            store.getState().hideLookup("n2", "new_kundeid");
            expect(store.getState().scenario.edges).toEqual([]);
            expect(store.getState().link).toBeNull();
        });

        it("stays picked through changes that leave it on the plan", async () => {
            const store = await withLink();
            store.getState().setCount("n2", 4);
            expect(store.getState().link).not.toBeNull();
        });
    });
});
