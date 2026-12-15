import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createExplorerStore } from "../app/explorerStore";
import type { DataverseClient } from "../core/ports";
import { Explorer } from "./components/Explorer";
import { TopBar } from "./components/TopBar";
import { resolveTheme } from "./theme/themes";

export interface AppProps {
    client: DataverseClient;
    hostMode: "light" | "dark";
}

export function App({ client, hostMode }: AppProps) {
    const store = useMemo(() => createExplorerStore(client), [client]);
    const environment = useStore(store, (s) => s.environment);

    useEffect(() => {
        void store.getState().load();
    }, [store]);

    return (
        <div className="app" data-theme={resolveTheme("system", hostMode)}>
            <TopBar environment={environment} />
            <div className="workspace">
                <Explorer store={store} />
                <main className="stage" aria-label="Plan">
                    <p className="stage-empty">Zieh eine Tabelle aus der Liste hierher, um den Plan zu beginnen.</p>
                </main>
            </div>
        </div>
    );
}
