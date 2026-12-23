import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
const dist = resolve("../../packages/ui/lab/dist");
const out = resolve("../../packages/ui/lab/shots");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const SHOTS = [
  ["svg", "view=svg", 858, 828],
  ["take", "view=take", 858, 828],
  ["far", "view=far", 858, 828],
  ["far-owner", "view=far&by=owner", 858, 828],
  ["file", "view=file", 858, 828],
  ["inside", "view=inside", 858, 828],
  ["low", "view=low", 858, 828],
  ["stand", "view=stand", 858, 828],
  ["phone", "view=far&aspect=0.65", 390, 640],
  ["big", "view=far&times=8", 1200, 828],
];
const queue = SHOTS.flatMap((s) => ["light", "dark"].map((t) => [...s, t]));
async function work() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, query, width, height, theme] = next;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    page.on("console", (m) => m.type() !== "log" && console.log(name, theme, m.type(), m.text().slice(0, 1500)));
    page.on("pageerror", (e) => console.log(name, theme, "ERROR", e.stack?.slice(0, 1500)));
    await page.route("http://lab.test/**", (r) => {
      const p = new URL(r.request().url()).pathname;
      return r.fulfill({ path: join(dist, p === "/" ? "index.html" : p) });
    });
    await page.goto(`http://lab.test/?${query}&theme=${theme}`);
    await page.waitForFunction(() => window.__READY__, undefined, { timeout: 60000 }).catch(() => console.log(name, theme, "not ready"));
    await page.waitForTimeout(300);
    console.log(name, theme, JSON.stringify(await page.evaluate(() => window.__STATS__)));
    await page.screenshot({ path: join(out, `${name}-${theme}.png`) });
    await page.close();
  }
}
await Promise.all([work(), work(), work(), work()]);
await browser.close();
