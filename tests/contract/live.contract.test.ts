/**
 * Runs the contract against a real environment. Opt-in only, nothing runs in CI:
 * `DATAVERSE_URL=https://org.crm4.dynamics.com npm run test:contract:live`
 * Sign-in: the Azure CLI login (`az login` once, MFA works), or the client credentials of a
 * test-only app registration in DATAVERSE_TENANT_ID / DATAVERSE_CLIENT_ID / DATAVERSE_CLIENT_SECRET.
 * The write contract creates a few TDG-CONTR- records in standard tables and deletes them again.
 * Variables may also live in a gitignored `.env.local`.
 */
import { existsSync } from "node:fs";
import { describe, it } from "vitest";
import { createLiveDataverseClient, createLiveDataverseWriter } from "../support/liveDataverseClient";
import { describeDataverseContract } from "./dataverseContract";
import { describeWriteContract } from "./writeContract";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATAVERSE_URL;

if (url) {
    describeDataverseContract(`live (${url})`, () => Promise.resolve(createLiveDataverseClient(url)));
    describeWriteContract(`live (${url})`, () => Promise.resolve({ ...createLiveDataverseWriter(url), client: createLiveDataverseClient(url) }));
} else {
    describe("Dataverse contract: live", () => {
        it.skip("set DATAVERSE_URL to run the contract against a real environment", () => {});
    });
}
