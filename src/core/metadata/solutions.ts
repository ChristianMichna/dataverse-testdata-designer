import type { DataverseClient } from "../ports";
import type { SolutionSummary, TableSummary } from "./model";
import { bool, collection, str, type Raw } from "./raw";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The component type of a table (entity) in solutioncomponents. Columns, forms and so on have other types. */
const ENTITY_COMPONENT = 1;

const solutionsUrl = "solutions?$select=solutionid,uniquename,friendlyname,ismanaged&$filter=isvisible eq true";

/**
 * The solutions a user can pick to narrow the table list: the visible ones, unmanaged first, each group by name.
 * The Default solution is left out because it contains every table, which is what "all tables" already shows.
 */
export async function loadSolutions(client: DataverseClient): Promise<SolutionSummary[]> {
    return collection(await client.getJson(solutionsUrl), solutionsUrl)
        .map(toSolution)
        .filter((s) => s.uniqueName !== "Default")
        .sort(
            (a, b) =>
                Number(a.isManaged) - Number(b.isManaged) ||
                a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }) ||
                a.uniqueName.localeCompare(b.uniqueName),
        );
}

function toSolution(raw: Raw): SolutionSummary {
    const uniqueName = str(raw, "uniquename");
    return { id: str(raw, "solutionid"), uniqueName, displayName: str(raw, "friendlyname") || uniqueName, isManaged: bool(raw, "ismanaged") };
}

/**
 * The logical names of the tables a solution contains. A solution that holds only a column or a form of a table
 * does not contain the table itself, so it does not list it. Components whose table is not in `catalog`
 * (private tables, tables the user may not see) are dropped.
 */
export async function loadSolutionTables(client: DataverseClient, solutionId: string, catalog: readonly TableSummary[]): Promise<Set<string>> {
    if (!GUID.test(solutionId)) throw new Error(`"${solutionId}" is not a solution id.`);
    const url = `solutioncomponents?$select=objectid&$filter=_solutionid_value eq ${solutionId} and componenttype eq ${ENTITY_COMPONENT}`;
    const ids = new Set(collection(await client.getJson(url), url).map((row) => str(row, "objectid").toLowerCase()));
    return new Set(catalog.filter((t) => ids.has(t.metadataId.toLowerCase())).map((t) => t.logicalName));
}
