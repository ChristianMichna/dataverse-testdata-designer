/** Tidy up on the plan of the UX review (mockup U11): five cards with branching links, added in an order that makes links run behind cards. */
import { describe, expect, it } from "vitest";
import {
    addNode,
    connect,
    emptyScenario,
    moveBesidePartner,
    moveNode,
    parseCollection,
    serializeCollection,
    createCollection,
    tidyLayout,
    tidyUp,
    type Position,
    type Scenario,
} from "../../src/core/plan";
import type { LookupInfo } from "../../src/core/metadata";

const lookup = (column: string, target: string) =>
    ({ column, displayName: column, type: "lookup", requiredLevel: "none", targets: [{ table: target }] }) as unknown as LookupInfo;

/** Account, Contact, Case, Opportunity, Task: Contact -> Account, Case -> Account and Contact, Opportunity -> Account, Task -> Case. */
function chain(): Scenario {
    let s = emptyScenario();
    const slots: Array<[string, number]> = [
        ["account", 0],
        ["contact", 1],
        ["incident", 2],
        ["opportunity", 3],
        ["task", 4],
    ];
    for (const [table, i] of slots) s = addNode(s, table, { x: 40 + (i % 4) * 300, y: 40 + Math.floor(i / 4) * 180 }).scenario;
    const link = (from: string, column: string, to: string, target: string) => {
        const result = connect(s, { from, column, to }, [lookup(column, target)]);
        if (!result.ok) throw new Error(result.error);
        s = result.scenario;
    };
    link("n2", "parentcustomerid", "n1", "account");
    link("n3", "customerid", "n1", "account");
    link("n3", "primarycontactid", "n2", "contact");
    link("n4", "customerid", "n1", "account");
    link("n5", "regardingobjectid", "n3", "incident");
    return s;
}

const at = (positions: Record<string, Position>, id: string) => positions[id] as Position;

describe("tidyLayout", () => {
    it("puts the branching chain in columns by depth: Account, Contact and Opportunity, Case, Task", () => {
        const positions = tidyLayout(chain());
        const column = (id: string) => at(positions, id).x;
        expect(column("n1")).toBeLessThan(column("n2"));
        expect(column("n4")).toBe(column("n2"));
        expect(column("n2")).toBeLessThan(column("n3"));
        expect(column("n3")).toBeLessThan(column("n5"));
        // Contact (added second) stays above Opportunity, and Account is centred on its children.
        expect(at(positions, "n2").y).toBeLessThan(at(positions, "n4").y);
        expect(at(positions, "n1").y).toBeGreaterThan(at(positions, "n2").y);
    });

    it("orders the rows so that links do not cross", () => {
        let s = emptyScenario();
        for (let i = 0; i < 4; i++) s = addNode(s, "t", { x: 0, y: 0 }).scenario;
        const link = (from: string, to: string, column: string) => {
            const result = connect(s, { from, column, to }, [lookup(column, "t")]);
            if (!result.ok) throw new Error(result.error);
            s = result.scenario;
        };
        link("n3", "n2", "a");
        link("n4", "n1", "b");
        const positions = tidyLayout(s);
        // c1 (n4) belongs to p1 (n1), which is above p2: so c1 goes above c2.
        expect(at(positions, "n4").y).toBeLessThan(at(positions, "n3").y);
    });

    it("counts a card of an existing record as a parent", () => {
        let s = emptyScenario();
        s = addNode(s, "contact", { x: 0, y: 0 }).scenario;
        s = addNode(s, "account", { x: 500, y: 0 }).scenario;
        const marked = { ...s, nodes: s.nodes.map((n) => (n.id === "n2" ? { ...n, existing: { column: null, value: null } } : n)) };
        const linked = connect(marked, { from: "n1", column: "parentcustomerid", to: "n2" }, [lookup("parentcustomerid", "account")]);
        if (!linked.ok) throw new Error(linked.error);
        const positions = tidyLayout(linked.scenario);
        expect(at(positions, "n2").x).toBeLessThan(at(positions, "n1").x);
    });

    it("lays out a lone card and an empty plan", () => {
        expect(tidyLayout(emptyScenario())).toEqual({});
        const s = addNode(emptyScenario(), "contact", { x: 123, y: 45 }).scenario;
        expect(tidyLayout(s)).toEqual({ n1: { x: 123, y: 45 } });
    });

    it("uses the measured height of a card instead of an estimate", () => {
        const s = chain();
        const small = tidyLayout(s, { sizes: { n2: { height: 80 }, n4: { height: 80 } } });
        const tall = tidyLayout(s, { sizes: { n2: { height: 400 }, n4: { height: 80 } } });
        expect(at(tall, "n4").y - at(tall, "n2").y).toBeGreaterThan(at(small, "n4").y - at(small, "n2").y);
    });
});

describe("tidyUp", () => {
    it("clears the mark of a card that was placed by hand", () => {
        const placed = moveNode(chain(), "n1", { x: 900, y: 900 });
        expect(placed.nodes[0]?.placedByHand).toBe(true);
        expect(tidyUp(placed).nodes.every((n) => n.placedByHand === undefined)).toBe(true);
    });

    it("keeps the cards that are not arranged, where they are", () => {
        const s = chain();
        const result = tidyUp(s, { only: ["n3", "n5"] });
        for (const id of ["n1", "n2", "n4"]) expect(result.nodes.find((n) => n.id === id)?.position).toEqual(s.nodes.find((n) => n.id === id)?.position);
    });
});

describe("moveBesidePartner", () => {
    const base = (): Scenario => {
        let s = emptyScenario();
        for (const [i, table] of ["account", "contact", "opportunity"].entries()) s = addNode(s, table, { x: 40 + i * 412, y: 40 }).scenario;
        return s;
    };
    const linked = (s: Scenario, from: string, to: string) => {
        const result = connect(s, { from, column: "customerid", to }, [lookup("customerid", "account")]);
        if (!result.ok) throw new Error(result.error);
        return result.scenario;
    };

    it("moves a far-away card to the free place right of its partner", () => {
        const s = linked(base(), "n3", "n1");
        const moved = moveBesidePartner(s, "n3", "n1");
        const card = moved.nodes.find((n) => n.id === "n3");
        // Right of Account, and below Contact, which stands in the first free place.
        expect(card?.position.x).toBeGreaterThan(40 + 300);
        expect(card?.position.x).toBeLessThan(40 + 700);
        expect(moved.nodes.find((n) => n.id === "n2")?.position).toEqual({ x: 452, y: 40 });
        expect(card?.position.y).toBeGreaterThan(40);
        expect(card?.placedByHand).toBeUndefined();
    });

    it("leaves a card the user placed by hand where it is", () => {
        const s = linked(moveNode(base(), "n3", { x: 900, y: 60 }), "n3", "n1");
        expect(moveBesidePartner(s, "n3", "n1")).toBe(s);
    });

    it("leaves a card that already stands a column right of its partner where it is", () => {
        const s = linked(base(), "n2", "n1");
        expect(moveBesidePartner(s, "n2", "n1")).toBe(s);
    });
});

describe("collection files", () => {
    it("writes and reads the placed-by-hand mark, and reads files without it", () => {
        const placed = moveNode(chain(), "n1", { x: 5, y: 5 });
        const text = serializeCollection(createCollection("C", [placed]));
        const parsed = parseCollection(text);
        if (!parsed.ok) throw new Error(parsed.detail);
        expect(parsed.collection.scenarios[0]?.nodes.map((n) => n.placedByHand)).toEqual([true, undefined, undefined, undefined, undefined]);
        expect(text.match(/placedByHand/g)).toHaveLength(1);
    });
});
