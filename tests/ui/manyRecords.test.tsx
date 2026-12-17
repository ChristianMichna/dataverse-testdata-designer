/**
 * A plan that creates more than 1000 records still runs, but says so in the plan bar, in the Problems tab and in the
 * confirmation. German texts.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createNoInvocation } from "../../src/adapters/browser/noInvocation";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import { App } from "../../src/ui/App";
import { editCard } from "../support/inspector";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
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
    await screen.findByRole("list", { name: "Tabellen" });
    /** A contact card with `count` records. */
    const addContacts = async (count: number) => {
        await user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
        const inspector = await editCard(user, "Kontakt");
        const field = within(inspector).getByRole("spinbutton", { name: "Anzahl" });
        await user.clear(field);
        await user.type(field, `${String(count)}{Enter}`);
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
    };
    /** One card more with a single record: 1000 records and one more, just over the limit. */
    const addOneMore = async () => user.click(await screen.findByRole("button", { name: "Kontakt zur Fläche hinzufügen" }));
    const planSize = () => document.querySelector<HTMLElement>(".planbar-size") as HTMLElement;
    const startButton = () => screen.getByRole("button", { name: "Lauf starten" });
    return { user, addContacts, addOneMore, planSize, startButton };
}

describe("a plan with more than 1.000 records", () => {
    it("shows no warning at exactly 1.000", async () => {
        const { addContacts, planSize, user } = await setup();
        await addContacts(1000);
        expect(planSize().textContent).toBe("1 Karte · 0 Verweise · 1000 Datensätze");
        expect(planSize().title).toBe("");
        await user.click(screen.getByRole("tab", { name: /^Probleme/ }));
        expect(screen.getByText("Keine Probleme. Der Plan kann laufen.")).toBeTruthy();
    });

    it("warns in the plan bar with a sign beside the colour, a tooltip and a word for screen readers", async () => {
        const { addContacts, addOneMore, planSize } = await setup();
        await addContacts(1000);
        await addOneMore();
        const size = planSize();
        expect(size.title).toBe("Dieser Plan legt 1.001 Datensätze an, mehr als 1.000. Siehe Probleme.");
        expect(size.querySelector("svg")).not.toBeNull();
        expect(size.textContent).toBe("Warnung: 2 Karten · 0 Verweise · 1001 Datensätze");
    });

    it("lists a warning in the Problems tab that does not stop the run", async () => {
        const { addContacts, addOneMore, startButton, user } = await setup();
        await addContacts(1000);
        await addOneMore();
        const tab = screen.getByRole("tab", { name: /^Probleme/ });
        expect(tab.textContent).toBe("Probleme1");
        await user.click(tab);
        const list = screen.getByRole("list", { name: "Probleme" });
        expect(within(list).getByRole("listitem").textContent).toBe(
            "Warnung: Dieser Plan legt 1.001 Datensätze an, mehr als 1.000. Der Lauf dauert eine Weile: prüfe die Anzahlen und die „je“-Verweise. Er kann trotzdem starten.",
        );
        expect(within(list).queryByRole("button")).toBeNull();
        expect(startButton().getAttribute("aria-disabled")).toBe("false");
    });

    it("says so in the confirmation, which can still be confirmed", async () => {
        const { addContacts, addOneMore, startButton, user } = await setup();
        await addContacts(1000);
        await addOneMore();
        await user.click(startButton());
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Dieser Lauf legt 1.001 Datensätze an, mehr als 1.000.")).toBeTruthy();
        expect(within(dialog).getByRole("button", { name: "Anlegen" })).toBeTruthy();
    });

    it("leaves the confirmation as it was for a small plan", async () => {
        const { addContacts, startButton, user } = await setup();
        await addContacts(3);
        await user.click(startButton());
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByText(/mehr als/)).toBeNull();
    });
});
