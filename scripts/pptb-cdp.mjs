// Drives the running Power Platform ToolBox (PPTB, an Electron app) through the Chrome DevTools Protocol, so that
// checks in the real host need neither mouse, keyboard nor window focus. Test support only, never shipped.
//
//   node scripts/pptb-cdp.mjs launch      start PPTB with a local debug port (close a running PPTB first)
//   node scripts/pptb-cdp.mjs targets     list the windows and tool frames PPTB exposes
//   node scripts/pptb-cdp.mjs snapshot [locator]  accessibility tree of the tool (roles and visible text); a Playwright
//                                         locator such as "role=banner" or "role=region[name=Dock]" narrows it
//   node scripts/pptb-cdp.mjs shot [file] screenshot the window that shows the tool (default reports/pptb-shot.png)
//
// Scripts import { connectPptb, findToolFrame } from here. See "Checking in the real ToolBox" in README.md.
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const port = Number(process.env.PPTB_CDP_PORT ?? 9222);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PPTB_CDP_PORT must be a port number.");
const toolTitle = "Dataverse Testdata Designer";
const defaultExe = process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Programs\\powerplatform-toolbox\\Power Platform Toolbox.exe` : undefined;

/**
 * Attaches to the PPTB that was started with the debug port. Never focuses or raises a window.
 * @returns {Promise<import("playwright-core").Browser>}
 */
export function connectPptb() {
    return chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10_000 });
}

/**
 * Finds the frame that runs the tool: the first frame in any window whose document title matches.
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<import("playwright-core").Frame | undefined>}
 */
export async function findToolFrame(browser, title = toolTitle) {
    for (const context of browser.contexts()) {
        for (const page of context.pages()) {
            for (const frame of page.frames()) {
                if ((await frame.title().catch(() => "")).includes(title)) return frame;
            }
        }
    }
    return undefined;
}

async function launch() {
    const exe = process.env.PPTB_EXE ?? defaultExe;
    if (!exe) throw new Error("Set PPTB_EXE to the Power Platform Toolbox executable.");
    // Chromium listens on the loopback address by default, so the port is reachable from this machine only.
    const child = spawn(exe, [`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1"], {
        detached: true,
        stdio: "ignore",
    });
    await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("spawn", resolve);
    });
    child.unref();
    console.log(`Started PPTB with debug port ${port}. Anything on this machine can drive it until you close it.`);
}

/** The host injects pages whose title and URL are whole data: documents; keep the listing readable. */
function shorten(/** @type {string} */ text) {
    return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

async function targets() {
    const browser = await connectPptb();
    try {
        for (const context of browser.contexts()) {
            for (const page of context.pages()) {
                console.log(`page  ${JSON.stringify(shorten(await page.title()))}  ${shorten(page.url())}`);
                for (const frame of page.frames().slice(1)) {
                    console.log(`  frame  ${JSON.stringify(shorten(await frame.title().catch(() => "")))}  ${shorten(frame.url())}`);
                }
            }
        }
    } finally {
        await browser.close();
    }
}

async function withTool(/** @type {(frame: import("playwright-core").Frame) => Promise<void>} */ use) {
    const browser = await connectPptb();
    try {
        const frame = await findToolFrame(browser);
        if (!frame) throw new Error(`No frame titled "${toolTitle}". Open the tool in PPTB first (see: targets).`);
        await use(frame);
    } finally {
        await browser.close();
    }
}

const commands = {
    launch,
    targets,
    snapshot: () =>
        withTool(async (frame) => {
            console.log(await frame.locator(process.argv[3] ?? "body").ariaSnapshot());
        }),
    shot: () =>
        withTool(async (frame) => {
            const path = process.argv[3] ?? "reports/pptb-shot.png";
            await frame.page().screenshot({ path });
            console.log(`Saved ${path}`);
        }),
};

/** @param {unknown} error */
function fail(error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const name = process.argv[2] ?? "";
    if (!Object.hasOwn(commands, name)) {
        console.error(`Usage: node scripts/pptb-cdp.mjs <${Object.keys(commands).join("|")}>`);
        process.exit(2);
    }
    commands[/** @type {keyof typeof commands} */ (name)]().catch(fail);
}
