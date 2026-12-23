import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const cache = join(root, "target/site-e2e-share-cache");

function commitscape(args: string[]): string {
  const done = spawnSync(join(root, "target/release/commitscape"), args, {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout;
}

type Hotspot = { path: string; churn: number; lines: number };

test("the Risk screen of a Shared Report lists the Hotspots commitscape get gives", async ({
  page,
}) => {
  const repo = join(root, "fixtures/crafted");
  const risk = JSON.parse(
    commitscape(["get", "/api/risk?window=all", repo, "--offline", "--cache-dir", cache]),
  ) as { hotspots: Hotspot[] };
  expect(risk.hotspots[0]).toMatchObject({ path: "src/app.ts", churn: 29, lines: 80 });
  const link =
    commitscape(["share", "--yes", "--offline", "--cache-dir", cache, repo])
      .trim()
      .split("\n")
      .find((l) => l.startsWith("http")) ?? "";
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=risk&window=all#${key}`);
  for (const h of risk.hotspots.slice(0, 3))
    await expect(page.locator(`[title="${h.path}"]`).first()).toBeVisible({ timeout: 30_000 });
});

const DRAWN = /^(stands|still)$/;

test("the land on Risk answers the arrow keys and fits a phone", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=risk&window=all");
  await expect(page.locator("[data-land]")).toHaveAttribute("data-land", DRAWN, {
    timeout: 30_000,
  });
  const land = page.locator('[data-land] [aria-roledescription="drawing"]');
  const said = land.locator('[aria-live="polite"]');
  await land.focus();
  await page.keyboard.press("ArrowRight");
  await expect(said).toContainText(/lines?/);
  await page.keyboard.press("Escape");
  await expect(said).toBeEmpty();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(land).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(0);
});

test("taking somebody away changes the land that stands, a file of it opens, and the wheel scrolls the page", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership?screen=risk&window=all&held=nobody");
  const land = page.locator("[data-land]");
  await expect(land).toHaveAttribute("data-land", DRAWN, { timeout: 30_000 });
  await land.evaluate((el) => el.setAttribute("data-same", ""));
  const words = land.locator(".sr-only ul");
  await expect(words).not.toContainText("would have nobody Active without");
  await page.getByRole("group", { name: "Take away" }).getByRole("button").nth(1).click();
  await expect(words).toContainText("would have nobody Active without");
  await expect(page.locator("[data-land][data-same]")).toHaveCount(1);
  const box = (await land.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await expect
    .poll(async () => (await land.boundingBox())!.y, { message: "the page scrolls under the land" })
    .toBeLessThan(box.y);
  await land.locator('[aria-roledescription="drawing"]').focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/screen=code/);
});
