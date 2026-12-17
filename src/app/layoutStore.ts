/**
 * How big the work areas are: the table explorer's and the inspector's width and the dock's height, in pixels.
 * Each has a range and a default the user can return to. The sizes are remembered through
 * `Preferences`; reading and writing are best effort, a host that refuses just forgets them.
 */
import { createStore } from "zustand/vanilla";
import type { Preferences } from "../core/ports";

export interface SizeRange {
    min: number;
    max: number;
    initial: number;
}

export const EXPLORER_WIDTH: SizeRange = { min: 180, max: 560, initial: 240 };
export const DOCK_HEIGHT: SizeRange = { min: 120, max: 720, initial: 300 };
export const INSPECTOR_WIDTH: SizeRange = { min: 260, max: 520, initial: 316 };

const PREFERENCE_KEY = "layout";
/** Dragging changes the size many times a second; the host gets one write once it stops. */
const SAVE_DELAY_MS = 400;

const clamp = (value: number, range: SizeRange) => Math.round(Math.min(range.max, Math.max(range.min, value)));

/** A saved size counts only when it is a finite number; anything else keeps the current one. */
const savedSize = (value: unknown, range: SizeRange, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? clamp(value, range) : fallback;

/** The side areas that can open over the canvas when the window is too narrow to dock them. */
export type OverlayArea = "explorer" | "inspector";

interface LayoutState {
    explorerWidth: number;
    dockHeight: number;
    setExplorerWidth(width: number): void;
    setDockHeight(height: number): void;
    resetExplorerWidth(): void;
    resetDockHeight(): void;
    inspectorWidth: number;
    setInspectorWidth(width: number): void;
    resetInspectorWidth(): void;
    /** Whether the area is shown; a collapsed one keeps its size for when it opens again. */
    explorerOpen: boolean;
    dockOpen: boolean;
    inspectorOpen: boolean;
    setExplorerOpen(open: boolean): void;
    setDockOpen(open: boolean): void;
    setInspectorOpen(open: boolean): void;
    /**
     * The side area that is open as a drawer or flyout over the canvas (narrow window), if any. Never saved and never the
     * user's layout choice: the saved wide layout (what is collapsed, how wide) stays as it is.
     */
    overlay: OverlayArea | null;
    openOverlay(area: OverlayArea): void;
    toggleOverlay(area: OverlayArea): void;
    closeOverlay(): void;
    /** Applies the remembered sizes, unless the user has already resized something. */
    restore(): Promise<void>;
    /** Writes a pending save right away; called when the window goes away within the save delay. */
    flush(): void;
}

export function createLayoutStore(preferences?: Preferences) {
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let touched = false;

    /** A host may throw instead of rejecting (an older PPTB without settings), so both count as "not saved". */
    const attempt = (action: () => Promise<unknown> | undefined): Promise<unknown> =>
        Promise.resolve()
            .then(action)
            .catch(() => undefined);

    return createStore<LayoutState>()((set, get) => {
        const save = () => {
            saveTimer = undefined;
            const { explorerWidth, dockHeight, inspectorWidth, explorerOpen, dockOpen, inspectorOpen } = get();
            void attempt(() => preferences?.set(PREFERENCE_KEY, { explorerWidth, dockHeight, inspectorWidth, explorerOpen, dockOpen, inspectorOpen }));
        };

        const change = (
            changes: Partial<Pick<LayoutState, "explorerWidth" | "dockHeight" | "inspectorWidth" | "explorerOpen" | "dockOpen" | "inspectorOpen">>,
        ) => {
            touched = true;
            set(changes);
            if (!preferences) return;
            clearTimeout(saveTimer);
            saveTimer = setTimeout(save, SAVE_DELAY_MS);
        };

        return {
            explorerWidth: EXPLORER_WIDTH.initial,
            dockHeight: DOCK_HEIGHT.initial,
            setExplorerWidth: (width) => change({ explorerWidth: clamp(width, EXPLORER_WIDTH) }),
            setDockHeight: (height) => change({ dockHeight: clamp(height, DOCK_HEIGHT) }),
            resetExplorerWidth: () => change({ explorerWidth: EXPLORER_WIDTH.initial }),
            resetDockHeight: () => change({ dockHeight: DOCK_HEIGHT.initial }),
            inspectorWidth: INSPECTOR_WIDTH.initial,
            setInspectorWidth: (width) => change({ inspectorWidth: clamp(width, INSPECTOR_WIDTH) }),
            resetInspectorWidth: () => change({ inspectorWidth: INSPECTOR_WIDTH.initial }),
            inspectorOpen: true,
            setInspectorOpen(open) {
                if (get().inspectorOpen !== open) change({ inspectorOpen: open });
            },
            explorerOpen: true,
            dockOpen: true,
            setExplorerOpen(open) {
                // Opening what is open is not a change: it must not count as the user's choice or trigger a save.
                if (get().explorerOpen !== open) change({ explorerOpen: open });
            },
            setDockOpen(open) {
                if (get().dockOpen !== open) change({ dockOpen: open });
            },
            overlay: null,
            openOverlay: (area) => set({ overlay: area }),
            toggleOverlay: (area) => set({ overlay: get().overlay === area ? null : area }),
            closeOverlay() {
                if (get().overlay !== null) set({ overlay: null });
            },
            flush() {
                if (saveTimer === undefined) return;
                clearTimeout(saveTimer);
                save();
            },
            async restore() {
                const saved = await attempt(() => preferences?.get(PREFERENCE_KEY));
                if (touched || typeof saved !== "object" || saved === null) return;
                const { explorerWidth, dockHeight, inspectorWidth, explorerOpen, dockOpen, inspectorOpen } = saved as Record<string, unknown>;
                // Only a real yes or no counts; anything else keeps the area open.
                set({
                    explorerWidth: savedSize(explorerWidth, EXPLORER_WIDTH, get().explorerWidth),
                    dockHeight: savedSize(dockHeight, DOCK_HEIGHT, get().dockHeight),
                    inspectorWidth: savedSize(inspectorWidth, INSPECTOR_WIDTH, get().inspectorWidth),
                    explorerOpen: typeof explorerOpen === "boolean" ? explorerOpen : get().explorerOpen,
                    dockOpen: typeof dockOpen === "boolean" ? dockOpen : get().dockOpen,
                    inspectorOpen: typeof inspectorOpen === "boolean" ? inspectorOpen : get().inspectorOpen,
                });
            },
        };
    });
}
