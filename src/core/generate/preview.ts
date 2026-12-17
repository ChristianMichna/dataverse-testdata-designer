/**
 * The records a run would create, computed without Dataverse: values per column, the record
 * each lookup points to, and the run prefix. The run uses the same function, so what the
 * preview shows is what gets created.
 */
import { isRequired, type ColumnInfo, type TableDetail } from "../metadata";
import {
    buildPlan,
    DEFAULT_LOCALE,
    editableKind,
    fitsColumn,
    PATTERN_NUMBER,
    prefixColumn,
    PREFIX_LENGTH,
    recordTotals,
    resolveRelativeDate,
    RUN_ID_LENGTH,
    runPrefix,
    type PlanNode,
    type Scenario,
} from "../plan";
import { createFaker, generateValue, type GeneratedValue } from "./values";
import { deriveSeed, integerIn, seededRandom } from "./random";

/** Digits and capitals without look-alikes (0/O, 1/I), safe in FetchXML "like" conditions. */
const RUN_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** The run id for a seed. Callers must use a fresh seed per run, or two runs share a cleanup prefix. */
export function createRunId(seed: number): string {
    const random = seededRandom(deriveSeed(seed, "run-id"));
    return Array.from({ length: RUN_ID_LENGTH }, () => RUN_ID_ALPHABET[integerIn(random, 0, RUN_ID_ALPHABET.length - 1)]).join("");
}

/** The text every record of the run for this seed starts with (TDG-<RunID>-). */
export const runPrefixOf = (seed: number): string => runPrefix(createRunId(seed));

interface RecordRef {
    nodeId: string;
    /** 1-based number of the record within its card. */
    number: number;
}

export interface PreviewRecord extends RecordRef {
    values: Record<string, GeneratedValue>;
    /** The record each bound lookup points to, by lookup column. */
    links: Record<string, RecordRef>;
}

export interface PreviewOptions {
    seed: number;
    /** Dates are generated around this moment. */
    now: Date;
    /** Only the first records of each card, for a quick look at large plans. */
    maxPerCard?: number;
}

/** Columns that get a value: the card's settings, required columns and the prefix column, in metadata order. */
function columnsToFill(node: PlanNode, detail: TableDetail, prefix: string | null) {
    return detail.columns.filter((c) => editableKind(c) && (c.logicalName in node.fields || isRequired(c) || c.logicalName === prefix));
}

/** A fixed value as it is written; a relative date ("today+14d") becomes the date it means at the time of the run. */
function fixedValue(column: ColumnInfo, value: GeneratedValue, now: Date): GeneratedValue {
    if (typeof value !== "string" || column.type !== "datetime") return value;
    return resolveRelativeDate(value, now, column.dateOnly) ?? value;
}

function cardRecords(
    scenario: Scenario,
    node: PlanNode,
    detail: TableDetail,
    total: number,
    totals: Map<string, number>,
    runId: string,
    options: PreviewOptions,
) {
    const random = seededRandom(deriveSeed(options.seed, node.id));
    const locale = scenario.locale ?? DEFAULT_LOCALE;
    const faker = createFaker(random, locale);
    const prefix = prefixColumn(detail);
    const columns = columnsToFill(node, detail, prefix);
    const edges = scenario.edges.filter((e) => e.from === node.id);

    return Array.from({ length: Math.min(total, options.maxPerCard ?? total) }, (_, index): PreviewRecord => {
        const number = index + 1;
        const values: Record<string, GeneratedValue> = {};
        for (const column of columns) {
            const name = column.logicalName;
            const setting = node.fields[name];
            const room = name === prefix ? PREFIX_LENGTH : 0;
            const value =
                setting && setting.kind !== "generated" && fitsColumn(column, setting)
                    ? setting.kind === "pattern"
                        ? setting.pattern.replaceAll(PATTERN_NUMBER, String(number))
                        : fixedValue(column, setting.value, options.now)
                    : generateValue(column, random, faker, options.now, room, locale);
            if (value === undefined) continue;
            values[name] = name === prefix ? runPrefix(runId) + String(value) : value;
        }
        const links = Object.fromEntries(
            edges.map((e) => {
                // Per parent: the first `count` records belong to parent 1, the next to parent 2, …
                // Assigned: records of the other card are handed out in turn.
                // An existing record is the only one there is, whatever the mode.
                const parent = scenario.nodes.find((n) => n.id === e.to)?.existing
                    ? 0
                    : e.mode === "perParent"
                      ? Math.floor(index / node.count)
                      : index % (totals.get(e.to) ?? 1);
                return [e.column, { nodeId: e.to, number: parent + 1 }];
            }),
        );
        return { nodeId: node.id, number, values, links };
    });
}

/** Every record of the run in creation order. Cards whose table metadata is missing are left out. */
export function previewRun(
    scenario: Scenario,
    tables: Readonly<Record<string, TableDetail>>,
    options: PreviewOptions,
): { runId: string; records: PreviewRecord[] } {
    const runId = createRunId(options.seed);
    const totals = recordTotals(scenario);
    const records = buildPlan(scenario)
        .flat()
        .flatMap((step) => {
            const node = scenario.nodes.find((n) => n.id === step.nodeId);
            const detail = tables[step.table];
            return node && detail ? cardRecords(scenario, node, detail, step.total, totals, runId, options) : [];
        });
    return { runId, records };
}
