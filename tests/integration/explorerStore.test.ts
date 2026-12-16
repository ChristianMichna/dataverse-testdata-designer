/**
 * The explorer store against the fake environment: load states and overlapping loads.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { createExplorerStore } from "../../src/app/explorerStore";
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
        const second = store.getState().load();
        await flush();
        expect(pending).toHaveLength(2);

        pending[1]?.(); // the latest load answers first ...
        await second;
        store.setState({ catalog: [] }); // ... a marker, so an overwrite by the older load would show
        pending[0]?.(); // ... then the stale one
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
