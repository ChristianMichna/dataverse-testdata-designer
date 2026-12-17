/** Language and factor of a plan: set in the bar above the canvas, shown in the plan size, saved with the collection. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { pick } from "../support/pick";

async function setup() {
    const user = userEvent.setup();
    const { files, saved } = memoryFiles();
    render(
        <App
            invocation={createNoInvocation()}
            client={createFakeDataverseClient()}
            writer={createFakeDataverseWriter()}
            hostMode="light"
            locale="de"
            files={files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    await screen.findByRole("list", { name: "Tabellen" });
    await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
    const exported = async () => {
        await user.click(screen.getByRole("button", { name: "Exportieren" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0];
    };
    return { user, exported };
}

describe("language and factor of a plan", () => {
    it("starts with German and factor 1, and writes neither to the file", async () => {
        const { exported } = await setup();
        expect(screen.getByRole("combobox", { name: "Sprache der erzeugten Werte" }).textContent).toContain("Deutsch");
        expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "Faktor für die Anzahl der Datensätze" }).value).toBe("1");
        expect(await exported()).not.toHaveProperty("locale");
        expect(await exported()).not.toHaveProperty("scale");
    });

    it("saves the chosen language and counts the records with the factor", async () => {
        const { user, exported } = await setup();
        await pick(user, screen.getByRole("combobox", { name: "Sprache der erzeugten Werte" }), "Français");
        const factor = screen.getByRole("spinbutton", { name: "Faktor für die Anzahl der Datensätze" });
        await user.clear(factor);
        await user.type(factor, "7{Enter}");
        expect(screen.getByText(/7 Datensätze/)).toBeTruthy();
        expect(await exported()).toMatchObject({ locale: "fr", scale: 7 });
    });

    it("refuses a factor that is not a whole number from 1 up and shows the factor it keeps", async () => {
        const { user } = await setup();
        const factor = screen.getByRole<HTMLInputElement>("spinbutton", { name: "Faktor für die Anzahl der Datensätze" });
        for (const bad of ["0", "-3", "2.5"]) {
            await user.clear(factor);
            await user.type(factor, `${bad}{Enter}`);
            expect(factor.value).toBe("1");
        }
    });
});
