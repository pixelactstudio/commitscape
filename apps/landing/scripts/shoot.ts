import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium, type Page } from "@playwright/test";

const ORIGIN = "http://landing.test";
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const out = fileURLToPath(new URL("../shots/", import.meta.url));

for (const name of (await readdir(dist, { recursive: true })).sort()) {
  if (!/\.(html|css|js|svg)$/.test(name) || !(await stat(join(dist, name))).isFile()) continue;
  const bytes = await readFile(join(dist, name));
  console.log(`size ${name}: ${bytes.length} bytes, ${gzipSync(bytes).length} gzipped`);
}

const browser = await chromium.launch();
const errors: string[] = [];

async function open(width: number, height: number, theme: "light" | "dark"): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: theme,
    reducedMotion: "reduce",
  });
  page.on("pageerror", (e) => errors.push(`${width} ${theme}: ${e.message}`));
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ path: join(dist, pathname === "/" ? "index.html" : pathname) });
  });
  await page.goto(`${ORIGIN}/`);
  await page.locator(".pages").scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("[data-later]")].every((place) => place.childElementCount > 0),
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const image of document.images) image.loading = "eager";
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
  });
  return page;
}

const expect = (what: string, ok: boolean) => {
  if (!ok) errors.push(what);
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const theme of ["light", "dark"] as const)
  for (const width of [390, 820, 1440, 2560]) {
    const page = await open(width, 900, theme);
    const spills = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(`${width} ${theme}: the page is ${spills}px wider than the window`, spills <= 0);
    const broken = await page.evaluate(
      () => [...document.images].filter((image) => !image.naturalWidth).length,
    );
    expect(`${width} ${theme}: ${broken} pictures did not load`, broken === 0);
    await page.screenshot({ path: join(out, `landing-${width}-${theme}.png`), fullPage: true });
    await page.close();
  }

const page = await open(1440, 900, "dark");
expect("The consent choice shows unasked", !(await page.locator("[data-consent]").isVisible()));
const shown = (id: string) => page.locator(`[data-view="${id}"]`).first().isVisible();
await page.locator('input[value="branches"]').focus();
await page.keyboard.press("ArrowDown");
expect("The arrow key does not show the next page", await shown("releases"));
await page.locator('[data-question="people"]').hover();
expect("The pointer does not show the page under it", await shown("people"));
await page.locator("#questions").scrollIntoViewIfNeeded();
await page.screenshot({ path: join(out, "pointed-1440-dark.png") });
await page.mouse.move(0, 0);
expect("The picked page does not come back", await shown("releases"));
const field = page.locator('input[name="repository"]').first();
await field.fill("not a repository");
await field.press("Enter");
expect("A wrong address says nothing", await page.getByRole("alert").first().isVisible());
await field.scrollIntoViewIfNeeded();
await page.screenshot({ path: join(out, "wrong-1440-dark.png") });
await page.close();

for (const [width, theme] of [
  [1440, "light"],
  [390, "dark"],
] as const) {
  const sheet = await open(width, 900, theme);
  for (const question of await sheet.locator("[data-question]:visible").all()) {
    const id = await question.getAttribute("data-question");
    await question.click();
    await sheet.mouse.move(0, 0);
    await sheet
      .locator(".pages")
      .screenshot({ path: join(out, `page-${id}-${width}-${theme}.png`) });
  }
  await sheet.close();
}

const preview = await open(1200, 630, "light");
await preview.screenshot({ path: join(out, "og.png") });
await preview.close();

await browser.close();

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
