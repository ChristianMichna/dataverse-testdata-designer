/**
 * Resizing the work areas like in VS Code: drag or arrow keys on the border between two areas,
 * double-click to restore the default. Real React tree, fake environment.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryPreferences } from "../support/memoryPreferences";
import type { Preferences } from "../../src/core/ports";

async function renderApp(preferences: Preferences = memoryPreferences().preferences, options: { waitForList?: boolean } = {}) {
    const user = userEvent.setup();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
            preferences={preferences}
        />,
    );
    if (options.waitForList ?? true) await within(await screen.findByRole("list", { name: "Tabellen" })).findByText("Kontakt");
    return { user };
}

const explorerEdge = () => screen.getByRole("separator", { name: "Breite des Tabellen-Explorers" });
const inspectorEdge = () => screen.getByRole("separator", { name: "Breite des Inspectors" });
const dockEdge = () => screen.getByRole("separator", { name: "Höhe des unteren Bereichs" });
const size = (edge: HTMLElement) => Number(edge.getAttribute("aria-valuenow"));

describe("resizable areas", () => {
    it("offers a border between explorer and canvas and between canvas and dock", async () => {
        await renderApp();
        expect(explorerEdge().getAttribute("aria-orientation")).toBe("vertical");
        expect(dockEdge().getAttribute("aria-orientation")).toBe("horizontal");
    });

    it("widens the explorer with the right arrow and narrows it with the left arrow, in bigger steps with Shift", async () => {
        const { user } = await renderApp();
        const start = size(explorerEdge());
        explorerEdge().focus();
        await user.keyboard("{ArrowRight}");
        const step = size(explorerEdge()) - start;
        expect(step).toBeGreaterThan(0);
        await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
        const wide = size(explorerEdge());
        expect(wide - start).toBeGreaterThan(step * 2);
        await user.keyboard("{ArrowLeft}{ArrowLeft}");
        expect(size(explorerEdge())).toBe(wide - step * 2);
    });

    it("widens the inspector with the left arrow, because its border is on the left", async () => {
        const { user } = await renderApp();
        const start = size(inspectorEdge());
        inspectorEdge().focus();
        await user.keyboard("{ArrowLeft}");
        expect(size(inspectorEdge())).toBeGreaterThan(start);
        await user.keyboard("{ArrowRight}{ArrowRight}");
        expect(size(inspectorEdge())).toBeLessThan(start);
    });

    it("makes the dock taller with the up arrow, because its border is on top", async () => {
        const { user } = await renderApp();
        const start = size(dockEdge());
        dockEdge().focus();
        await user.keyboard("{ArrowUp}");
        expect(size(dockEdge())).toBeGreaterThan(start);
        await user.keyboard("{ArrowDown}{ArrowDown}");
        expect(size(dockEdge())).toBeLessThan(start);
    });

    // jsdom has no layout, so the extra limit that keeps room for the canvas is checked in a real browser.
    it("never goes below the minimum or above the maximum it reports", async () => {
        const { user } = await renderApp();
        explorerEdge().focus();
        await user.keyboard("{Home}");
        expect(size(explorerEdge())).toBe(Number(explorerEdge().getAttribute("aria-valuemin")));
        await user.keyboard("{ArrowLeft}");
        expect(size(explorerEdge())).toBe(Number(explorerEdge().getAttribute("aria-valuemin")));
        await user.keyboard("{End}");
        expect(size(explorerEdge())).toBe(Number(explorerEdge().getAttribute("aria-valuemax")));
        await user.keyboard("{ArrowRight}");
        expect(size(explorerEdge())).toBe(Number(explorerEdge().getAttribute("aria-valuemax")));
    });

    it("follows the mouse while dragging", async () => {
        await renderApp();
        const start = size(explorerEdge());
        fireEvent.pointerDown(explorerEdge(), { clientX: 300, pointerId: 1, button: 0 });
        fireEvent.pointerMove(explorerEdge(), { clientX: 360, pointerId: 1 });
        expect(size(explorerEdge())).toBe(start + 60);
        fireEvent.pointerUp(explorerEdge(), { clientX: 360, pointerId: 1 });
        fireEvent.pointerMove(explorerEdge(), { clientX: 500, pointerId: 1 });
        expect(size(explorerEdge())).toBe(start + 60);

        const dockStart = size(dockEdge());
        fireEvent.pointerDown(dockEdge(), { clientY: 500, pointerId: 2, button: 0 });
        fireEvent.pointerMove(dockEdge(), { clientY: 450, pointerId: 2 });
        expect(size(dockEdge())).toBe(dockStart + 50);
        fireEvent.pointerUp(dockEdge(), { clientY: 450, pointerId: 2 });
    });

    it("restores the default size on double-click", async () => {
        const { user } = await renderApp();
        const start = size(explorerEdge());
        explorerEdge().focus();
        await user.keyboard("{ArrowRight}{ArrowRight}");
        expect(size(explorerEdge())).not.toBe(start);
        await user.dblClick(explorerEdge());
        expect(size(explorerEdge())).toBe(start);
    });

    it("keeps the size when the user switches dock tabs", async () => {
        const { user } = await renderApp();
        dockEdge().focus();
        await user.keyboard("{ArrowUp}{ArrowUp}");
        const taller = size(dockEdge());
        await user.click(screen.getByRole("tab", { name: /Probleme/ }));
        expect(size(dockEdge())).toBe(taller);
    });

    describe("remembered between sessions", () => {
        it("opens with the sizes the user chose last time", async () => {
            await renderApp(memoryPreferences({ layout: { explorerWidth: 333, dockHeight: 250 } }).preferences);
            await waitFor(() => expect(size(explorerEdge())).toBe(333));
            expect(size(dockEdge())).toBe(250);
        });

        it("saves a new size, so the next window opens with it", async () => {
            const { preferences, saved } = memoryPreferences();
            const { user } = await renderApp(preferences);
            explorerEdge().focus();
            await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
            const width = size(explorerEdge());
            await waitFor(() => expect(saved.get("layout")).toMatchObject({ explorerWidth: width }));
        });

        it("keeps the default sizes when the saved value is unreadable", async () => {
            const { preferences } = memoryPreferences({ layout: { explorerWidth: "wide", dockHeight: null } });
            const read = vi.spyOn(preferences, "get");
            await renderApp(preferences);
            await waitFor(() => expect(read).toHaveBeenCalled());
            await read.mock.results[0]?.value;
            expect(size(explorerEdge())).toBe(240);
            expect(size(dockEdge())).toBe(300);
        });

        it("pulls saved sizes that are out of range back into range", async () => {
            await renderApp(memoryPreferences({ layout: { explorerWidth: 99999, dockHeight: 1 } }).preferences);
            await waitFor(() => expect(size(explorerEdge())).toBe(Number(explorerEdge().getAttribute("aria-valuemax"))));
            expect(size(dockEdge())).toBe(Number(dockEdge().getAttribute("aria-valuemin")));
        });

        it("works without remembering when the host cannot read or write preferences", async () => {
            const { user } = await renderApp({ get: () => Promise.reject(new Error("no")), set: () => Promise.reject(new Error("no")) });
            const start = size(explorerEdge());
            explorerEdge().focus();
            await user.keyboard("{ArrowRight}");
            expect(size(explorerEdge())).toBeGreaterThan(start);
        });

        it("does not overwrite a size the user changed while the saved one was still loading", async () => {
            let release: (value: unknown) => void = () => undefined;
            // Only the layout is slow; the saved metadata asks the same preferences for its own key.
            const slow: Preferences = {
                get: (key) => (key === "layout" ? new Promise((resolve) => (release = resolve)) : Promise.resolve(undefined)),
                set: () => Promise.resolve(),
            };
            const { user } = await renderApp(slow);
            explorerEdge().focus();
            await user.keyboard("{ArrowRight}");
            const changed = size(explorerEdge());
            release({ explorerWidth: 500 });
            // A macrotask runs after every pending promise step of the restore.
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(size(explorerEdge())).toBe(changed);
        });
    });
});

describe("collapsing the areas", () => {
    const explorerList = () => screen.queryByRole("list", { name: "Tabellen" });
    const dockPanel = () => screen.queryByRole("tabpanel");

    it("hides the table explorer with Ctrl+B and brings it back with Ctrl+B", async () => {
        const { user } = await renderApp();
        await user.keyboard("{Control>}b{/Control}");
        expect(explorerList()).toBeNull();
        expect(screen.getByRole("button", { name: "Tabellen einblenden (Strg+B)" })).toBeTruthy();
        expect(screen.queryByRole("separator", { name: "Breite des Tabellen-Explorers" })).toBeNull();
        await user.keyboard("{Control>}b{/Control}");
        expect(explorerList()).toBeTruthy();
    });

    it("hides and shows the explorer with its buttons", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("button", { name: "Tabellen ausblenden (Strg+B)" }));
        expect(explorerList()).toBeNull();
        await user.click(screen.getByRole("button", { name: "Tabellen einblenden (Strg+B)" }));
        expect(explorerList()).toBeTruthy();
    });

    it("keeps the explorer's search and filter when it comes back", async () => {
        const { user } = await renderApp();
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "Kont");
        await user.keyboard("{Control>}b{/Control}{Control>}b{/Control}");
        expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Tabelle suchen" }).value).toBe("Kont");
    });

    it("collapses the bottom area to its tab bar with Ctrl+J and opens it again", async () => {
        const { user } = await renderApp();
        expect(dockPanel()).toBeTruthy();
        await user.keyboard("{Control>}j{/Control}");
        expect(dockPanel()).toBeNull();
        expect(screen.getByRole("tab", { name: /Probleme/ })).toBeTruthy();
        expect(screen.queryByRole("separator", { name: "Höhe des unteren Bereichs" })).toBeNull();
        await user.keyboard("{Control>}j{/Control}");
        expect(dockPanel()).toBeTruthy();
    });

    it("opens a collapsed bottom area when a tab is clicked, on that tab", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("button", { name: "Unteren Bereich ausblenden (Strg+J)" }));
        expect(dockPanel()).toBeNull();
        await user.click(screen.getByRole("tab", { name: /Probleme/ }));
        expect(dockPanel()).toBeTruthy();
        expect(screen.getByRole("tab", { name: /Probleme/ }).getAttribute("aria-selected")).toBe("true");
    });

    it("ignores the shortcuts with other modifiers", async () => {
        const { user } = await renderApp();
        await user.keyboard("{Control>}{Shift>}b{/Shift}{/Control}");
        await user.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
        expect(explorerList()).toBeTruthy();
        expect(dockPanel()).toBeTruthy();
    });

    it("remembers what was collapsed for the next window", async () => {
        const { preferences, saved } = memoryPreferences();
        const { user } = await renderApp(preferences);
        await user.keyboard("{Control>}b{/Control}{Control>}j{/Control}");
        await waitFor(() => expect(saved.get("layout")).toMatchObject({ explorerOpen: false, dockOpen: false }));
    });

    it("opens collapsed when the last window was left that way", async () => {
        const { user } = await renderApp(memoryPreferences({ layout: { explorerOpen: false, dockOpen: false } }).preferences, { waitForList: false });
        await screen.findByRole("button", { name: "Tabellen einblenden (Strg+B)" });
        await waitFor(() => expect(dockPanel()).toBeNull());
        expect(explorerList()).toBeNull();
        await user.keyboard("{Control>}b{/Control}");
        expect(await screen.findByRole("list", { name: "Tabellen" })).toBeTruthy();
    });

    it("keeps everything open for a layout saved before the areas could collapse", async () => {
        await renderApp(memoryPreferences({ layout: { explorerWidth: 300, dockHeight: 250 } }).preferences);
        await waitFor(() => expect(size(explorerEdge())).toBe(300));
        expect(explorerList()).toBeTruthy();
        expect(dockPanel()).toBeTruthy();
    });

    it("also takes Cmd+B and Cmd+J", async () => {
        const { user } = await renderApp();
        await user.keyboard("{Meta>}b{/Meta}");
        expect(explorerList()).toBeNull();
        await user.keyboard("{Meta>}j{/Meta}");
        expect(dockPanel()).toBeNull();
    });

    it("toggles while typing in a text field, as VS Code does in its editor", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("searchbox", { name: "Tabelle suchen" }));
        await user.keyboard("{Control>}b{/Control}");
        expect(explorerList()).toBeNull();
    });

    it("does nothing while a dialog is open", async () => {
        const { user } = await renderApp();
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await screen.findByRole("button", { name: "Anlegen" });
        await user.keyboard("{Control>}b{/Control}{Control>}j{/Control}");
        expect(explorerList()).toBeTruthy();
        expect(dockPanel()).toBeTruthy();
    });

    it("takes the shortcut away from the browser but toggles once when the key is held", async () => {
        await renderApp();
        const first = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true });
        document.dispatchEvent(first);
        expect(first.defaultPrevented).toBe(true);
        await waitFor(() => expect(explorerList()).toBeNull());
        const held = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, repeat: true, bubbles: true, cancelable: true });
        document.dispatchEvent(held);
        expect(held.defaultPrevented).toBe(true);
        expect(explorerList()).toBeNull();
    });

    it("moves the focus to the button that is left when the explorer collapses or opens", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("button", { name: "Tabellen ausblenden (Strg+B)" }));
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tabellen einblenden (Strg+B)" }));
        await user.keyboard("{Enter}");
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tabellen ausblenden (Strg+B)" }));
    });

    it("moves the focus out of a collapsing panel to the toggle", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("searchbox", { name: "Tabelle suchen" }));
        await user.keyboard("{Control>}b{/Control}");
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tabellen einblenden (Strg+B)" }));
        await user.click(screen.getByRole("tab", { name: /Sammlungen/ }));
        await user.click(await screen.findByRole("searchbox"));
        await user.keyboard("{Control>}j{/Control}");
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unteren Bereich einblenden (Strg+J)" }));
    });

    it("keeps the scroll position of the table list when the explorer comes back", async () => {
        const { user } = await renderApp();
        const list = screen.getByRole("list", { name: "Tabellen" });
        list.scrollTop = 120;
        fireEvent.scroll(list);
        await user.keyboard("{Control>}b{/Control}");
        // A browser drops the position of a hidden box.
        list.scrollTop = 0;
        fireEvent.scroll(list);
        await user.keyboard("{Control>}b{/Control}");
        expect(screen.getByRole("list", { name: "Tabellen" }).scrollTop).toBe(120);
    });

    it("hides and shows the inspector with Ctrl+Alt+B, and remembers it", async () => {
        const memory = memoryPreferences();
        const { user } = await renderApp(memory.preferences);
        expect(screen.getByRole("complementary", { name: "Inspector" })).toBeTruthy();
        await user.keyboard("{Control>}{Alt>}b{/Alt}{/Control}");
        expect(screen.queryByRole("separator", { name: "Breite des Inspectors" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Inspector einblenden (Strg+Alt+B)" }));
        expect(screen.getByRole("button", { name: "Inspector ausblenden (Strg+Alt+B)" })).toBeTruthy();
        // Ctrl+B alone still belongs to the explorer.
        await user.keyboard("{Control>}b{/Control}");
        expect(explorerList()).toBeNull();
        expect(screen.getByRole("separator", { name: "Breite des Inspectors" })).toBeTruthy();
    });

    it("opens with the inspector collapsed when the last window was left that way", async () => {
        await renderApp(memoryPreferences({ layout: { inspectorOpen: false } }).preferences);
        expect(await screen.findByRole("button", { name: "Inspector einblenden (Strg+Alt+B)" })).toBeTruthy();
        expect(screen.queryByRole("separator", { name: "Breite des Inspectors" })).toBeNull();
    });

    it("moves the focus to the button that is left when the inspector collapses or opens", async () => {
        const { user } = await renderApp();
        await user.click(screen.getByRole("button", { name: "Inspector ausblenden (Strg+Alt+B)" }));
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Inspector einblenden (Strg+Alt+B)" }));
        await user.keyboard("{Enter}");
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Inspector ausblenden (Strg+Alt+B)" }));
    });

    it("ignores a saved value that is not a yes or no", async () => {
        // The saved width proves the layout was read; the two bad values beside it must not collapse anything.
        await renderApp(memoryPreferences({ layout: { explorerWidth: 310, explorerOpen: "no", dockOpen: 0 } }).preferences);
        await waitFor(() => expect(size(explorerEdge())).toBe(310));
        expect(explorerList()).toBeTruthy();
        expect(dockPanel()).toBeTruthy();
    });

    it("does not write the layout again when a tab click finds the bottom area already open", async () => {
        const { preferences, saved } = memoryPreferences({ layout: { explorerWidth: 310 } });
        const { user } = await renderApp(preferences);
        await waitFor(() => expect(size(explorerEdge())).toBe(310));
        await user.click(screen.getByRole("tab", { name: /Probleme/ }));
        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(saved.get("layout")).toEqual({ explorerWidth: 310 });
    });

    it("lets the run open a collapsed bottom area, so the progress is visible", async () => {
        const { user } = await renderApp();
        await user.keyboard("{Control>}j{/Control}");
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(await screen.findByRole("button", { name: "Anlegen" }));
        await waitFor(() => expect(dockPanel()).toBeTruthy());
    });
});
