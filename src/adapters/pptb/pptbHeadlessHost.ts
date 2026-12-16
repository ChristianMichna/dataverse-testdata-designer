/**
 * The host objects of an automated run. PPTB loads the headless entry in Node and puts
 * dataverseAPI and toolboxAPI on globalThis for the connection the agent chose; windowed tools
 * find the same objects on window.
 */
import type { DataverseClient } from "../../core/ports";
import { createPptbDataverseClient } from "./pptbDataverseClient";

interface HeadlessHost {
    dataverseAPI?: DataverseAPI.API;
    toolboxAPI?: ToolBoxAPI.API;
}

export function createHeadlessClient(host: HeadlessHost = globalThis as HeadlessHost): DataverseClient {
    const { dataverseAPI, toolboxAPI } = host;
    if (!dataverseAPI || !toolboxAPI) throw new Error("Power Platform ToolBox did not provide its APIs to the automated run.");
    return createPptbDataverseClient(dataverseAPI, toolboxAPI);
}
