/**
 * How big the work areas are: the table explorer's width and the dock's height, in pixels.
 * The sizes live as long as the window; each has a range and a default the user can return to.
 */
import { createStore } from "zustand/vanilla";

export interface SizeRange {
    min: number;
    max: number;
    initial: number;
}

export const EXPLORER_WIDTH: SizeRange = { min: 180, max: 560, initial: 240 };
export const DOCK_HEIGHT: SizeRange = { min: 120, max: 720, initial: 300 };

const clamp = (value: number, range: SizeRange) => Math.round(Math.min(range.max, Math.max(range.min, value)));

interface LayoutState {
    explorerWidth: number;
    dockHeight: number;
    setExplorerWidth(width: number): void;
    setDockHeight(height: number): void;
    resetExplorerWidth(): void;
    resetDockHeight(): void;
}

export function createLayoutStore() {
    return createStore<LayoutState>()((set) => ({
        explorerWidth: EXPLORER_WIDTH.initial,
        dockHeight: DOCK_HEIGHT.initial,
        setExplorerWidth: (width) => set({ explorerWidth: clamp(width, EXPLORER_WIDTH) }),
        setDockHeight: (height) => set({ dockHeight: clamp(height, DOCK_HEIGHT) }),
        resetExplorerWidth: () => set({ explorerWidth: EXPLORER_WIDTH.initial }),
        resetDockHeight: () => set({ dockHeight: DOCK_HEIGHT.initial }),
    }));
}
