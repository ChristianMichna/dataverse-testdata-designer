/**
 * The library: collections the user saved in the tool outlive the window, like collections in Postman.
 * A "restart" is a second set of stores on the same preferences.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createLibraryStore } from "../../src/app/libraryStore";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { LIBRARY_LIMIT, hasUnsavedChanges, searchLibrary } from "../../src/core/library";
import { parseCollection } from "../../src/core/plan";
import type { Preferences } from "../../src/core/ports";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";

const KEY = "library";
/** Ids are unique across windows, as random ids are. */
let ids = 0;

/** One tool window: its own stores on the given preferences. Ids and times are predictable. */
function openWindow(preferences: Preferences | undefined, files = memoryFiles(), startAt = "2026-12-16T09:00:00Z") {
    const plan = createPlanStore(createTableDetails(createFakeDataverseClient()), files.files, en.defaults);
    let ticks = 0;
    const library = createLibraryStore({
        preferences,
        plan,
        files: files.files,
        defaults: en.defaults,
        now: () => new Date(Date.parse(startAt) + 60_000 * ticks++),
        newId: () => `id${String(++ids)}`,
    });
    const unsaved = () => hasUnsavedChanges(library.getState().entries, plan.getState());
    return { plan, library, files, unsaved };
}

const names = (w: ReturnType<typeof openWindow>) => w.library.getState().entries.map((e) => e.collection.name);

/** A plan with a contact card, named. */
async function draw(w: ReturnType<typeof openWindow>, name: string) {
    w.plan.getState().rename(name);
    await w.plan.getState().addTable("contact");
}

describe("library", () => {
    it("is empty before the first save", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await w.library.getState().load();
        expect(w.library.getState()).toMatchObject({ entries: [], problem: null, damaged: 0 });
    });

    it("keeps a saved collection for the next session", async () => {
        const { preferences } = memoryPreferences();
        const first = openWindow(preferences);
        await draw(first, "Vertrieb");
        expect(await first.library.getState().saveCurrent()).toBe(true);

        const second = openWindow(preferences);
        await second.library.getState().load();
        expect(names(second)).toEqual(["Vertrieb"]);
        const [entry] = second.library.getState().entries;
        expect(entry?.savedAt).toBe("2026-12-16T09:00:00.000Z");
        expect(entry?.collection.scenarios[0]?.nodes.map((n) => n.table)).toEqual(["contact"]);
    });

    it("stores the collection in the file format, so export and library agree", async () => {
        const { preferences, saved } = memoryPreferences();
        const w = openWindow(preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        await w.plan.getState().exportCollection();

        const stored = saved.get(KEY) as { collections: Array<{ collection: unknown }> };
        const fromFile = parseCollection(w.files.saved[0]?.content ?? "");
        expect(fromFile.ok && fromFile.collection).toEqual(stored.collections[0]?.collection);
    });

    it("opens a saved collection in the plan and remembers where it came from", async () => {
        const { preferences } = memoryPreferences();
        const first = openWindow(preferences);
        await draw(first, "Vertrieb");
        await first.library.getState().saveCurrent();

        const second = openWindow(preferences);
        await second.library.getState().load();
        const id = second.library.getState().entries[0]?.id ?? "";
        await second.library.getState().open(id);
        expect(second.plan.getState()).toMatchObject({ name: "Vertrieb", source: id });
        expect(second.plan.getState().scenario.nodes.map((n) => n.table)).toEqual(["contact"]);
        expect(second.plan.getState().tables).toHaveProperty("contact");
        expect(second.unsaved()).toBe(false);
    });

    it("saves changes to the same entry, not to a copy", async () => {
        const { preferences } = memoryPreferences();
        const w = openWindow(preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        expect(w.unsaved()).toBe(false);

        await w.plan.getState().addTable("account");
        expect(w.unsaved()).toBe(true);
        await w.library.getState().saveCurrent();

        const [entry, ...rest] = w.library.getState().entries;
        expect(rest).toEqual([]);
        expect(entry?.collection.scenarios[0]?.nodes).toHaveLength(2);
        expect(entry?.savedAt).toBe("2026-12-16T09:01:00.000Z");
        expect(w.unsaved()).toBe(false);
    });

    it("renaming the open collection and saving renames the entry", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        w.plan.getState().rename("Vertrieb 2027");
        expect(w.unsaved()).toBe(true);
        await w.library.getState().saveCurrent();
        expect(names(w)).toEqual(["Vertrieb 2027"]);
    });

    it("two quick saves of a new plan make one entry, not two", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        const first = w.library.getState().saveCurrent();
        const second = w.library.getState().saveCurrent();
        expect(await Promise.all([first, second])).toEqual([true, true]);
        expect(names(w)).toEqual(["Vertrieb"]);
    });

    it("opening an entry while a save is still being written does not mislabel the plan", async () => {
        const { preferences } = memoryPreferences();
        const other = openWindow(preferences);
        await draw(other, "Zweite");
        await other.library.getState().saveCurrent();
        const second = other.library.getState().entries[0]?.id ?? "";

        let release = () => {};
        let writing = () => {};
        const writeStarted = new Promise<void>((resolve) => (writing = resolve));
        const slow: Preferences = {
            get: (key) => preferences.get(key),
            set: (key, value) =>
                new Promise<void>((resolve) => {
                    release = () => resolve(preferences.set(key, value));
                    writing();
                }),
        };
        const w = openWindow(slow);
        await w.library.getState().load();
        await draw(w, "Erste");
        const saving = w.library.getState().saveCurrent();
        await writeStarted;
        const opening = w.library.getState().open(second);
        // Long enough for an open that does not wait for the save to be done.
        await new Promise((resolve) => setTimeout(resolve, 20));
        release();
        await saving;
        await opening;
        expect(w.plan.getState()).toMatchObject({ name: "Zweite", source: second });
        expect(w.unsaved()).toBe(false);
    });

    it("a slow metadata load of an opened collection does not hold up saving", async () => {
        const { preferences } = memoryPreferences();
        const seed = openWindow(preferences);
        await draw(seed, "Vertrieb");
        await seed.library.getState().saveCurrent();

        const fake = createTableDetails(createFakeDataverseClient());
        let finish = () => {};
        const slow = {
            ...fake,
            get: (table: string) => new Promise<Awaited<ReturnType<typeof fake.get>>>((resolve) => (finish = () => resolve(fake.get(table)))),
        };
        const plan = createPlanStore(slow, memoryFiles().files, en.defaults);
        const library = createLibraryStore({ preferences, plan, files: memoryFiles().files, defaults: en.defaults });
        await library.getState().load();
        const opening = library.getState().open(library.getState().entries[0]?.id ?? "");
        await expect.poll(() => plan.getState().name).toBe("Vertrieb");
        plan.getState().rename("Vertrieb neu");
        expect(await library.getState().saveCurrent()).toBe(true);
        expect(library.getState().entries[0]?.collection.name).toBe("Vertrieb neu");
        finish();
        await opening;
    });

    it("opens the stored version of an entry, not the one listed when the window started", async () => {
        const { preferences } = memoryPreferences();
        const a = openWindow(preferences);
        await draw(a, "Vertrieb");
        await a.library.getState().saveCurrent();
        const b = openWindow(preferences);
        await b.library.getState().load();
        await a.plan.getState().addTable("account");
        await a.library.getState().saveCurrent();
        await b.library.getState().open(a.library.getState().entries[0]?.id ?? "");
        expect(b.plan.getState().scenario.nodes).toHaveLength(2);
    });

    it("saves a second copy on request and lists the newest first", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        w.plan.getState().rename("Vertrieb Variante");
        await w.library.getState().saveAsNew();
        expect(names(w)).toEqual(["Vertrieb Variante", "Vertrieb"]);
        expect(w.plan.getState().source).toBe(w.library.getState().entries[0]?.id);
    });

    it("duplicates an entry without opening it", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        const id = w.library.getState().entries[0]?.id ?? "";
        await w.library.getState().duplicate(id);
        expect(names(w)).toEqual(["Vertrieb (copy)", "Vertrieb"]);
        expect(w.plan.getState().source).toBe(id);
        expect(w.library.getState().entries[0]?.collection.scenarios).toEqual(w.library.getState().entries[1]?.collection.scenarios);
    });

    it("deletes an entry; the open plan stays on the canvas as an unsaved collection", async () => {
        const { preferences, saved } = memoryPreferences();
        const w = openWindow(preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        await w.library.getState().remove(w.library.getState().entries[0]?.id ?? "");
        expect(w.library.getState().entries).toEqual([]);
        expect((saved.get(KEY) as { collections: unknown[] }).collections).toEqual([]);
        expect(w.plan.getState()).toMatchObject({ name: "Vertrieb", source: null });
        expect(w.unsaved()).toBe(true);
    });

    it("starts a new, empty collection", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        await w.library.getState().startNew();
        expect(w.plan.getState()).toMatchObject({ name: "New collection", source: null });
        expect(w.plan.getState().scenario.nodes).toEqual([]);
        expect(w.unsaved()).toBe(false);
    });

    it("an imported file is a new collection: saving never overwrites the entry that was open before", async () => {
        const { preferences } = memoryPreferences();
        const w = openWindow(preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        const original = w.library.getState().entries[0]?.id;
        const exported = memoryFiles();
        const exporter = openWindow(undefined, exported);
        await draw(exporter, "Aus Datei");
        await exporter.plan.getState().exportCollection();

        const importer = openWindow(preferences, memoryFiles(exported.saved[0]?.content ?? null));
        await importer.library.getState().load();
        await importer.library.getState().open(original ?? "");
        await importer.plan.getState().importCollection();
        expect(importer.plan.getState()).toMatchObject({ name: "Aus Datei", source: null });
        expect(importer.unsaved()).toBe(true);
        await importer.library.getState().saveCurrent();
        expect(names(importer).sort()).toEqual(["Aus Datei", "Vertrieb"]);
    });

    it("two open windows do not overwrite each other's collections", async () => {
        const { preferences } = memoryPreferences();
        const a = openWindow(preferences);
        const b = openWindow(preferences);
        await a.library.getState().load();
        await b.library.getState().load();
        await draw(a, "Aus Fenster A");
        await draw(b, "Aus Fenster B");
        await a.library.getState().saveCurrent();
        await b.library.getState().saveCurrent();

        expect(names(b).sort()).toEqual(["Aus Fenster A", "Aus Fenster B"]);
        const c = openWindow(preferences);
        await c.library.getState().load();
        expect(names(c).sort()).toEqual(["Aus Fenster A", "Aus Fenster B"]);
    });

    it("a window sees collections another window saved after it loaded, when it loads again", async () => {
        const { preferences } = memoryPreferences();
        const a = openWindow(preferences);
        const b = openWindow(preferences);
        await a.library.getState().load();
        await draw(b, "Von B");
        await b.library.getState().saveCurrent();
        await a.library.getState().load();
        expect(names(a)).toEqual(["Von B"]);
    });

    describe("damaged data", () => {
        it("skips a damaged entry, counts it and keeps it when other entries change", async () => {
            const w0 = openWindow(memoryPreferences().preferences);
            await draw(w0, "Gut");
            await w0.library.getState().saveCurrent();
            const good = w0.library.getState().entries[0];
            const broken = {
                id: "kaputt",
                savedAt: "2026-01-01T00:00:00Z",
                collection: { format: "tdg-collection", version: 1, name: "X", scenarios: "nope" },
            };
            const { preferences, saved } = memoryPreferences({ [KEY]: { version: 1, collections: [broken, good] } });

            const w = openWindow(preferences);
            await w.library.getState().load();
            expect(names(w)).toEqual(["Gut"]);
            expect(w.library.getState().damaged).toBe(1);

            await draw(w, "Neu");
            await w.library.getState().saveCurrent();
            const stored = saved.get(KEY) as { collections: Array<{ id: string }> };
            expect(stored.collections.map((c) => c.id)).toContain("kaputt");
            expect(stored.collections).toHaveLength(3);
        });

        it.each([
            ["a string", "oops"],
            ["a newer version", { version: 2, collections: [] }],
            ["no list", { version: 1 }],
        ])("never overwrites a library that cannot be read (%s)", async (_, value) => {
            const { preferences, saved } = memoryPreferences({ [KEY]: value });
            const w = openWindow(preferences);
            await w.library.getState().load();
            expect(w.library.getState().problem?.code).toBe("load-failed");
            await draw(w, "Neu");
            expect(await w.library.getState().saveCurrent()).toBe(false);
            expect(saved.get(KEY)).toEqual(value);
            expect(w.library.getState().problem?.code).toBe("load-failed");
        });

        it("keeps a second entry with the same id untouched instead of merging it", async () => {
            const w0 = openWindow(memoryPreferences().preferences);
            await draw(w0, "Vertrieb");
            await w0.library.getState().saveCurrent();
            const entry = w0.library.getState().entries[0];
            const { preferences, saved } = memoryPreferences({
                [KEY]: { version: 1, collections: [entry, { ...entry, collection: { ...entry?.collection, name: "Zweite" } }] },
            });
            const w = openWindow(preferences);
            await w.library.getState().load();
            expect(names(w)).toEqual(["Vertrieb"]);
            expect(w.library.getState().damaged).toBe(1);
            await w.library.getState().remove(entry?.id ?? "");
            expect((saved.get(KEY) as { collections: Array<{ collection: { name: string } }> }).collections.map((c) => c.collection.name)).toEqual(["Zweite"]);
        });

        it("does not save when the host cannot read the library", async () => {
            const { preferences, saved } = memoryPreferences();
            const failing: Preferences = { get: () => Promise.reject(new Error("settings offline")), set: (key, value) => preferences.set(key, value) };
            const w = openWindow(failing);
            await draw(w, "Neu");
            expect(await w.library.getState().saveCurrent()).toBe(false);
            expect(w.library.getState().problem).toMatchObject({ code: "load-failed", detail: "settings offline" });
            expect(saved.size).toBe(0);
        });
    });

    it("reports a failed write and keeps the collection on the canvas", async () => {
        const { preferences } = memoryPreferences();
        const w = openWindow({ get: (key) => preferences.get(key), set: () => Promise.reject(new Error("disk full")) });
        await draw(w, "Vertrieb");
        expect(await w.library.getState().saveCurrent()).toBe(false);
        expect(w.library.getState().problem).toMatchObject({ code: "save-failed", detail: "disk full" });
        expect(w.library.getState().entries).toEqual([]);
        expect(w.plan.getState()).toMatchObject({ name: "Vertrieb", source: null });
        expect(w.unsaved()).toBe(true);
    });

    it("refuses to save beyond the limit and says so", async () => {
        const { preferences } = memoryPreferences();
        const w = openWindow(preferences);
        await draw(w, "Eine");
        for (let i = 0; i < LIBRARY_LIMIT; i++) {
            w.plan.getState().rename(`Collection ${String(i)}`);
            expect(await w.library.getState().saveAsNew()).toBe(true);
        }
        w.plan.getState().rename("Eine zu viel");
        expect(await w.library.getState().saveAsNew()).toBe(false);
        expect(w.library.getState().problem?.code).toBe("library-full");
        expect(w.library.getState().entries).toHaveLength(LIBRARY_LIMIT);
        // Changing an existing entry is still allowed.
        w.plan.getState().rename("Collection 0 neu");
        w.plan.getState().setSource(w.library.getState().entries.at(-1)?.id ?? null);
        expect(await w.library.getState().saveCurrent()).toBe(true);
    });

    it("lasts only for this session when the host has no preferences, and says nothing is wrong", async () => {
        const w = openWindow(undefined);
        await draw(w, "Vertrieb");
        expect(await w.library.getState().saveCurrent()).toBe(true);
        expect(names(w)).toEqual(["Vertrieb"]);
    });
});

describe("unsaved changes", () => {
    it("an empty new plan has none; a drawn plan without entry has", async () => {
        const w = openWindow(memoryPreferences().preferences);
        expect(w.unsaved()).toBe(false);
        await w.plan.getState().addTable("contact");
        expect(w.unsaved()).toBe(true);
    });

    it("moving a card counts, selecting does not", async () => {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb");
        await w.library.getState().saveCurrent();
        w.plan.getState().select("n1");
        expect(w.unsaved()).toBe(false);
        w.plan.getState().move("n1", { x: 500, y: 500 });
        expect(w.unsaved()).toBe(true);
    });
});

describe("search", () => {
    async function filled() {
        const w = openWindow(memoryPreferences().preferences);
        await draw(w, "Vertrieb Kunden");
        await w.plan.getState().addTable("new_anfrage");
        w.plan.getState().setAlias("n2", "Offene Anfrage");
        await w.library.getState().saveCurrent();
        await w.library.getState().startNew();
        await draw(w, "Support");
        await w.library.getState().saveCurrent();
        return w.library.getState().entries;
    }

    it("finds collections by name, table and alias, ignoring case", async () => {
        const entries = await filled();
        const find = (q: string) => searchLibrary(entries, q).map((e) => e.collection.name);
        expect(find("vertrieb")).toEqual(["Vertrieb Kunden"]);
        expect(find("new_anfrage")).toEqual(["Vertrieb Kunden"]);
        expect(find("offene")).toEqual(["Vertrieb Kunden"]);
        expect(find("contact").sort()).toEqual(["Support", "Vertrieb Kunden"]);
        expect(find("  ")).toHaveLength(2);
        expect(find("gibt es nicht")).toEqual([]);
    });
});
