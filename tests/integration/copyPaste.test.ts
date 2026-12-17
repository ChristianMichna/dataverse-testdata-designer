/**
 * Copying cards like on a whiteboard: a copy keeps what the user configured, the links between the
 * copied cards, and the links to cards that stay; paste can be repeated and lands where asked.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { loadTableDetail, type LookupInfo } from "../../src/core/metadata";
import { addNode, brokenPlanRule, connect, copyCards, emptyScenario, pasteCards, setAlias, setCount, type Scenario } from "../../src/core/plan";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

const lookups: Record<string, LookupInfo[]> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["contact", "new_anfrage"]) lookups[table] = (await loadTableDetail(client, table)).lookups;
});

function must(result: ReturnType<typeof connect>): Scenario {
    if (!result.ok) throw new Error(`connect refused: ${result.error}`);
    return result.scenario;
}

/** A customer, a broker and a request (3 per customer) pointing to both. */
function plan(): Scenario {
    let s = addNode(emptyScenario(), "contact", { x: 100, y: 100 }).scenario;
    s = addNode(s, "contact", { x: 100, y: 300 }).scenario;
    s = addNode(s, "new_anfrage", { x: 500, y: 200 }).scenario;
    s = setCount(setAlias(s, "n3", "Anfrage A"), "n3", 3);
    s = must(connect(s, { from: "n3", column: "new_kundeid", to: "n1" }, lookups.new_anfrage ?? []));
    return must(connect(s, { from: "n3", column: "new_vermittlerid", to: "n2" }, lookups.new_anfrage ?? []));
}

const shape = (s: Scenario) => s.edges.map((e) => `${e.from}>${e.to}:${e.column}:${e.mode}`);

describe("copy and paste of cards", () => {
    it("copies cards with their settings under new ids and moves them by the offset", () => {
        const s = plan();
        const { scenario, copies } = pasteCards(s, copyCards(s, ["n3"]), { x: 40, y: 40 });
        expect(copies).toEqual([{ from: "n3", to: "n4" }]);
        expect(scenario.nodes[3]).toMatchObject({ id: "n4", table: "new_anfrage", alias: "Anfrage A", count: 3, position: { x: 540, y: 240 } });
        // The original stays as it is.
        expect(scenario.nodes[2]).toEqual(s.nodes[2]);
    });

    it("keeps the links between copied cards and the links to cards that are not copied", () => {
        const s = plan();
        // Only the request: it keeps pointing to the same customer and broker.
        const alone = pasteCards(s, copyCards(s, ["n3"]), { x: 40, y: 40 }).scenario;
        expect(shape(alone)).toEqual([...shape(s), "n4>n1:new_kundeid:perParent", "n4>n2:new_vermittlerid:assign"]);

        // The request and the customer: the copy points to the copied customer, and to the broker that stays.
        const both = pasteCards(s, copyCards(s, ["n1", "n3"]), { x: 40, y: 40 }).scenario;
        expect(shape(both).slice(2)).toEqual(["n5>n4:new_kundeid:perParent", "n5>n2:new_vermittlerid:assign"]);

        // A copied customer does not collect links of cards that were not copied.
        const customer = pasteCards(s, copyCards(s, ["n1"]), { x: 40, y: 40 }).scenario;
        expect(shape(customer)).toEqual(shape(s));
        expect(brokenPlanRule(both)).toBeNull();
    });

    it("drops the link to a card that was deleted after copying, and lets the next link take over the count", () => {
        const s = plan();
        const clip = copyCards(s, ["n3"]);
        const without = { ...s, nodes: s.nodes.filter((n) => n.id !== "n1"), edges: s.edges.filter((e) => e.to !== "n1") };
        const { scenario } = pasteCards(without, clip, { x: 40, y: 40 });
        // The copy takes over; the original, which the test left without a "for each" lookup, is not touched by a paste.
        expect(shape(scenario)).toEqual(["n3>n2:new_vermittlerid:assign", "n4>n2:new_vermittlerid:perParent"]);
        expect(brokenPlanRule(scenario)).toBeNull();
    });

    it("does not reuse the id of a card that was deleted after copying for a link to another table", () => {
        const s = plan();
        const clip = copyCards(s, ["n3"]);
        // n1 (contact) is gone and a request takes the id n1 again: the link must not follow the id.
        let other = { ...s, nodes: s.nodes.filter((n) => n.id !== "n1"), edges: [] };
        other = { ...other, nodes: [...other.nodes, { ...(s.nodes[2] as Scenario["nodes"][number]), id: "n1" }] };
        expect(pasteCards(other, clip, { x: 0, y: 0 }).scenario.edges.some((e) => e.to === "n1")).toBe(false);
    });
});

const setup = () => createPlanStore(createTableDetails(createFakeDataverseClient()), memoryFiles().files, en.defaults);

describe("copy and paste in the plan store", () => {
    it("pastes the copied selection repeatedly, each time a bit further, and selects what was pasted", async () => {
        const store = setup();
        await store.getState().addTable("contact", { x: 100, y: 100 });
        store.getState().setSelection(["n1"]);
        store.getState().copySelection();
        expect(store.getState().clipboard).not.toBeNull();
        await store.getState().paste();
        await store.getState().paste();
        const { scenario, selection } = store.getState();
        expect(scenario.nodes.map((n) => [n.id, n.position.x, n.position.y])).toEqual([
            ["n1", 100, 100],
            ["n2", 140, 140],
            ["n3", 180, 180],
        ]);
        expect(selection).toEqual(["n3"]);
    });

    it("pastes at a given position, keeping the cards' arrangement", async () => {
        const store = setup();
        await store.getState().addTable("contact", { x: 100, y: 100 });
        await store.getState().addTable("account", { x: 400, y: 160 });
        store.getState().setSelection(["n1", "n2"]);
        store.getState().copySelection();
        await store.getState().paste({ x: 1000, y: 500 });
        expect(
            store
                .getState()
                .scenario.nodes.slice(2)
                .map((n) => n.position),
        ).toEqual([
            { x: 1000, y: 500 },
            { x: 1300, y: 560 },
        ]);
        expect(store.getState().selection).toEqual(["n3", "n4"]);
    });

    it("keeps the copy when the original is deleted, and loads the metadata of the pasted tables", async () => {
        const store = setup();
        await store.getState().addTable("new_anfrage", { x: 0, y: 0 });
        store.getState().showLookup("n1", "new_vermittlerid");
        store.getState().setSelection(["n1"]);
        store.getState().copySelection();
        store.getState().remove("n1");
        await store.getState().paste();
        expect(store.getState().scenario.nodes.map((n) => n.table)).toEqual(["new_anfrage"]);
        expect(store.getState().tables.new_anfrage).toBeDefined();
        // The lookups the user had opened on the card come along.
        expect(store.getState().shownLookups).toEqual({ n1: ["new_vermittlerid"] });
    });

    it("duplicates the selection at once without touching what was copied", async () => {
        const store = setup();
        await store.getState().addTable("contact", { x: 0, y: 0 });
        await store.getState().addTable("account", { x: 300, y: 0 });
        store.getState().setSelection(["n1"]);
        store.getState().copySelection();
        store.getState().setSelection(["n2"]);
        await store.getState().duplicateSelection();
        expect(store.getState().scenario.nodes.map((n) => n.table)).toEqual(["contact", "account", "account"]);
        await store.getState().paste();
        expect(store.getState().scenario.nodes.map((n) => n.table)).toEqual(["contact", "account", "account", "contact"]);
    });

    it("has nothing to copy or paste without a selection or an earlier copy", async () => {
        const store = setup();
        await store.getState().addTable("contact");
        store.getState().setSelection([]);
        store.getState().copySelection();
        expect(store.getState().clipboard).toBeNull();
        await store.getState().paste();
        await store.getState().duplicateSelection();
        expect(store.getState().scenario.nodes).toHaveLength(1);
    });

    it("moves several cards in one change and keeps a multiple selection", async () => {
        const store = setup();
        await store.getState().addTable("contact", { x: 0, y: 0 });
        await store.getState().addTable("account", { x: 300, y: 0 });
        store.getState().setSelection(["n1", "n2"]);
        store.getState().moveNodes({ n1: { x: 10, y: 20 }, n2: { x: 310, y: 20 } });
        expect(store.getState().scenario.nodes.map((n) => n.position)).toEqual([
            { x: 10, y: 20 },
            { x: 310, y: 20 },
        ]);
        expect(store.getState().selection).toEqual(["n1", "n2"]);
        expect(store.getState().selected).toBe("n2");
        store.getState().remove("n2");
        expect(store.getState().selection).toEqual(["n1"]);
    });

    it("forgets the copy when another plan is opened, so it cannot link to cards of the old plan", async () => {
        const store = setup();
        await store.getState().addTable("contact");
        store.getState().setSelection(["n1"]);
        store.getState().copySelection();
        await store.getState().loadPlan("Other", emptyScenario());
        await store.getState().paste();
        expect(store.getState().scenario.nodes).toHaveLength(0);
    });
});
