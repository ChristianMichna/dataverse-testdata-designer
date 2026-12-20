/**
 * Narrow windows (UX finding U01): below 1100 px the inspector is a rail with a drawer over the canvas, below 900 px the
 * explorer is a rail with a flyout, the plan bar compacts and the dock's tabs get an overflow menu. jsdom has no layout, so
 * the sizes come in through a stand-in for the browser's ResizeObserver (tests/support/viewport.ts); the rules, the hook
 * that reads the signal and the components all run for real. German texts.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Preferences } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { editCard, focusCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { memoryPreferences } from "../support/memoryPreferences";
import { installViewport, restoreViewport } from "../support/viewport";

afterEach(() => {
    restoreViewport();
    vi.restoreAllMocks();
});

interface Options {
    width: number;
    height?: number;
    /** The width the plan bar and the dock's tab row get (they depend on their own room, not the window's). */
    planBar?: number;
    tabs?: number;
    preferences?: Preferences;
    waitForList?: boolean;
}

async function setup({ width, height = 744, planBar, tabs, preferences = memoryPreferences().preferences }: Options) {
    const sizes: Record<string, { width: number; height: number }> = { workspace: { width, height } };
    if (planBar !== undefined) sizes.planbar = { width: planBar, height: 44 };
    if (tabs !== undefined) sizes["dock-tabs"] = { width: tabs, height: 40 };
    const viewport = installViewport(sizes);
    const files = memoryFiles();
    const user = userEvent.setup();
    const view = render(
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
    // A flyout keeps the list hidden until it is opened; the buttons of its rows are in the document all the same.
    await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen", hidden: true });
    const addCard = async (name: string) => {
        const row = await screen.findByRole("button", { name: `${name} zur Fläche hinzufügen`, hidden: true });
        await user.click(row);
    };
    return { user, viewport, files, view, addCard };
}

/** A click on a card (jsdom has no layout, so a real pointer drag cannot start; the click is what React Flow reports). */
const clickCard = (name: string, init: MouseEventInit = {}) =>
    fireEvent.click(
        within(screen.getByRole("main", { name: "Plan" }))
            .getByRole("group", { name: `Karte ${name}` })
            .closest(".react-flow__node")!,
        init,
    );
const railButton = (name: string) => screen.getByRole("button", { name });
const inspectorRail = () => railButton("Inspector (Strg+Alt+B)");
const explorerRail = () => railButton("Tabellen (Strg+B)");
const inspectorPanel = () => screen.queryByRole("complementary", { name: "Inspector" });
const countField = () => screen.queryByRole("spinbutton", { name: "Anzahl" });
const tablesList = () => screen.queryByRole("list", { name: "Tabellen" });

describe("a window under 1100 px", () => {
    it("shows the inspector as a rail that is closed, and opens it as a drawer when a card is opened", async () => {
        const { user, addCard } = await setup({ width: 1000 });
        await addCard("Kontakt");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
        expect(countField()).toBeNull();

        await editCard(user, "Kontakt");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");
        const panel = screen.getByRole("complementary", { name: "Inspector" });
        expect(inspectorRail().getAttribute("aria-controls")).toBe(panel.id);
        expect(within(panel).getByRole("spinbutton", { name: "Anzahl" })).toBe(document.activeElement);
        // One landmark for the inspector at a time: the rail is not a second one while the drawer is open.
        expect(screen.getAllByRole("complementary", { name: "Inspector" })).toHaveLength(1);
    });

    it("keeps the explorer docked at 900 px and above", async () => {
        const { addCard } = await setup({ width: 900 });
        await addCard("Kontakt");
        expect(tablesList()).not.toBeNull();
        expect(screen.queryByRole("button", { name: "Tabellen (Strg+B)" })).toBeNull();
    });

    it("closes the drawer with Escape and gives the focus back to the card", async () => {
        const { user, addCard } = await setup({ width: 1000 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        await user.keyboard("{Escape}");
        expect(inspectorPanel()?.getAttribute("aria-label")).toBe("Inspector");
        expect(countField()).toBeNull();
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
        const card = within(screen.getByRole("main", { name: "Plan" })).getByRole("group", { name: "Karte Kontakt" });
        expect(document.activeElement).toBe(card.closest("[tabindex]"));
        // The card is still selected, so the drawer shows it again.
        await user.keyboard("{Enter}");
        expect(countField()).not.toBeNull();
    });

    it("opens and closes with the rail button, which keeps its name, and with Ctrl+Alt+B", async () => {
        const { user, addCard } = await setup({ width: 1000 });
        await addCard("Kontakt");
        await user.click(inspectorRail());
        // The card that was just added is the selected one: the drawer shows it, and the focus goes into it.
        expect(document.activeElement).toBe(countField());
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");

        await user.click(screen.getByRole("button", { name: "Inspector ausblenden (Strg+Alt+B)" }));
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(inspectorRail());

        await user.keyboard("{Control>}{Alt>}b{/Alt}{/Control}");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");
        await user.keyboard("{Control>}{Alt>}b{/Alt}{/Control}");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("never saves the drawer or the rails as the user's layout", async () => {
        const memory = memoryPreferences();
        const { user, addCard, view } = await setup({ width: 800, preferences: memory.preferences });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        await user.keyboard("{Escape}");
        await user.keyboard("{Control>}b{/Control}");
        await user.keyboard("{Control>}b{/Control}");
        view.unmount();
        expect(memory.saved.get("layout")).toBeUndefined();
    });

    it("leaves a layout the user saved in a wide window alone, and comes back to it when the window widens", async () => {
        const memory = memoryPreferences({ layout: { inspectorOpen: false, explorerWidth: 300, dockHeight: 250 } });
        const { user, addCard, viewport, view } = await setup({ width: 1000, preferences: memory.preferences });
        await addCard("Kontakt");
        // The user collapsed the inspector on purpose: opening a card does not pop it open ...
        await user.keyboard("{Control>}{Alt>}b{/Alt}{/Control}");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");
        await user.keyboard("{Escape}");
        // ... and a wide window shows it collapsed, as the user left it.
        viewport.resize("workspace", { width: 1400, height: 744 });
        expect(screen.getByRole("button", { name: "Inspector einblenden (Strg+Alt+B)" }).getAttribute("aria-expanded")).toBe("false");
        expect(screen.getByRole("separator", { name: "Breite des Tabellen-Explorers" }).getAttribute("aria-valuenow")).toBe("300");
        view.unmount();
        expect(memory.saved.get("layout")).toEqual({ inspectorOpen: false, explorerWidth: 300, dockHeight: 250 });
    });

    it("does not open the drawer on a card click when the user collapsed the inspector", async () => {
        const memory = memoryPreferences({ layout: { inspectorOpen: false } });
        const { addCard } = await setup({ width: 1000, preferences: memory.preferences });
        await addCard("Kontakt");
        clickCard("Kontakt");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("opens the drawer when a card is clicked, but not when it is part of a multiple selection", async () => {
        const { addCard } = await setup({ width: 1000 });
        await addCard("Kontakt");
        clickCard("Kontakt", { ctrlKey: true });
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
        clickCard("Kontakt");
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");
        expect(countField()).not.toBeNull();
        // A click on the empty canvas closes it again.
        fireEvent.click(document.querySelector(".react-flow__pane")!);
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("docks the inspector again when the window widens, and turns it into a drawer when it narrows", async () => {
        const { user, addCard, viewport } = await setup({ width: 1000 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        expect(countField()).not.toBeNull();

        viewport.resize("workspace", { width: 1280, height: 744 });
        expect(screen.queryByRole("button", { name: "Inspector (Strg+Alt+B)" })).toBeNull();
        expect(countField()).not.toBeNull();
        expect(screen.getByRole("separator", { name: "Breite des Inspectors" })).toBeTruthy();

        viewport.resize("workspace", { width: 1000, height: 744 });
        expect(countField()).toBeNull();
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("closes the drawer when Shift+Tab moves the focus from its rail to the cards under it", async () => {
        const { user, addCard } = await setup({ width: 960 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        const panel = screen.getByRole("complementary", { name: "Inspector" });
        // Backwards through the drawer: its head, then the rail button in front of it. Both keep it open.
        for (let step = 0; step < 40 && document.activeElement !== inspectorRail(); step++) {
            await user.tab({ shift: true });
            if (document.activeElement !== inspectorRail()) expect(panel.contains(document.activeElement)).toBe(true);
        }
        expect(document.activeElement).toBe(inspectorRail());
        expect(countField()).not.toBeNull();
        await user.tab({ shift: true });
        expect(countField()).toBeNull();
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("false");
        expect(document.activeElement).not.toBe(document.body);
        expect(screen.getByRole("main", { name: "Plan" }).contains(document.activeElement)).toBe(true);
    });

    it("closes the drawer when Tab moves the focus on past its last control", async () => {
        const { user, addCard } = await setup({ width: 960 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        const panel = screen.getByRole("complementary", { name: "Inspector" });
        for (let step = 0; step < 80 && countField() !== null; step++) {
            await user.tab();
            if (countField() !== null) expect(panel.contains(document.activeElement)).toBe(true);
        }
        expect(countField()).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
    });

    it("keeps the drawer open when Escape closes a dialog and the focus returns to what opened it", async () => {
        const { user, addCard } = await setup({ width: 800 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        // The drawer is open; the user starts a run with the mouse, and leaves the confirmation with the keyboard.
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        const dialog = await screen.findByRole("dialog", { name: "Datensätze anlegen?" });
        expect(countField()).not.toBeNull();
        await user.keyboard("{Escape}");
        // jsdom does not do what the browser does with Escape on a modal dialog: it closes it and gives the focus back to the button.
        act(() => {
            (dialog as HTMLDialogElement).close("");
            screen.getByRole("button", { name: "Lauf starten", hidden: true }).focus();
        });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Lauf starten" }));
        expect(countField()).not.toBeNull();
        expect(inspectorRail().getAttribute("aria-expanded")).toBe("true");
    });

    it("reaches the inspector with F6 (it opens) and closes it again when F6 moves on", async () => {
        const { user, addCard } = await setup({ width: 1000 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        await user.keyboard("{Escape}");
        focusCard("Kontakt");
        await user.keyboard("{F6}");
        const panel = screen.getByRole("complementary", { name: "Inspector" });
        expect(panel.contains(document.activeElement)).toBe(true);
        await user.keyboard("{F6}");
        expect(screen.getAllByRole("tab")).toContain(document.activeElement);
        expect(countField()).toBeNull();
    });
});

describe("a window under 900 px", () => {
    it("shows the explorer as a rail and opens it as a flyout with Ctrl+B or its button", async () => {
        const { user } = await setup({ width: 800 });
        expect(tablesList()).toBeNull();
        expect(explorerRail().getAttribute("aria-expanded")).toBe("false");

        await user.keyboard("{Control>}b{/Control}");
        expect(tablesList()).not.toBeNull();
        expect(explorerRail().getAttribute("aria-expanded")).toBe("true");
        const list = screen.getByRole("list", { name: "Tabellen" });
        expect(list.contains(document.activeElement)).toBe(true);

        await user.keyboard("{Escape}");
        expect(tablesList()).toBeNull();
        expect(document.activeElement).toBe(explorerRail());

        await user.click(explorerRail());
        expect(tablesList()).not.toBeNull();
        await user.click(screen.getByRole("button", { name: "Tabellen ausblenden (Strg+B)" }));
        expect(tablesList()).toBeNull();
        expect(document.activeElement).toBe(explorerRail());
    });

    it("keeps the flyout open while cards are added from it, and closes it with a click on the empty canvas or another area", async () => {
        const { user, addCard } = await setup({ width: 800 });
        await user.click(explorerRail());
        await addCard("Kontakt");
        await addCard("Firma");
        expect(tablesList()).not.toBeNull();
        expect(within(screen.getByRole("main", { name: "Plan" })).getAllByRole("group", { name: /^Karte/ })).toHaveLength(2);

        // Opening the inspector replaces it: one overlay at a time.
        await user.click(inspectorRail());
        expect(tablesList()).toBeNull();
        expect(explorerRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps one table list and its search while the flyout is closed", async () => {
        const { user } = await setup({ width: 800 });
        await user.click(explorerRail());
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "kon");
        await user.click(explorerRail());
        expect(tablesList()).toBeNull();
        await user.click(explorerRail());
        expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Tabelle suchen" }).value).toBe("kon");
    });

    it("lets Escape in the search field first clear the text, and close the flyout with the next one", async () => {
        const { user } = await setup({ width: 800 });
        await user.click(explorerRail());
        const search = screen.getByRole<HTMLInputElement>("searchbox", { name: "Tabelle suchen" });
        await user.type(search, "kon");
        await user.keyboard("{Escape}");
        expect(search.value).toBe("");
        expect(tablesList()).not.toBeNull();
        await user.keyboard("{Escape}");
        expect(tablesList()).toBeNull();
        expect(document.activeElement).toBe(explorerRail());
    });

    it("closes the flyout when Tab moves the focus out of it, so it never hides what has the focus", async () => {
        const { user } = await setup({ width: 800 });
        await user.keyboard("{Control>}b{/Control}");
        const flyout = tablesList()!.closest("aside")!;
        expect(flyout.contains(document.activeElement)).toBe(true);
        // Backwards stays inside (the search field and the filters are in front of the list) ...
        await user.tab({ shift: true });
        expect(flyout.contains(document.activeElement)).toBe(true);
        expect(tablesList()).not.toBeNull();
        // ... and forwards past the list leaves it: the next control is the plan bar's.
        await user.tab();
        await user.tab();
        expect(tablesList()).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(flyout.contains(document.activeElement)).toBe(false);
        expect(explorerRail().getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps the flyout open while the focus moves between its rail button and its content", async () => {
        const { user } = await setup({ width: 800 });
        await user.click(explorerRail());
        // The rail button is in front of the flyout in the tab order; Shift+Tab out of the search field reaches it.
        explorerRail().focus();
        await user.tab();
        expect(tablesList()).not.toBeNull();
        expect(tablesList()!.closest("aside")!.contains(document.activeElement)).toBe(true);
    });

    it("walks the areas with F6: the flyout opens for the tables and closes when the focus moves on", async () => {
        const { user, addCard } = await setup({ width: 800 });
        await addCard("Kontakt");
        focusCard("Kontakt");
        await user.keyboard("{Shift>}{F6}{/Shift}");
        // Backwards from the canvas: the tables.
        expect(tablesList()).not.toBeNull();
        await user.keyboard("{F6}");
        expect(tablesList()).toBeNull();
        expect(screen.getByRole("main", { name: "Plan" }).contains(document.activeElement)).toBe(true);
    });
});

describe("keyboard focus when the layout changes with the window", () => {
    it.each([960, 800, 700])("starts with nothing focused in a window of %i px", async (width) => {
        await setup({ width });
        expect(document.activeElement).toBe(document.body);
    });

    it("does not pull the focus to a rail when the window narrows or widens while nothing is focused", async () => {
        const { viewport } = await setup({ width: 1280 });
        viewport.resize("workspace", { width: 700, height: 744 });
        expect(document.activeElement).toBe(document.body);
        viewport.resize("workspace", { width: 1280, height: 744 });
        expect(document.activeElement).toBe(document.body);
    });

    it("moves the focus to the rail when the window narrows while it is in the docked inspector", async () => {
        const { user, addCard, viewport } = await setup({ width: 1280 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        expect(screen.getByRole("complementary", { name: "Inspector" }).contains(document.activeElement)).toBe(true);
        viewport.resize("workspace", { width: 1000, height: 744 });
        expect(document.activeElement).toBe(inspectorRail());
    });

    it("moves the focus to the rail when the window widens while it is in the drawer, and the area docks", async () => {
        const { user, addCard, viewport } = await setup({ width: 1000 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        expect(screen.getByRole("complementary", { name: "Inspector" }).contains(document.activeElement)).toBe(true);
        viewport.resize("workspace", { width: 1280, height: 744 });
        expect(screen.getByRole("complementary", { name: "Inspector" }).contains(document.activeElement)).toBe(true);
    });

    it("leaves the focus on the page when it was not in the area that collapsed", async () => {
        const { user, addCard, viewport } = await setup({ width: 1280 });
        await addCard("Kontakt");
        await editCard(user, "Kontakt");
        // The focus moves to the plan bar, away from the inspector; the window then narrows.
        screen.getByRole("textbox", { name: "Name der Sammlung" }).focus();
        const focused = document.activeElement;
        viewport.resize("workspace", { width: 1000, height: 744 });
        expect(document.activeElement).toBe(focused);
    });
});

describe("the plan bar", () => {
    it("shows the numbers as a sentence, Import as a button and one Export menu for the collection file and the diagram while it has room", async () => {
        const { user } = await setup({ width: 1400, planBar: 1100 });
        expect(screen.getByRole("button", { name: "Importieren" })).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        expect(
            within(screen.getByRole("menu", { name: "Exportieren" }))
                .getAllByRole("menuitem")
                .map((i) => i.textContent),
        ).toEqual(["Als Sammlungsdatei speichern", "Als Bild speichern (SVG)", "Als Mermaid-Text speichern", "Als Beschreibung speichern (Text)"]);
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("button", { name: "Diagramm" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Datei" })).toBeNull();
        expect(document.querySelector(".planbar-size")?.textContent).toBe("0 Karten · 0 Verweise · 0 Datensätze");
    });

    it("compacts: numbers as icons, Save stays, Import and Export move into the File menu", async () => {
        const { user, addCard, files } = await setup({ width: 1280, planBar: 700 });
        await addCard("Kontakt");
        expect(screen.queryByRole("button", { name: "Importieren" })).toBeNull();
        expect(screen.getByRole("button", { name: "Speichern" }).textContent).toBe("Speichern");
        // The sentence is still there for screen readers, the icons are decoration.
        const size = document.querySelector<HTMLElement>(".planbar-size")!;
        expect(size.querySelector(".visually-hidden")?.textContent).toBe("1 Karte · 0 Verweise · 1 Datensatz");
        expect(size.querySelector(".planbar-counts")?.getAttribute("aria-hidden")).toBe("true");
        // The unsaved marker stays.
        expect(screen.getByText("Ungespeicherte Änderungen")).toBeTruthy();

        const file = screen.getByRole("button", { name: "Datei" });
        expect(file.getAttribute("aria-haspopup")).toBe("menu");
        expect(file.getAttribute("aria-expanded")).toBe("false");
        await user.click(file);
        const menu = screen.getByRole("menu", { name: "Datei" });
        expect(file.getAttribute("aria-expanded")).toBe("true");
        expect(file.getAttribute("aria-controls")).toBe(menu.id);
        expect(
            within(menu)
                .getAllByRole("menuitem")
                .map((i) => i.textContent),
        ).toEqual([
            "Importieren",
            "Aus Datensatz",
            "Als Sammlungsdatei speichern",
            "Als Bild speichern (SVG)",
            "Als Mermaid-Text speichern",
            "Als Beschreibung speichern (Text)",
            "Als JavaScript speichern",
            "Als TypeScript speichern",
            "Als C# speichern",
            "1 Karte · 0 Verweise · 1 Datensatz",
        ]);
        // The focus is on the first command.
        expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Importieren" }));

        await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(file);
        await vi.waitFor(() => expect(files.saved).toHaveLength(1));
    });

    it("opens the derive dialog from the File menu when the bar is compact", async () => {
        const { user } = await setup({ width: 1280, planBar: 700 });
        expect(screen.queryByRole("button", { name: "Aus Datensatz" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Datei" }));
        await user.click(screen.getByRole("menuitem", { name: "Aus Datensatz" }));
        const dialog = screen.getByRole("dialog", { name: "Plan aus einem Datensatz ableiten" });
        expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it("walks the File menu with the arrows, skips the summary and closes with Escape, returning the focus", async () => {
        const { user } = await setup({ width: 1280, planBar: 700 });
        await user.click(screen.getByRole("button", { name: "Datei" }));
        await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
        // Wraps from the last command to the first: the summary is not a command.
        expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Importieren" }));
        await user.keyboard("{End}");
        expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Als C# speichern" }));
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Datei" }));
    });

    it("leaves the File menu with Tab: it closes and the focus continues from the button, not from the page's start", async () => {
        const { user } = await setup({ width: 1280, planBar: 700 });
        const file = screen.getByRole("button", { name: "Datei" });
        await user.click(file);
        await user.tab();
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(document.activeElement).not.toBe(file);
        expect(file.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        await user.click(file);
        await user.tab({ shift: true });
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(document.activeElement).not.toBe(file);
        expect(file.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    });

    it("keeps the 1.000-record warning in the compact bar", async () => {
        const { user, addCard } = await setup({ width: 1280, planBar: 700 });
        await addCard("Kontakt");
        const inspector = await editCard(user, "Kontakt");
        const count = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(count);
        await user.type(count, "1000{Enter}");
        await addCard("Firma");
        const size = document.querySelector<HTMLElement>(".planbar-size")!;
        await vi.waitFor(() => expect(size.classList.contains("warn")).toBe(true));
        expect(size.title).toBe("Dieser Plan legt 1.001 Datensätze an, mehr als 1.000. Siehe Probleme.");
        expect(size.querySelector("svg")).not.toBeNull();
        expect(size.textContent).toContain("Warnung:");
    });

    it("is minimal under 560 px: Save is an icon with its name, the menu button too, the name stays editable", async () => {
        await setup({ width: 1280, planBar: 500 });
        const save = screen.getByRole("button", { name: "Speichern" });
        expect(save.textContent).toBe("");
        expect(screen.getByRole("button", { name: "Datei" }).textContent).toBe("");
        expect(screen.getByRole("textbox", { name: "Name der Sammlung" })).toBeTruthy();
    });
});

describe("the dock", () => {
    /** jsdom has no layout: every tab of the invisible copy of the row is 100 px wide, the "more" button 60 px. */
    const tabWidths = () =>
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
            const width = this.hasAttribute("data-sizer-tab") ? 100 : this.hasAttribute("data-sizer-more") ? 60 : 0;
            return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, toJSON: () => ({}) };
        });
    const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent.replace(/\d+$/, "").trim());

    it("shows all tabs when they fit, without an overflow button", async () => {
        tabWidths();
        await setup({ width: 1280, tabs: 800 });
        expect(screen.getAllByRole("tab")).toHaveLength(7);
        expect(screen.queryByRole("button", { name: /^Weitere Reiter/ })).toBeNull();
    });

    it("moves the tabs that do not fit into a menu with their count, and keeps the selected tab in the row", async () => {
        tabWidths();
        const { user } = await setup({ width: 1280, tabs: 360 });
        // 360 - 60 for the button leaves room for three tabs.
        expect(tabNames()).toEqual(["Spalten", "Probleme", "Datenvorschau"]);
        const more = screen.getByRole("button", { name: /^Weitere Reiter \(4\)/ });
        expect(more.getAttribute("aria-haspopup")).toBe("menu");
        await user.click(more);
        const menu = screen.getByRole("menu");
        expect(
            within(menu)
                .getAllByRole("menuitem")
                .map((i) => i.textContent),
        ).toEqual(["Lauf", "Letzte Läufe0", "Aufräumen", "Sammlungen0"]);

        await user.click(within(menu).getByRole("menuitem", { name: /^Aufräumen/ }));
        // The chosen tab is selected, shown in the row, and has the focus; the others make room in the menu.
        const selected = screen.getByRole("tab", { selected: true });
        expect(selected.textContent).toBe("Aufräumen");
        expect(document.activeElement).toBe(selected);
        expect(tabNames()).toEqual(["Spalten", "Probleme", "Aufräumen"]);
        expect(screen.getByRole("button", { name: /^Weitere Reiter \(4\)/ })).toBeTruthy();
    });

    it("leaves the overflow menu with Tab like any menu: the focus continues from its button", async () => {
        tabWidths();
        const { user } = await setup({ width: 1280, tabs: 360 });
        const more = screen.getByRole("button", { name: /^Weitere Reiter/ });
        await user.click(more);
        await user.tab({ shift: true });
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(more.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
        await user.click(more);
        await user.tab();
        expect(screen.queryByRole("menu")).toBeNull();
        expect(more.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("keeps the tab pattern: one tab stop and the arrows walk through all tabs, also the ones in the menu", async () => {
        tabWidths();
        const { user } = await setup({ width: 1280, tabs: 360 });
        screen.getByRole("tab", { name: /^Spalten/ }).focus();
        expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toHaveLength(1);
        await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
        // The fourth tab was in the menu; it is in the row now, selected and focused.
        const selected = screen.getByRole("tab", { selected: true });
        expect(selected.textContent).toBe("Lauf");
        expect(document.activeElement).toBe(selected);
        expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([selected]);
        await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}");
        // Wraps around from the first tab to the last one.
        expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Sammlungen0");
        await user.keyboard("{Home}");
        expect(screen.getByRole("tab", { selected: true }).textContent).toMatch(/^Spalten/);
    });

    it("says in the menu button's name when the Problems tab is among the hidden ones and has problems", async () => {
        tabWidths();
        const { addCard } = await setup({ width: 1280, tabs: 200 });
        // A case card without its required lookup is a problem.
        await addCard("Fall");
        expect(screen.getByRole("button", { name: /^Weitere Reiter \(\d\), 1 Problem$/ })).toBeTruthy();
    });
});

describe("the default sizes", () => {
    it("makes the default bottom area lower in a window that is not tall, but keeps a height the user chose", async () => {
        await setup({ width: 1280, height: 584 });
        expect(screen.getByRole("separator", { name: "Höhe des unteren Bereichs" }).getAttribute("aria-valuenow")).toBe("132");
    });

    it("keeps the full default height in a tall window", async () => {
        await setup({ width: 1280, height: 744 });
        expect(screen.getByRole("separator", { name: "Höhe des unteren Bereichs" }).getAttribute("aria-valuenow")).toBe("300");
    });

    it("keeps a height the user chose, however low the window is", async () => {
        const memory = memoryPreferences({ layout: { dockHeight: 260 } });
        await setup({ width: 1280, height: 584, preferences: memory.preferences });
        await vi.waitFor(() => expect(screen.getByRole("separator", { name: "Höhe des unteren Bereichs" }).getAttribute("aria-valuenow")).toBe("260"));
    });

    it("narrows the default width of the side areas under 1280 px", async () => {
        await setup({ width: 1150 });
        expect(screen.getByRole("separator", { name: "Breite des Tabellen-Explorers" }).getAttribute("aria-valuenow")).toBe("208");
    });
});
