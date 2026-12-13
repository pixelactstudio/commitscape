import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;

test("a Shared org bundle made by commitscape org shows each repository it read", async ({
  page,
}) => {
  const dir = join(root, "target/site-e2e-org/fixtures");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of ["ownership", "tags"]) {
    const done = spawnSync("git", ["clone", "-q", join(root, "fixtures", name), join(dir, name)], {
      encoding: "utf8",
    });
    if (done.status !== 0) throw new Error(done.stderr);
  }
  const done = spawnSync(
    join(root, "target/release/commitscape"),
    [
      "org",
      "--share",
      "--yes",
      "--offline",
      "--anchor",
      "1706745600",
      "--cache-dir",
      join(root, "target/site-e2e-share-cache"),
      dir,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
    },
  );
  if (done.status !== 0) throw new Error(done.stderr);
  const link =
    done.stdout
      .trim()
      .split("\n")
      .find((l) => l.startsWith("http")) ?? "";
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "fixtures" })).toBeVisible();
  for (const name of ["ownership", "tags"]) await expect(page.locator("body")).toContainText(name);
});
