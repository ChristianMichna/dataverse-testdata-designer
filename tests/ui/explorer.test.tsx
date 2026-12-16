/**
 * The explorer as a user sees it: real React tree, real store, real core, fake environment.
 * Drag & drop and canvas gestures get Vitest Browser Mode tests with the canvas increment.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { demoEnvironment } from "../../src/adapters/fake/fixtures/demoEnvironment";
import type { DataverseClient } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryFiles } from "../support/memoryFiles";
import { memoryLinks } from "../support/memoryLinks";
import { memorySettings } from "../support/memorySettings";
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
            settings={memorySettings().settings}
            links={memoryLinks().links}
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
                settings={memorySettings().settings}
                links={memoryLinks().links}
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
                settings={memorySettings().settings}
                links={memoryLinks().links}
            />,
        );
        expect((await screen.findByRole("status")).textContent).toContain("Keine Verbindung ausgewählt");
        expect(screen.getByText("Nicht verbunden")).toBeTruthy();
        expect(client.requests).toEqual([]);
    });
});
