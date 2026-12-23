import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const shots = resolve(import.meta.dirname, "../screens/terrain");

const REPOS = (process.env.SCREENS_REPOS ?? "acme/ownership|alpha/f.txt")
  .split(",")
  .map((entry) => {
    const [id = "", file = "README.md"] = entry.split("|");
    return { id: id.toLowerCase(), name: id.split("/")[1] ?? id, file };
  });

const BUSY = '[class*="-skeleton"], [aria-busy="true"]';

test.skip(process.env.SCREENS !== "1", "the Terrain is shot only with SCREENS=1");
test.use({
  actionTimeout: 30_000,
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    executablePath: process.env.CHROMIUM || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
});

async function built(id: string): Promise<void> {
  await expect
    .poll(
      async () =>
        (await sql("SELECT report_at FROM repositories WHERE id = $1", [id]))[0]?.report_at ?? null,
      { timeout: 80 * 60_000, intervals: [10_000] },
    )
    .not.toBeNull();
}

async function settled(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  await expect
    .poll(() => page.locator(BUSY).count(), { timeout: 120_000, intervals: [500] })
    .toBe(0);
  await page.waitForTimeout(2_000);
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(1_800);
  await page.screenshot({ path: join(shots, `${name}.png`) });
}

async function land(page: Page): Promise<"3d" | "still"> {
  return (await page.locator("[data-terrain] canvas").count()) > 0 ? "3d" : "still";
}

for (const repo of REPOS) {
  test(`${repo.name} terrain on a desk`, async ({ page }) => {
    test.setTimeout(90 * 60_000);
    mkdirSync(shots, { recursive: true });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`/gh/${repo.id}`);
    await built(repo.id);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
    await page.goto(`/gh/${repo.id}?screen=universe`);
    await settled(page);
    await expect(page.locator("[data-terrain]")).toBeVisible();
    console.log(`${repo.name}: the land is drawn in ${await land(page)}`);
    await shoot(page, `${repo.name}-far-light`);

    await page.emulateMedia({ colorScheme: "dark" });
    await shoot(page, `${repo.name}-far-dark`);
    await page.emulateMedia({ colorScheme: "light" });

    for (const [tab, slug] of [
      ["Main owner", "owner"],
      ["Age", "age"],
      ["Language", "language"],
    ] as const) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await shoot(page, `${repo.name}-far-${slug}`);
    }
    await page.getByRole("button", { name: "Changes", exact: true }).click();

    const name = repo.file.split("/").pop() ?? repo.file;
    const find = page.getByRole("combobox", { name: "Find a file or folder" });
    await find.fill(name);
    await expect(page.getByRole("option").first()).toBeVisible();
    await find.press("Enter");
    await expect(page.getByRole("complementary", { name: "Chosen" })).toBeVisible({
      timeout: 20_000,
    });
    await shoot(page, `${repo.name}-file`);
    await page.emulateMedia({ colorScheme: "dark" });
    await shoot(page, `${repo.name}-file-dark`);
    await page.emulateMedia({ colorScheme: "light" });

    const stage = page.getByRole("application");
    await stage.focus();
    await stage.press("Escape");
    await shoot(page, `${repo.name}-inside`);
    await stage.press("ArrowRight");
    await stage.press("ArrowRight");
    await shoot(page, `${repo.name}-inside-keys`);
    await stage.press("Escape");
    await stage.press("Escape");
    await stage.press("Escape");

    await page.getByRole("button", { name: "Replay" }).click();
    await page.waitForTimeout(2_600);
    await page.screenshot({ path: join(shots, `${repo.name}-replay.png`) });
    const pause = page.getByRole("button", { name: "Pause" });
    if (await pause.isVisible()) await pause.click();

    expect(errors).toEqual([]);
  });

  test(`${repo.name} terrain on a phone`, async ({ page }) => {
    test.setTimeout(10 * 60_000);
    mkdirSync(shots, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(`/gh/${repo.id}?screen=universe`);
    await settled(page);
    await shoot(page, `${repo.name}-phone`);
    await page.emulateMedia({ colorScheme: "dark" });
    await shoot(page, `${repo.name}-phone-dark`);
    await page.emulateMedia({ colorScheme: "light" });
    const island = page.locator("[data-terrain] button[tabindex='-1']").first();
    if (await island.count()) {
      await island.click();
      await shoot(page, `${repo.name}-phone-island`);
    }
  });
}
