/**
 * Table and column names come from Dataverse in the language of the tool, not in the language
 * the Dataverse user happens to have set. The demo environment has German and English labels.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import type { Locale } from "../../src/ui/i18n";
import { memoryFiles } from "../support/memoryFiles";
import { memoryClipboard } from "../support/memoryClipboard";

function renderApp(locale: Locale) {
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale={locale}
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
}

describe("display names", () => {
    it("shows tables in English when the tool speaks English", async () => {
        renderApp("en");
        const list = await screen.findByRole("list", { name: "Tables" });
        expect(await within(list).findByRole("button", { name: "Add Contact to the canvas" })).toBeTruthy();
        expect(within(list).queryByRole("button", { name: /Kontakt/ })).toBeNull();
    });

    it("shows tables, cards and columns in German when the tool speaks German", async () => {
        const user = userEvent.setup();
        renderApp("de");
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        const main = screen.getByRole("main", { name: "Plan" });
        expect(await within(main).findByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
        expect(await screen.findByRole("table", { name: "Spalten von Kontakt" })).toBeTruthy();
    });
});
