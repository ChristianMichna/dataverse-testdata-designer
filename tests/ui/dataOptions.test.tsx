/** Language and factor of a plan: set in the bar above the canvas, shown in the plan size, saved with the collection. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { Collection } from "../../src/core/plan";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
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
        await user.click(await screen.findByRole("menuitem", { name: "Als Sammlungsdatei speichern" }));
        return (JSON.parse(saved.at(-1)?.content ?? "") as Collection).scenarios[0];
    };
    return { user, exported };
}

describe("relative dates in a date field", () => {
    const openBirthdate = async (user: ReturnType<typeof userEvent.setup>) => {
        const inspector = await editCard(user, "Kontakt");
        await pick(user, within(inspector).getByRole("combobox", { name: "Feld hinzufügen" }), "Geburtstag (birthdate)");
        return within(inspector).getByLabelText<HTMLInputElement>("Wert für Geburtstag");
    };

    it("keeps a relative date as text, turns a calendar date into a date input and refuses other text", async () => {
        const { user, exported } = await setup();
        const field = await openBirthdate(user);
        await user.type(field, "today+14d{Enter}");
        expect(field.type).toBe("text");
        expect(field.value).toBe("today+14d");
        await user.clear(field);
        await user.type(field, "tomorrow{Enter}");
        // The plan refused it, so the field shows the value it holds again.
        expect(field.value).toBe("today+14d");
        await user.clear(field);
        await user.type(field, "1990-05-17{Enter}");
        expect(field.type).toBe("date");
        expect((await exported())?.nodes[0]?.fields).toEqual({ birthdate: { kind: "fixed", value: "1990-05-17" } });
    });
});

/** The language of the generated values lives in the settings dialog, not in the plan bar. */
async function openDataLanguage(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Einstellungen" }));
    return within(screen.getByRole("dialog", { name: "Einstellungen" })).getByRole("combobox", { name: "Sprache der erzeugten Werte" });
}

describe("language and factor of a plan", () => {
    it("starts with German and factor 1, and writes neither to the file", async () => {
        const { user, exported } = await setup();
        expect(screen.queryByRole("combobox", { name: "Sprache der erzeugten Werte" })).toBeNull();
        expect((await openDataLanguage(user)).textContent).toContain("Deutsch");
        await user.keyboard("{Escape}");
        expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "Faktor für die Anzahl der Datensätze" }).value).toBe("1");
        expect(await exported()).not.toHaveProperty("locale");
        expect(await exported()).not.toHaveProperty("scale");
    });

    it("saves the chosen language and counts the records with the factor", async () => {
        const { user, exported } = await setup();
        await pick(user, await openDataLanguage(user), "Français");
        await user.click(within(screen.getByRole("dialog", { name: "Einstellungen" })).getByRole("button", { name: "Schließen" }));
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

describe("edge cases of a plan", () => {
    it("is a toggle that is off at first, saved with the collection", async () => {
        const { user, exported } = await setup();
        const toggle = screen.getByRole("button", { name: "Grenzfälle" });
        expect(toggle.getAttribute("aria-pressed")).toBe("false");
        expect(await exported()).not.toHaveProperty("edgeCases");
        await user.click(toggle);
        expect(toggle.getAttribute("aria-pressed")).toBe("true");
        expect(await exported()).toMatchObject({ edgeCases: true });
        await user.click(toggle);
        expect(await exported()).not.toHaveProperty("edgeCases");
    });
});
