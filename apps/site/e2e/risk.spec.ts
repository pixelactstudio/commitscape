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
  const main = page.getByRole("main");
  for (const h of risk.hotspots.slice(0, 3))
    await expect(main).toContainText(h.path, { timeout: 30_000 });
});
