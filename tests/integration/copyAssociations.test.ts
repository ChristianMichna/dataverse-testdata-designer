/** A copy of a card keeps its many-to-many links, like it keeps its lookups. */
import { beforeAll, describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { loadTableDetail, type TableDetail } from "../../src/core/metadata";
import { addNode, associate, brokenPlanRule, copyCards, emptyScenario, pasteCards, removeNode, type CommandResult, type Scenario } from "../../src/core/plan";

const tables: Record<string, TableDetail> = {};

beforeAll(async () => {
    const client = createFakeDataverseClient();
    for (const table of ["new_anfrage", "product"]) tables[table] = await loadTableDetail(client, table);
});

const ok = (result: CommandResult): Scenario => {
    if (!result.ok) throw new Error(result.error);
    return result.scenario;
};

/** An inquiry (n1) and a product (n2), linked through new_anfrage_product. */
function plan(): Scenario {
    let s = addNode(emptyScenario(), "new_anfrage", { x: 0, y: 0 }).scenario;
    s = addNode(s, "product", { x: 300, y: 0 }).scenario;
    return ok(associate(s, { from: "n1", to: "n2", relationship: "new_anfrage_product", mode: "turn" }, tables));
}

const shape = (s: Scenario) => (s.associations ?? []).map((a) => `${a.id} ${a.from}>${a.to} ${a.relationship} ${a.mode}`);

describe("copy and paste of cards that have many-to-many links", () => {
    it("links the copies to each other when both cards are copied", () => {
        const s = plan();
        const pasted = pasteCards(s, copyCards(s, ["n1", "n2"]), { x: 40, y: 40 }).scenario;
        expect(shape(pasted)).toEqual(["a1 n1>n2 new_anfrage_product turn", "a2 n3>n4 new_anfrage_product turn"]);
        expect(brokenPlanRule(pasted)).toBeNull();
    });

    it("links the copy to the card that stays when only one side is copied", () => {
        const s = plan();
        expect(shape(pasteCards(s, copyCards(s, ["n1"]), { x: 40, y: 40 }).scenario)).toEqual([
            "a1 n1>n2 new_anfrage_product turn",
            "a2 n3>n2 new_anfrage_product turn",
        ]);
        expect(shape(pasteCards(s, copyCards(s, ["n2"]), { x: 40, y: 40 }).scenario)).toEqual([
            "a1 n1>n2 new_anfrage_product turn",
            "a2 n1>n3 new_anfrage_product turn",
        ]);
    });

    it("drops the link when the card it points to is gone", () => {
        const s = plan();
        const clip = copyCards(s, ["n1"]);
        const withoutProduct = removeNode(s, "n2");
        expect(pasteCards(withoutProduct, clip, { x: 40, y: 40 }).scenario.associations).toBeUndefined();
    });

    it("does not link the copy to a card of another table that took over the id of the card that was gone", () => {
        const s = plan();
        const clip = copyCards(s, ["n1"]);
        // n2 (a product) is removed; the next card added gets n2 again, but is an inquiry.
        const swapped = addNode(removeNode(s, "n2"), "new_anfrage", { x: 300, y: 0 }).scenario;
        expect(swapped.nodes.map((n) => `${n.id}:${n.table}`)).toEqual(["n1:new_anfrage", "n2:new_anfrage"]);
        expect(pasteCards(swapped, clip, { x: 40, y: 40 }).scenario.associations).toBeUndefined();
    });

    it("can be pasted again and again without clashing ids", () => {
        const s = plan();
        const clip = copyCards(s, ["n1"]);
        const twice = pasteCards(pasteCards(s, clip, { x: 40, y: 40 }).scenario, clip, { x: 80, y: 80 }).scenario;
        expect(shape(twice)).toEqual(["a1 n1>n2 new_anfrage_product turn", "a2 n3>n2 new_anfrage_product turn", "a3 n4>n2 new_anfrage_product turn"]);
    });
});
