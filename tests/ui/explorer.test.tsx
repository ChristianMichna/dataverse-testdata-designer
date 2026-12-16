/**
 * The explorer as a user sees it: real React tree, real store, real core, fake environment.
 * Drag & drop and canvas gestures get Vitest Browser Mode tests with the canvas increment.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import type { DataverseClient } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";

async function renderApp(client: DataverseClient = createFakeDataverseClient(), hostMode: "light" | "dark" = "light") {
    const user = userEvent.setup();
    const view = render(
        <App
            invocation={createNoInvocation()}
            client={client}
            writer={createFakeDataverseWriter()}
            hostMode={hostMode}
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    const list = await screen.findByRole("list", { name: "Tabellen" });
    await within(list).findByText("Kontakt");
    return { user, list, view };
}

/** Logical names of the listed tables, read from the tooltip every row shows. */
const names = (list: HTMLElement) =>
    within(list)
        .getAllByRole("listitem")
        .map((li) => within(li).getAllByRole("button")[0]?.title);

describe("table explorer", () => {
    it("lists the environment's tables without intersect tables and names the environment", async () => {
        const { list } = await renderApp();
        expect(names(list)).toContain("new_anfrage");
        expect(names(list)).not.toContain("new_anfrage_product");
        expect(screen.getByText("Contoso DEV (Demo)")).toBeTruthy();
    });

    it("narrows the list while typing", async () => {
        const { user, list } = await renderApp();
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "kont");
        expect(names(list)).toEqual(["contact"]);
    });

    it("shows only custom tables on request and counts both groups", async () => {
        const { user, list } = await renderApp();
        await user.click(screen.getByRole("button", { name: /Eigene/ }));
        expect(names(list)).toEqual(["new_anfrage", "new_kampagnenkanal"]);
        expect(screen.getByRole("button", { name: /Eigene/ }).textContent).toContain("2");
        expect(screen.getByRole("button", { name: /Alle/ }).textContent).toContain("14");
    });

    it("says so when nothing matches", async () => {
        const { user } = await renderApp();
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "zzz");
        expect(screen.getByText(/Keine Tabelle passt zu „zzz“/)).toBeTruthy();
    });

    it("follows the host's dark mode", async () => {
        const { view } = await renderApp(createFakeDataverseClient(), "dark");
        expect(view.container.querySelector("[data-theme]")?.getAttribute("data-theme")).toBe("werkbank-abend");
    });

    it("shows a readable error and retries", async () => {
        let fail = true;
        const fake = createFakeDataverseClient();
        const flaky: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (fail) throw new Error("Keine Verbindung zur Umgebung");
                return fake.getJson(url);
            },
        };
        const user = userEvent.setup();
        render(
            <App
                invocation={createNoInvocation()}
                client={flaky}
                writer={createFakeDataverseWriter()}
                hostMode="light"
                locale="de"
                files={memoryFiles().files}
                clipboard={memoryClipboard().clipboard}
            />,
        );
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("Die Tabellen konnten nicht geladen werden.");
        expect(alert.textContent).toContain("Keine Verbindung zur Umgebung");
        fail = false;
        await user.click(screen.getByRole("button", { name: "Erneut laden" }));
        expect(await screen.findByText("Kontakt")).toBeTruthy();
    });

    it("asks for a connection instead of querying when the host has none", async () => {
        const client = createFakeDataverseClient({ ...demoEnvironment, environment: null });
        render(
            <App
                invocation={createNoInvocation()}
                client={client}
                writer={createFakeDataverseWriter()}
                hostMode="light"
                locale="de"
                files={memoryFiles().files}
                clipboard={memoryClipboard().clipboard}
            />,
        );
        expect((await screen.findByRole("status")).textContent).toContain("Keine Verbindung ausgewählt");
        expect(screen.getByText("Nicht verbunden")).toBeTruthy();
        expect(client.requests).toEqual([]);
    });
});

describe("solution filter in the explorer", () => {
    // The list is replaced by a note while a solution loads, so look it up again instead of keeping the first element.
    const listed = () => names(screen.getByRole("list", { name: "Tabellen" }));
    const solutionBox = () => screen.getByRole("combobox", { name: "Lösung" });

    it("offers all solutions, unmanaged and managed apart, and starts on all tables", async () => {
        await renderApp();
        const box = within(solutionBox());
        expect((solutionBox() as HTMLSelectElement).value).toBe("");
        expect(box.getByRole("option", { name: "Alle Lösungen" })).toBeTruthy();
        expect(box.getByRole("option", { name: "Anfragen-Verwaltung" })).toBeTruthy();
        expect(box.getByRole("group", { name: "Verwaltet" })).toBeTruthy();
        expect(listed()).toContain("contact");
    });

    it("shows only the tables of the picked solution and counts them", async () => {
        const { user } = await renderApp();
        await user.selectOptions(solutionBox(), "Anfragen-Verwaltung");
        await waitFor(() => expect(listed().sort()).toEqual(["account", "new_anfrage", "new_kampagnenkanal"]));
        expect(screen.getByRole("button", { name: /Alle/ }).textContent).toContain("3");
        expect(screen.getByRole("button", { name: /Eigene/ }).textContent).toContain("2");
        await user.type(screen.getByRole("searchbox", { name: "Tabelle suchen" }), "kamp");
        expect(listed()).toEqual(["new_kampagnenkanal"]);
        await user.selectOptions(solutionBox(), "Alle Lösungen");
        await user.clear(screen.getByRole("searchbox", { name: "Tabelle suchen" }));
        await waitFor(() => expect(listed()).toContain("contact"));
    });

    it("says so when the solution holds no tables", async () => {
        const { user } = await renderApp();
        await user.selectOptions(solutionBox(), "Leere Lösung");
        expect(await screen.findByText("Diese Lösung enthält keine Tabellen.")).toBeTruthy();
    });

    it("shows an error for a solution that could not be read and lets the user retry", async () => {
        let fail = true;
        const fake = createFakeDataverseClient();
        const flaky: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (fail && url.startsWith("solutioncomponents")) throw new Error("Zugriff verweigert");
                return fake.getJson(url);
            },
        };
        const { user } = await renderApp(flaky);
        await user.selectOptions(solutionBox(), "Anfragen-Verwaltung");
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("Die Tabellen dieser Lösung konnten nicht geladen werden.");
        expect(alert.textContent).toContain("Zugriff verweigert");
        fail = false;
        await user.click(within(alert).getByRole("button", { name: "Erneut laden" }));
        await waitFor(() => expect(listed()).toContain("new_anfrage"));
        expect(listed()).not.toContain("contact");
    });

    it("keeps the table list when the solutions cannot be listed", async () => {
        const fake = createFakeDataverseClient();
        const client: DataverseClient = {
            getEnvironment: () => fake.getEnvironment(),
            getJson: async (url) => {
                if (url.startsWith("solutions")) throw new Error("Zugriff verweigert");
                return fake.getJson(url);
            },
        };
        await renderApp(client);
        expect(listed()).toContain("contact");
        expect(screen.queryByRole("combobox", { name: "Lösung" })).toBeNull();
        expect(screen.getByText("Die Lösungen konnten nicht geladen werden.")).toBeTruthy();
    });
});
