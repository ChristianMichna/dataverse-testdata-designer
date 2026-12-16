/**
 * Keeps the explorer on the table of the selected card, so the fields tab shows what the user
 * is working on. Returns the unsubscribe function.
 */
import type { ExplorerStore } from "./explorerStore";
import type { PlanStore } from "./planStore";

export function followSelection(plan: PlanStore, explorer: ExplorerStore): () => void {
    return plan.subscribe((state, previous) => {
        if (state.selected === previous.selected || !state.selected) return;
        const table = state.scenario.nodes.find((n) => n.id === state.selected)?.table;
        if (table) void explorer.getState().select(table);
    });
}
