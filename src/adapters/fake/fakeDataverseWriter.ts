/**
 * In-memory DataverseWriter on the raw demo metadata. It keeps the records it creates and
 * enforces the rules Dataverse enforces for the requests a run sends: known columns,
 * bindings through a navigation property to an existing record of the right entity set,
 * and status reasons that belong to their state. The write contract (tests/contract) runs
 * the same assertions against this fake and a live environment.
 */
import type { ActionRequest, AssociationRequest, DataverseWriter, RequestHeaders } from "../../core/ports";
import { demoEnvironment, type RawEnvironment } from "./fixtures/demoEnvironment";

type Json = Record<string, unknown>;

interface FakeRecord {
    table: string;
    values: Json;
    state: number;
    reason: number | null;
}

interface FakeRequest {
    method: "create" | "update" | "delete" | "execute" | "associate" | "createMany" | "updateMany";
    /** For createMany and updateMany: how many records the request holds. */
    size?: number;
    /** For actions the message name, e.g. WinOpportunity. */
    name?: string;
    table: string;
    values: Json;
    /** The extra headers the request came with, if any. */
    headers?: RequestHeaders;
}

export interface FakeDataverseWriter extends DataverseWriter {
    createMany(table: string, records: Json[], headers?: RequestHeaders): Promise<string[]>;
    updateMany(table: string, records: Json[], headers?: RequestHeaders): Promise<void>;
    /** The links made so far, in order; a rejected one is not in the list. */
    readonly associations: AssociationRequest[];
    /** The bulk-delete jobs created so far (the fake does not run them): the name and, per table, what the name must begin with. */
    readonly bulkDeleteJobs: Array<{ name: string; startAt: string; queries: Array<{ table: string; column: string; beginsWith: string }> }>;
    /** Created records by id. */
    readonly records: Map<string, FakeRecord>;
    /** Every request in the order it arrived, rejected ones included. */
    readonly requests: FakeRequest[];
    /**
     * Rejects the next request of this kind on the table with the message, like a plug-in or a lock would. A planted
     * failure of kind "create" also hits a createMany: that batch is rejected as a whole and the failure is repeated
     * once for the first record of it when that is sent alone. "createMany" and "updateMany" reject only the batch.
     */
    failNext(table: string, message: string, method?: FakeRequest["method"]): void;
    /** The columns of a created record as a read would answer them (written values, state and reason, and what `compute` planted); null when there is none. */
    row(table: string, id: string): Json | null;
    /** Plants what Dataverse would work out itself (a calculated or rollup column) on a created record; the fake computes nothing. */
    compute(id: string, values: Json): void;
    /** Keeps every create waiting until the returned release function is called, like a slow environment. */
    hold(): () => void;
}

const BIND = "@odata.bind";
const EDM_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EDM_DATE_TIME_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** The state a new record starts in. */
const INITIAL_STATE = 0;

/** Dataverse's close messages: the table they close, the parameter carrying the close activity, the state they set and the state they need. */
const CLOSE_MESSAGES: Record<string, { table: string; parameter: string; state: number; from: number }> = {
    CancelSalesOrder: { table: "salesorder", parameter: "OrderClose", state: 2, from: 0 },
    FulfillSalesOrder: { table: "salesorder", parameter: "OrderClose", state: 3, from: 0 },
    WinQuote: { table: "quote", parameter: "QuoteClose", state: 2, from: 1 },
    CloseQuote: { table: "quote", parameter: "QuoteClose", state: 3, from: 1 },
    WinOpportunity: { table: "opportunity", parameter: "OpportunityClose", state: 1, from: 0 },
    LoseOpportunity: { table: "opportunity", parameter: "OpportunityClose", state: 2, from: 0 },
    CloseIncident: { table: "incident", parameter: "IncidentResolution", state: 1, from: 0 },
};

/** States an update cannot set; only their message reaches them. */
const MESSAGE_ONLY_STATES: Record<string, number[]> = { salesorder: [2, 3, 4], quote: [2, 3], opportunity: [1, 2], incident: [1] };

export function createFakeDataverseWriter(env: RawEnvironment = demoEnvironment): FakeDataverseWriter {
    const records = new Map<string, FakeRecord>();
    // The records the environment already has: a created record can point to them, but they are not created by a run.
    const seeded = new Map<string, string>();
    for (const [table, rows] of Object.entries(env.records ?? {})) {
        const idColumn = String(env.entityDefinitions.find((t) => t.LogicalName === table)?.PrimaryIdAttribute);
        for (const row of rows) seeded.set(String(row[idColumn]), table);
    }
    const requests: FakeRequest[] = [];
    const associations: AssociationRequest[] = [];
    const bulkDeleteJobs: FakeDataverseWriter["bulkDeleteJobs"] = [];
    const failures: Array<{ table: string; message: string; method: FakeRequest["method"] }> = [];
    let counter = 0;
    let held: Promise<void> = Promise.resolve();

    const attributes = (table: string) => {
        const list = env.attributes[table];
        if (!list) throw new Error(`Could not find an entity with LogicalName '${table}'.`);
        return list;
    };

    /** The state a status reason belongs to, or undefined when the table has no such reason. */
    const stateOf = (table: string, reason: number) => {
        const status = attributes(table).find((a) => a.LogicalName === "statuscode") as
            { OptionSet?: { Options: Array<{ Value: number; State: number }> } } | undefined;
        return status?.OptionSet?.Options.find((o) => o.Value === reason)?.State;
    };

    function checkBinding(table: string, key: string, value: unknown) {
        const nav = key.slice(0, -BIND.length);
        const relationship = env.relationships.find((r) => r.ReferencingEntity === table && r.ReferencingEntityNavigationPropertyName === nav);
        if (!relationship) throw new Error(`An undeclared property '${nav}' which only has property annotations in the payload was found.`);
        // An owner is one relationship to the virtual table "owner": a user or a team, the binding says which.
        const targets = relationship.ReferencedEntity === "owner" ? ["systemuser", "team"] : [String(relationship.ReferencedEntity)];
        const m = /^\/(\w+)\(([0-9a-f-]{36})\)$/.exec(String(value));
        const target = env.entityDefinitions.find((t) => targets.includes(String(t.LogicalName)) && t.EntitySetName === m?.[1]);
        if (!m || !target) throw new Error(`The binding '${String(value)}' does not point to the entity set of ${targets.join(" or ")}.`);
        const bound = records.get(m[2] ?? "")?.table ?? seeded.get(m[2] ?? "");
        if (bound !== target.LogicalName) throw new Error(`${String(target.LogicalName)} With Id = ${m[2] ?? ""} Does Not Exist`);
    }

    /** DateOnly behaviour is Edm.Date, every other date column Edm.DateTimeOffset. */
    function checkDate(attribute: Json, value: unknown) {
        const dateOnly = (attribute.DateTimeBehavior as { Value: string }).Value === "DateOnly";
        const pattern = dateOnly ? EDM_DATE : EDM_DATE_TIME_OFFSET;
        if (typeof value !== "string" || !pattern.test(value)) {
            throw new Error(`Cannot convert the literal '${String(value)}' to the expected type '${dateOnly ? "Edm.Date" : "Edm.DateTimeOffset"}'.`);
        }
    }

    /** An image column takes the picture as base64; text that is no picture is refused. The check (the first bytes of a png, jpeg or gif) approximates Dataverse's own. */
    function checkImage(column: string, value: unknown) {
        if (typeof value !== "string" || !/^(iVBORw0KGgo|\/9j\/|R0lGOD)[A-Za-z0-9+/]*={0,2}$/.test(value)) {
            throw new Error(`The value of the image column '${column}' is not a base64 picture (png, jpeg or gif).`);
        }
    }

    /** A multi-select column is Edm.String: the values of its options, separated by commas, each at most once. */
    function checkMultiSelect(attribute: Json, value: unknown) {
        const options = (attribute.OptionSet as { Options: Array<{ Value: number }> }).Options.map((o) => String(o.Value));
        const parts = typeof value === "string" ? value.split(",") : [];
        if (parts.length === 0 || new Set(parts).size !== parts.length || !parts.every((p) => options.includes(p))) {
            throw new Error(`The value '${String(value)}' is not valid for the multi-select column '${String(attribute.LogicalName)}'.`);
        }
    }

    function checkValues(table: string, values: Json) {
        const known = new Map(attributes(table).map((a) => [a.LogicalName, a]));
        for (const [key, value] of Object.entries(values)) {
            if (key.endsWith(BIND)) {
                checkBinding(table, key, value);
                continue;
            }
            const attribute = known.get(key);
            if (!attribute) throw new Error(`Invalid property '${key}' was found in entity 'Microsoft.Dynamics.CRM.${table}'.`);
            if (attribute.AttributeType === "DateTime") checkDate(attribute, value);
            if (String(attribute["@odata.type"]).endsWith(".ImageAttributeMetadata")) checkImage(key, value);
            if (String(attribute["@odata.type"]).endsWith(".MultiSelectPicklistAttributeMetadata")) checkMultiSelect(attribute, value);
        }
    }

    /** With enforced transitions a reason may only change to the reasons its TransitionData lists. */
    function checkTransition(table: string, from: number | null, to: number | null) {
        const enforced = env.entityDefinitions.find((t) => t.LogicalName === table)?.EnforceStateTransitions === true;
        if (!enforced || from === null || to === null || from === to) return;
        const status = attributes(table).find((a) => a.LogicalName === "statuscode") as
            { OptionSet?: { Options: Array<{ Value: number; TransitionData: string | null }> } } | undefined;
        const data = status?.OptionSet?.Options.find((o) => o.Value === from)?.TransitionData;
        if (data && !data.includes(`tostatusid="${String(to)}"`))
            throw new Error(`The status transition from ${String(from)} to ${String(to)} is not allowed on ${table}.`);
    }

    function checkStatus(table: string, state: number, reason: unknown) {
        if (typeof reason === "number" && stateOf(table, reason) !== state)
            throw new Error(`${String(reason)} is not a valid status code for state code ${String(state)} on ${table}.`);
    }

    /** Records Dataverse rejects once when sent alone, by body: what a planted failure of a batch turns into, so sending the records one by one finds the bad one. */
    // Keyed by the body, so only that exact record fails; the entry goes when it has failed once. Meant for one planted failure per test.
    const rejected = new Map<string, string>();

    function takeFailure(method: FakeRequest["method"], table: string) {
        const failure = failures.findIndex((f) => f.table === table && f.method === method);
        if (failure >= 0) throw new Error(failures.splice(failure, 1)[0]?.message);
    }

    /** A request in the name of a user that does not exist is refused, as Dataverse does. */
    function checkCaller(headers?: RequestHeaders) {
        const caller = headers?.MSCRMCallerID;
        if (caller !== undefined && tableOf(caller) !== "systemuser") throw new Error(`systemuser With Id = ${caller} Does Not Exist`);
    }

    function receive(method: "create" | "update", table: string, values: Json, headers?: RequestHeaders) {
        requests.push({ method, table, values, ...(headers ? { headers } : {}) });
        checkCaller(headers);
        takeFailure(method, table);
        checkValues(table, values);
    }

    /** Checks the values of a record to create and returns its state. */
    function checkNew(table: string, values: Json): number {
        checkValues(table, values);
        const state = typeof values.statecode === "number" ? values.statecode : INITIAL_STATE;
        checkStatus(table, state, values.statuscode);
        return state;
    }

    function insert(table: string, values: Json): string {
        const state = checkNew(table, values);
        const id = `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
        records.set(id, { table, values, state, reason: typeof values.statuscode === "number" ? values.statuscode : defaultReason(table, state) });
        return id;
    }

    /** The record after an update, or an error when Dataverse would reject it. Nothing is stored. */
    function changed(table: string, id: string, values: Json): FakeRecord {
        const record = existing(table, id);
        const state = typeof values.statecode === "number" ? values.statecode : record.state;
        if (state !== record.state && MESSAGE_ONLY_STATES[table]?.includes(state))
            throw new Error(`The state ${String(state)} of ${table} can only be set by its message.`);
        checkStatus(table, state, values.statuscode);
        // A new state without a reason gets the state's default reason, as in Dataverse.
        const reason = typeof values.statuscode === "number" ? values.statuscode : state === record.state ? record.reason : defaultReason(table, state);
        checkTransition(table, record.reason, reason);
        return { ...record, values: { ...record.values, ...values }, state, reason };
    }

    function existing(table: string, id: unknown) {
        const record = records.get(String(id));
        if (record?.table !== table) throw new Error(`${table} With Id = ${String(id)} Does Not Exist`);
        return record;
    }

    function defaultReason(table: string, state: number) {
        const stateAttribute = attributes(table).find((a) => a.LogicalName === "statecode") as
            { OptionSet?: { Options: Array<{ Value: number; DefaultStatus: number }> } } | undefined;
        return stateAttribute?.OptionSet?.Options.find((o) => o.Value === state)?.DefaultStatus ?? null;
    }

    /** What an action does: the record it moves, the state that record must be in, the state and reason it gets. */
    function resolveAction({ name, bound, parameters }: ActionRequest): { table: string; id: string; from: number; state: number; reason: unknown } {
        const closing = CLOSE_MESSAGES[name];
        if (closing) {
            const activity = parameters[closing.parameter] as Json | undefined;
            const bind = activity?.[`${closing.table}id${BIND}`];
            const id = typeof bind === "string" ? /\(([0-9a-f-]{36})\)$/.exec(bind)?.[1] : undefined;
            if (!activity?.["@odata.type"] || !id) throw new Error(`${name} needs ${closing.parameter} with @odata.type and the ${closing.table} it closes.`);
            return { table: closing.table, id, from: closing.from, state: closing.state, reason: parameters.Status };
        }
        if (name === "QualifyLead" && bound?.table === "lead") return { ...bound, from: INITIAL_STATE, state: 1, reason: parameters.Status };
        // The real message also creates an invoice; the fake does not.
        if (name === "ConvertSalesOrderToInvoice")
            return { table: "salesorder", id: String(parameters.SalesOrderId), from: INITIAL_STATE, state: 4, reason: undefined };
        throw new Error(`Resource not found for the segment '${name}'.`);
    }

    /** BulkDelete: a job is created and runs later in Dataverse, so the fake only keeps it, after checking the shape of the request. */
    function createBulkDeleteJob({ parameters }: ActionRequest, headers?: RequestHeaders) {
        requests.push({ method: "execute", name: "BulkDelete", table: "bulkdelete", values: parameters, ...(headers ? { headers } : {}) });
        takeFailure("execute", "bulkdelete");
        const set = parameters.QuerySet;
        if (!Array.isArray(set) || set.length === 0) throw new Error("BulkDelete needs a QuerySet with at least one query.");
        const queries = set.map((q: Json) => {
            const condition = ((q.Criteria as Json | undefined)?.Conditions as Json[] | undefined)?.[0];
            const value = (condition?.Values as Json[] | undefined)?.[0]?.Value;
            if (
                q["@odata.type"] !== "Microsoft.Dynamics.CRM.QueryExpression" ||
                typeof q.EntityName !== "string" ||
                condition?.Operator !== "Like" ||
                typeof value !== "string"
            )
                throw new Error("Each BulkDelete query must be a QueryExpression with a Like condition on one column.");
            return { table: q.EntityName, column: String(condition.AttributeName), beginsWith: value.replace(/%$/, "") };
        });
        if (typeof parameters.JobName !== "string" || typeof parameters.StartDateTime !== "string")
            throw new Error("BulkDelete needs a JobName and a StartDateTime.");
        bulkDeleteJobs.push({ name: parameters.JobName, startAt: parameters.StartDateTime, queries });
    }

    /** Moves a record into a state through a message: it must be in `from`, and the reason must belong to the state. */
    function close({ table, id, from, state, reason }: ReturnType<typeof resolveAction>) {
        const record = existing(table, id);
        if (record.state !== from) throw new Error(`The ${table} must be in state ${String(from)} for this message.`);
        checkStatus(table, state, reason);
        records.set(id, { ...record, state, reason: typeof reason === "number" ? reason : defaultReason(table, state) });
    }

    /** The table a record belongs to, whether the run created it or the environment already had it. */
    const tableOf = (id: string) => records.get(id)?.table ?? seeded.get(id);

    const computed = new Map<string, Json>();

    return {
        records,
        requests,
        associations,
        row(table, id) {
            const record = records.get(id);
            if (record?.table !== table) return null;
            return { ...record.values, statecode: record.state, statuscode: record.reason, ...computed.get(id) };
        },
        compute(id, values) {
            computed.set(id, { ...computed.get(id), ...values });
        },
        bulkDeleteJobs,
        failNext(table, message, method = "create") {
            failures.push({ table, message, method });
        },
        hold() {
            let release = () => {};
            held = new Promise((resolve) => (release = resolve));
            return release;
        },
        async create(table, values, headers) {
            await held;
            receive("create", table, values, headers);
            const message = rejected.get(JSON.stringify(values));
            if (message !== undefined) {
                rejected.delete(JSON.stringify(values));
                throw new Error(message);
            }
            return insert(table, values);
        },
        async createMany(table, bodies, headers) {
            await held;
            requests.push({ method: "createMany", table, values: {}, size: bodies.length, ...(headers ? { headers } : {}) });
            try {
                takeFailure("createMany", table);
                // A failure planted for creates hits one record of the batch: the first.
                takeFailure("create", table);
            } catch (error) {
                rejected.set(JSON.stringify(bodies[0]), (error as Error).message);
                throw error;
            }
            // One transaction: every record is checked before any is created.
            for (const values of bodies) checkNew(table, values);
            return bodies.map((values) => insert(table, values));
        },
        async associate(link) {
            await Promise.resolve();
            takeFailure("associate", link.table);
            const relationship = env.manyToMany?.find((r) => r.SchemaName === link.relationship);
            const ends = [relationship?.Entity1LogicalName, relationship?.Entity2LogicalName];
            if (!relationship || !ends.includes(link.table) || !ends.includes(link.otherTable)) {
                throw new Error(`The relationship '${link.relationship}' does not connect ${link.table} and ${link.otherTable}.`);
            }
            for (const [table, id] of [
                [link.table, link.id],
                [link.otherTable, link.otherId],
            ] as const) {
                if (tableOf(id) !== table) throw new Error(`${table} With Id = ${id} Does Not Exist`);
            }
            const same = (a: AssociationRequest) =>
                a.relationship === link.relationship && ((a.id === link.id && a.otherId === link.otherId) || (a.id === link.otherId && a.otherId === link.id));
            if (associations.some(same)) throw new Error("A record with matching key values already exists.");
            associations.push(link);
        },
        async delete(table, id, headers) {
            await Promise.resolve();
            requests.push({ method: "delete", table, values: {}, ...(headers ? { headers } : {}) });
            checkCaller(headers);
            takeFailure("delete", table);
            if (records.get(id)?.table !== table) throw new Error(`${table} With Id = ${id} Does Not Exist`);
            const pointing = [...records.entries()].find(
                ([other, r]) => other !== id && Object.entries(r.values).some(([key, value]) => key.endsWith(BIND) && String(value).endsWith(`(${id})`)),
            );
            if (pointing) throw new Error(`The record cannot be deleted: a ${pointing[1].table} record still refers to it.`);
            records.delete(id);
            // The rows of a many-to-many relationship go with either record.
            associations.splice(0, associations.length, ...associations.filter((a) => a.id !== id && a.otherId !== id));
        },
        async execute(action, headers) {
            await Promise.resolve();
            if (action.name === "BulkDelete") return createBulkDeleteJob(action, headers);
            const effect = resolveAction(action);
            requests.push({ method: "execute", name: action.name, table: effect.table, values: action.parameters, ...(headers ? { headers } : {}) });
            checkCaller(headers);
            takeFailure("execute", effect.table);
            close(effect);
        },
        async update(table, id, values, headers) {
            await Promise.resolve();
            receive("update", table, values, headers);
            records.set(id, changed(table, id, values));
        },
        async updateMany(table, bodies, headers) {
            await Promise.resolve();
            requests.push({ method: "updateMany", table, values: {}, size: bodies.length, ...(headers ? { headers } : {}) });
            takeFailure("updateMany", table);
            const idColumn = env.entityDefinitions.find((t) => t.LogicalName === table)?.PrimaryIdAttribute;
            if (typeof idColumn !== "string") throw new Error(`Could not find an entity with LogicalName '${table}'.`);
            const updates = bodies.map(({ [idColumn]: id, ...values }) => {
                checkValues(table, values);
                return [String(id), changed(table, String(id), values)] as const;
            });
            for (const [id, record] of updates) records.set(id, record);
        },
    };
}
