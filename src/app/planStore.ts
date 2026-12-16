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
    type PlanError,
    type Position,
    type Scenario,
} from "../core/plan";
import type { FileStore } from "../core/ports";
import type { TableDetails } from "./tableDetails";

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
    /** Why the last connection was refused; cleared by the next successful change. */
    problem: PlanError | null;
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
    exportCollection(): Promise<boolean>;
    /** error null: the user cancelled. */
    importCollection(): Promise<{ ok: true } | { ok: false; error: string | null }>;
}

export type PlanStore = ReturnType<typeof createPlanStore>;

const CARD_SPACING = { x: 300, y: 180 };

/** Next free slot in a simple grid of four columns, used when a table is added without a drop position. */
function freeSlot(scenario: Scenario): Position {
    const index = scenario.nodes.length;
    return { x: 40 + (index % 4) * CARD_SPACING.x, y: 40 + Math.floor(index / 4) * CARD_SPACING.y };
}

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

        /** Runs a connect command with the lookups of the `from` node's table. */
        function apply(from: string, command: (scenario: Scenario, lookups: readonly LookupInfo[]) => CommandResult): boolean {
            const { scenario, lookups } = get();
            const table = scenario.nodes.find((n) => n.id === from)?.table ?? "";
            const result = command(scenario, lookups[table] ?? []);
            if (!result.ok) {
                set({ problem: result.error });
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
                return apply(from, (scenario, lookups) => connect(scenario, { from, column, to }, lookups));
            },
            connectAny(from, to) {
                return apply(from, (scenario, lookups) => connectFirstFree(scenario, from, to, lookups));
            },
            disconnect(from, column) {
                change(disconnect(get().scenario, from, column));
            },
            async exportCollection() {
                const { name, scenario, otherScenarios } = get();
                const saved = await files.saveText(`${name}.tdg.json`, serializeCollection(createCollection(name, [scenario, ...otherScenarios])));
                return saved !== null;
            },
            async importCollection() {
                const text = await files.openText();
                if (text === null) return { ok: false, error: null };
                const parsed = parseCollection(text);
                if (!parsed.ok) return { ok: false, error: parsed.error };
                const [scenario = emptyScenario(), ...otherScenarios] = parsed.collection.scenarios;
                set({ name: parsed.collection.name, scenario, otherScenarios, selected: null, problem: null });
                await loadLookups(scenario.nodes.map((n) => n.table));
                return { ok: true };
            },
        };
    });
}
