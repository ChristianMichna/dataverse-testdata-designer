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
import { memoryLinks } from "../support/memoryLinks";
import { memoryPreferences } from "../support/memoryPreferences";
import type { Preferences } from "../../src/core/ports";

async function renderApp(preferences: Preferences = memoryPreferences().preferences) {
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
            links={memoryLinks().links}
        />,
    );
    await within(await screen.findByRole("list", { name: "Tabellen" })).findByText("Kontakt");
    return { user };
}

const explorerEdge = () => screen.getByRole("separator", { name: "Breite des Tabellen-Explorers" });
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
            const slow: Preferences = { get: () => new Promise((resolve) => (release = resolve)), set: () => Promise.resolve() };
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
