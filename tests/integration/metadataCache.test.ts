/**
 * The saved copy of the metadata: a new window shows the tables and the columns it saw last time at once
 * and replaces them with what Dataverse answers. Run against the fake environment with preferences in memory.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import { createExplorerStore } from "../../src/app/explorerStore";
import { createMetadataCache, MAX_STORED_TABLES } from "../../src/app/metadataCache";
import { createTableDetails } from "../../src/app/tableDetails";
import type { DataverseClient, Preferences } from "../../src/core/ports";
import { memoryPreferences } from "../support/memoryPreferences";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A client whose answers wait until `release()`, so the state before Dataverse answers can be looked at. */
function slowClient(fake = createFakeDataverseClient()) {
    const waiting: Array<() => void> = [];
    const client: DataverseClient = {
        getEnvironment: () => fake.getEnvironment(),
        getJson: (url) => new Promise((resolve, reject) => waiting.push(() => void fake.getJson(url).then(resolve, reject))),
    };
    const release = async () => {
        await flush(); // let the window get as far as asking
        while (waiting.length) {
            waiting.splice(0).forEach((answer) => answer());
            await flush();
        }
    };
    return { client, release, requests: () => waiting.length };
}

function windowOn(client: DataverseClient, preferences: Preferences, languageCode?: number) {
    const cache = createMetadataCache(preferences);
    const details = createTableDetails(client, languageCode);
    const explorer = createExplorerStore(client, details, cache);
    return { explorer, details, cache };
}

/** A window that has loaded the catalog and opened the given tables, with its saved copy written. */
async function firstVisit(preferences: Preferences, ...tables: string[]) {
    const first = windowOn(createFakeDataverseClient(), preferences);
    await first.explorer.getState().load();
    for (const table of tables) await first.explorer.getState().select(table);
    await first.cache.flush();
    return first;
}

describe("saved metadata", () => {
    it("shows the tables of the last visit before Dataverse answers, then the fresh ones", async () => {
        const { preferences, saved } = memoryPreferences();
        const before = await firstVisit(preferences);
        const catalog = before.explorer.getState().catalog;
        expect(saved.size).toBe(1);

        const slow = slowClient();
        const second = windowOn(slow.client, preferences);
        const loading = second.explorer.getState().load();
        await flush();
        expect(second.explorer.getState()).toMatchObject({ status: "ready", catalog });

        await slow.release();
        await loading;
        expect(second.explorer.getState().catalog).toEqual(catalog);
    });

    it("shows an opened table from the saved copy at once and replaces it with the fresh answer", async () => {
        const { preferences, saved } = memoryPreferences();
        await firstVisit(preferences, "contact");
        // Somebody renamed a column since: the saved copy is out of date.
        const [key, value] = [...saved.entries()][0] ?? [];
        const stale = structuredClone(value) as { tables: Record<string, { detail: { columns: Array<{ logicalName: string; displayName: string }> } }> };
        const column = stale.tables.contact?.detail.columns.find((c) => c.logicalName === "firstname");
        if (!column) throw new Error("the demo contact has no firstname column");
        const freshName = column.displayName;
        column.displayName = "Old name";
        saved.set(key ?? "", stale);

        const slow = slowClient();
        const second = windowOn(slow.client, preferences);
        const loading = second.explorer.getState().load();
        await slow.release();
        await loading;

        const picking = second.explorer.getState().select("contact");
        await flush();
        const shown = () => {
            const detail = second.explorer.getState().detail;
            if (detail.status !== "ready") throw new Error(`the table is ${detail.status}, not ready`);
            return detail.data.columns.find((c) => c.logicalName === "firstname")?.displayName;
        };
        expect(shown()).toBe("Old name"); // the saved copy, while the 18 requests are on their way
        await slow.release();
        await picking;
        expect(shown()).toBe(freshName);
    });

    it("keeps the saved copy of each environment and language apart", async () => {
        const { preferences } = memoryPreferences();
        await firstVisit(preferences, "contact");

        const otherEnvironment = createFakeDataverseClient({ ...demoEnvironment, environment: { name: "Other", url: "https://other.example.invalid" } });
        const slow = slowClient(otherEnvironment);
        const other = windowOn(slow.client, preferences);
        void other.explorer.getState().load();
        await flush();
        expect(other.explorer.getState().status).toBe("loading");

        const german = windowOn(slowClient().client, preferences, 1031);
        void german.explorer.getState().load();
        await flush();
        expect(german.explorer.getState().status).toBe("loading");
    });

    it("keeps showing the saved tables when Dataverse cannot be reached", async () => {
        const { preferences } = memoryPreferences();
        const before = await firstVisit(preferences);
        const fake = createFakeDataverseClient();
        const offline: DataverseClient = { getEnvironment: () => fake.getEnvironment(), getJson: () => Promise.reject(new Error("offline")) };
        const second = windowOn(offline, preferences);
        await second.explorer.getState().load();
        expect(second.explorer.getState()).toMatchObject({ status: "ready", catalog: before.explorer.getState().catalog });
    });

    it("keeps showing a saved table when its refresh fails", async () => {
        const { preferences } = memoryPreferences();
        const before = await firstVisit(preferences, "contact");
        const fake = createFakeDataverseClient();
        const flaky: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: (url) => (url.includes("(LogicalName=") ? Promise.reject(new Error("offline")) : fake.getJson(url)),
        };
        const second = windowOn(flaky, preferences);
        await second.explorer.getState().load();
        await second.explorer.getState().select("contact");
        expect(second.explorer.getState().detail).toMatchObject({ status: "ready", table: "contact", data: before.details.peek("contact") });
    });

    it("lets a flush wait for a save that is already on its way", async () => {
        let finish: () => void = () => undefined;
        const writes: unknown[] = [];
        const slowWrite: Preferences = {
            get: () => Promise.resolve(undefined),
            set: (_key, value) => new Promise<void>((resolve) => (finish = () => (writes.push(value), resolve()))),
        };
        const cache = createMetadataCache(slowWrite, { saveDelayMs: 0 });
        const session = await cache.open({ environmentUrl: "https://contoso-dev.crm4.dynamics.com", languageCode: undefined });
        session.putCatalog([]);
        await flush(); // the timer has fired and the host has the write
        let flushed = false;
        const flushing = cache.flush().then(() => (flushed = true));
        await flush();
        expect(flushed).toBe(false);
        finish();
        await flushing;
        expect(writes).toHaveLength(1);
    });

    it("still reports an unreachable Dataverse when there is no saved copy", async () => {
        const fake = createFakeDataverseClient();
        const offline: DataverseClient = { getEnvironment: () => fake.getEnvironment(), getJson: () => Promise.reject(new Error("offline")) };
        const only = windowOn(offline, memoryPreferences().preferences);
        await only.explorer.getState().load();
        expect(only.explorer.getState()).toMatchObject({ status: "error", error: "offline" });
    });

    it.each([
        ["from another version of the tool", { version: 0, catalog: [], tables: {} }],
        ["that is not metadata", "garbage"],
        ["with a broken catalog", { version: 1, catalog: [{ nonsense: true }], tables: {} }],
    ])("ignores a saved copy %s", async (_name, value) => {
        const { preferences, saved } = memoryPreferences();
        await firstVisit(preferences);
        saved.set([...saved.keys()][0] ?? "", value);
        const slow = slowClient();
        const second = windowOn(slow.client, preferences);
        const loading = second.explorer.getState().load();
        await flush();
        expect(second.explorer.getState().status).toBe("loading");
        await slow.release();
        await loading;
        expect(second.explorer.getState().status).toBe("ready");
    });

    it("does not show a saved table that lacks what the explorer reads", async () => {
        const { preferences, saved } = memoryPreferences();
        await firstVisit(preferences, "contact");
        const key = [...saved.keys()][0] ?? "";
        saved.set(key, { version: 1, tables: { contact: { usedAt: 1, detail: { table: {}, columns: [] } } } });
        const slow = slowClient();
        const second = windowOn(slow.client, preferences);
        const loading = second.explorer.getState().load();
        await slow.release();
        await loading;
        const picking = second.explorer.getState().select("contact");
        await flush();
        expect(second.explorer.getState().detail.status).toBe("loading");
        await slow.release();
        await picking;
    });

    it("works when the host cannot read or write settings", async () => {
        const broken: Preferences = {
            get: () => {
                throw new Error("no settings in this host");
            },
            set: () => Promise.reject(new Error("settings are read-only")),
        };
        const only = windowOn(createFakeDataverseClient(), broken);
        await only.explorer.getState().load();
        await only.explorer.getState().select("contact");
        await only.cache.flush();
        expect(only.explorer.getState()).toMatchObject({ status: "ready", detail: { status: "ready", table: "contact" } });
    });

    it("saves only the most recently used tables", async () => {
        const { preferences, saved } = memoryPreferences();
        const before = await firstVisit(preferences, "contact");
        const detail = before.details.peek("contact");
        if (!detail) throw new Error("contact was not loaded");
        const session = await before.cache.open({ environmentUrl: "https://contoso-dev.crm4.dynamics.com", languageCode: undefined });
        for (let i = 0; i < MAX_STORED_TABLES + 5; i++) session.putTable(`table${i}`, detail);
        await before.cache.flush();
        const stored = (saved.get([...saved.keys()][0] ?? "") as { tables: Record<string, unknown> }).tables;
        expect(Object.keys(stored)).toHaveLength(MAX_STORED_TABLES);
        expect(stored).toHaveProperty(`table${MAX_STORED_TABLES + 4}`);
        expect(stored).not.toHaveProperty("contact");
        expect(stored).not.toHaveProperty("table0");
    });
});
