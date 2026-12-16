import { useStore } from "zustand";
import type { LibraryStore } from "../app/libraryStore";
import type { PlanStore } from "../app/planStore";
import { hasUnsavedChanges } from "../core/library";

/** True while the plan on the canvas differs from the library entry it belongs to, or is drawn but not saved yet. */
export function useUnsavedChanges(library: LibraryStore, plan: PlanStore): boolean {
    const entries = useStore(library, (s) => s.entries);
    const name = useStore(plan, (s) => s.name);
    const scenario = useStore(plan, (s) => s.scenario);
    const otherScenarios = useStore(plan, (s) => s.otherScenarios);
    const source = useStore(plan, (s) => s.source);
    return hasUnsavedChanges(entries, { name, scenario, otherScenarios, source });
}
