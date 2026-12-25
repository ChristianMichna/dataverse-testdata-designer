// The window the average-user agent works in: `node .claude/average-user/window.cjs <url>`, runs until it is stopped.
// Every request does one action and answers with the path of a new screenshot. The agent gets nothing else to see.
const { createServer } = require("node:http");
const { mkdirSync, rmSync } = require("node:fs");
const { chromium } = require("playwright"); // Installed in the cloud sessions, not a dependency of this repo.

const PORT = 5210;
const SHOTS = "/tmp/average-user";

async function main(url) {
    const browser = await chromium.launch();
    // Playwright closes the browser on a kill signal but keeps this process, and with it the port.
    browser.on("disconnected", () => process.exit());
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(url);

    const actions = {
        look: () => undefined,
        click: ([x, y]) => page.mouse.click(x, y),
        move: ([x, y]) => page.mouse.move(x, y),
        drag: async ([fromX, fromY, toX, toY]) => {
            await page.mouse.move(fromX, fromY);
            await page.mouse.down();
            await page.mouse.move(toX, toY, { steps: 10 });
            await page.mouse.up();
        },
        scroll: ([down]) => page.mouse.wheel(0, down),
        type: (_, text) => page.keyboard.type(text),
        key: (_, name) => page.keyboard.press(name),
    };

    let shots = 0;
    createServer(async (request, response) => {
        try {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const input = Buffer.concat(chunks).toString("utf8");
            const action = actions[request.url.slice(1)];
            if (!action) throw new Error(`Only these work: ${Object.keys(actions).join(", ")}`);
            await action(input.split(" ").map(Number), input);
            await page.waitForTimeout(500);
            const path = `${SHOTS}/${++shots}.png`;
            await page.screenshot({ path });
            response.end(`${path}\n`);
        } catch (error) {
            response.end(`${error.message}\n`);
        }
    }).listen(PORT, "127.0.0.1", () => {
        // Only now: a window that is still open fails the start above and must keep its screenshots.
        rmSync(SHOTS, { recursive: true, force: true });
        mkdirSync(SHOTS);
        console.log(`Open for the average user: ${url}`);
    });
}

main(process.argv[2]);
