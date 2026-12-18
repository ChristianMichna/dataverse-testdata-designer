/** The skill and the manifest teach an AI the tool: what they say has to be what the tool accepts. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createFakeDataverseClient } from "../../src/adapters/fake/fakeDataverseClient";
import { runAgentTool } from "../../src/core/agent";

const skill = readFileSync("agent-skill/testdata-designer/SKILL.md", "utf8");

describe("the agent skill", () => {
    it("has the plan example it shows pass a check", async () => {
        const example = /```json\n([\s\S]*?)\n```/.exec(skill)?.[1];
        expect(example).toBeDefined();
        const answer = await runAgentTool(
            { action: "check", plan: JSON.parse(example ?? "") as unknown },
            { client: createFakeDataverseClient(), now: () => new Date("2026-12-18T09:00:00Z"), seed: () => 1 },
        );
        expect(answer).toMatchObject({ status: "success", result: { problems: [] } });
    });

    it("has the front matter a skill needs", () => {
        expect(skill).toMatch(/^---\nname: testdata-designer\ndescription: .+\n---\n/);
    });
});
