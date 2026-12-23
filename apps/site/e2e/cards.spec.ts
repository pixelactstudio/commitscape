import { expect, test } from "@playwright/test";
import { signInAs, sql } from "./accounts";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  await signInAs(context, "alice");
  const page = await context.newPage();
  await page.goto("/gh/acme/ownership");
  await expect
    .poll(
      async () =>
        (await sql("SELECT report_at FROM repositories WHERE id = 'acme/ownership'"))[0]
          ?.report_at ?? null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
  await page.goto("/u/alice");
  await expect(page.getByRole("heading", { level: 2, name: "Alice Example" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.close();
  const other = await browser.newContext();
  await signInAs(other, "bob");
  const seen = await other.newPage();
  await seen.goto("/u/alice");
  await expect(seen.getByRole("heading", { level: 2, name: "Alice Example" })).toBeVisible();
  await seen.waitForLoadState("networkidle");
  await other.close();
});

test("a person's Cards are served as animated SVG and still PNG, light and dark, from a stored copy", async ({
  request,
}) => {
  await expect
    .poll(
      async () => (await request.get("/api/cards/u/alice/totals.svg")).headers()["cache-control"],
      { timeout: 30_000 },
    )
    .toBe("public, max-age=21600");
  const svg = await request.get("/api/cards/u/alice/totals.svg");
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toBe("image/svg+xml");
  expect(svg.headers()["cache-control"]).toBe("public, max-age=21600");
  const body = await svg.text();
  expect(body).toContain("@keyframes");
  expect(body).not.toContain("<script");
  const still = await request.get("/api/cards/u/alice/totals.svg?still");
  expect(still.status()).toBe(200);
  expect(await still.text()).not.toContain("@keyframes");
  const again = await request.get("/api/cards/u/alice/totals.svg");
  expect(again.headers()["x-render-ms"]).toBeUndefined();
  const png = await request.get("/api/cards/u/alice/survival.png?theme=dark");
  expect(png.headers()["content-type"]).toBe("image/png");
  expect([...(await png.body()).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect((await request.get("/api/cards/u/alice/nothing.svg")).status()).toBe(404);
  expect((await request.get("/api/cards/u/alice/acme/ownership/standing.png")).status()).toBe(200);
  expect((await request.get("/api/cards/gh/acme/ownership/hall-of-fame.svg")).status()).toBe(200);
  expect((await request.get("/api/cards/site/preview.png")).headers()["content-type"]).toBe(
    "image/png",
  );
});

test("a repository's badges are small SVGs saying its Vitals once built, and grey before", async ({
  request,
}) => {
  const built = await request.get("/api/cards/gh/acme/ownership/badge-status.svg");
  expect(built.status()).toBe(200);
  expect(built.headers()["content-type"]).toBe("image/svg+xml");
  expect(await built.text()).toMatch(/aria-label="status: (active|quiet|abandoned|archived)"/);
  const unbuilt = await request.get("/api/cards/gh/acme/nothing-here/badge-bus-factor.svg");
  expect(await unbuilt.text()).toContain("bus factor: not built");
  expect(unbuilt.headers()["cache-control"]).toBe("public, max-age=60");
  expect((await request.get("/api/cards/gh/acme/ownership/badge-status.png")).status()).toBe(404);
  expect((await request.get("/api/cards/gh/acme/ownership/repo-activity.svg")).status()).toBe(200);
});

test("the Cards page picks a Card and its colour, and gives its README lines with them in every address", async ({
  page,
  request,
}) => {
  await page.goto("/u/alice/cards");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cards");
  await page.getByRole("button", { name: "Sea", exact: true }).click();
  await expect(page).toHaveURL(/colour=sea/);
  await page
    .getByRole("navigation", { name: "Cards" })
    .getByRole("button", { name: /^Every day(?! of it)/ })
    .click();
  await expect(page).toHaveURL(/card=days/);
  await expect(
    page.getByText(/\/api\/cards\/u\/alice\/days\.svg\?colour=sea/).first(),
  ).toBeVisible();
  expect((await request.get("/api/cards/u/alice/days.svg?colour=sea&narrow")).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: "Sea", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the chosen Card is drawn large, and says which repository the Cards about a repository are about", async ({
  page,
}) => {
  await page.goto("/u/alice/cards");
  await page.waitForLoadState("networkidle");
  const big = page.getByRole("img", { name: /, in light$/ }).first();
  await expect(big).toBeVisible();
  expect((await big.boundingBox())!.width).toBeGreaterThan(400);
  const nav = page.getByRole("navigation", { name: "Cards" });
  await expect(nav.getByRole("button", { name: /acme\/ownership/ })).toBeVisible();
  await expect(nav.getByText("The repository you work in most")).toBeVisible();
  await page.goto("/u/alice/cards?repo=acme/ownership");
  await page.waitForLoadState("networkidle");
  await expect(nav.getByRole("button", { name: /acme\/ownership/ })).toBeVisible();
  await expect(nav.getByText("The repository you work in most")).toHaveCount(0);
  await nav.getByRole("button", { name: /^Who made ownership/ }).click();
  await expect(
    page.getByText(/\/api\/cards\/gh\/acme\/ownership\/people\.svg/).first(),
  ).toBeVisible();
});

test("a tall screen shows the light and the dark Card one above the other, a short one the switch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1728, height: 1000 });
  await page.goto("/u/alice/cards");
  await page.waitForLoadState("networkidle");
  const light = page.getByRole("img", { name: /, in light$/ }).first();
  const dark = page.getByRole("img", { name: /, in dark$/ }).first();
  await expect(light).toBeVisible();
  await expect(dark).toBeVisible();
  const above = (await light.boundingBox())!;
  const below = (await dark.boundingBox())!;
  expect(below.y).toBeGreaterThan(above.y + above.height - 1);
  expect(above.width).toBeGreaterThan(500);
  await expect(page.getByLabel("Light or dark")).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(dark).toBeHidden();
  await expect(page.getByLabel("Light or dark")).toBeVisible();
});

test("a Card is not blank for a moment when its colour changes: the old one stays until the new one is drawn", async ({
  page,
}) => {
  await page.goto("/u/alice/cards");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("img", { name: /, in light$/ }).first()).toBeVisible();
  const blank = await page.evaluate(async () => {
    const big = () => document.querySelector<HTMLImageElement>('img[alt$=", in light"]');
    const frames: number[] = [];
    let n = 0;
    const watch = () => {
      n++;
      const image = big();
      if (!image || !image.complete || image.naturalWidth === 0) frames.push(n);
      if (n < 120) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Sea")
      ?.click();
    await new Promise((done) => setTimeout(done, 2500));
    return frames;
  });
  expect(blank).toEqual([]);
  await expect(page).toHaveURL(/colour=sea/);
});

test("the addresses of earlier Cards open the page and draw with the nearest colour", async ({
  page,
  request,
}) => {
  await page.goto("/u/alice/cards?preset=grape&card=calendar");
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("heading", { level: 2, name: "Every day", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sea", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const address of [
    "u/alice/totals.svg?preset=grape&accent=6e40c9&bg=dots&corner=square",
    "u/alice/calendar.png",
    "u/alice/acme/ownership/standing.svg?theme=dark",
    "gh/acme/ownership/repo-compact.svg",
    "gh/acme/ownership/repo-stats.svg",
    "gh/acme/ownership/repo-faces.png",
  ])
    expect((await request.get(`/api/cards/${address}`)).status(), address).toBe(200);
});

test("Share opens what the link shows, with the ways to take it out", async ({ page }) => {
  await page.goto("/gh/acme/ownership");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Share", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Share this page" });
  await expect(
    dialog.getByRole("img", { name: /acme\/ownership: who made it Card/ }),
  ).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Image" })).toHaveAttribute(
    "href",
    /\/api\/cards\/gh\/acme\/ownership\/people\.png/,
  );
  await dialog.getByRole("button", { name: "For a README" }).click();
  await expect(
    dialog.getByText(/\/api\/cards\/gh\/acme\/ownership\/people\.svg/).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("every page carries a preview image", async ({ request }) => {
  const bot = { "user-agent": "Twitterbot/1.0" };
  const image = async (path: string) =>
    /<meta property="og:image" content="([^"]+)"/.exec(
      await (await request.get(path, { headers: bot })).text(),
    )?.[1];
  expect(await image("/dashboard")).toMatch(/\/api\/cards\/site\/preview\.png$/);
  expect(await image("/u/alice")).toMatch(/\/api\/cards\/u\/alice\/preview\.png$/);
  expect(await image("/u/alice/acme/ownership")).toMatch(
    /\/api\/cards\/u\/alice\/acme\/ownership\/standing\.png$/,
  );
  expect(await image("/gh/acme/ownership")).toMatch(
    /\/api\/cards\/gh\/acme\/ownership\/hall-of-fame\.png$/,
  );
  expect(await image("/privacy")).toMatch(/\/api\/cards\/site\/preview\.png$/);
});
