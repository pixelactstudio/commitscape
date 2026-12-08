import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const shots = resolve(root, "target/shots");
mkdirSync(shots, { recursive: true });

function shop(): string {
  const dir = join(root, "target/site-e2e-deps/shop");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "web"), { recursive: true });
  writeFileSync(join(dir, "web/package.json"), JSON.stringify({ dependencies: { react: "^19.0.0" }, devDependencies: { vitest: "^3.2.0" } }));
  writeFileSync(join(dir, "Cargo.toml"), '[package]\nname = "shop"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1.0"\n');
  writeFileSync(join(dir, "Cargo.lock"), 'version = 4\n\n[[package]]\nname = "serde"\nversion = "1.0.228"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n');
  const env = { ...process.env, GIT_AUTHOR_NAME: "Ann", GIT_AUTHOR_EMAIL: "ann@example.com", GIT_COMMITTER_NAME: "Ann", GIT_COMMITTER_EMAIL: "ann@example.com" };
  for (const args of [["init", "-q", "-b", "main"], ["add", "."], ["commit", "-q", "-m", "shop"]]) {
    const done = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env });
    if (done.status !== 0) throw new Error(done.stderr);
  }
  return dir;
}

function shareOffline(path: string): string {
  const done = spawnSync(join(root, "target/release/commitscape"), ["share", "--yes", "--offline", "--cache-dir", join(root, "target/site-e2e-share-cache"), path], {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim().split("\n").find((l) => l.startsWith("http")) ?? done.stdout.trim();
}

test("the Dependencies screen of a Shared Report lists every manifest's dependencies, and filters them", async ({ page }) => {
  const link = shareOffline(shop());
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=deps#${key}`);
  await expect(page.getByRole("heading", { level: 1, name: "Dependencies" })).toBeVisible();
  await expect(page.locator('[data-stat="direct"] [data-value]')).toHaveText("3");
  await expect(page.getByRole("note")).toContainText("Neither the package registries nor GitHub were asked");
  const table = page.getByRole("region", { name: "Every dependency" });
  await expect(table.locator("[data-dep]")).toHaveCount(3);
  await expect(table.locator('[data-priority="unknown"]')).toHaveCount(3);
  await expect(table.locator('[data-dep="cargo:serde"]')).toContainText("1.0.228");
  await expect(table.locator('[data-dep="npm:vitest"]')).toContainText("dev");
  await expect(table.locator('[data-dep="npm:react"]')).toContainText("by Ann");
  await expect(page.locator('[data-history="added"]')).toHaveText("3 added, 0 removed");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `deps-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "deps-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}?screen=deps&eco=cargo#${key}`);
  await expect(page.locator("[data-dep]")).toHaveCount(1);
  await expect(page.locator('[data-dep="cargo:serde"]')).toBeVisible();
  await page.goto(`${base}?screen=deps&use=dev#${key}`);
  await expect(page.locator("[data-dep]")).toHaveCount(1);
  await expect(page.locator('[data-dep="npm:vitest"]')).toBeVisible();
  await page.goto(`${base}?screen=deps&prio=flagged#${key}`);
  await expect(page.getByText("No dependencies match these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator("[data-dep]")).toHaveCount(3);
});

test("the Dependencies screen of a hosted Report says it is gathering, then answers", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/gh/acme/ownership?screen=deps");
  await expect(page.getByRole("heading", { level: 1, name: "Dependencies" })).toBeVisible();
  await expect(page.getByText("No direct dependencies")).toBeVisible({ timeout: 90_000 });
});
