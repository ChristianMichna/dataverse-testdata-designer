/**
 * The run log: what each run of the tool created, kept in the tool settings so the user can look it up
 * later ("Letzte Läufe"). An entry holds ids, the generated run-prefixed names and error messages (which can
 * quote values), never other column values. It is capped, so a run of thousands of records stays small: at most
 * RUN_LOG_LIMIT runs with RECORDS_PER_CARD records per card. Entries come back from the settings as untyped JSON, so parseRunLog
 * checks every one and drops what it cannot read.
 */
import type { TableDetail } from "../metadata";
import { statusChoices, type Scenario } from "../plan";
import type { EnvironmentInfo } from "../ports";
import type { CreatedEvent, FailureEvent, RunResult } from "./executeRun";

/** Runs kept in the log; the oldest drops out first. */
export const RUN_LOG_LIMIT = 20;
/** Records listed per card and run; the counts stay exact. */
const RECORDS_PER_CARD = 100;
/** Cards of a plan shown per run; a plan has a handful. */
const MAX_CARDS = 50;

interface RunLogRecord {
    number: number;
    id: string;
    /** The name with the run prefix; null when the table has no prefix column. */
    name: string | null;
}

interface RunLogFailure {
    number: number;
    message: string;
    /** Set when the record was created and only its status steps failed. */
    id: string | null;
}

interface RunLogCard {
    nodeId: string;
    table: string;
    alias: string | null;
    /** The status the records were taken to, as the environment words it, e.g. "Fulfilled: Complete". */
    status: string | null;
    createdCount: number;
    /** The first records created, at most RECORDS_PER_CARD. */
    created: RunLogRecord[];
    failed: RunLogFailure[];
    skipped: number;
}

export interface RunLogEntry {
    runId: string;
    /** ISO time the run started. */
    at: string;
    environment: Pick<EnvironmentInfo, "name" | "url"> | null;
    /** error: the run stopped on an unexpected error (see `error`), not on a failed record. */
    outcome: "done" | "aborted" | "error";
    error: string | null;
    created: number;
    failed: number;
    skipped: number;
    cards: RunLogCard[];
}

export interface FinishedRunLog {
    runId: string;
    at: Date;
    environment: EnvironmentInfo | null;
    scenario: Scenario;
    tables: Readonly<Record<string, TableDetail>>;
    created: readonly CreatedEvent[];
    failures: readonly FailureEvent[];
    /** Null when the run broke off with an error before it could count. */
    result: RunResult | null;
    error: string | null;
}

export function buildRunLogEntry(run: FinishedRunLog): RunLogEntry {
    const cards = run.scenario.nodes.map((node): RunLogCard => {
        const created = run.created.filter((e) => e.nodeId === node.id);
        const failures = run.failures.filter((e) => e.nodeId === node.id);
        const choice = node.status && statusChoices(run.tables[node.table]?.columns ?? []).find((c) => c.reason === node.status?.reason);
        return {
            nodeId: node.id,
            table: node.table,
            alias: node.alias,
            status: node.status && (choice ? `${choice.stateLabel}: ${choice.reasonLabel}` : `${node.status.state}: ${node.status.reason}`),
            createdCount: created.length,
            created: created.slice(0, RECORDS_PER_CARD).map(({ number, id, name }) => ({ number, id, name })),
            failed: failures
                .flatMap((e) => (e.outcome === "failed" ? [{ number: e.number, message: e.message, id: e.id ?? null }] : []))
                .slice(0, RECORDS_PER_CARD),
            skipped: failures.filter((e) => e.outcome === "skipped").length,
        };
    });
    return {
        runId: run.runId,
        at: run.at.toISOString(),
        environment: run.environment && { name: run.environment.name, url: run.environment.url },
        outcome: run.error !== null ? "error" : run.result?.aborted ? "aborted" : "done",
        error: run.error,
        created: run.created.length,
        failed: run.failures.filter((e) => e.outcome === "failed").length,
        skipped: run.failures.filter((e) => e.outcome === "skipped").length,
        cards,
    };
}

/** The log with `entry` first (newest first), cut to RUN_LOG_LIMIT. A run with the same id replaces its older entry. */
export function addRunLogEntry(log: readonly RunLogEntry[], entry: RunLogEntry): RunLogEntry[] {
    return [entry, ...log.filter((e) => e.runId !== entry.runId)].slice(0, RUN_LOG_LIMIT);
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
/** Only web addresses become links, whatever the settings hold. */
const isWebUrl = (value: unknown): value is string => isText(value) && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isNullable = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);
const isList = (check: (value: unknown) => boolean) => (value: unknown) => Array.isArray(value) && value.every(check);

/** True when `value` is an object that has every key with a value its check accepts. */
const hasShape = (value: unknown, shape: Record<string, (value: unknown) => boolean>): boolean =>
    isObject(value) && Object.entries(shape).every(([key, check]) => check(value[key]));

const isEntry = (value: unknown): value is RunLogEntry =>
    hasShape(value, {
        runId: isText,
        at: (v) => isText(v) && !Number.isNaN(Date.parse(v)),
        environment: isNullable((v) => hasShape(v, { name: isText, url: isWebUrl })),
        outcome: (v) => v === "done" || v === "aborted" || v === "error",
        error: isNullable(isText),
        created: isCount,
        failed: isCount,
        skipped: isCount,
        cards: isList((card) =>
            hasShape(card, {
                nodeId: isText,
                table: isText,
                alias: isNullable(isText),
                status: isNullable(isText),
                createdCount: isCount,
                created: isList((r) => hasShape(r, { number: isCount, id: isText, name: isNullable(isText) })),
                failed: isList((f) => hasShape(f, { number: isCount, message: isText, id: isNullable(isText) })),
                skipped: isCount,
            }),
        ),
    });

/** Settings could hold more than the tool writes; show no more than it would have written. */
const capEntry = (entry: RunLogEntry): RunLogEntry => ({
    ...entry,
    cards: entry.cards.slice(0, MAX_CARDS).map((card) => ({
        ...card,
        created: card.created.slice(0, RECORDS_PER_CARD),
        failed: card.failed.slice(0, RECORDS_PER_CARD),
    })),
});

/** The entries of a stored log that are readable and not repeated, at most RUN_LOG_LIMIT. Anything else, including a missing value, is an empty log. */
export function parseRunLog(stored: unknown): RunLogEntry[] {
    return Array.isArray(stored)
        ? stored
              .filter(isEntry)
              .reduce<RunLogEntry[]>((log, entry) => (log.some((e) => e.runId === entry.runId) ? log : [...log, entry]), [])
              .slice(0, RUN_LOG_LIMIT)
              .map(capEntry)
        : [];
}

/** The form of a record in the environment, as a link that opens in a browser. */
export function recordLink(environmentUrl: string, table: string, id: string): string {
    return `${environmentUrl.replace(/\/+$/, "")}/main.aspx?pagetype=entityrecord&etn=${encodeURIComponent(table)}&id=${encodeURIComponent(id)}`;
}
