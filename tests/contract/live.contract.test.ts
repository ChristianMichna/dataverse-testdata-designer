/**
 * Runs the contract against a real environment with the developer's own login.
 * Opt-in only: `DATAVERSE_URL=https://org.crm4.dynamics.com npm run test:contract:live`
 * The token comes from the Azure CLI (`az login` once). Nothing runs in CI.
 */
import { describe, it } from "vitest";
import { createLiveDataverseClient } from "../support/liveDataverseClient";
import { describeDataverseContract } from "./dataverseContract";

const url = process.env.DATAVERSE_URL;

if (url) {
    describeDataverseContract(`live (${url})`, () => Promise.resolve(createLiveDataverseClient(url)));
} else {
    describe("Dataverse contract: live", () => {
        it.skip("set DATAVERSE_URL to run the contract against a real environment", () => {});
    });
}
