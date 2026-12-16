/**
 * How big the work areas are: the table explorer's width and the dock's height, in pixels.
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

const PREFERENCE_KEY = "layout";
/** Dragging changes the size many times a second; the host gets one write once it stops. */
const SAVE_DELAY_MS = 400;

const clamp = (value: number, range: SizeRange) => Math.round(Math.min(range.max, Math.max(range.min, value)));

interface LayoutState {
    explorerWidth: number;
    dockHeight: number;
    setExplorerWidth(width: number): void;
    setDockHeight(height: number): void;
    resetExplorerWidth(): void;
    resetDockHeight(): void;
    /** Applies the remembered sizes, unless the user has already resized something. */
    restore(): Promise<void>;
}

export function createLayoutStore(preferences?: Preferences) {
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let touched = false;

    return createStore<LayoutState>()((set, get) => {
        const change = (sizes: Partial<Pick<LayoutState, "explorerWidth" | "dockHeight">>) => {
            touched = true;
            set(sizes);
            if (!preferences) return;
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                const { explorerWidth, dockHeight } = get();
                preferences.set(PREFERENCE_KEY, { explorerWidth, dockHeight }).catch(() => undefined);
            }, SAVE_DELAY_MS);
        };

        return {
            explorerWidth: EXPLORER_WIDTH.initial,
            dockHeight: DOCK_HEIGHT.initial,
            setExplorerWidth: (width) => change({ explorerWidth: clamp(width, EXPLORER_WIDTH) }),
            setDockHeight: (height) => change({ dockHeight: clamp(height, DOCK_HEIGHT) }),
            resetExplorerWidth: () => change({ explorerWidth: EXPLORER_WIDTH.initial }),
            resetDockHeight: () => change({ dockHeight: DOCK_HEIGHT.initial }),
            async restore() {
                const saved = await preferences?.get(PREFERENCE_KEY).catch(() => undefined);
                if (touched || typeof saved !== "object" || saved === null) return;
                const { explorerWidth, dockHeight } = saved as Record<string, unknown>;
                set({
                    explorerWidth:
                        typeof explorerWidth === "number" && Number.isFinite(explorerWidth) ? clamp(explorerWidth, EXPLORER_WIDTH) : get().explorerWidth,
                    dockHeight: typeof dockHeight === "number" && Number.isFinite(dockHeight) ? clamp(dockHeight, DOCK_HEIGHT) : get().dockHeight,
                });
            },
        };
    });
}
