/**
 * The records a run would create, computed without Dataverse: values per column, the record
 * each lookup points to, and the run prefix. The run uses the same function, so what the
 * preview shows is what gets created.
 */
import { isRequired, type TableDetail } from "../metadata";
import {
    buildPlan,
    DEFAULT_LOCALE,
    editableKind,
    fitsColumn,
    prefixColumn,
    PREFIX_LENGTH,
    planStructure,
    RUN_ID_LENGTH,
    runPrefix,
    type PatternReference,
    type PlanNode,
    type PlanStructure,
    type Scenario,
} from "../plan";
import { attachmentValues } from "./attachment";
import { edgeValue } from "./edgeValues";
import { settingValue } from "./setting";
import { createFaker, generateValue, type GeneratedValue } from "./values";
import { deriveSeed, integerIn, seededRandom } from "./random";

/** Digits and capitals without look-alikes (0/O, 1/I), safe in FetchXML "like" conditions. */
export const RUN_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** The run id for a seed. Callers must use a fresh seed per run, or two runs share a cleanup prefix. */
export function createRunId(seed: number): string {
    const random = seededRandom(deriveSeed(seed, "run-id"));
    return Array.from({ length: RUN_ID_LENGTH }, () => RUN_ID_ALPHABET[integerIn(random, 0, RUN_ID_ALPHABET.length - 1)]).join("");
}

/** The text every record of the run for this seed starts with (TDG-<RunID>-). */
export const runPrefixOf = (seed: number): string => runPrefix(createRunId(seed));

const recordKey = (ref: RecordRef) => `${ref.nodeId}#${String(ref.number)}`;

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
function columnsToFill(node: PlanNode, detail: TableDetail, prefix: string | null, edgeCases: boolean) {
    // With edge cases every column that takes a value is tried, because the empty and the extreme values are the point.
    return detail.columns.filter((c) => editableKind(c) && (edgeCases || c.logicalName in node.fields || isRequired(c) || c.logicalName === prefix));
}

function cardRecords(
    scenario: Scenario,
    node: PlanNode,
    detail: TableDetail,
    total: number,
    structure: PlanStructure,
    runId: string,
    options: PreviewOptions,
    /** The records of the cards created before this one, by card id and record number: where a pattern finds its parent's values. */
    made: ReadonlyMap<string, PreviewRecord>,
) {
    const random = seededRandom(deriveSeed(options.seed, node.id));
    const locale = scenario.locale ?? DEFAULT_LOCALE;
    const faker = createFaker(random, locale);
    const prefix = prefixColumn(detail);
    const edgeCases = scenario.edgeCases === true;
    const columns = columnsToFill(node, detail, prefix, edgeCases);
    const edges = scenario.edges.filter((e) => e.from === node.id);

    return Array.from({ length: Math.min(total, options.maxPerCard ?? total) }, (_, index): PreviewRecord => {
        const number = index + 1;
        // The structure knows which record of the other card each record points to: for each parent record or
        // combination of parent records (the first records belong to the first one), or handed out in turn.
        const links = Object.fromEntries(edges.map((e) => [e.column, { nodeId: e.to, number: structure.parentNumber(e, number, options.seed) }]));
        // The parent's value as designed: its run prefix is left off, because the record carries its own.
        const reference = ({ lookup, column }: PatternReference) => {
            const parent = links[lookup];
            const value = String(parent ? (made.get(recordKey(parent))?.values[column] ?? "") : "");
            return value.startsWith(runPrefix(runId)) ? value.slice(runPrefix(runId).length) : value;
        };
        const values: Record<string, GeneratedValue> = {};
        for (const column of columns) {
            const name = column.logicalName;
            const setting = node.fields[name];
            const room = name === prefix ? PREFIX_LENGTH : 0;
            const chosen = setting && setting.kind !== "generated" && fitsColumn(column, setting);
            // A column the user set stays as set; the others take the edge value when the plan asks for it.
            const edge = chosen || !edgeCases ? null : edgeValue(column, number, room, isRequired(column) || name === prefix);
            const value = chosen
                ? settingValue(column, setting, { random, faker, now: options.now, locale, number, total, room, reference })
                : edge === null
                  ? generateValue(column, random, faker, options.now, room, locale)
                  : edge;
            if (value === undefined) continue;
            values[name] = name === prefix ? runPrefix(runId) + String(value) : value;
        }
        for (const [name, value] of Object.entries(attachmentValues(node, detail, number, prefix))) values[name] = value;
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
    const structure = planStructure(scenario);
    const made = new Map<string, PreviewRecord>();
    const records = buildPlan(scenario)
        .flat()
        .flatMap((step) => {
            const node = scenario.nodes.find((n) => n.id === step.nodeId);
            const detail = tables[step.table];
            const created = node && detail ? cardRecords(scenario, node, detail, step.total, structure, runId, options, made) : [];
            for (const record of created) made.set(recordKey(record), record);
            return created;
        });
    return { runId, records };
}
