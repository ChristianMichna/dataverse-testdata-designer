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
//   forget                   delete the saved sign-in (PPTB_TOKEN_STORE)
//   status | stop
//
// Environment: PPTB_TOKEN_STORE (optional folder that keeps the sign-in between sessions, see README), PPTB_CLOUD_DIR (state, default /tmp/pptb-cloud), PPTB_CONNECTION_URL (required for start, the Dataverse environment), PPTB_CONNECTION_NAME (default "Cloud test env"), PPTB_CDP_PORT (default 9222).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolDir = resolve(here, "../..");
const stateDir = resolve(process.env.PPTB_CLOUD_DIR || "/tmp/pptb-cloud"); // absolute, because Electron runs in another directory
const pptbDir = join(stateDir, "desktop-app");
const userData = join(stateDir, "user-data");
const deviceCodeFile = join(stateDir, "device-code.json");
const logFile = join(stateDir, "pptb.log");
const pidFile = join(stateDir, "pptb.pid");
const tokenStore = process.env.PPTB_TOKEN_STORE ? resolve(process.env.PPTB_TOKEN_STORE) : undefined;
const port = Number(process.env.PPTB_CDP_PORT ?? 9222);
const PPTB_REF = "bcd3e9895accd6351d5f19bb9735b4b6f68f8860"; // PPTB 1.2.9, the version device-code.patch was made and checked against
const connection = {
    id: "cloud-env",
    name: process.env.PPTB_CONNECTION_NAME ?? "Cloud test env",
    url: (process.env.PPTB_CONNECTION_URL ?? "").replace(/\/+$/, ""),
};
mkdirSync(stateDir, { recursive: true });

/** @param {string} cmd @param {string[]} args @param {string} [cwd] */
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
    if (!existsSync(join(pptbDir, ".git"))) {
        // Public repository: a session's git proxy serves anonymous reads once add_repo (read) has been called.
        run("git", ["init", "-q", pptbDir]);
        run("git", ["remote", "add", "origin", "https://github.com/PowerPlatformToolBox/desktop-app"], pptbDir);
    }
    run("git", ["fetch", "--depth", "1", "origin", PPTB_REF], pptbDir);
    run("git", ["checkout", "--force", "FETCH_HEAD"], pptbDir); // the patch is written against exactly this commit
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
    if (!page) {
        await browser.close();
        throw new Error("PPTB main window not found");
    }
    // The first start asks for telemetry consent in a separate window.
    for (const p of browser.contexts().flatMap((c) => c.pages())) {
        const no = p.locator("#sentry-consent-no-btn");
        if ((await no.count()) > 0) await no.click().catch(() => undefined);
    }
    return { browser, page };
}

/** The pid of the PPTB this script started, or undefined. Checks the process really is ours, so a reused pid is never touched. */
function runningPid() {
    if (!existsSync(pidFile)) return undefined;
    const pid = Number(readFileSync(pidFile, "utf8"));
    try {
        if (Number.isInteger(pid) && pid > 0 && readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes(`--user-data-dir=${userData}`)) return pid;
    } catch {
        /* no such process */
    }
    rmSync(pidFile, { force: true });
    return undefined;
}

async function start() {
    if (!connection.url) throw new Error("set PPTB_CONNECTION_URL to the Dataverse environment, e.g. https://yourorg.crm4.dynamics.com");
    if (runningPid()) console.log("PPTB is already running");
    else {
        // Whatever an earlier run left behind (ToolBox keeps a short-lived access token in its connection store).
        rmSync(userData, { recursive: true, force: true });
        mkdirSync(userData, { recursive: true, mode: 0o700 });
        const log = openSync(logFile, "a");
        const child = spawn(
            "xvfb-run",
            [
                "-a",
                "-s",
                "-screen 0 1600x1000x24",
                join(pptbDir, "node_modules/electron/dist/electron"),
                ".",
                "--no-sandbox", // the container runs as root and has no user namespaces for Chromium's sandbox
                `--remote-debugging-port=${port}`,
                `--user-data-dir=${userData}`,
            ],
            {
                cwd: pptbDir,
                detached: true,
                stdio: ["ignore", log, log],
                env: { ...process.env, PPTB_DEVICE_CODE: deviceCodeFile, ...(tokenStore && { PPTB_MSAL_CACHE_DIR: tokenStore }) },
            },
        );
        await new Promise((resolveSpawn, rejectSpawn) => {
            child.once("error", rejectSpawn);
            child.once("spawn", resolveSpawn);
        });
        child.unref();
        writeFileSync(pidFile, String(child.pid));
        let up = false;
        for (let i = 0; i < 60 && !up; i++) {
            try {
                await (await cdp()).browser.close();
                up = true;
            } catch {
                await sleep(1000);
            }
        }
        if (!up) throw new Error(`PPTB did not come up within 60 seconds, see ${logFile}`);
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
        for (let i = 0; i < 60 && !existsSync(deviceCodeFile); i++) {
            const auth = await page.evaluate(() => /** @type {any} */ (window).__auth);
            if (auth?.state === "error") throw new Error(auth.message);
            if (auth?.state === "ok") {
                console.log("signed in from the saved sign-in, no code needed");
                return await browser.close();
            }
            await sleep(500);
        }
        if (!existsSync(deviceCodeFile)) throw new Error(`no device code after 30 seconds, see ${logFile}`);
        const { verificationUri, userCode, expiresIn } = JSON.parse(readFileSync(deviceCodeFile, "utf8"));
        console.log(`Open ${verificationUri} and enter the code ${userCode} (valid ${Math.round(expiresIn / 60)} minutes). Then run: signin wait`);
    } else if (step === "wait") {
        for (let i = 0; i < 900; i++) {
            const auth = await page.evaluate(() => /** @type {any} */ (window).__auth);
            if (auth?.state === "ok") {
                console.log("signed in");
                break;
            }
            if (auth?.state === "error") throw new Error(auth.message);
            await sleep(1000);
            if (i === 899) throw new Error("sign-in did not finish within 15 minutes");
        }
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

async function stop() {
    const pid = runningPid();
    if (pid) {
        process.kill(-pid, "SIGTERM"); // the process group this script started (detached), nothing else
        const gone = async () => {
            for (let i = 0; i < 20 && existsSync(`/proc/${pid}`); i++) await sleep(500);
            return !existsSync(`/proc/${pid}`);
        };
        if (!(await gone())) {
            process.kill(-pid, "SIGKILL");
            await gone();
        }
    }
    // Also after a crash or a container restart: take away what a run leaves behind, including the short-lived access token ToolBox stored.
    for (const leftover of [pidFile, deviceCodeFile, logFile]) rmSync(leftover, { force: true });
    rmSync(userData, { recursive: true, force: true });
    console.log(pid ? "PPTB stopped, its user data removed" : "PPTB was not running, leftovers removed");
}

function forget() {
    if (!tokenStore) throw new Error("PPTB_TOKEN_STORE is not set, nothing to forget");
    rmSync(tokenStore, { recursive: true, force: true });
    console.log(`deleted ${tokenStore}`);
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
        await stop();
        break;
    case "forget":
        forget();
        break;
    case "status":
        console.log(runningPid() ? "running" : "not running");
        break;
    default:
        console.error("usage: node scripts/cloud-pptb/cloud-pptb.mjs setup|start|signin start|signin wait|load|mcp [tool] [json]|shot|forget|status|stop");
        process.exit(1);
}
