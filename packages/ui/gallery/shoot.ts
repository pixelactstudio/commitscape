import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";
import type { StoryInfo } from "./story.ts";

const ORIGIN = "http://gallery.test";
const dist = fileURLToPath(new URL("./dist/", import.meta.url));
const out = fileURLToPath(new URL("./shots/", import.meta.url));
const filter = (process.env.GALLERY_FILTER ?? "").toLowerCase();
const [part = 1, parts = 1] = (process.env.GALLERY_PART ?? "1/1").split("/").map(Number);

const browser = await chromium.launch({
  args: [
    "--font-render-hinting=none",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
const errors: string[] = [];

async function open(): Promise<Page> {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
  await page.route(/^https:/, (route) => route.abort());
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ path: join(dist, pathname === "/" ? "index.html" : pathname) });
  });
  return page;
}

const index = await open();
await index.goto(`${ORIGIN}/`);
await index.waitForFunction(() => window.__STORIES__ !== undefined);
const all: StoryInfo[] = await index.evaluate(() => window.__STORIES__ ?? []);

const twice = all.map((s) => s.id).filter((id, i, ids) => ids.indexOf(id) !== i);
if (twice.length) throw new Error(`Two stories share a name: ${twice.join(", ")}`);

const wanted = all.filter((s) => `${s.id} ${s.file}`.toLowerCase().includes(filter));
const queue = wanted
  .filter((_, i) => i % parts === part - 1)
  .flatMap((story) => (["light", "dark"] as const).map((theme) => ({ story, theme })));

await rm(out, { recursive: true, force: true });

async function work(page: Page) {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { story, theme } = next;
    const file = join(out, `${story.id}-${theme}.png`.replaceAll(/[^\w/ .,()-]/g, "-"));
    await mkdir(dirname(file), { recursive: true });
    await page.setViewportSize({ width: story.width, height: story.height ?? 900 });
    await page.goto(`${ORIGIN}/?id=${encodeURIComponent(story.id)}&theme=${theme}`);
    try {
      const element = await page.waitForSelector("#story");
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(
        () => !document.querySelector("#story [data-terrain] [aria-busy=true]"),
        undefined,
        {
          timeout: 120_000,
        },
      );
      for (const name of story.press ?? []) await page.getByRole("button", { name }).click();
      if (story.height) await page.screenshot({ path: file, animations: "disabled" });
      else await element.screenshot({ path: file, animations: "disabled" });
      const stats = await page.evaluate(() => window.__STATS__);
      if (stats) console.log(`${story.id} (${theme}): ${JSON.stringify(stats)}`);
    } catch (e) {
      errors.push(`${story.id} (${theme}): ${(e as Error).message}`);
    }
  }
}

await Promise.all([index, await open(), await open(), await open()].map(work));
await browser.close();

console.log(`Part ${part} of ${parts}: ${wanted.length} of ${all.length} stories wanted.`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
