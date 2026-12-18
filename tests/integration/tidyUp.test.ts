/** Tidy up and "a newly linked card follows its partner" in the plan store, against the fake environment. */
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { createPlanStore } from "../../src/app/planStore";
import { createTableDetails } from "../../src/app/tableDetails";
import { en } from "../../src/ui/i18n/en";
import { memoryFiles } from "../support/memoryFiles";

async function setup() {
    const store = createPlanStore(createTableDetails(createFakeDataverseClient()), memoryFiles().files, en.defaults);
    const get = () => store.getState();
    await get().addTable("contact", { x: 40, y: 40 });
    await get().addTable("new_anfrage", { x: 340, y: 40 });
    await get().addTable("contact", { x: 640, y: 40 });
    return { store, get, pos: (id: string) => get().scenario.nodes.find((n) => n.id === id)?.position };
}

describe("tidy up in the plan store", () => {
    it("arranges the cards by their links in one undo step and keeps the selection", async () => {
        const { get, pos } = await setup();
        // The request (n2) points to the contact n3, which stands behind it: the link runs against the flow.
        expect(get().connect("n2", "new_kundeid", "n3")).toBe(true);
        get().moveNodes({ n2: { x: 340, y: 40 } });
        get().setSelection(["n1", "n2"]);
        const before = get().scenario;
        const steps = get().past.length;

        get().tidyUp();
        expect((pos("n3")?.x ?? 0) + 240).toBeLessThanOrEqual(pos("n2")?.x ?? 0);
        expect(get().selection).toEqual(["n1", "n2"]);
        expect(get().past).toHaveLength(steps + 1);
        expect(get().scenario.nodes.every((n) => n.placedByHand === undefined)).toBe(true);

        get().undo();
        expect(get().scenario).toEqual(before);
        expect(get().selection).toEqual(["n1", "n2"]);
        get().redo();
        expect((pos("n3")?.x ?? 0) + 240).toBeLessThanOrEqual(pos("n2")?.x ?? 0);
    });

    it("adds no history step when the cards already stand as tidy up would put them", async () => {
        const { get } = await setup();
        get().connect("n2", "new_kundeid", "n1");
        get().tidyUp();
        const steps = get().past.length;
        get().tidyUp();
        expect(get().past).toHaveLength(steps);
    });

    it("arranges only the given cards and leaves the others where they are", async () => {
        const { get, pos } = await setup();
        get().connect("n2", "new_kundeid", "n3");
        const lonely = pos("n1");
        get().tidyUp(["n2", "n3"]);
        expect(pos("n1")).toEqual(lonely);
        expect((pos("n3")?.x ?? 0) + 240).toBeLessThanOrEqual(pos("n2")?.x ?? 0);
    });

    it("uses the sizes the canvas measured", async () => {
        const { get, pos } = await setup();
        await get().addTable("new_anfrage", { x: 0, y: 0 });
        get().connect("n2", "new_kundeid", "n1");
        get().connect("n4", "new_kundeid", "n1");
        get().setCardSizes({ n2: { height: 500 } });
        get().tidyUp();
        expect(Math.abs((pos("n4")?.y ?? 0) - (pos("n2")?.y ?? 0))).toBeGreaterThanOrEqual(500);
    });
});

describe("a card that gets linked", () => {
    it("moves next to its partner together with the link, as one undo step", async () => {
        const { get, pos } = await setup();
        const before = get().scenario;
        get().connect("n3", "parentcustomerid", "n1");
        // Contact to contact: n3 stood two columns right of n1 and now sits right behind it.
        expect(pos("n3")?.x).toBeLessThan(640);
        expect(get().scenario.edges).toHaveLength(1);
        get().undo();
        expect(get().scenario).toEqual(before);
    });

    it("stays where the user dragged it", async () => {
        const { get, pos } = await setup();
        get().moveNodes({ n3: { x: 900, y: 500 } });
        expect(get().scenario.nodes.find((n) => n.id === "n3")?.placedByHand).toBe(true);
        get().connect("n3", "parentcustomerid", "n1");
        expect(pos("n3")).toEqual({ x: 900, y: 500 });
    });

    it("moves again after tidy up cleared the mark", async () => {
        const { get, pos } = await setup();
        get().moveNodes({ n3: { x: 900, y: 500 } });
        get().tidyUp();
        get().connect("n3", "parentcustomerid", "n1");
        expect(pos("n3")?.x).toBeLessThan(900);
    });

    it("does not mark a card that was dropped where it already was", async () => {
        const { get } = await setup();
        get().moveNodes({ n1: { x: 40, y: 40 } });
        expect(get().scenario.nodes[0]?.placedByHand).toBeUndefined();
    });
});
