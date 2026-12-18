/**
 * An AI launched the tool with a plan: a banner says so, the user reviews the plan on the canvas,
 * confirms the run as always or discards it, and the AI gets the answer.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "../../src/adapters/fake/fakeDataverseWriter";
import type { InvocationHost } from "../../src/core/ports";
import { App } from "../../src/ui/App";
import { memoryClipboard } from "../support/memoryClipboard";
import { memoryFiles } from "../support/memoryFiles";
import { editCard } from "../support/inspector";

const plan = { name: "Kontakte der KI", nodes: [{ table: "contact", count: 2 }] };

function setup(launch: Record<string, unknown>) {
    const answers: Array<Record<string, unknown>> = [];
    const invocation: InvocationHost = {
        getLaunch: () => Promise.resolve(launch),
        returnData: (answer) => {
            answers.push(answer);
            return Promise.resolve();
        },
    };
    const writer = createFakeDataverseWriter();
    render(
        <App
            client={createFakeDataverseClient()}
            writer={writer}
            invocation={invocation}
            hostMode="light"
            locale="de"
            files={memoryFiles().files}
            clipboard={memoryClipboard().clipboard}
        />,
    );
    return { user: userEvent.setup(), answers, writer };
}

describe("a plan from an AI", () => {
    it("shows the plan on the canvas with a note that the AI made it, and creates nothing yet", async () => {
        const { writer, answers } = setup({ action: "run", plan });
        const banner = await screen.findByRole("status", { name: "Hinweis der KI" });
        expect(banner.textContent).toContain("bestätigst");
        expect(within(await screen.findByRole("main", { name: "Plan" })).getByRole("group", { name: "Karte Kontakt" })).toBeTruthy();
        expect(screen.getByRole("textbox", { name: "Name der Sammlung" })).toHaveProperty("value", "Kontakte der KI");
        expect(writer.records.size).toBe(0);
        expect(answers).toEqual([]);
    });

    it("runs after the user's confirmation and hands the result back to the AI", async () => {
        const { user, writer, answers } = setup({ action: "run", plan });
        await screen.findByRole("status", { name: "Hinweis der KI" });
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        await waitFor(() => expect(answers).toHaveLength(1));
        expect(answers[0]).toMatchObject({ status: "success", result: { created: 2 } });
        expect(writer.records.size).toBe(2);
        expect((await screen.findByRole("status", { name: "Hinweis der KI" })).textContent).toContain("Antwort");
    });

    it("does not let the user discard the plan once the run has started, and answers when it ends", async () => {
        const { user, writer, answers } = setup({ action: "run", plan });
        await screen.findByRole("status", { name: "Hinweis der KI" });
        await within(await editCard(user, "Kontakt")).findByRole("combobox", { name: "Status" });
        const release = writer.hold();
        await user.click(screen.getByRole("button", { name: "Lauf starten" }));
        await user.click(screen.getByRole("button", { name: "Anlegen" }));
        expect(await screen.findByText(/Der Lauf für die KI läuft/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Verwerfen" })).toBeNull();
        release();
        await waitFor(() => expect(answers).toHaveLength(1));
        expect(answers[0]).toMatchObject({ status: "success", result: { created: 2 } });
    });

    it("tells the AI when the user discards the plan", async () => {
        const { user, answers, writer } = setup({ action: "run", plan });
        await user.click(await screen.findByRole("button", { name: "Verwerfen" }));
        await waitFor(() => expect(answers).toEqual([{ status: "cancelled" }]));
        expect(writer.records.size).toBe(0);
    });

    it("explains a plan that cannot be read", async () => {
        const { answers } = setup({ action: "run", plan: { nodes: [{ count: 2 }] } });
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toMatch(/^Fehler:.*plan\.nodes\[0\]\.table/);
        expect(answers).toHaveLength(1);
    });

    describe("a cleanup request", () => {
        const cleanup = { action: "cleanup", plan, runId: "AB234" };

        it("names the run and waits for the user, creating no job yet", async () => {
            const { writer, answers } = setup(cleanup);
            const banner = await screen.findByRole("status", { name: "Hinweis der KI" });
            expect(banner.textContent).toContain("AB234");
            expect(banner.textContent).toContain("Contoso DEV (Demo)");
            expect(banner.textContent).toContain("https://contoso-dev.crm4.dynamics.com");
            expect(banner.textContent).toContain("contact");
            expect(banner.textContent).toContain("bestätigst");
            expect(writer.bulkDeleteJobs).toEqual([]);
            expect(answers).toEqual([]);
        });

        it("creates the bulk-delete job for the run after the user's confirmation and tells the AI", async () => {
            const { user, writer, answers } = setup(cleanup);
            await screen.findByRole("status", { name: "Hinweis der KI" });
            await user.click(await screen.findByRole("button", { name: "Aufräum-Job anlegen" }));
            await waitFor(() => expect(answers).toHaveLength(1));
            expect(answers[0]).toMatchObject({ status: "success", result: { runId: "AB234", tables: ["contact"] } });
            expect(writer.bulkDeleteJobs).toHaveLength(1);
            expect(writer.bulkDeleteJobs[0]?.queries).toMatchObject([{ table: "contact", beginsWith: "TDG-AB234-" }]);
        });

        it("tells the AI when the user discards the request", async () => {
            const { user, writer, answers } = setup(cleanup);
            await user.click(await screen.findByRole("button", { name: "Verwerfen" }));
            await waitFor(() => expect(answers).toEqual([{ status: "cancelled" }]));
            expect(writer.bulkDeleteJobs).toEqual([]);
        });

        it("refuses a run id that is not one, without asking the user", async () => {
            const { answers, writer } = setup({ ...cleanup, runId: "TDG-%" });
            const alert = await screen.findByRole("alert");
            expect(alert.textContent).toContain("runId");
            expect(answers).toHaveLength(1);
            expect(answers[0]).toMatchObject({ status: "error" });
            expect(writer.bulkDeleteJobs).toEqual([]);
        });
    });
});
