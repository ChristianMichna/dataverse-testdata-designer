/**
 * The tool's own dropdown, as the card's status and lookup menus and the field values use it: mouse, keyboard,
 * what a screen reader gets, and that the menu carries the theme (a native menu opens in the system colours).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup(hostMode: "light" | "dark" = "light") {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode={hostMode}
            locale="de"
            files={files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await screen.findByRole("button", { name: "Auftrag zur Fläche hinzufügen" }));
    const inspector = await screen.findByRole("complementary", { name: "Inspector" });
    const status = await within(inspector).findByRole("combobox", { name: "Status" });
    const savedStatus = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0]?.nodes[0]?.status;
    };
    return { user, status, savedStatus };
}

describe("dropdown", () => {
    it("shows the current choice and opens a list of options on click", async () => {
        const { user, status } = await setup();
        expect(status.textContent).toContain("Standard");
        expect(status.getAttribute("aria-expanded")).toBe("false");
        expect(screen.queryByRole("listbox")).toBeNull();
        await user.click(status);
        expect(status.getAttribute("aria-expanded")).toBe("true");
        const list = screen.getByRole("listbox", { name: "Status" });
        expect(within(list).getAllByRole("option").length).toBeGreaterThan(1);
        expect(within(list).getByRole("option", { name: "Standard" }).getAttribute("aria-selected")).toBe("true");
    });

    it("applies the clicked option, closes and shows it", async () => {
        const { user, status, savedStatus } = await setup();
        await user.click(status);
        await user.click(await screen.findByRole("option", { name: "Erfüllt: Vollständig" }));
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(status.textContent).toContain("Erfüllt: Vollständig");
        expect(await savedStatus()).toEqual({ state: 3, reason: 100001 });
    });

    it("works with the keyboard: arrows to move, Enter to choose, Escape to leave without a change", async () => {
        const { user, status, savedStatus } = await setup();
        status.focus();
        await user.keyboard("{ArrowDown}");
        expect(status.getAttribute("aria-expanded")).toBe("true");
        const options = screen.getAllByRole("option");
        expect(status.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
        await user.keyboard("{ArrowDown}{ArrowDown}");
        expect(status.getAttribute("aria-activedescendant")).toBe(options[2]?.id);
        await user.keyboard("{ArrowUp}");
        expect(status.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(await savedStatus()).toBeNull();

        status.focus();
        await user.keyboard("{ArrowDown}{End}{Enter}");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(status.textContent).toBe(options.at(-1)?.textContent);
        expect(status.textContent).not.toContain("Standard");
        expect(await savedStatus()).not.toBeNull();
    });

    it("keeps the focus on the dropdown, so the keyboard continues where it was", async () => {
        const { user, status } = await setup();
        await user.click(status);
        await user.click(await screen.findByRole("option", { name: "Erfüllt: Vollständig" }));
        expect(document.activeElement).toBe(status);
    });

    it("jumps to an option by typing its first letters", async () => {
        const { user, status } = await setup();
        status.focus();
        await user.keyboard("{ArrowDown}Er");
        const active = document.getElementById(status.getAttribute("aria-activedescendant") ?? "");
        const firstWithEr = screen.getAllByRole("option").find((o) => o.textContent.startsWith("Er"));
        expect(active).toBe(firstWithEr);
    });

    it("closes when the user clicks elsewhere", async () => {
        const { user, status } = await setup();
        await user.click(status);
        await user.click(screen.getByRole("heading", { name: "Tabellen" }));
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("opens the list inside the themed app, not in the bare page, so it follows the dark theme", async () => {
        const { user, status } = await setup("dark");
        await user.click(status);
        const themed = screen.getByRole("listbox").closest("[data-theme]");
        expect(themed?.getAttribute("data-theme")).toBe(status.closest("[data-theme]")?.getAttribute("data-theme"));
    });

    it("treats a space inside a word as part of the search, not as a choice", async () => {
        const { user, status, savedStatus } = await setup();
        status.focus();
        await user.keyboard("{ArrowDown}Erfüllt: V");
        expect(screen.getByRole("listbox")).toBeTruthy();
        const active = document.getElementById(status.getAttribute("aria-activedescendant") ?? "");
        expect(active?.textContent).toBe("Erfüllt: Vollständig");
        expect(await savedStatus()).toBeNull();
    });

    it("jumps to the first and last option with Home and End, and leaves with Tab without a change", async () => {
        const { user, status, savedStatus } = await setup();
        status.focus();
        await user.keyboard("{ArrowDown}");
        const options = screen.getAllByRole("option");
        await user.keyboard("{End}");
        expect(status.getAttribute("aria-activedescendant")).toBe(options.at(-1)?.id);
        await user.keyboard("{Home}");
        expect(status.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
        await user.keyboard("{End}{Tab}");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(await savedStatus()).toBeNull();
    });

    it("does not let Backspace reach the canvas, which would delete the selected card", async () => {
        const { user, status } = await setup();
        await user.click(within(screen.getByRole("complementary", { name: "Inspector" })).getByRole("textbox", { name: "Name der Karte" }));
        status.focus();
        await user.keyboard("{Backspace}");
        await user.click(status);
        await user.keyboard("{Backspace}");
        expect(screen.getByRole("group", { name: "Karte Auftrag" })).toBeTruthy();
    });

    it("does not let Backspace on a button of the inspector delete the selected card either", async () => {
        const { user } = await setup();
        const inspector = screen.getByRole("complementary", { name: "Inspector" });
        within(inspector).getByRole("button", { name: "Inspector ausblenden (Strg+Alt+B)" }).focus();
        await user.keyboard("{Backspace}");
        expect(screen.getByRole("group", { name: "Karte Auftrag" })).toBeTruthy();
    });

    it("keeps the list inside the window when its button sits near the right edge", async () => {
        const { user, status } = await setup();
        const rect = (left: number, width: number) => ({ left, width, right: left + width, top: 200, bottom: 224, height: 24, x: left, y: 200 }) as DOMRect;
        const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
            return this.getAttribute("role") === "listbox" ? rect(0, 250) : rect(960, 100);
        });
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
        try {
            await user.click(status);
            const list = screen.getByRole("listbox");
            expect(Number.parseFloat(list.style.left)).toBe(1000 - 8 - 250);
        } finally {
            spy.mockRestore();
        }
    });

    it("closes when the page moves under it, but not when the list itself scrolls", async () => {
        const { user, status } = await setup();
        await user.click(status);
        fireEvent.scroll(screen.getByRole("listbox"));
        expect(screen.getByRole("listbox")).toBeTruthy();
        fireEvent.wheel(document.body);
        expect(screen.queryByRole("listbox")).toBeNull();
        await user.click(status);
        fireEvent(window, new Event("resize"));
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("keeps Escape inside the dropdown", async () => {
        const { user, status } = await setup();
        let reached = false;
        const spy = (e: KeyboardEvent) => void (reached = e.key === "Escape");
        document.addEventListener("keydown", spy);
        try {
            await user.click(status);
            await user.keyboard("{Escape}");
            expect(reached).toBe(false);
        } finally {
            document.removeEventListener("keydown", spy);
        }
    });

    it("does not take a space for part of a word after the user moved on with the arrow keys", async () => {
        const { user, status } = await setup();
        status.focus();
        await user.keyboard("{ArrowDown}E{ArrowDown}{ArrowUp} ");
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("closes when something else is pressed, also something that keeps the focus", async () => {
        const { user, status } = await setup();
        await user.click(status);
        const splitter = screen.getByRole("separator", { name: "Breite des Tabellen-Explorers" });
        fireEvent.pointerDown(splitter, { button: 0, pointerId: 1 });
        expect(screen.queryByRole("listbox")).toBeNull();
        await user.click(status);
        fireEvent.pointerDown(screen.getAllByRole("option")[0] as HTMLElement, { button: 0, pointerId: 2 });
        expect(screen.getByRole("listbox")).toBeTruthy();
    });

    it.each([
        ["vertically", { top: 140, left: 100 }],
        ["horizontally", { top: 200, left: 60 }],
    ])("stays open when a scroll event fires but the dropdown did not move, and closes when it moved %s", async (_axis, moved) => {
        const { user, status } = await setup();
        let at = { top: 200, left: 100 };
        // The spy answers for every element: only the position of the button matters here.
        const spy = vi
            .spyOn(HTMLElement.prototype, "getBoundingClientRect")
            .mockImplementation(() => ({ ...at, width: 150, right: at.left + 150, bottom: at.top + 24, height: 24, x: at.left, y: at.top }) as DOMRect);
        try {
            await user.click(status);
            // The browser scrolls a container while focusing inside the canvas; the button stays where it was.
            fireEvent.scroll(document.body);
            expect(screen.getByRole("listbox")).toBeTruthy();
            at = moved;
            fireEvent.scroll(document.body);
            expect(screen.queryByRole("listbox")).toBeNull();
        } finally {
            spy.mockRestore();
        }
    });
});
