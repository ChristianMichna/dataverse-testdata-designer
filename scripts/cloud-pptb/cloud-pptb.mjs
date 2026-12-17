// @ts-nocheck
// Runs the real Power Platform ToolBox (PPTB, Electron) inside a Linux cloud container, so live checks need no
// desktop. PPTB is built from source (release downloads are not reachable from the cloud), runs under Xvfb and is
// driven over the Chrome DevTools Protocol with its own Playwright. Usage: node scripts/cloud-pptb/cloud-pptb.mjs <command>
//
//   setup                    clone + build PPTB (with the device-code patch) and this tool (once per container)
//   start                    start PPTB headless and add the CDX connection
//   signin start             start a device-code sign-in and print the code for the person to enter
//   signin wait              wait until the sign-in has finished
//   load                     load this tool through Local Development and start the MCP server
//   mcp [tool] [json-args]   list the MCP tools, or call one (e.g. the tool with {"action":"describe",...})
//   shot [file]              screenshot of the PPTB main window
//   status | stop
//
// Environment: PPTB_CLOUD_DIR (state, default /tmp/pptb-cloud), PPTB_CONNECTION_URL (default CDX Dev), PPTB_CONNECTION_NAME.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolDir = resolve(here, "../..");
const stateDir = process.env.PPTB_CLOUD_DIR ?? "/tmp/pptb-cloud";
const pptbDir = join(stateDir, "desktop-app");
const userData = join(stateDir, "user-data");
const deviceCodeFile = join(stateDir, "device-code.json");
const logFile = join(stateDir, "pptb.log");
const pidFile = join(stateDir, "pptb.pid");
const port = 9222;
const connection = {
    id: "cdx-dev",
    name: process.env.PPTB_CONNECTION_NAME ?? "CDX Dev",
    url: process.env.PPTB_CONNECTION_URL ?? "https://org5d707625.crm3.dynamics.com",
};
mkdirSync(stateDir, { recursive: true });

/** @param {string} cmd @param {string[]} args @param {string} [cwd] */
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
    if (!existsSync(join(pptbDir, ".git"))) {
        // Public repository: a session's git proxy serves anonymous reads once add_repo (read) has been called.
        run("git", ["clone", "--depth", "1", "https://github.com/PowerPlatformToolBox/desktop-app", pptbDir], stateDir);
    }
    run("git", ["checkout", "--", "."], pptbDir);
    run("git", ["apply", join(here, "device-code.patch")], pptbDir);
    run("pnpm", ["install", "--frozen-lockfile"], pptbDir);
    run("node", ["node_modules/electron/install.js"], pptbDir); // pnpm skips the Electron binary download
    run("pnpm", ["exec", "vite", "build"], pptbDir);
    run("npm", ["ci"], toolDir);
    run("npm", ["run", "build"], toolDir);
}

/** Playwright from PPTB's own dependencies, so nothing is added to this repository. */
async function cdp() {
    const require = createRequire(join(pptbDir, "package.json"));
    const { chromium } = /** @type {typeof import("playwright")} */ (require("playwright"));
    const browser = await chromium.connectOverCDP(`http://localhost:${port}`);
    const page = browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url().startsWith("file://"));
    if (!page) throw new Error("PPTB main window not found");
    // The first start asks for telemetry consent in a separate window.
    for (const p of browser.contexts().flatMap((c) => c.pages())) {
        const no = p.locator("#sentry-consent-no-btn");
        if ((await no.count()) > 0) await no.click().catch(() => undefined);
    }
    return { browser, page };
}

async function start() {
    if (existsSync(pidFile)) {
        try {
            process.kill(Number(readFileSync(pidFile, "utf8")), 0);
            console.log("PPTB is already running");
        } catch {
            rmSync(pidFile);
        }
    }
    if (!existsSync(pidFile)) {
        const log = (await import("node:fs")).openSync(logFile, "a");
        const child = spawn(
            "xvfb-run",
            [
                "-a",
                "-s",
                "-screen 0 1600x1000x24",
                join(pptbDir, "node_modules/electron/dist/electron"),
                ".",
                "--no-sandbox",
                "--password-store=basic", // Linux has no keyring in the container; the token cache needs a store to be encrypted at all
                `--remote-debugging-port=${port}`,
                `--user-data-dir=${userData}`,
            ],
            { cwd: pptbDir, detached: true, stdio: ["ignore", log, log], env: { ...process.env, PPTB_DEVICE_CODE: deviceCodeFile } },
        );
        child.unref();
        writeFileSync(pidFile, String(child.pid));
        for (let i = 0; i < 60; i++) {
            try {
                await (await cdp()).browser.close();
                break;
            } catch {
                await sleep(1000);
            }
        }
    }
    const { browser, page } = await cdp();
    const known = await page.evaluate(async (c) => {
        const all = /** @type {{ id: string }[]} */ (await window.toolboxAPI.connections.getAll());
        if (all.some((x) => x.id === c.id)) return true;
        await window.toolboxAPI.connections.add({ ...c, environment: "Dev", authenticationType: "interactive", createdAt: new Date().toISOString() });
        return false;
    }, connection);
    console.log(known ? "connection exists" : "connection added", connection.name);
    await browser.close();
}

async function signin(/** @type {string | undefined} */ step) {
    const { browser, page } = await cdp();
    if (step === "start") {
        rmSync(deviceCodeFile, { force: true });
        await page.evaluate((id) => {
            const w = /** @type {any} */ (window);
            w.__auth = { state: "pending" };
            void window.toolboxAPI.connections.authenticate(id).then(
                () => (w.__auth = { state: "ok" }),
                (/** @type {Error} */ e) => (w.__auth = { state: "error", message: e.message }),
            );
        }, connection.id);
        for (let i = 0; i < 60 && !existsSync(deviceCodeFile); i++) await sleep(500);
        const { verificationUri, userCode, expiresIn } = JSON.parse(readFileSync(deviceCodeFile, "utf8"));
        console.log(`Open ${verificationUri} and enter the code ${userCode} (valid ${Math.round(expiresIn / 60)} minutes). Then run: signin wait`);
    } else if (step === "wait") {
        for (let i = 0; i < 900; i++) {
            const auth = await page.evaluate(() => /** @type {any} */ (window).__auth);
            if (auth?.state === "ok") return (console.log("signed in"), await browser.close());
            if (auth?.state === "error") throw new Error(auth.message);
            await sleep(1000);
        }
        throw new Error("sign-in did not finish within 15 minutes");
    } else throw new Error("usage: signin start|wait");
    await browser.close();
}

async function load() {
    const { browser, page } = await cdp();
    const details = await page.evaluate(async (dir) => {
        const tool = await window.toolboxAPI.loadLocalTool(dir);
        await window.toolboxAPI.mcpServer.start();
        return tool.name;
    }, toolDir);
    console.log("loaded", details, "- MCP server at http://127.0.0.1:7339");
    await browser.close();
}

async function mcp(/** @type {string | undefined} */ tool, /** @type {string | undefined} */ argsJson) {
    const { browser, page } = await cdp();
    const token = await page.evaluate(() => window.toolboxAPI.getMcpAccessToken());
    await browser.close();
    const store = join(pptbDir, "node_modules/.pnpm");
    const sdk = join(
        store,
        readdirSync(store).find((d) => d.startsWith("@modelcontextprotocol+sdk@")) ?? "",
        "node_modules/@modelcontextprotocol/sdk/dist/esm",
    );
    const { Client } = await import(pathToFileURL(join(sdk, "client/index.js")).href);
    const { StreamableHTTPClientTransport } = await import(pathToFileURL(join(sdk, "client/streamableHttp.js")).href);
    const client = new Client({ name: "cloud-pptb", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:7339/mcp"), { requestInit: { headers: { "X-MCP-Auth-Token": token } } }));
    if (!tool) console.log((await client.listTools()).tools.map((t) => t.name).join("\n"));
    else console.log(JSON.stringify(await client.callTool({ name: tool, arguments: JSON.parse(argsJson ?? "{}") }, undefined, { timeout: 300_000 })));
    await client.close();
}

async function shot(/** @type {string} */ file = join(stateDir, "main.png")) {
    const { browser, page } = await cdp();
    await page.screenshot({ path: file });
    console.log(file);
    await browser.close();
}

function stop() {
    if (!existsSync(pidFile)) return console.log("PPTB is not running");
    try {
        process.kill(-Number(readFileSync(pidFile, "utf8")), "SIGTERM"); // only the process group this script started
    } catch {
        /* already gone */
    }
    rmSync(pidFile);
}

const [command, ...args] = process.argv.slice(2);
switch (command) {
    case "setup":
        setup();
        break;
    case "start":
        await start();
        break;
    case "signin":
        await signin(args[0]);
        break;
    case "load":
        await load();
        break;
    case "mcp":
        await mcp(args[0], args[1]);
        break;
    case "shot":
        await shot(args[0]);
        break;
    case "stop":
        stop();
        break;
    case "status":
        console.log(existsSync(pidFile) ? "pid file present" : "not started");
        break;
    default:
        console.error("usage: node scripts/cloud-pptb/cloud-pptb.mjs setup|start|signin start|signin wait|load|mcp [tool] [json]|shot|status|stop");
        process.exit(1);
}
