/**
 * The tool's own dropdown, as the card's status and lookup menus and the field values use it: mouse, keyboard,
 * what a screen reader gets, and that the menu carries the theme (a native menu opens in the system colours).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memoryLinks } from "../support/memoryLinks";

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
            links={memoryLinks().links}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await screen.findByRole("button", { name: "Auftrag zur Fläche hinzufügen" }));
    const card = await within(screen.getByRole("main", { name: "Plan" })).findByRole("group", { name: "Karte Auftrag" });
    const status = await within(card).findByRole("combobox", { name: "Status" });
    const savedStatus = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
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
        expect(active?.textContent.startsWith("Er")).toBe(true);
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
});
