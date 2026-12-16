import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createExplorerStore } from "../app/explorerStore";
import type { DataverseClient } from "../core/ports";
import { Dock } from "./components/Dock";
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
        <div className="app" data-theme={resolveTheme(hostMode)}>
            <TopBar environment={environment} />
            <div className="workspace">
                <Explorer store={store} />
                <div className="main-column">
                    <main className="stage" aria-label="Plan" />
                    <Dock store={store} />
                </div>
            </div>
        </div>
    );
}
