/**
 * Running as another user: every create, update and action of the run is sent in the name of that user
 * (the header MSCRMCallerID), so records are created by them and plug-ins and business rules see their rights.
 * The user is found by full name before anything is written. The caller needs the privilege "Act on Behalf of
 * Another User".
 */
import type { DataverseClient, RequestHeaders } from "../ports";
import { existingRecordUrl } from "./existing";

/** The header that carries the id of the user to act as. */
const CALLER_HEADER = "MSCRMCallerID";

/** The headers for a run as the user with the full name `fullName`; throws when no user has that name. */
export async function impersonationHeaders(client: DataverseClient, fullName: string): Promise<RequestHeaders> {
    const answer = (await client.getJson(existingRecordUrl("systemusers", "systemuserid", "fullname", fullName))) as { value?: Array<Record<string, unknown>> };
    const id = answer.value?.[0]?.systemuserid;
    if (typeof id !== "string") throw new Error(`No user named "${fullName}" was found, so nothing was created.`);
    return { [CALLER_HEADER]: id };
}
