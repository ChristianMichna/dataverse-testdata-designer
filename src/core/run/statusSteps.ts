/**
 * How a new record reaches its target status. Most states are set with an update. Some states of
 * Dynamics 365 standard tables can only be reached through their own message, which also creates a
 * close activity (order, quote, opportunity, case) or qualifies a lead. These messages belong to the
 * platform, so this is the one place that names standard tables; customer tables always get an update.
 */
import type { ColumnInfo, TableDetail } from "../metadata";
import { createsInvoice, statusPath, type TargetStatus } from "../plan";
import type { ActionRequest } from "../ports";

export type StatusStep = { kind: "update"; values: Record<string, number> } | { kind: "action"; action: ActionRequest };

interface CloseMessage {
    message: string;
    /** The close activity's parameter name and table, e.g. OpportunityClose / opportunityclose. */
    parameter: string;
    activity: string;
    /** A state the record must be in first, e.g. a quote is activated before it is won. */
    from?: number;
}

/** By table and target statecode. Values are the platform's statecodes. */
const CLOSE_MESSAGES: Record<string, Record<number, CloseMessage>> = {
    salesorder: {
        2: { message: "CancelSalesOrder", parameter: "OrderClose", activity: "orderclose" },
        3: { message: "FulfillSalesOrder", parameter: "OrderClose", activity: "orderclose" },
    },
    quote: {
        2: { message: "WinQuote", parameter: "QuoteClose", activity: "quoteclose", from: 1 },
        3: { message: "CloseQuote", parameter: "QuoteClose", activity: "quoteclose", from: 1 },
    },
    opportunity: {
        1: { message: "WinOpportunity", parameter: "OpportunityClose", activity: "opportunityclose" },
        2: { message: "LoseOpportunity", parameter: "OpportunityClose", activity: "opportunityclose" },
    },
    incident: {
        1: { message: "CloseIncident", parameter: "IncidentResolution", activity: "incidentresolution" },
    },
};

/** The lead state Qualified: QualifyLead, without creating an account, contact or opportunity. */
const QUALIFIED_LEAD = 1;

export interface StatusTarget {
    detail: TableDetail;
    id: string;
    status: TargetStatus;
    /** Subject of a close activity: the record's prefixed name, so it is traceable to the run. */
    subject: string;
}

/** The requests after the create that move a record from the initial state to its target status. */
export function statusSteps({ detail, id, status, subject }: StatusTarget): StatusStep[] {
    const { logicalName: table, entitySetName: entitySet } = detail.table;
    // Messages check enforced transitions themselves; updates walk through the allowed reasons.
    const close = CLOSE_MESSAGES[table]?.[status.state];
    if (close) {
        const activity = { "@odata.type": `Microsoft.Dynamics.CRM.${close.activity}`, subject, [`${table}id@odata.bind`]: `/${entitySet}(${id})` };
        const action: StatusStep = { kind: "action", action: { name: close.message, parameters: { [close.parameter]: activity, Status: status.reason } } };
        return close.from === undefined ? [action] : [{ kind: "update", values: { statecode: close.from } }, action];
    }
    // Invoiced: the message creates an invoice and sets the state's default reason; it takes no reason.
    if (createsInvoice(table, status)) {
        return [{ kind: "action", action: { name: "ConvertSalesOrderToInvoice", parameters: { SalesOrderId: id, ColumnSet: { AllColumns: true } } } }];
    }
    if (table === "lead" && status.state === QUALIFIED_LEAD) {
        const parameters = { CreateAccount: false, CreateContact: false, CreateOpportunity: false, Status: status.reason };
        return [{ kind: "action", action: { name: "QualifyLead", bound: { table, id }, parameters } }];
    }
    const reasons = statusPath(detail, status) ?? [status.reason];
    return reasons.map((reason) => ({ kind: "update", values: { statecode: stateOf(detail.columns, reason) ?? status.state, statuscode: reason } }));
}

function stateOf(columns: readonly ColumnInfo[], reason: number): number | undefined {
    const status = columns.find((c) => c.type === "status");
    return status?.type === "status" ? status.options.find((o) => o.value === reason)?.state : undefined;
}
