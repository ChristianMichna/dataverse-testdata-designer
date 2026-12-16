/** Whatever an AI sends as a plan, reading it never throws and never yields a plan that breaks the plan rules. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readAgentPlan } from "../../src/core/agent";
import { brokenPlanRule } from "../../src/core/plan";

const jsonArb = fc.jsonValue();

/** Plans that look like plans: a few cards and edges between them, with values that are sometimes wrong. */
const planLikeArb = fc.record({
    nodes: fc.array(
        fc.record(
            { table: fc.oneof(fc.constantFrom("contact", "account"), jsonArb), count: fc.oneof(fc.integer({ min: -2, max: 1200 }), jsonArb) },
            { requiredKeys: [] },
        ),
        { maxLength: 8 },
    ),
    edges: fc.array(
        fc.record({ from: fc.constantFrom("n1", "n2", "n3", "n9"), to: fc.constantFrom("n1", "n2", "n3", "n9"), column: fc.constantFrom("a", "b", "c") }),
        { maxLength: 8 },
    ),
});

describe("readAgentPlan properties", () => {
    it("never throws on arbitrary JSON", () => {
        fc.assert(fc.property(jsonArb, (input) => typeof readAgentPlan(input).ok === "boolean"));
    });

    it("only returns plans that keep the plan rules and have a position for every card", () => {
        fc.assert(
            fc.property(planLikeArb, (input) => {
                const result = readAgentPlan(input);
                if (!result.ok) return;
                expect(brokenPlanRule(result.scenario)).toBeNull();
                expect(result.scenario.nodes.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
            }),
        );
    });
});
