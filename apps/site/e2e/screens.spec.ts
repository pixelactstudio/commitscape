import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const shots = resolve(import.meta.dirname, "../screens");

type Repo = { id: string; name: string; file: string; pr?: number };

const REPOS: Repo[] = (process.env.SCREENS_REPOS ?? "acme/ownership|alpha/f.txt|4")
  .split(",")
  .map((entry) => {
    const [id = "", file = "README.md", pr] = entry.split("|");
    return {
      id: id.toLowerCase(),
      name: id.split("/")[1] ?? id,
      file,
      pr: pr ? Number(pr) : undefined,
    };
  });

const SCREENS: [string, string][] = [
  ["overview", ""],
  ["people", "screen=people"],
  ["people-all", "screen=people&view=all"],
  ["person", "screen=people&id=1"],
  ["activity", "screen=activity"],
  ["map", "screen=map"],
  ["commits", "screen=commits"],
  ["files", "screen=code"],
  ["files-hotspots", "screen=code&view=hotspots"],
  ["risk", "screen=risk"],
  ["risk-coupling-same-folder", "screen=risk&tab=same"],
  ["risk-coupling-groups", "screen=risk&tab=groups"],
  ["risk-coupling-files", "screen=risk&tab=files"],
  ["risk-owner-lens", "screen=risk&lens=owner"],
  ["risk-all-time", "screen=risk&window=all"],
  ["releases", "screen=releases"],
  ["deps", "screen=deps"],
  ["deps-act", "screen=deps&prio=act"],
  ["deps-dev", "screen=deps&use=dev"],
  ["vitals", "screen=vitals"],
  ["universe", "screen=universe"],
  ["branches", "screen=branches"],
  ["pulls", "screen=pulls"],
  ["pulls-merged", "screen=pulls&state=merged&window=all"],
  ["pulls-time", "screen=pulls&tab=time"],
  ["issues", "screen=issues&window=all"],
];

const PAGES: [string, string][] = [
  ["dashboard", "/dashboard"],
  ["person-alice", "/u/alice"],
  ["person-alice-in-ownership", "/u/alice/acme/ownership"],
  ["person-alice-work", "/u/alice/work?from=2026-08-01&to=2026-08-31"],
  ["person-alice-cards", "/u/alice/cards"],
  ["versus-alice-bob", "/vs/alice/bob"],
  ["welcome", "/welcome"],
  ["monday", "/monday"],
  ["no-repository", "/gh/nobody/nothing"],
  ["no-page", "/nothing/at/this/address"],
  ["privacy", "/privacy"],
];

const VISITS: [string, string][] = [
  ["sign-in", "/sign-in"],
  ["sign-in-repository", "/sign-in?next=%2Fgh%2Facme%2Fownership"],
  ["link-closed", "/s/nothing-here#key"],
];

const PHONE = { width: 390, height: 844 };

const LOADING = '[class*="-skeleton"], [aria-busy="true"]';

async function settled(page: Page, name: string): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  const done = await expect
    .poll(() => page.locator(LOADING).count(), { timeout: 120_000, intervals: [1_000] })
    .toBe(0)
    .then(
      () => true,
      () => false,
    );
  await page.waitForTimeout(1_500);
  console.log(`${name}: ${done ? "loaded" : "still loading after 2 minutes"}`);
}

async function shoot(page: Page, name: string, path: string): Promise<void> {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(path);
  await settled(page, name);
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
}

const QUEUES = [
  "builds",
  "builds-large",
  "surviving-by-people",
  "pulls-by-repo",
  "atlases",
  "gather-by-repo",
];

async function idle(): Promise<void> {
  const busy = async () =>
    Number(
      (
        await sql(
          "SELECT count(*)::int AS n FROM pgboss.job WHERE state IN ('created', 'retry', 'active') AND start_after <= now() AND name = ANY($1)",
          [QUEUES],
        ).catch(() => [{ n: 0 }])
      )[0]?.n ?? 0,
    );
  await expect
    .poll(busy, { timeout: 15 * 60_000, intervals: [10_000] })
    .toBe(0)
    .catch(() => console.log("the Builder still had work queued after 15 minutes"));
}

test.skip(process.env.SCREENS !== "1", "screens are shot only with SCREENS=1");
test.use({ viewport: { width: 1440, height: 900 } });

test("every repository is built", async ({ page }) => {
  test.setTimeout(90 * 60_000);
  mkdirSync(shots, { recursive: true });
  await sql("DELETE FROM rate_limits WHERE key LIKE 'build:%' OR key LIKE 'org:%'");
  for (const repo of REPOS) await page.goto(`/gh/${repo.id}`);
  for (const repo of REPOS) {
    await expect
      .poll(
        async () =>
          (await sql("SELECT report_at FROM repositories WHERE id = $1", [repo.id]))[0]
            ?.report_at ?? null,
        { timeout: 80 * 60_000, intervals: [10_000] },
      )
      .not.toBeNull();
    console.log(`${repo.id}: built`);
  }
  await idle();
});

for (const repo of REPOS) {
  for (const [screen, query] of SCREENS) {
    test(`${repo.name} ${screen}`, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, `${repo.name}-${screen}`, `/gh/${repo.id}${query ? `?${query}` : ""}`);
    });
  }
  test(`${repo.name} commit`, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const list = (await (
      await page.request.get(`/api/reports/${repo.id}/commits?limit=1&mainline=1&merges=0`)
    ).json()) as { rows?: { sha: string }[] };
    await shoot(page, `${repo.name}-commit`, `/gh/${repo.id}?sha=${list.rows?.[0]?.sha}`);
  });
  test(`${repo.name} code`, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await shoot(page, `${repo.name}-code`, `/gh/${repo.id}?code=${encodeURIComponent(repo.file)}`);
  });
  if (repo.pr !== undefined) {
    test(`${repo.name} pull insight`, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(
        page,
        `${repo.name}-pull-${repo.pr}`,
        `/gh/${repo.id}?screen=pulls&pr=${repo.pr}`,
      );
    });
  }
}

test("compare", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await shoot(page, "compare", `/compare?repos=${REPOS.map((r) => r.id).join(",")}`);
});

for (const owner of [...new Set(REPOS.map((r) => r.id.split("/")[0] ?? ""))]) {
  test(`org ${owner}`, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await shoot(page, `org-${owner}`, `/org/${owner}`);
  });
}

for (const [name, path] of PAGES) {
  test(name, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await shoot(page, name, path);
  });
}

for (const [name, path] of PAGES.slice(-5)) {
  test(`${name} phone`, async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await page.setViewportSize(PHONE);
    await shoot(page, `${name}-phone`, path);
  });
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const [name, path] of VISITS) {
    test(name, async ({ page }) => {
      await shoot(page, name, path);
      await page.setViewportSize(PHONE);
      await shoot(page, `${name}-phone`, path);
    });
  }
});
