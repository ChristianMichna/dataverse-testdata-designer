/**
 * The explorer store against the fake environment: load states and overlapping loads.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { createExplorerStore, tableCounts, visibleTables } from "../../src/app/explorerStore";
import type { DataverseClient } from "../../src/core/ports";

/** A client whose catalog responses are released by hand, in any order. */
function controllableClient() {
    const fake = createFakeDataverseClient();
    const pending: Array<() => void> = [];
    const client: DataverseClient = {
        getEnvironment: () => fake.getEnvironment(),
        getJson: (url) => new Promise((resolve, reject) => pending.push(() => void fake.getJson(url).then(resolve, reject))),
    };
    return { client, pending };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("explorer store", () => {
    it("loads the environment and its catalog", async () => {
        const store = createExplorerStore(createFakeDataverseClient());
        await store.getState().load();
        expect(store.getState()).toMatchObject({ status: "ready", environment: { name: "Contoso DEV (Demo)" } });
        expect(store.getState().catalog.length).toBeGreaterThan(10);
    });

    it("reports a missing connection without querying metadata", async () => {
        const client = createFakeDataverseClient({ ...demoEnvironment, environment: null });
        const store = createExplorerStore(client);
        await store.getState().load();
        expect(store.getState().status).toBe("disconnected");
        expect(client.requests).toEqual([]);
    });

    it("keeps the result of the latest load when an older one answers last", async () => {
        const { client, pending } = controllableClient();
        const store = createExplorerStore(client);
        const first = store.getState().load();
        await flush();
        const firstRequests = pending.splice(0); // whatever the first load asked for, however many requests that is
        const second = store.getState().load();
        await flush();
        const secondRequests = pending.splice(0);
        expect(firstRequests.length).toBeGreaterThan(0);
        expect(secondRequests.length).toBeGreaterThan(0);

        secondRequests.forEach((answer) => answer()); // the latest load answers first ...
        await second;
        store.setState({ catalog: [] }); // ... a marker, so an overwrite by the older load would show
        firstRequests.forEach((answer) => answer()); // ... then the stale one
        await first;
        expect(store.getState().catalog).toEqual([]);
        expect(store.getState().status).toBe("ready");
    });
});

describe("table selection", () => {
    it("loads the picked table once and serves it from the cache afterwards", async () => {
        const client = createFakeDataverseClient();
        const store = createExplorerStore(client);
        await store.getState().load();
        await store.getState().select("contact");
        await store.getState().select("account");
        expect(store.getState().detail).toMatchObject({ status: "ready", table: "account" });
        const before = client.requests.length;
        await store.getState().select("contact");
        expect(store.getState().detail).toMatchObject({ status: "ready", table: "contact" });
        expect(client.requests.length).toBe(before);
    });

    it("shows the table picked last when an earlier pick answers later", async () => {
        const fake = createFakeDataverseClient();
        let releaseContact!: () => void;
        const contactGate = new Promise<void>((resolve) => (releaseContact = resolve));
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (url.includes("LogicalName='contact'")) await contactGate;
                return fake.getJson(url);
            },
        };
        const store = createExplorerStore(client);
        await store.getState().load();
        const slow = store.getState().select("contact");
        await store.getState().select("account");
        releaseContact();
        await slow;
        expect(store.getState().detail).toMatchObject({ status: "ready", table: "account" });
    });

    it("drops a pick that answers after the environment was reloaded", async () => {
        const fake = createFakeDataverseClient();
        let releaseContact!: () => void;
        const contactGate = new Promise<void>((resolve) => (releaseContact = resolve));
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (url.includes("LogicalName='contact'")) await contactGate;
                return fake.getJson(url);
            },
        };
        const store = createExplorerStore(client);
        await store.getState().load();
        const slow = store.getState().select("contact");
        await store.getState().load();
        releaseContact();
        await slow;
        expect(store.getState().detail).toEqual({ status: "idle", table: null });
    });

    it("starts every picked table with an empty column search", async () => {
        const store = createExplorerStore(createFakeDataverseClient());
        await store.getState().load();
        await store.getState().select("contact");
        store.getState().setColumnQuery("vermittler");
        store.getState().setColumnFilter("lookups");
        await store.getState().select("new_anfrage");
        expect(store.getState()).toMatchObject({ columnQuery: "", columnFilter: "all" });
    });
});

describe("solution filter", () => {
    const solutionId = (store: ReturnType<typeof createExplorerStore>, uniqueName: string) => {
        const found = store.getState().solutions.find((s) => s.uniqueName === uniqueName);
        if (!found) throw new Error(`solution ${uniqueName} missing`);
        return found.id;
    };
    const listed = (store: ReturnType<typeof createExplorerStore>) => visibleTables(store.getState()).map((t) => t.logicalName);

    it("loads the solutions with the catalog and starts without a filter", async () => {
        const store = createExplorerStore(createFakeDataverseClient());
        await store.getState().load();
        expect(store.getState().solutions.map((s) => s.uniqueName)).toContain("new_anfragen");
        expect(store.getState().solution).toBeNull();
        expect(listed(store)).toContain("contact");
    });

    it("narrows the list and the counts to the tables of the picked solution, and back", async () => {
        const store = createExplorerStore(createFakeDataverseClient());
        await store.getState().load();
        await store.getState().setSolution(solutionId(store, "new_anfragen"));
        // The intersect table of the solution stays hidden, like everywhere else.
        expect(listed(store).sort()).toEqual(["account", "new_anfrage", "new_kampagnenkanal"]);
        expect(tableCounts(store.getState())).toEqual({ all: 3, custom: 2 });
        store.getState().setFilter("custom");
        expect(listed(store).sort()).toEqual(["new_anfrage", "new_kampagnenkanal"]);
        store.getState().setQuery("anfr");
        expect(listed(store)).toEqual(["new_anfrage"]);
        await store.getState().setSolution(null);
        store.getState().setQuery("");
        store.getState().setFilter("all");
        expect(listed(store)).toContain("contact");
    });

    it("asks for the components of a solution only once", async () => {
        const client = createFakeDataverseClient();
        const store = createExplorerStore(client);
        await store.getState().load();
        const a = solutionId(store, "new_anfragen");
        await store.getState().setSolution(a);
        await store.getState().setSolution(null);
        const before = client.requests.length;
        await store.getState().setSolution(a);
        expect(client.requests.length).toBe(before);
        expect(store.getState().solution).toMatchObject({ id: a, status: "ready" });
    });

    it("reports a solution whose tables could not be loaded and retries on the next pick", async () => {
        const fake = createFakeDataverseClient();
        let fail = true;
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (fail && url.startsWith("solutioncomponents")) throw new Error("Zugriff verweigert");
                return fake.getJson(url);
            },
        };
        const store = createExplorerStore(client);
        await store.getState().load();
        const a = solutionId(store, "new_anfragen");
        await store.getState().setSolution(a);
        expect(store.getState().solution).toEqual({ id: a, status: "error", error: "Zugriff verweigert" });
        fail = false;
        await store.getState().setSolution(a);
        expect(store.getState().solution).toMatchObject({ id: a, status: "ready" });
    });

    it("still lists every table when the solutions themselves cannot be loaded", async () => {
        const fake = createFakeDataverseClient();
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (url.startsWith("solutions")) throw new Error("Zugriff verweigert");
                return fake.getJson(url);
            },
        };
        const store = createExplorerStore(client);
        await store.getState().load();
        expect(store.getState()).toMatchObject({ status: "ready", solutions: [], solutionsError: "Zugriff verweigert" });
        expect(listed(store)).toContain("contact");
    });

    it("shows the solution picked last when an earlier pick answers later", async () => {
        const fake = createFakeDataverseClient();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        let slowId = "";
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (slowId && url.includes(slowId)) await gate;
                return fake.getJson(url);
            },
        };
        const store = createExplorerStore(client);
        await store.getState().load();
        slowId = solutionId(store, "new_anfragen");
        const slow = store.getState().setSolution(slowId);
        await store.getState().setSolution(solutionId(store, "new_kampagnen"));
        release();
        await slow;
        expect(listed(store)).toEqual(["new_kampagnenkanal"]);
    });

    it("drops the filter when the environment is reloaded", async () => {
        const store = createExplorerStore(createFakeDataverseClient());
        await store.getState().load();
        await store.getState().setSolution(solutionId(store, "new_anfragen"));
        await store.getState().load();
        expect(store.getState().solution).toBeNull();
    });

    /** A client that holds back the components of one solution until released. */
    function gatedClient() {
        const fake = createFakeDataverseClient();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        let gatedId = "";
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (gatedId && url.startsWith("solutioncomponents") && url.includes(gatedId)) await gate;
                return fake.getJson(url);
            },
        };
        return { client, release, gate: (id: string) => (gatedId = id) };
    }

    it("drops a solution that answers after the environment was reloaded", async () => {
        const { client, release, gate } = gatedClient();
        const store = createExplorerStore(client);
        await store.getState().load();
        const a = solutionId(store, "new_anfragen");
        gate(a);
        const slow = store.getState().setSolution(a);
        await store.getState().load();
        release();
        await slow;
        expect(store.getState().solution).toBeNull();
        expect(listed(store)).toContain("contact");
    });

    it("drops a solution that answers after the user went back to all tables", async () => {
        const { client, release, gate } = gatedClient();
        const store = createExplorerStore(client);
        await store.getState().load();
        const a = solutionId(store, "new_anfragen");
        gate(a);
        const slow = store.getState().setSolution(a);
        await store.getState().setSolution(null);
        release();
        await slow;
        expect(store.getState().solution).toBeNull();
    });

    it("counts no tables while a solution loads or failed, instead of the unfiltered numbers", async () => {
        const { client, release, gate } = gatedClient();
        const store = createExplorerStore(client);
        await store.getState().load();
        const a = solutionId(store, "new_anfragen");
        gate(a);
        const pending = store.getState().setSolution(a);
        expect(tableCounts(store.getState())).toEqual({ all: 0, custom: 0 });
        release();
        await pending;
        expect(tableCounts(store.getState())).toEqual({ all: 3, custom: 2 });
    });
});
