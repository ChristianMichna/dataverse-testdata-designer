/**
 * Resizing the work areas like in VS Code: drag or arrow keys on the border between two areas,
 * double-click to restore the default. Real React tree, fake environment.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";

async function renderApp() {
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
});
