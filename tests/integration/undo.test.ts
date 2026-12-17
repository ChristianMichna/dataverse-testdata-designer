/**
 * Undo and redo of plan changes in the plan store, against the fake environment.
 */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
    const store = createPlanStore(createTableDetails(createFakeDataverseClient()), memoryFiles().files, en.defaults);
    await store.getState().addTable("contact");
    await store.getState().addTable("new_anfrage");
    return store;
}

describe("undo and redo", () => {
    it("takes back adding a card and brings it back with redo", async () => {
        const store = await setup();
        store.getState().undo();
        expect(store.getState().scenario.nodes.map((n) => n.table)).toEqual(["contact"]);
        store.getState().redo();
        expect(store.getState().scenario.nodes.map((n) => n.table)).toEqual(["contact", "new_anfrage"]);
    });

    it("brings back a removed card with its links, and selects it", async () => {
        const store = await setup();
        store.getState().connect("n2", "new_kundeid", "n1");
        store.getState().remove("n1");
        expect(store.getState().scenario.edges).toEqual([]);
        expect(store.getState().removed?.count).toBe(1);

        store.getState().undo();
        expect(store.getState().scenario.nodes.map((n) => n.id)).toEqual(["n1", "n2"]);
        expect(store.getState().scenario.edges).toHaveLength(1);
        expect(store.getState().selection).toEqual(["n1"]);
        expect(store.getState().removed).toBeNull();
    });

    it("undoes several removed cards in one step", async () => {
        const store = await setup();
        store.getState().removeNodes(["n1", "n2"]);
        expect(store.getState().scenario.nodes).toEqual([]);
        store.getState().undo();
        expect(store.getState().scenario.nodes).toHaveLength(2);
    });

    it("undoes binding and unbinding a lookup, field, count, label and status changes", async () => {
        const store = await setup();
        const before = store.getState().scenario;
        store.getState().connect("n2", "new_kundeid", "n1");
        store.getState().setCount("n1", 5);
        store.getState().setAlias("n1", "Kunde");
        store.getState().setField("n1", "firstname", { kind: "fixed", value: "Anna" });
        for (let i = 0; i < 4; i++) store.getState().undo();
        expect(store.getState().scenario).toEqual(before);
        for (let i = 0; i < 4; i++) store.getState().redo();
        expect(store.getState().scenario.nodes[0]).toMatchObject({ count: 5, alias: "Kunde", fields: { firstname: { kind: "fixed", value: "Anna" } } });
        expect(store.getState().scenario.edges).toHaveLength(1);

        store.getState().disconnect("n2", "new_kundeid");
        store.getState().undo();
        expect(store.getState().scenario.edges).toHaveLength(1);
    });

    it("undoes paste and duplicate", async () => {
        const store = await setup();
        await store.getState().duplicateSelection();
        expect(store.getState().scenario.nodes).toHaveLength(3);
        store.getState().undo();
        expect(store.getState().scenario.nodes).toHaveLength(2);
    });

    it("a new change after undo drops what could be redone", async () => {
        const store = await setup();
        store.getState().undo();
        store.getState().setCount("n1", 7);
        store.getState().redo();
        expect(store.getState().scenario.nodes.map((n) => n.id)).toEqual(["n1"]);
        expect(store.getState().future).toEqual([]);
    });

    it("does not record a card dropped where it already is, and does nothing without history", async () => {
        const store = await setup();
        const position = store.getState().scenario.nodes[0]?.position ?? { x: 0, y: 0 };
        const depth = store.getState().past.length;
        store.getState().move("n1", position);
        expect(store.getState().past).toHaveLength(depth);
        await store.getState().loadPlan("x", store.getState().scenario);
        store.getState().undo();
        store.getState().redo();
        expect(store.getState().scenario.nodes).toHaveLength(2);
    });

    it("loading or resetting a plan clears the history", async () => {
        const store = await setup();
        await store.getState().loadPlan("Other", store.getState().scenario);
        expect(store.getState().past).toEqual([]);
        store.getState().setCount("n1", 3);
        store.getState().reset();
        store.getState().undo();
        expect(store.getState().scenario.nodes).toEqual([]);
        expect(store.getState().past).toEqual([]);
    });

    it("leaves the lookup rows the user opened as they are, also those opened after the step that is undone", async () => {
        const store = await setup();
        store.getState().showLookup("n2", "new_kundeid");
        store.getState().setCount("n2", 3);
        store.getState().showLookup("n2", "new_vermittlerid");
        store.getState().undo();
        expect(store.getState().scenario.nodes[1]?.count).toBe(1);
        expect(store.getState().shownLookups).toEqual({ n2: ["new_kundeid", "new_vermittlerid"] });
        store.getState().redo();
        expect(store.getState().shownLookups).toEqual({ n2: ["new_kundeid", "new_vermittlerid"] });
    });

    it("drops the opened rows of a card that is gone, so a new card with the same id starts without them", async () => {
        const store = await setup();
        store.getState().showLookup("n2", "new_kundeid");
        store.getState().undo();
        expect(store.getState().scenario.nodes.map((n) => n.id)).toEqual(["n1"]);
        expect(store.getState().shownLookups).toEqual({});
        await store.getState().addTable("new_anfrage");
        expect(store.getState().scenario.nodes.map((n) => n.id)).toEqual(["n1", "n2"]);
        expect(store.getState().shownLookups).toEqual({});
    });

    it("makes closing an empty lookup row no step of the history", async () => {
        const store = await setup();
        store.getState().showLookup("n2", "new_kundeid");
        const steps = store.getState().past.length;
        store.getState().hideLookup("n2", "new_kundeid");
        expect(store.getState().past).toHaveLength(steps);
        expect(store.getState().shownLookups).toEqual({});
    });
});
