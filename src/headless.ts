/**
 * The automated entry for AI agents (agents.headlessEntry in pptb.config.json, built to
 * dist/headless.cjs). PPTB calls invokeHeadless without a window. It reads metadata and checks
 * plans; creating records stays in the window, where the user confirms.
 */
import { createHeadlessClient } from "./adapters/pptb/pptbHeadlessHost";
import { systemClock } from "./adapters/systemClock";
import { createGovernor } from "./core/governor";
import { errorAnswer, isAction, runAgentTool, type AgentToolResult } from "./core/agent";

/** What PPTB hands to invokeHeadless besides the input. The caller's authToken is deliberately not used or logged. */
interface HeadlessContext {
    updateProgress: (percent: number, message: string) => void;
    logger: { info: (message: string) => void };
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Only a known action name is logged, never anything else the caller put into the input. */
function actionName(input: unknown): string {
    return typeof input === "object" && input !== null && "action" in input && isAction(input.action) ? input.action : "(unknown)";
}

export async function invokeHeadless(input: unknown, context: HeadlessContext): Promise<AgentToolResult> {
    const action = actionName(input);
    context.logger.info(`Testdata Designer: action ${action}`);
    context.updateProgress(10, "reading the metadata");
    let answer: AgentToolResult;
    try {
        answer = await runAgentTool(input, { client: createGovernor(systemClock).client(createHeadlessClient()), now: () => new Date(), seed: randomSeed });
    } catch (error) {
        answer = errorAnswer(error);
    }
    // An error text names what to change (table names, a missing connection), never record values.
    const ending = answer.status === "error" ? `error: ${answer.error}` : answer.status;
    context.logger.info(`Testdata Designer: ${action} finished with status ${ending}`);
    context.updateProgress(100, answer.status);
    return answer;
}
