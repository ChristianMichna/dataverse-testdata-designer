/**
 * The "Collections" tab: the collections the user saved, kept across restarts of the tool.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Preferences } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";

async function setup(preferences: Preferences = memoryPreferences().preferences, files = memoryFiles()) {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={files.files}
            clipboard={memoryClipboard().clipboard}
            preferences={preferences}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    const canvas = () => screen.getByRole("main", { name: "Plan" });
    const add = async (name: string) => {
        await user.click(await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen` }));
        await within(canvas()).findByRole("group", { name: new RegExp(`^Karte ${name}`) });
    };
    const rename = async (name: string) => {
        const input = screen.getByRole("textbox", { name: "Name der Collection" });
        await user.clear(input);
        await user.type(input, `${name}{Enter}`);
    };
    const openTab = () => user.click(screen.getByRole("tab", { name: /^Collections/ }));
    const entries = () => {
        const list = screen.getByRole("list", { name: "Gespeicherte Collections" });
        return within(list)
            .getAllByRole("listitem")
            .filter((item) => item.parentElement === list);
    };
    const entry = (name: string) => within(screen.getByRole("list", { name: "Gespeicherte Collections" })).getByRole("listitem", { name: name });
    return { user, add, rename, openTab, entries, entry, canvas };
}

describe("collections tab", () => {
    it("tells that nothing is saved yet and how to save", async () => {
        const { openTab } = await setup();
        await openTab();
        expect(await screen.findByText("Noch keine Collection gespeichert.")).toBeTruthy();
        expect(screen.queryByRole("list", { name: "Gespeicherte Collections" })).toBeNull();
    });

    it("saves from the plan bar and shows the collection in the tab", async () => {
        const { user, add, rename, openTab, entry } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        expect(screen.getByText("Ungespeicherte Änderungen")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();

        expect(await screen.findByRole("tab", { name: /^Collections\s*1$/ })).toBeTruthy();
        expect(within(entry("Vertrieb")).getByText(/1 Karte/)).toBeTruthy();
        expect(screen.queryByText("Ungespeicherte Änderungen")).toBeNull();
    });

    it("saves with Ctrl+S", async () => {
        const { user, add, rename, openTab, entries } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await user.keyboard("{Control>}s{/Control}");
        await openTab();
        expect(await screen.findByRole("list", { name: "Gespeicherte Collections" })).toBeTruthy();
        expect(entries()).toHaveLength(1);
    });

    it("is still there after a restart and opens on the canvas", async () => {
        const { preferences } = memoryPreferences();
        const first = await setup(preferences);
        await first.add("Kontakt");
        await first.rename("Vertrieb");
        await first.user.click(screen.getByRole("button", { name: "Speichern" }));
        await screen.findByRole("button", { name: "Speichern" });
        document.body.innerHTML = "";

        const second = await setup(preferences);
        expect(within(second.canvas()).queryByRole("group", { name: /^Karte/ })).toBeNull();
        await second.openTab();
        await second.user.click(await within(await screen.findByRole("listitem", { name: "Vertrieb" })).findByRole("button", { name: "Öffnen" }));
        expect(await within(second.canvas()).findByRole("group", { name: /^Karte Kontakt/ })).toBeTruthy();
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Vertrieb");
    });

    it("asks before opening another collection over unsaved changes", async () => {
        const { user, add, rename, openTab, entry, canvas } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await add("Firma");
        await rename("Support");

        await user.click(within(await screen.findByRole("listitem", { name: "Vertrieb" })).getByRole("button", { name: "Öffnen" }));
        expect(screen.getByText("Ungespeicherte Änderungen gehen verloren.")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Abbrechen" }));
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Support");

        await user.click(within(entry("Vertrieb")).getByRole("button", { name: "Öffnen" }));
        await user.click(screen.getByRole("button", { name: "Verwerfen und öffnen" }));
        expect(await within(canvas()).findByRole("group", { name: /^Karte Kontakt/ })).toBeTruthy();
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Vertrieb");
    });

    it("asks before starting a new collection over unsaved work and keeps the plan on cancel", async () => {
        const { user, add, rename, openTab, canvas } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await openTab();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        expect(screen.getByText("Ungespeicherte Änderungen gehen verloren.")).toBeTruthy();
        // Focus went to the safe choice instead of falling back to the page.
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Abbrechen" }));
        await user.click(screen.getByRole("button", { name: "Abbrechen" }));
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Neue Collection" }));
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Vertrieb");

        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await user.click(screen.getByRole("button", { name: "Verwerfen und neu beginnen" }));
        expect(within(canvas()).queryByRole("group", { name: /^Karte/ })).toBeNull();
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Neue Collection");
    });

    it("offers to save first when starting a new collection over unsaved work", async () => {
        const { user, add, rename, openTab, canvas, entry } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await openTab();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await user.click(screen.getByRole("button", { name: "Speichern und neu beginnen" }));

        expect(within(canvas()).queryByRole("group", { name: /^Karte/ })).toBeNull();
        expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" }).value).toBe("Neue Collection");
        expect(entry("Vertrieb")).toBeTruthy();
    });

    it("offers to save first when opening another collection over unsaved changes", async () => {
        const { user, add, rename, openTab, entry, canvas } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await add("Firma");
        await rename("Support");

        await user.click(within(await screen.findByRole("listitem", { name: "Vertrieb" })).getByRole("button", { name: "Öffnen" }));
        await user.click(screen.getByRole("button", { name: "Speichern und öffnen" }));
        expect(await within(canvas()).findByRole("group", { name: /^Karte Kontakt/ })).toBeTruthy();
        // The plan that was open was kept in the library before it was replaced.
        expect(entry("Support")).toBeTruthy();
    });

    it("saves the name that is still being typed when Ctrl+S is pressed", async () => {
        const { user, add, openTab } = await setup();
        await add("Kontakt");
        const input = screen.getByRole("textbox", { name: "Name der Collection" });
        await user.clear(input);
        await user.type(input, "Noch im Feld");
        await user.keyboard("{Control>}s{/Control}");
        await openTab();
        expect(await screen.findByRole("listitem", { name: "Noch im Feld" })).toBeTruthy();
    });

    it("keeps keyboard focus in the list when deleting", async () => {
        const { user, add, rename, openTab, entry } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(within(await screen.findByRole("listitem", { name: "Vertrieb" })).getByRole("button", { name: "Löschen" }));
        expect(document.activeElement).toBe(within(entry("Vertrieb")).getByRole("button", { name: "Abbrechen" }));
        await user.click(within(entry("Vertrieb")).getByRole("button", { name: "Endgültig löschen" }));
        expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Collections durchsuchen" }));
    });

    it("duplicates, searches and deletes after a confirmation", async () => {
        const { user, add, rename, openTab, entries, entry } = await setup();
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(await within(await screen.findByRole("listitem", { name: "Vertrieb" })).findByRole("button", { name: "Duplizieren" }));
        expect(await screen.findByRole("listitem", { name: "Vertrieb (Kopie)" })).toBeTruthy();

        await user.type(screen.getByRole("searchbox", { name: "Collections durchsuchen" }), "kopie");
        expect(entries().map((e) => e.getAttribute("aria-label"))).toEqual(["Vertrieb (Kopie)"]);
        await user.clear(screen.getByRole("searchbox", { name: "Collections durchsuchen" }));
        await user.type(screen.getByRole("searchbox", { name: "Collections durchsuchen" }), "gibt es nicht");
        expect(screen.getByText("Keine Collection passt zur Suche.")).toBeTruthy();
        await user.clear(screen.getByRole("searchbox", { name: "Collections durchsuchen" }));

        await user.click(within(entry("Vertrieb (Kopie)")).getByRole("button", { name: "Löschen" }));
        expect(entries()).toHaveLength(2);
        await user.click(within(entry("Vertrieb (Kopie)")).getByRole("button", { name: "Endgültig löschen" }));
        expect(entries().map((e) => e.getAttribute("aria-label"))).toEqual(["Vertrieb"]);
    });

    it("exports an entry as a file", async () => {
        const files = memoryFiles();
        const { user, add, rename, openTab, entry } = await setup(memoryPreferences().preferences, files);
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(within(await screen.findByRole("listitem", { name: "Vertrieb" })).getByRole("button", { name: "Exportieren" }));
        expect(files.saved.map((f) => f.name)).toEqual(["Vertrieb.tdg.json"]);
        expect(entry("Vertrieb")).toBeTruthy();
    });

    it("says when saving did not work", async () => {
        const { preferences } = memoryPreferences();
        const { user, add, rename } = await setup({ get: (key) => preferences.get(key), set: () => Promise.reject(new Error("disk full")) });
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/Speichern in der Bibliothek ist fehlgeschlagen/);
        expect(screen.getByText("Ungespeicherte Änderungen")).toBeTruthy();
    });

    it("tells about a library it cannot read only once the tab is opened, and keeps saving off", async () => {
        const unreadable: Preferences = { get: () => Promise.reject(new Error("Gesperrt")), set: () => Promise.resolve() };
        const { user, add, openTab } = await setup(unreadable);
        await add("Kontakt");
        expect(screen.queryByRole("alert")).toBeNull();
        await openTab();
        expect((await screen.findByRole("alert")).textContent).toMatch(/konnten nicht gelesen werden.*Gesperrt/);
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/konnten nicht gelesen werden/);
    });

    it("asks before an import replaces unsaved work, and imports straight away when nothing is lost", async () => {
        const golden = readFileSync(resolve("tests/golden/collection.v1.json"), "utf8");
        const { user, add, rename } = await setup(memoryPreferences().preferences, memoryFiles(golden));
        const nameField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" });
        await add("Kontakt");
        await rename("Mein Entwurf");
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        expect(screen.getByRole("dialog", { name: "Plan ersetzen?" })).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Abbrechen" }));
        await user.click(screen.getByRole("button", { name: "Abbrechen" }));
        expect(nameField().value).toBe("Mein Entwurf");

        // Saved, the plan is safe: no question.
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await vi.waitFor(() => expect(nameField().value).toBe("Vertrieb"));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

describe("saving first, when saving fails", () => {
    /** Preferences that work until `breakIt` is called, then refuse every write. */
    function breakable() {
        const { preferences } = memoryPreferences();
        let broken = false;
        return {
            preferences: {
                get: (key: string) => preferences.get(key),
                set: (key: string, value: unknown) => (broken ? Promise.reject(new Error("disk full")) : preferences.set(key, value)),
            } satisfies Preferences,
            breakIt: () => {
                broken = true;
            },
        };
    }
    const nameField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name der Collection" });

    it("keeps the plan when 'Speichern und neu beginnen' cannot save", async () => {
        const { preferences, breakIt } = breakable();
        const { user, add, rename, openTab, canvas } = await setup(preferences);
        await add("Kontakt");
        await rename("Vertrieb");
        await openTab();
        breakIt();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await user.click(screen.getByRole("button", { name: "Speichern und neu beginnen" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/fehlgeschlagen/);
        expect(nameField().value).toBe("Vertrieb");
        expect(within(canvas()).getByRole("group", { name: /^Karte Kontakt/ })).toBeTruthy();
    });

    it("keeps the plan when 'Speichern und öffnen' cannot save", async () => {
        const { preferences, breakIt } = breakable();
        const { user, add, rename, openTab, canvas } = await setup(preferences);
        await add("Kontakt");
        await rename("Vertrieb");
        await user.click(screen.getByRole("button", { name: "Speichern" }));
        await openTab();
        await user.click(screen.getByRole("button", { name: "Neue Collection" }));
        await add("Firma");
        await rename("Support");
        breakIt();
        await user.click(within(await screen.findByRole("listitem", { name: "Vertrieb" })).getByRole("button", { name: "Öffnen" }));
        await user.click(screen.getByRole("button", { name: "Speichern und öffnen" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/fehlgeschlagen/);
        expect(nameField().value).toBe("Support");
        expect(within(canvas()).getByRole("group", { name: /^Karte Firma/ })).toBeTruthy();
    });

    it("keeps the plan when 'Speichern und importieren' cannot save", async () => {
        const golden = readFileSync(resolve("tests/golden/collection.v1.json"), "utf8");
        const { preferences, breakIt } = breakable();
        const { user, add, rename } = await setup(preferences, memoryFiles(golden));
        await add("Kontakt");
        await rename("Mein Entwurf");
        breakIt();
        await user.click(screen.getByRole("button", { name: "Importieren" }));
        await user.click(screen.getByRole("button", { name: "Speichern und importieren" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/fehlgeschlagen/);
        expect(nameField().value).toBe("Mein Entwurf");
    });
});
