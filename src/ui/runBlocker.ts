/** Why a run cannot start, in the order the user can fix it. */
export type RunBlocker = "running" | "notConnected" | "noCards" | "loading" | "problems";

export interface RunReadiness {
    running: boolean;
    /** False without a connected environment. */
    connected: boolean;
    /** How many cards the plan has. */
    cards: number;
    /** False while the metadata of the cards is still loading. */
    loaded: boolean;
    problems: number;
    /** How many records the plan creates. */
    records: number;
}

/** The first thing that keeps a run from starting, or null when it can start. Cards that create no records count as no cards. */
export function runBlocker({ running, connected, cards, loaded, problems, records }: RunReadiness): RunBlocker | null {
    if (running) return "running";
    if (!connected) return "notConnected";
    if (cards === 0) return "noCards";
    if (!loaded) return "loading";
    if (problems > 0) return "problems";
    if (records === 0) return "noCards";
    return null;
}
