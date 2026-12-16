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
import { createBrowserClipboard } from "./adapters/browser/browserClipboard";
import { createBrowserFileStore } from "./adapters/browser/browserFileStore";
import { createFakeDataverseClient } from "./adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "./adapters/fake/fakeDataverseWriter";
import { createPptbDataverseClient, createPptbDataverseWriter, hasPptbHost, pptbThemeMode } from "./adapters/pptb/pptbDataverseClient";
import { createPptbClipboard } from "./adapters/pptb/pptbClipboard";
import { createPptbFileStore } from "./adapters/pptb/pptbFileStore";
import { App } from "./ui/App";

/** Inside PPTB the host connection is used; elsewhere (npm run dev) the demo environment. */
async function start() {
    const inPptb = hasPptbHost();
    const client = inPptb ? createPptbDataverseClient(window.dataverseAPI, window.toolboxAPI) : createFakeDataverseClient();
    const writer = inPptb ? createPptbDataverseWriter(window.dataverseAPI) : createFakeDataverseWriter();
    const files = inPptb ? createPptbFileStore(window.toolboxAPI.fileSystem) : createBrowserFileStore();
    const clipboard = inPptb ? createPptbClipboard(window.toolboxAPI.utils) : createBrowserClipboard();
    const hostMode = await pptbThemeMode();
    const root = document.getElementById("root");
    if (!root) throw new Error("#root missing in index.html");
    createRoot(root).render(
        <StrictMode>
            <App client={client} writer={writer} files={files} clipboard={clipboard} hostMode={hostMode} />
        </StrictMode>,
    );
}

void start();
