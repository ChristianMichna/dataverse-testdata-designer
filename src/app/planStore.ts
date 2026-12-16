/**
 * The plan being designed: one scenario of the collection, the selected node and the metadata
 * of every table on the canvas. All changes go through the core plan commands.
 */
import { createStore } from "zustand/vanilla";
import type { TableDetail } from "../core/metadata";
import {
    addNode,
    clearField,
    connect,
    collectionFileName,
    connectFirstFree,
    createCollection,
    disconnect,
    emptyScenario,
    moveNode,
    parseCollection,
    removeNode,
    serializeCollection,
    setAlias,
    setCount,
    setField,
    setStatus,
    type CommandResult,
    type FieldSetting,
    type ImportError,
    type PlanError,
    type Position,
    type Scenario,
    type TargetStatus,
} from "../core/plan";
import type { FileStore } from "../core/ports";
import type { TableDetails } from "./tableDetails";

/** A file dialog or file access failed (not a cancel). */
type FileError = "save-failed" | "open-failed";

/** Why the last action did not change the plan; cleared by the next change. detail is technical. */
export interface PlanProblem {
    code: PlanError | ImportError | FileError;
    detail: string | null;
}

export interface PlanState {
    name: string;
    scenario: Scenario;
    /** Further scenarios of an imported collection; not shown yet, but written back on export. */
    otherScenarios: Scenario[];
    /** The library entry this plan was opened from or last saved to; null for a new, imported or AI-proposed plan. */
    source: string | null;
    selected: string | null;
    /**
     * The lookups the user opened on each card, in the order they were opened (see lookupRows). Only the
     * view of a card, not part of the plan: an opened lookup without a target creates nothing.
     */
    shownLookups: Record<string, string[]>;
    /** Metadata per table on the canvas, loaded when the table is added. */
    tables: Record<string, TableDetail>;
    /** Tables whose metadata could not be loaded; their cards cannot be connected. */
    failedTables: string[];
    problem: PlanProblem | null;
    /**
     * Seed of the generated values and the run id: the preview and the run show the same records for
     * the same seed. Random per session, so two developers never get the same run prefix; a run rolls
     * a new seed once it has started, so two runs of one plan never share an id.
     */
    seed: number;
    rename(name: string): void;
    addTable(table: string, position?: Position): Promise<void>;
    select(nodeId: string | null): void;
    move(nodeId: string, position: Position): void;
    setCount(nodeId: string, count: number): void;
    setAlias(nodeId: string, alias: string): void;
    remove(nodeId: string): void;
    /** Opens a lookup of a card as an empty row, ready to be bound by dragging or by choosing a target. */
    showLookup(nodeId: string, column: string): void;
    /** Closes a lookup row; a bound lookup is unbound with it. */
    hideLookup(nodeId: string, column: string): void;
    /** True when connect would accept this binding; changes nothing, so a drag can mark valid targets. */
    canConnect(from: string, column: string, to: string): boolean;
    connect(from: string, column: string, to: string): boolean;
    /** Connects through the first free lookup that fits, as when an edge is drawn on the canvas. */
    connectAny(from: string, to: string): boolean;
    disconnect(from: string, column: string): void;
    /** Sets or clears (null) the value of one column of a card's records. */
    setField(nodeId: string, column: string, setting: FieldSetting | null): void;
    setStatus(nodeId: string, status: TargetStatus | null): void;
    /** Rolls new generated values. */
    reseed(): void;
    /** Saves the collection file; a cancelled dialog changes nothing. */
    exportCollection(): Promise<void>;
    /** Loads the metadata of every card again, for example after the language of the names changed. */
    refreshTables(): Promise<void>;
    /** Replaces the plan with another scenario and loads the metadata of its tables. `source` names the library entry it comes from. */
    loadPlan(name: string, scenario: Scenario, otherScenarios?: Scenario[], source?: string): Promise<void>;
    /** Says which library entry the plan belongs to, e.g. after saving it there; null detaches it. */
    setSource(source: string | null): void;
    /** Starts over with an empty plan. */
    reset(): void;
    /** Replaces the plan with a collection file; a cancelled dialog or a broken file keeps the plan. */
    importCollection(): Promise<void>;
}

export type PlanStore = ReturnType<typeof createPlanStore>;

const CARD_SPACING = { x: 300, y: 180 };

/** Next free slot in a simple grid of four columns, used when a table is added without a drop position. */
function freeSlot(scenario: Scenario): Position {
    const index = scenario.nodes.length;
    return { x: 40 + (index % 4) * CARD_SPACING.x, y: 40 + Math.floor(index / 4) * CARD_SPACING.y };
}

/** The record without one key. */
const without = <T>(record: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What a plan is called until the user names it. The UI passes them in the user's language. */
export interface PlanDefaults {
    collection: string;
    scenario: string;
}

export function createPlanStore(details: TableDetails, files: FileStore, defaults: PlanDefaults) {
    return createStore<PlanState>()((set, get) => {
        /**
         * Loads the metadata of tables. With `reload`, tables that are already known are read again and
         * replaced (a failed reload keeps the old entry). A load that finishes after the language of the
         * names changed is dropped: the refresh that came with the change loads the cards again.
         */
        async function loadTables(tables: readonly string[], reload = false): Promise<void> {
            const language = details.languageCode;
            const wanted = [...new Set(tables)].filter((t) => reload || !(t in get().tables));
            const results = await Promise.allSettled(wanted.map(async (t) => [t, await details.get(t)] as const));
            if (details.languageCode !== language) return;
            const loaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
            const failed = wanted.filter((_, i) => results[i]?.status === "rejected");
            set((s) => ({
                tables: { ...s.tables, ...Object.fromEntries(loaded) },
                failedTables: [...s.failedTables.filter((t) => !wanted.includes(t)), ...failed.filter((t) => !(t in s.tables))],
            }));
        }

        const change = (scenario: Scenario) => set({ scenario, problem: null });

        const fail = (code: PlanProblem["code"], detail: string | null = null) => set({ problem: { code, detail } });

        /** Runs a command that needs the metadata of the node's table; refused while it is missing. */
        function applyWithTable(nodeId: string, command: (scenario: Scenario, table: TableDetail) => CommandResult): boolean {
            const { scenario, tables } = get();
            const node = scenario.nodes.find((n) => n.id === nodeId);
            const table = node && tables[node.table];
            const result: CommandResult = !node
                ? { ok: false, error: "unknown-node" }
                : table
                  ? command(scenario, table)
                  : { ok: false, error: "metadata-missing" };
            if (!result.ok) {
                fail(result.error);
                return false;
            }
            change(result.scenario);
            return true;
        }

        return {
            name: defaults.collection,
            scenario: emptyScenario(defaults.scenario),
            otherScenarios: [],
            source: null,
            selected: null,
            shownLookups: {},
            tables: {},
            failedTables: [],
            problem: null,
            seed: randomSeed(),
            rename(name) {
                set({ name: name.trim() || defaults.collection });
            },
            async addTable(table, position) {
                const { scenario, node } = addNode(get().scenario, table, position ?? freeSlot(get().scenario));
                set({ scenario, selected: node.id, problem: null });
                await loadTables([table]);
            },
            select(selected) {
                set({ selected });
            },
            move(nodeId, position) {
                change(moveNode(get().scenario, nodeId, position));
            },
            setCount(nodeId, count) {
                change(setCount(get().scenario, nodeId, count));
            },
            setAlias(nodeId, alias) {
                change(setAlias(get().scenario, nodeId, alias));
            },
            remove(nodeId) {
                set((s) => ({
                    scenario: removeNode(s.scenario, nodeId),
                    selected: s.selected === nodeId ? null : s.selected,
                    shownLookups: without(s.shownLookups, nodeId),
                    problem: null,
                }));
            },
            showLookup(nodeId, column) {
                set((s) => {
                    const shown = s.shownLookups[nodeId] ?? [];
                    return shown.includes(column) ? s : { shownLookups: { ...s.shownLookups, [nodeId]: [...shown, column] } };
                });
            },
            hideLookup(nodeId, column) {
                set((s) => {
                    const shown = (s.shownLookups[nodeId] ?? []).filter((c) => c !== column);
                    return {
                        scenario: disconnect(s.scenario, nodeId, column),
                        shownLookups: shown.length > 0 ? { ...s.shownLookups, [nodeId]: shown } : without(s.shownLookups, nodeId),
                        problem: null,
                    };
                });
            },
            canConnect(from, column, to) {
                const { scenario, tables } = get();
                const table = tables[scenario.nodes.find((n) => n.id === from)?.table ?? ""];
                return table !== undefined && connect(scenario, { from, column, to }, table.lookups).ok;
            },
            connect(from, column, to) {
                return applyWithTable(from, (scenario, table) => connect(scenario, { from, column, to }, table.lookups));
            },
            connectAny(from, to) {
                return applyWithTable(from, (scenario, table) => connectFirstFree(scenario, from, to, table.lookups));
            },
            disconnect(from, column) {
                change(disconnect(get().scenario, from, column));
            },
            setField(nodeId, column, setting) {
                // Taking a column off the card needs no metadata; this also removes columns the environment does not know.
                if (setting === null) {
                    change(clearField(get().scenario, nodeId, column));
                    return;
                }
                applyWithTable(nodeId, (scenario, table) => {
                    const info = table.columns.find((c) => c.logicalName === column);
                    return info ? setField(scenario, nodeId, info, setting) : { ok: false, error: "not-editable" };
                });
            },
            reseed() {
                set({ seed: randomSeed() });
            },
            setStatus(nodeId, status) {
                applyWithTable(nodeId, (scenario, table) => setStatus(scenario, nodeId, status, table.columns));
            },
            async exportCollection() {
                const { name, scenario, otherScenarios } = get();
                try {
                    await files.saveText(collectionFileName(name), serializeCollection(createCollection(name, [scenario, ...otherScenarios])));
                } catch (error) {
                    fail("save-failed", errorText(error));
                }
            },
            async importCollection() {
                let text: string | null;
                try {
                    text = await files.openText();
                } catch (error) {
                    fail("open-failed", errorText(error));
                    return;
                }
                if (text === null) return;
                const parsed = parseCollection(text);
                if (!parsed.ok) {
                    fail(parsed.error, parsed.detail);
                    return;
                }
                const [scenario = emptyScenario(defaults.scenario), ...otherScenarios] = parsed.collection.scenarios;
                await get().loadPlan(parsed.collection.name, scenario, otherScenarios);
            },
            async refreshTables() {
                await loadTables(
                    get().scenario.nodes.map((n) => n.table),
                    true,
                );
            },
            async loadPlan(name, scenario, otherScenarios = [], source) {
                set({ name, scenario, otherScenarios, source: source ?? null, selected: null, shownLookups: {}, problem: null });
                await loadTables(scenario.nodes.map((n) => n.table));
            },
            setSource(source) {
                set({ source });
            },
            reset() {
                set({
                    name: defaults.collection,
                    scenario: emptyScenario(defaults.scenario),
                    otherScenarios: [],
                    source: null,
                    selected: null,
                    shownLookups: {},
                    problem: null,
                });
            },
        };
    });
}
