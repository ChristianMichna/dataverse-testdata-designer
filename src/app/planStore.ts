/**
 * The plan being designed: one scenario of the collection, the selected node and the lookups
 * of every table on the canvas. All changes go through the core plan commands.
 */
import { createStore } from "zustand/vanilla";
import type { LookupInfo } from "../core/metadata";
import {
    addNode,
    connect,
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
    type CommandResult,
    type ImportError,
    type PlanError,
    type Position,
    type Scenario,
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
    selected: string | null;
    /** Lookups per table on the canvas, loaded when the table is added. */
    lookups: Record<string, LookupInfo[]>;
    /** Tables whose metadata could not be loaded; their cards cannot be connected. */
    failedTables: string[];
    problem: PlanProblem | null;
    rename(name: string): void;
    addTable(table: string, position?: Position): Promise<void>;
    select(nodeId: string | null): void;
    move(nodeId: string, position: Position): void;
    setCount(nodeId: string, count: number): void;
    setAlias(nodeId: string, alias: string): void;
    remove(nodeId: string): void;
    connect(from: string, column: string, to: string): boolean;
    /** Connects through the first free lookup that fits, as when an edge is drawn on the canvas. */
    connectAny(from: string, to: string): boolean;
    disconnect(from: string, column: string): void;
    /** Saves the collection file; a cancelled dialog changes nothing. */
    exportCollection(): Promise<void>;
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

/** The collection name without characters that file systems refuse. */
const fileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, "-");

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createPlanStore(details: TableDetails, files: FileStore) {
    return createStore<PlanState>()((set, get) => {
        async function loadLookups(tables: readonly string[]): Promise<void> {
            const missing = [...new Set(tables)].filter((t) => !(t in get().lookups));
            const results = await Promise.allSettled(missing.map(async (t) => [t, (await details.get(t)).lookups] as const));
            const loaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
            const failed = missing.filter((_, i) => results[i]?.status === "rejected");
            set((s) => ({
                lookups: { ...s.lookups, ...Object.fromEntries(loaded) },
                failedTables: [...s.failedTables.filter((t) => !missing.includes(t)), ...failed],
            }));
        }

        const change = (scenario: Scenario) => set({ scenario, problem: null });

        const fail = (code: PlanProblem["code"], detail: string | null = null) => set({ problem: { code, detail } });

        /** Runs a connect command with the lookups of the `from` node's table. */
        function applyConnect(from: string, command: (scenario: Scenario, lookups: readonly LookupInfo[]) => CommandResult): boolean {
            const { scenario, lookups } = get();
            const table = scenario.nodes.find((n) => n.id === from)?.table ?? "";
            const result = command(scenario, lookups[table] ?? []);
            if (!result.ok) {
                fail(result.error);
                return false;
            }
            change(result.scenario);
            return true;
        }

        return {
            name: "Neue Collection",
            scenario: emptyScenario(),
            otherScenarios: [],
            selected: null,
            lookups: {},
            failedTables: [],
            problem: null,
            rename(name) {
                set({ name: name.trim() || "Neue Collection" });
            },
            async addTable(table, position) {
                const { scenario, node } = addNode(get().scenario, table, position ?? freeSlot(get().scenario));
                set({ scenario, selected: node.id, problem: null });
                await loadLookups([table]);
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
                set((s) => ({ scenario: removeNode(s.scenario, nodeId), selected: s.selected === nodeId ? null : s.selected, problem: null }));
            },
            connect(from, column, to) {
                return applyConnect(from, (scenario, lookups) => connect(scenario, { from, column, to }, lookups));
            },
            connectAny(from, to) {
                return applyConnect(from, (scenario, lookups) => connectFirstFree(scenario, from, to, lookups));
            },
            disconnect(from, column) {
                change(disconnect(get().scenario, from, column));
            },
            async exportCollection() {
                const { name, scenario, otherScenarios } = get();
                try {
                    await files.saveText(`${fileName(name)}.tdg.json`, serializeCollection(createCollection(name, [scenario, ...otherScenarios])));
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
                const [scenario = emptyScenario(), ...otherScenarios] = parsed.collection.scenarios;
                set({ name: parsed.collection.name, scenario, otherScenarios, selected: null, problem: null });
                await loadLookups(scenario.nodes.map((n) => n.table));
            },
        };
    });
}
