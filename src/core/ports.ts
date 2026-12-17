/**
 * Ports: the only doors from the core to the outside world.
 *
 * The core never touches a host API (PPTB, fetch, DOM). Every host provides adapters
 * for these interfaces, and tests use the in-memory fake in src/adapters/fake.
 */

export interface EnvironmentInfo {
    /** Display name of the connection, e.g. "Contoso DEV". */
    name: string;
    /** Environment URL, e.g. https://contoso-dev.crm4.dynamics.com */
    url: string;
    /** Stage label the host knows about (Dev, Test, UAT, Production), if any. */
    stage?: string;
}

/**
 * Read access to the Dataverse Web API.
 *
 * `getJson` takes a URL relative to `/api/data/v9.x/`, for example
 * `EntityDefinitions?$select=LogicalName`. Building the OData URL is the core's job,
 * so the same URLs run against the fake, PPTB and a live environment, and the
 * contract suite can prove they answer alike.
 */
export interface DataverseClient {
    /** The environment this client talks to, or null when nothing is connected. */
    getEnvironment(): Promise<EnvironmentInfo | null>;
    getJson(relativeUrl: string): Promise<unknown>;
}

/**
 * Write access for runs. `record` is a Web API body: column values by logical name and
 * lookups as `<navigation property>@odata.bind: "/<entity set>(<id>)"`. Every method rejects
 * with the error Dataverse returns. The single requests work on every host; the PPTB VS Code extension
 * has no executeBatch, so the many-at-once methods are optional and a run falls back to single requests.
 */
export interface DataverseWriter {
    /** Creates a record and returns its id. `headers` are extra HTTP headers of the request (see RequestHeaders). */
    create(table: string, record: Record<string, unknown>, headers?: RequestHeaders): Promise<string>;
    update(table: string, id: string, record: Record<string, unknown>, headers?: RequestHeaders): Promise<void>;
    /** Deletes a record; rejects like Dataverse does, e.g. when another record still points to it. Used only by the cleanup the user confirms. */
    delete(table: string, id: string, headers?: RequestHeaders): Promise<void>;
    /** Links two records through a many-to-many relationship (named by its schema name); rejects like Dataverse does, e.g. when the link exists. */
    associate(link: AssociationRequest): Promise<void>;
    /** Runs a Dataverse action such as WinOpportunity; bound actions name their record. */
    execute(action: ActionRequest, headers?: RequestHeaders): Promise<void>;
    /**
     * Only on hosts that can do it (PPTB createMultiple): creates records of one table in one request and
     * returns their ids in the order of `records`. Dataverse runs a request on a standard table as one
     * transaction, so a rejection means that no record of it was created: a run sends the records of a rejected
     * batch one by one and relies on that. Elastic tables may keep part of a batch, which would make the single
     * requests create some records twice; the live write contract checks the standard-table behaviour.
     * Like every writer method it must not rely on `this`: the run takes it out of the object.
     */
    createMany?: (table: string, records: Array<Record<string, unknown>>, headers?: RequestHeaders) => Promise<string[]>;
    /** Only on hosts that can do it (PPTB updateMultiple): every record holds the table's id column and the values to set. */
    updateMany?: (table: string, records: Array<Record<string, unknown>>, headers?: RequestHeaders) => Promise<void>;
}

/** Extra HTTP headers a run sends with its create, update and action requests, such as the one that skips custom plug-ins. */
export type RequestHeaders = Readonly<Record<string, string>>;

export interface AssociationRequest {
    table: string;
    id: string;
    relationship: string;
    otherTable: string;
    otherId: string;
}

export interface ActionRequest {
    name: string;
    bound?: { table: string; id: string };
    parameters: Record<string, unknown>;
}

/** Collections are exported and imported through file dialogs. Both return null when the user cancels. */
export interface FileStore {
    saveText(suggestedName: string, content: string): Promise<string | null>;
    openText(): Promise<string | null>;
}

/**
 * Small preferences that should outlive the window, e.g. the size of the work areas. Values are plain JSON.
 * Never for secrets or tokens. A missing or unreadable value reads as undefined; a failed write rejects.
 */
export interface Preferences {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
}

/** The system clipboard, e.g. for the cleanup FetchXML. */
export interface Clipboard {
    copyText(text: string): Promise<void>;
}

/**
 * How the host launched the tool. An AI agent launches it with an input (action, plan) and waits
 * for the answer; a user who opens the tool has no launch. Returning the answer ends the launch,
 * and the host then closes the window.
 */
export interface InvocationHost {
    /** The input the agent launched the tool with, or null when the user opened it. */
    getLaunch(): Promise<Record<string, unknown> | null>;
    returnData(answer: Record<string, unknown>): Promise<void>;
}

// SettingsStore, Random and Clock join this file with the increments that need them (see the architecture doc).
