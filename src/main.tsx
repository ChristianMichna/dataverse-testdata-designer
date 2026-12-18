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
import { createNoInvocation } from "./adapters/browser/noInvocation";
import { createBrowserFileStore } from "./adapters/browser/browserFileStore";
import { createBrowserPreferences } from "./adapters/browser/browserPreferences";
import { systemClock } from "./adapters/systemClock";
import { createGovernor } from "./core/governor";
import { createFakeDataverseClient } from "./adapters/fake/fakeDataverseClient";
import { createFakeDataverseWriter } from "./adapters/fake/fakeDataverseWriter";
import { createPptbDataverseClient, createPptbDataverseWriter, hasPptbHost, pptbThemeMode } from "./adapters/pptb/pptbDataverseClient";
import { createPptbInvocation } from "./adapters/pptb/pptbInvocation";
import { createPptbClipboard } from "./adapters/pptb/pptbClipboard";
import { createPptbFileStore } from "./adapters/pptb/pptbFileStore";
import { createPptbPreferences } from "./adapters/pptb/pptbPreferences";
import { App } from "./ui/App";
import { CATALOGS, chooseLocale } from "./ui/i18n";
import { chooseAppearance } from "./ui/theme/themes";

/** Inside PPTB the host connection is used; elsewhere (npm run dev) the demo environment. */
async function start() {
    const inPptb = hasPptbHost();
    const preferences = inPptb ? createPptbPreferences(window.toolboxAPI.settings) : createBrowserPreferences();
    /** A saved preference; a host that cannot read settings (an older PPTB) counts as "nothing saved". */
    const saved = (key: string) =>
        Promise.resolve()
            .then(() => preferences.get(key))
            .catch(() => undefined);
    // English for everyone, unless the user saved another language of the tool.
    const locale = chooseLocale(await saved("language"));
    const appearance = chooseAppearance(await saved("appearance"));
    document.documentElement.lang = locale;
    // One governor for reads and writes: a throttle on either makes both wait.
    const governor = createGovernor(systemClock);
    // In a plain browser the demo client reads back what the demo writer created.
    const demoWriter = createFakeDataverseWriter();
    const client = governor.client(
        inPptb ? createPptbDataverseClient(window.dataverseAPI, window.toolboxAPI) : createFakeDataverseClient(undefined, demoWriter),
    );
    const writer = governor.writer(inPptb ? createPptbDataverseWriter(window.dataverseAPI) : demoWriter);
    const files = inPptb ? createPptbFileStore(window.toolboxAPI.fileSystem, CATALOGS[locale].fileDialogs) : createBrowserFileStore();
    const clipboard = inPptb ? createPptbClipboard(window.toolboxAPI.utils) : createBrowserClipboard();
    const invocation = inPptb ? createPptbInvocation(window.toolboxAPI.invocation) : createNoInvocation();
    const hostMode = await pptbThemeMode();
    const root = document.getElementById("root");
    if (!root) throw new Error("#root missing in index.html");
    createRoot(root).render(
        <StrictMode>
            <App
                client={client}
                writer={writer}
                invocation={invocation}
                files={files}
                clipboard={clipboard}
                preferences={preferences}
                hostMode={hostMode}
                locale={locale}
                appearance={appearance}
            />
        </StrictMode>,
    );
}

void start();
