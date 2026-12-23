import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const shots = resolve(import.meta.dirname, "../screens/terrain");

const REPOS = [process.env.SCREENS_REPOS ?? "acme/ownership|alpha/f.txt", process.env.TERRAIN_REPOS]
  .filter(Boolean)
  .join(",")
  .split(",")
  .map((entry) => {
    const [id = "", file = "README.md"] = entry.split("|");
    return { id: id.toLowerCase(), name: id.split("/")[1] ?? id, file };
  });

const BUSY = '[class*="-skeleton"], [aria-busy="true"]';
const CAM = "[data-terrain] [data-cam]";

test.skip(process.env.SCREENS !== "1", "the Terrain is shot only with SCREENS=1");
test.use({
  actionTimeout: 30_000,
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    executablePath: process.env.CHROMIUM || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
});

const packOf = async (id: string): Promise<string> =>
  String(
    (
      await sql(
        "SELECT s.pack FROM repositories r JOIN stored_indexes s ON s.id = r.index_id WHERE r.id = $1",
        [id],
      )
    )[0]?.pack ?? "",
  );

async function built(id: string): Promise<void> {
  await expect
    .poll(() => packOf(id), {
      timeout: 10 * 60_000,
      intervals: [5_000],
      message: `${id} has not read its whole history after 10 minutes`,
    })
    .toMatch(/-lines\.pack$/);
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
  await page.screenshot({ path: join(shots, `${name}.png`), timeout: 60_000 });
}

async function land(page: Page): Promise<"3d" | "still"> {
  return (await page.locator("[data-terrain] canvas").count()) > 0 ? "3d" : "still";
}

async function brightness(page: Page): Promise<number> {
  const box = await page.locator("[data-terrain] canvas").boundingBox();
  if (!box) return -1;
  const png = await page.screenshot({ clip: box, timeout: 60_000 });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext("2d");
    if (!g) return -1;
    g.drawImage(image, 0, 0);
    const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4)
      sum += (px[i] ?? 0) * 0.3 + (px[i + 1] ?? 0) * 0.59 + (px[i + 2] ?? 0) * 0.11;
    return sum / (px.length / 4) / 255;
  }, png.toString("base64"));
}

const camOf = async (page: Page) => (await page.locator(CAM).getAttribute("data-cam")) ?? "";
const distOf = (cam: string) => Number(cam.split(" ")[2] ?? 0);

const stageOf = (page: Page) => page.getByRole("application");
const wayOf = (page: Page) => page.getByRole("navigation", { name: "Where you are" });
const folderIn = (page: Page) => new URL(page.url()).searchParams.get("folder");

async function goIn(page: Page): Promise<string> {
  const stage = stageOf(page);
  const before = folderIn(page);
  await stage.focus();
  await stage.press("ArrowRight");
  await stage.press("Enter");
  await expect.poll(() => folderIn(page), { timeout: 20_000 }).not.toBe(before);
  await expect(wayOf(page).getByRole("button")).not.toHaveCount(1);
  return folderIn(page) ?? "";
}

async function findFile(page: Page, file: string): Promise<void> {
  const find = page.getByRole("combobox", { name: "Find a file or folder" });
  await find.fill(file.split("/").pop() ?? file);
  await expect(page.getByRole("option").first()).toBeVisible();
  await find.press("Enter");
  await expect(page).toHaveURL(/[?&]path=/, { timeout: 20_000 });
}

async function probeLand(page: Page) {
  const drawn = page.locator("svg:has(path[fill='var(--data-shoal)'])").first();
  await expect(drawn).toBeVisible({ timeout: 60_000 });
  return drawn.evaluate((svg) => {
    const differ: string[] = [];
    const extents: number[] = [];
    const paths = [...svg.querySelectorAll("path")];
    paths.forEach((p, i) => {
      const key = Object.keys(p).find((k) => k.startsWith("__reactProps$"));
      const props = key ? (p as unknown as Record<string, Record<string, unknown>>)[key] : null;
      for (const name of ["d", "fill"]) {
        const want = props?.[name];
        const have = p.getAttribute(name);
        if (typeof want === "string" && want !== have)
          differ.push(`${i} ${name}: page ${String(have).slice(0, 48)} react ${want.slice(0, 48)}`);
      }
      if (p.getAttribute("fill") !== "var(--status-act)") return;
      for (const part of (p.getAttribute("d") ?? "").split("M").slice(1)) {
        const n = (part.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
        const ys = [n[1], n[3], n[4], n[6], n[8], n[9]].filter((y) => y !== undefined);
        extents.push(Math.max(...ys) - Math.min(...ys));
      }
    });
    const flat = Math.min(...extents);
    return {
      paths: paths.length,
      differ,
      rust: extents.length,
      standing: extents.filter((e) => e > flat + 1).length,
      markup: svg.outerHTML,
    };
  });
}

for (const repo of REPOS) {
  test(`${repo.name} terrain on a desk`, async ({ page }) => {
    test.setTimeout(15 * 60_000);
    mkdirSync(shots, { recursive: true });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await sql("DELETE FROM rate_limits WHERE key LIKE 'build:%' OR key LIKE 'org:%'");
    await page.goto(`/gh/${repo.id}`);
    await built(repo.id);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
    await page.goto(`/gh/${repo.id}?screen=universe`);
    await settled(page);
    await expect(page.locator("[data-terrain]")).toBeVisible();
    const drawn = await land(page);
    console.log(`${repo.name}: the land is drawn in ${drawn}`);
    await shoot(page, `${repo.name}-far-light`);

    if (drawn === "3d") {
      const light = await brightness(page);
      await page.emulateMedia({ colorScheme: "dark" });
      await expect
        .poll(() => brightness(page), { timeout: 60_000, intervals: [1_000] })
        .toBeLessThan(light * 0.6);
      await shoot(page, `${repo.name}-far-dark`);
      await page.emulateMedia({ colorScheme: "light" });
      await expect
        .poll(async () => Math.abs((await brightness(page)) - light), {
          timeout: 60_000,
          intervals: [1_000],
        })
        .toBeLessThan(0.04);
      console.log(`${repo.name}: light ${light.toFixed(3)}, back to light after dark`);
    } else {
      await page.emulateMedia({ colorScheme: "dark" });
      await shoot(page, `${repo.name}-far-dark`);
      await page.emulateMedia({ colorScheme: "light" });
    }

    for (const [tab, slug] of [
      ["Main owner", "owner"],
      ["Age", "age"],
      ["Language", "language"],
    ] as const) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await shoot(page, `${repo.name}-far-${slug}`);
    }
    await page.getByRole("button", { name: "Changes", exact: true }).click();

    await findFile(page, repo.file);
    await expect(page.getByRole("complementary", { name: "Chosen" })).toBeVisible({
      timeout: 20_000,
    });
    await shoot(page, `${repo.name}-file`);
    await page.emulateMedia({ colorScheme: "dark" });
    await shoot(page, `${repo.name}-file-dark`);
    await page.emulateMedia({ colorScheme: "light" });

    const stage = stageOf(page);
    const inside = folderIn(page);
    await stage.focus();
    await stage.press("Escape");
    await expect(page).not.toHaveURL(/[?&]path=/);
    expect(folderIn(page)).toBe(inside);
    await shoot(page, `${repo.name}-inside`);
    await wayOf(page).getByRole("button").first().click();
    await expect(page).not.toHaveURL(/[?&]folder=/);

    const went = await goIn(page);
    await shoot(page, `${repo.name}-went-in`);
    await page.goBack();
    await expect(page).not.toHaveURL(/[?&]folder=/);
    await page.goForward();
    await expect.poll(() => folderIn(page)).toBe(went);
    await stage.focus();
    await stage.press("Escape");
    await expect(page).not.toHaveURL(/[?&]folder=/);
    await page.goto(`/gh/${repo.id}?screen=universe&folder=${encodeURIComponent(went)}`);
    await settled(page);
    await expect(wayOf(page).getByRole("button", { name: went.split("/")[0] })).toBeVisible();
    await wayOf(page).getByRole("button").first().click();

    const canvas = await page
      .locator("[data-terrain] canvas")
      .elementHandle({ timeout: 5_000 })
      .catch(() => null);
    await page.getByRole("button", { name: "Replay" }).click();
    await page.waitForTimeout(2_600);
    await page.screenshot({ path: join(shots, `${repo.name}-replay.png`), timeout: 60_000 });
    if (canvas) expect(await canvas.evaluate((el) => el.isConnected)).toBe(true);
    const pause = page.getByRole("button", { name: "Pause" });
    if (await pause.isVisible()) await pause.click({ timeout: 10_000 }).catch(() => undefined);

    if (drawn === "3d") {
      await expect(page.locator("[data-terrain] [data-resting]")).toHaveCount(1, {
        timeout: 60_000,
      });
      await page.evaluate(() => {
        const canvas = document.querySelector("[data-terrain] canvas");
        if (!(canvas instanceof HTMLCanvasElement)) return;
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      });
      await expect(page.locator("[data-terrain] canvas")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.locator('[data-terrain] [aria-label*="as land:"]').first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.locator("[data-terrain] canvas")).toHaveCount(1, { timeout: 30_000 });
      await settled(page);
      await shoot(page, `${repo.name}-after-lost-context`);
    }

    await findFile(page, repo.file);
    await expect(page.getByRole("complementary", { name: "Chosen" })).toBeVisible({
      timeout: 20_000,
    });
    await stage.focus();
    await stage.press("Enter");
    await expect(page).toHaveURL(/[?&]screen=code/, { timeout: 20_000 });
    expect(new URL(page.url()).searchParams.get("code")).toBe(repo.file);

    expect(errors).toEqual([]);
  });

  test(`${repo.name} risk land lies flat where it falls`, async ({ page }) => {
    test.setTimeout(10 * 60_000);
    mkdirSync(shots, { recursive: true });
    const said: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") said.push(`${m.type()}: ${m.text()}`);
    });
    await page.goto(`/gh/${repo.id}`);
    await built(repo.id);
    const url = `/gh/${repo.id}?screen=risk`;
    const html = await (await page.request.get(url)).text();
    const at = html.indexOf("var(--data-shoal)");
    const served =
      at < 0 ? "" : html.slice(html.lastIndexOf("<svg", at), html.indexOf("</svg>", at) + 6);
    await page.goto(url);
    await settled(page);
    const probe = await probeLand(page);
    await page.setViewportSize({ width: 1180, height: 900 });
    await page.waitForTimeout(150);
    const resized = await probeLand(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    writeFileSync(join(shots, `${repo.name}-risk-served.svg`), served);
    writeFileSync(join(shots, `${repo.name}-risk-drawn.svg`), probe.markup);
    writeFileSync(
      join(shots, `${repo.name}-risk-probe.json`),
      JSON.stringify({ ...probe, markup: undefined, resized: resized.standing, said }, null, 1),
    );
    await shoot(page, `${repo.name}-risk-land`);
    expect(probe.differ).toEqual([]);
    expect(probe.standing).toBe(0);
    expect(resized.standing).toBe(0);
  });

  test(`${repo.name} terrain with reduced motion`, async ({ page }) => {
    test.setTimeout(15 * 60_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto(`/gh/${repo.id}`);
    await built(repo.id);
    await page.goto(`/gh/${repo.id}?screen=universe`);
    await settled(page);
    if ((await land(page)) === "3d") {
      const before = await camOf(page);
      await findFile(page, repo.file);
      await expect.poll(() => camOf(page), { timeout: 60_000, intervals: [250] }).not.toBe(before);
      const first = await camOf(page);
      await page.waitForTimeout(3_000);
      expect(await camOf(page)).toBe(first);
      await shoot(page, `${repo.name}-file-calm`);
    }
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
    if ((await land(page)) === "3d") {
      const box = await page.locator("[data-terrain] canvas").boundingBox();
      if (!box) throw new Error("the land has no box");
      const x = box.x + box.width / 2;
      const y = await page.evaluate(
        ({ x, top, height }) => {
          const bare = (px: number, py: number) =>
            !document.elementFromPoint(px, py)?.closest("button, a, input");
          for (let k = 0.5; k < 0.9; k += 0.04) {
            const py = top + height * k;
            if ([-110, -30, 30, 110].every((dx) => bare(x + dx, py))) return py;
          }
          return top + height / 2;
        },
        { x, top: box.y, height: box.height },
      );
      const touch = await page.context().newCDPSession(page);
      await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
      const fingers = (spread: number) => [
        { x: x - spread, y, id: 1 },
        { x: x + spread, y, id: 2 },
      ];
      const far = distOf(await camOf(page));
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: fingers(30),
      });
      for (const spread of [45, 60, 75, 90, 105])
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: fingers(spread),
        });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect
        .poll(async () => distOf(await camOf(page)), { timeout: 60_000, intervals: [500] })
        .toBeLessThan(far * 0.8);
      const pinched = await camOf(page);
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y, id: 3 }],
      });
      for (const step of [20, 40, 60, 80])
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + step, y: y + step / 2, id: 3 }],
        });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => camOf(page), { timeout: 60_000, intervals: [500] }).not.toBe(pinched);
      await shoot(page, `${repo.name}-phone-touched`);
      await page.goto(`/gh/${repo.id}?screen=universe`);
      await settled(page);
    }
    const island = page.locator("[data-terrain] button[data-island][data-shown]").first();
    if (await island.count()) {
      await island.click({ timeout: 30_000 });
      await expect(page).toHaveURL(/[?&]folder=/, { timeout: 20_000 });
      await shoot(page, `${repo.name}-phone-island`);
    }
  });
}

test("Terrain waits while the first Build reads the whole history, then draws itself", async ({
  page,
}) => {
  test.setTimeout(15 * 60_000);
  mkdirSync(shots, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await sql("DELETE FROM rate_limits WHERE key LIKE 'build:%' OR key LIKE 'org:%'");
  await page.goto("/gh/acme/slow");
  await expect
    .poll(() => packOf("acme/slow"), {
      timeout: 10 * 60_000,
      intervals: [1_000],
      message: "acme/slow has no quick Report after 10 minutes",
    })
    .toMatch(/-quick\.pack$/);
  await page.goto("/gh/acme/slow?screen=universe");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Terrain is drawn once the whole history is read." }),
  ).toBeVisible({ timeout: 30_000 });
  expect(await packOf("acme/slow")).toMatch(/-quick\.pack$/);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("could not be drawn")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await page.screenshot({ path: join(shots, "slow-waiting.png"), timeout: 60_000 });
  await page.evaluate(() => {
    (window as Window & { stayed?: boolean }).stayed = true;
  });
  await expect(wayOf(page)).toBeVisible({ timeout: 5 * 60_000 });
  expect(await page.evaluate(() => (window as Window & { stayed?: boolean }).stayed)).toBe(true);
  expect(await packOf("acme/slow")).toMatch(/-lines\.pack$/);
  await settled(page);
  await shoot(page, "slow-drawn");
  expect(errors).toEqual([]);
});
