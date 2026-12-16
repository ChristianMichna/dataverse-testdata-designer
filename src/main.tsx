import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans-condensed/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./ui/app.css";
import "./ui/theme/themes/werkbank.css";
import "./ui/theme/themes/werkbank-abend.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createFakeDataverseClient } from "./adapters/fake/fakeDataverseClient";
import { createPptbDataverseClient, hasPptbHost, pptbThemeMode } from "./adapters/pptb/pptbDataverseClient";
import { App } from "./ui/App";

/** Inside PPTB the host connection is used; elsewhere (npm run dev) the demo environment. */
async function start() {
    const client = hasPptbHost() ? createPptbDataverseClient(window.dataverseAPI, window.toolboxAPI) : createFakeDataverseClient();
    const hostMode = await pptbThemeMode();
    const root = document.getElementById("root");
    if (!root) throw new Error("#root missing in index.html");
    createRoot(root).render(
        <StrictMode>
            <App client={client} hostMode={hostMode} />
        </StrictMode>,
    );
}

void start();
