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

/** The headers for a run as the user with the full name `fullName`; throws when no user, or more than one, has that name. */
export async function impersonationHeaders(client: DataverseClient, fullName: string): Promise<RequestHeaders> {
    // Two are asked for: full names are not unique, and acting as an arbitrary one of two users would be worse than stopping.
    const answer = (await client.getJson(existingRecordUrl("systemusers", "systemuserid", "fullname", fullName, 2))) as {
        value?: Array<Record<string, unknown>>;
    };
    const found = answer.value ?? [];
    if (found.length === 0) throw new Error(`No user named "${fullName}" was found, so nothing was created.`);
    if (found.length > 1) throw new Error(`More than one user is named "${fullName}", so nothing was created. Use a name that only one user has.`);
    const id = found[0]?.systemuserid;
    if (typeof id !== "string") throw new Error(`The user "${fullName}" has no id, so nothing was created.`);
    return { [CALLER_HEADER]: id };
}
