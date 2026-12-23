import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { signInAs, sql } from "./accounts";

const PHONE = { width: 390, height: 844 };

const DRAWN = [
  "/gh/acme/ownership",
  "/gh/acme/ownership?screen=activity",
  "/gh/acme/ownership?screen=people",
  "/gh/acme/ownership?screen=commits",
  "/gh/acme/engines?screen=releases",
  "/u/alice",
  "/vs/alice/bob",
];

const MAIN_PAGES = [
  "/dashboard",
  "/repositories",
  "/me",
  ...DRAWN,
  "/gh/acme/fuel?screen=branches",
  "/gh/acme/ownership?screen=risk",
];

const drawings = (page: Page) =>
  page
    .locator('#main [role="img"][tabindex="0"], #main [aria-roledescription="drawing"]')
    .filter({ visible: true });

async function ready(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

async function inside(page: Page, tip: Locator, what: string) {
  const box = await tip.boundingBox();
  const view = page.viewportSize()!;
  expect.soft(box, what).not.toBeNull();
  if (!box) return;
  expect.soft(Math.round(box.x), `${what}: left`).toBeGreaterThanOrEqual(0);
  expect.soft(Math.round(box.y), `${what}: top`).toBeGreaterThanOrEqual(0);
  expect.soft(Math.round(box.x + box.width), `${what}: right`).toBeLessThanOrEqual(view.width);
  expect.soft(Math.round(box.y + box.height), `${what}: foot`).toBeLessThanOrEqual(view.height);
}

async function signedIn(browser: Browser, login: string, phone = false) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    ...(phone ? { viewport: PHONE, hasTouch: true } : {}),
  });
  await signInAs(context, login);
  return context;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await signedIn(browser, "dana");
  const page = await context.newPage();
  for (const repo of ["acme/ownership", "acme/engines", "acme/fuel"]) {
    await page.goto(`/gh/${repo}`);
    await expect
      .poll(
        async () =>
          (await sql("SELECT report_at FROM repositories WHERE id = $1", [repo]))[0]?.report_at ??
          null,
        { timeout: 60_000 },
      )
      .not.toBeNull();
  }
  await context.close();
});

test("every drawing is one Tab stop that answers the arrows, Home, End, Escape and the pointer, inside the window", async ({
  page,
}) => {
  for (const path of DRAWN) {
    await ready(page, path);
    const all = drawings(page);
    await expect.soft(all.first(), path).toBeVisible();
    for (const [at, drawing] of (await all.all()).entries()) {
      const what = `${path} drawing ${at}: ${(await drawing.getAttribute("aria-label"))?.slice(0, 40)}`;
      await drawing.scrollIntoViewIfNeeded();
      const land = drawing.locator("xpath=ancestor::*[@data-land]");
      if (await land.count())
        await expect(land, what).not.toHaveAttribute("data-land", "waits", { timeout: 20_000 });
      await expect
        .soft(drawing.locator('a[href], button, [tabindex]:not([tabindex="-1"])'), what)
        .toHaveCount(0);
      const tip = drawing.locator("[data-drawing-tip]");
      await drawing.focus();
      for (const key of ["ArrowLeft", "ArrowUp", "Home", "End"]) {
        await drawing.press(key);
        await expect.soft(tip, `${what} after ${key}`).toBeVisible({ timeout: 1000 });
        if (await tip.isVisible()) await inside(page, tip, `${what} after ${key}`);
      }
      const marked = await drawing.evaluate((el) => {
        const said = el.querySelector<HTMLElement>("[data-drawing-tip]");
        const drawn = el.querySelector("svg")?.getBoundingClientRect();
        if (!drawn || !said?.style.left.endsWith("%")) return null;
        return {
          x: (drawn.width * Number.parseFloat(said.style.left)) / 100,
          y: (drawn.height * Number.parseFloat(said.style.top)) / 100 + 3,
        };
      });
      await drawing.press("Escape");
      await expect.soft(tip, `${what} after Escape`).toHaveCount(0);
      await drawing.blur();
      const size = (await drawing.boundingBox())!;
      const points = [0.35, 0.5, 0.65].flatMap((down) =>
        [0.04, 0.3, 0.5, 0.7, 0.97].map((across) => ({
          x: size.width * across,
          y: size.height * down,
        })),
      );
      let shown = 0;
      for (const position of marked ? [marked, ...points] : points) {
        await drawing.hover({ position, force: true });
        if (!(await tip.isVisible())) continue;
        shown++;
        await inside(
          page,
          tip,
          `${what} under the pointer at ${Math.round(position.x)},${Math.round(position.y)}`,
        );
      }
      expect.soft(shown, `${what} under the pointer`).toBeGreaterThan(0);
      await page.mouse.move(0, 0);
    }
  }
});

test("on a phone a held finger says the same inside the window, and lets go", async ({
  browser,
}) => {
  const context = await signedIn(browser, "dana", true);
  const page = await context.newPage();
  for (const path of [
    "/gh/acme/ownership",
    "/gh/acme/ownership?screen=activity",
    "/gh/acme/engines?screen=releases",
  ]) {
    await ready(page, path);
    for (const [at, drawing] of (await drawings(page).all()).entries()) {
      const what = `${path} drawing ${at}`;
      await drawing.scrollIntoViewIfNeeded();
      const tip = drawing.locator("[data-drawing-tip]");
      let shown = 0;
      for (const across of [0.55, 0.93]) {
        const release = await drawing.evaluateHandle((el, across) => {
          const box = el.getBoundingClientRect();
          const x = box.left + box.width * across;
          const y = box.top + box.height * 0.5;
          const at = document.elementFromPoint(x, y) ?? el;
          const init = {
            bubbles: true,
            composed: true,
            pointerId: 9,
            pointerType: "touch",
            isPrimary: true,
            clientX: x,
            clientY: y,
          };
          at.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
          return () => void at.dispatchEvent(new PointerEvent("pointerup", init));
        }, across);
        await page.waitForTimeout(400);
        if (await tip.isVisible()) {
          shown++;
          await inside(page, tip, `${what} under a finger at ${across}`);
        }
        await release.evaluate((up) => up());
        await expect.soft(tip, `${what} let go`).toHaveCount(0);
      }
      expect.soft(shown, `${what} under a finger`).toBeGreaterThan(0);
    }
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth), path)
      .toBeLessThanOrEqual(PHONE.width);
  }
  await context.close();
});

test("a row and its shape light up together", async ({ page }) => {
  await ready(page, "/gh/acme/engines?screen=releases");
  const tide = drawings(page).first();
  await page.getByRole("link", { name: "v1.1.0" }).filter({ visible: true }).first().focus();
  await expect(tide.locator("[data-drawing-tip]")).toContainText("v1.1.0");

  await ready(page, "/gh/acme/ownership");
  const river = page.locator("section[aria-labelledby=river-title]").getByRole("img");
  await river.scrollIntoViewIfNeeded();
  const box = (await river.boundingBox())!;
  await river.hover({ position: { x: box.width * 0.6, y: box.height * 0.45 } });
  await expect(page.locator("section[aria-labelledby=who-title] li[data-active]")).toHaveCount(1);
});

test("the skip link, the keys that are the same everywhere, and a range dragged on the Overview", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "The keys" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog", { name: "Search" }).getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();

  const strip = page.getByRole("slider", { name: "The Window in all of the history" });
  await strip.scrollIntoViewIfNeeded();
  const box = (await strip.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(page).toHaveURL(/[?&]from=\d+/);

  await ready(page, "/repositories");
  await page.keyboard.press("f");
  await expect(page.locator("#main [data-filter]").filter({ visible: true })).toBeFocused();
  await page.locator("#main").focus();
  const at = () =>
    page.evaluate(() => document.activeElement?.closest("[data-row], [data-stretch]")?.textContent);
  await page.keyboard.press("j");
  const first = await at();
  expect(first).toBeTruthy();
  await page.keyboard.press("j");
  expect(await at()).not.toBe(first);
  await page.keyboard.press("k");
  expect(await at()).toBe(first);
});

test("E marks what waits on Home as done, the next row has the focus, and Undo brings it back", async ({
  browser,
}) => {
  const context = await signedIn(browser, "alice");
  const page = await context.newPage();
  await ready(page, "/dashboard");
  const rows = page.locator("[data-need]").filter({ visible: true });
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();
  expect(before).toBeGreaterThan(1);
  const second = (await rows.nth(1).getAttribute("data-need"))!;
  await page.keyboard.press("j");
  await page.keyboard.press("e");
  await expect(rows).toHaveCount(before - 1);
  await expect(page.locator(`[data-need="${second}"] [data-stretch]:focus`)).toHaveCount(1);
  const toasts = page.getByRole("region", { name: "Notifications" });
  await expect(toasts.getByText("Marked done")).toBeVisible();
  await toasts.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(before);
  await context.close();
});

async function opens(
  page: Page,
  opener: Locator,
  popup: Locator,
  { stays = true, what = "" } = {},
) {
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(popup, what).toBeVisible();
  const holds = () => popup.evaluate((el) => el.contains(document.activeElement));
  await expect.poll(holds, { message: `${what}: focus goes in` }).toBe(true);
  if (stays)
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect.soft(await holds(), `${what}: focus stays in`).toBe(true);
    }
  const top = await page.evaluate(() => window.scrollY);
  await page.mouse.move(4, page.viewportSize()!.height - 4);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(200);
  expect.soft(await page.evaluate(() => window.scrollY), `${what}: the page holds`).toBe(top);
  await page.keyboard.press("Escape");
  await expect(popup, `${what}: Escape closes`).toBeHidden();
  await expect.soft(opener, `${what}: focus comes back`).toBeFocused();
}

const tooSmall = (popup: Locator) =>
  popup.evaluate((el) =>
    [...el.querySelectorAll('a[href], button, input, select, [role="menuitem"], [role="option"]')]
      .filter((node) => getComputedStyle(node).visibility !== "hidden")
      .map((node) => ({
        height: Math.round(node.getBoundingClientRect().height),
        what: node.getAttribute("aria-label") ?? node.textContent?.trim().slice(0, 40),
      }))
      .filter((node) => node.height > 2 && node.height < 44),
  );

test("menus, popovers, dialogs and drawers take the focus, keep it, give it back and hold the page", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership");
  const bar = page.locator("#main header").first();
  const sidebar = page.locator("aside").first();
  const dialog = page.getByRole("dialog");
  await opens(page, bar.getByRole("button", { name: /^Window: / }), dialog, { what: "Window" });
  await opens(page, sidebar.getByTitle("acme/ownership"), dialog, { what: "switcher" });
  await opens(page, sidebar.getByRole("button", { name: /dana$/ }), page.getByRole("menu"), {
    what: "account",
    stays: false,
  });
  await opens(page, bar.getByRole("button", { name: "Share" }), dialog, { what: "Share" });
  await ready(page, "/repositories");
  await opens(
    page,
    page.getByRole("button", { name: "Add a repository" }).filter({ visible: true }).first(),
    dialog,
    { what: "Add a repository" },
  );
});

test("on a phone the same, and everything touched is 44 high", async ({ browser }) => {
  const context = await signedIn(browser, "dana", true);
  const page = await context.newPage();
  await ready(page, "/gh/acme/ownership");
  const dialog = page.getByRole("dialog");
  const pages = page.getByRole("button", { name: /All pages$/ });
  const span = page.locator("#main").getByRole("button", { name: /^Window: / });
  const share = page.locator("#main header").getByRole("button", { name: "Share" });
  for (const [what, opener] of [
    ["every page", pages],
    ["Window", span.filter({ visible: true }).first()],
    ["Share", share.filter({ visible: true })],
  ] as const) {
    await opener.click();
    await expect(dialog, what).toBeVisible();
    await page.waitForTimeout(300);
    expect.soft(await tooSmall(dialog), `${what}: touched`).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog, what).toHaveCount(0);
  }
  await pages.click();
  await dialog.getByRole("button", { name: /dana$/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  expect.soft(await tooSmall(menu), "account menu: touched").toEqual([]);
  await menu.getByRole("menuitem", { name: "Keys" }).click();
  await expect(page.getByRole("dialog", { name: "The keys" })).toBeVisible();
  await page.waitForTimeout(300);
  expect
    .soft(await tooSmall(page.getByRole("dialog", { name: "The keys" })), "keys: touched")
    .toEqual([]);
  await context.close();
});

test("with less movement nothing moves, it only fades", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ready(page, "/gh/acme/ownership");
  const moved = async (selector: string, act: () => Promise<unknown>) => {
    await page.evaluate((selector) => {
      const first = new Map<Element, DOMRect>();
      const seen = { most: 0, count: 0 };
      Object.assign(window, { __seen: seen });
      const until = performance.now() + 900;
      const step = () => {
        for (const el of document.querySelectorAll(selector)) {
          const now = el.getBoundingClientRect();
          if (!now.width) continue;
          const was = first.get(el);
          if (!was) {
            first.set(el, now);
            seen.count++;
          } else seen.most = Math.max(seen.most, Math.abs(now.x - was.x), Math.abs(now.y - was.y));
        }
        if (performance.now() < until) requestAnimationFrame(step);
      };
      step();
    }, selector);
    await act();
    await page.waitForTimeout(900);
    return page.evaluate(() => (window as unknown as { __seen: object }).__seen);
  };
  await page.locator("#main").focus();
  const still = { most: 0, count: expect.any(Number) };
  expect
    .soft(await moved('[role="dialog"]', () => page.keyboard.press("?")), "a dialog")
    .toEqual(still);
  await page.keyboard.press("Escape");
  await page.setViewportSize(PHONE);
  expect
    .soft(
      await moved('[role="dialog"]', () =>
        page.getByRole("button", { name: /All pages$/ }).click(),
      ),
      "a sheet",
    )
    .toEqual(still);
  await page.keyboard.press("Escape");
  await page.locator("#main header").getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect
    .soft(
      await moved('[aria-label="Notifications"] > *', () =>
        page.getByRole("button", { name: "Copy link" }).filter({ visible: true }).click(),
      ),
      "a toast",
    )
    .toEqual(still);
});

test("what loads later pushes nothing, a part that failed says so, and no connection is said", async ({
  page,
  context,
}) => {
  await ready(page, "/gh/acme/ownership?screen=releases");
  await page.route(/\/api\/reports\/|\/_serverFn\//, async (route) => {
    await new Promise((done) => setTimeout(done, 800));
    await route.fallback();
  });
  await page.route(/\/answer\?.*ages/, (route) =>
    route.fulfill({ status: 500, json: { error: "The store did not answer." } }),
  );
  const sidebar = page.getByRole("navigation", { name: "Pages" }).filter({ visible: true });
  for (const name of ["Overview", "Activity", "People", "Commits", "Branches"]) {
    await page.evaluate(() => {
      const seen = { shift: 0 };
      Object.assign(window, { __moved: seen });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!entry.hadRecentInput) seen.shift += entry.value;
      }).observe({ type: "layout-shift" });
    });
    await sidebar.getByRole("link", { name: new RegExp(`^${name}( \\S+)?$`) }).click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(600);
    const shift = await page.evaluate(
      () => (window as unknown as { __moved: { shift: number } }).__moved.shift,
    );
    expect.soft(shift, `${name} pushes while it loads`).toBeLessThan(0.05);
    if (name !== "Overview") continue;
    await expect.soft(page.getByText(/The age of the code could not be read\./)).toBeVisible();
    await expect.soft(page.locator("section[aria-labelledby=who-title]")).toBeVisible();
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.setOffline(true);
  await expect(page.getByText(/^No connection\./)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/^No connection\./)).toBeHidden();
});

test("every main page passes axe in light and dark: names, roles, headings, landmarks and contrast", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const path of MAIN_PAGES) {
    await ready(page, path);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
        .analyze();
      expect
        .soft(
          violations
            .filter((v) => v.impact !== "minor")
            .map(
              (v) =>
                `${v.id}: ${v.nodes
                  .slice(0, 3)
                  .map((n) => `${n.html.slice(0, 400)} ${n.any[0]?.message ?? ""}`)
                  .join(" | ")}`,
            ),
          `${path} in ${scheme}`,
        )
        .toEqual([]);
    }
  }
});

test("how old the code is says its finding, answers the arrow keys and gives a phone its rows", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership");
  const pane = page.locator("section[aria-labelledby='age-title']");
  await pane.scrollIntoViewIfNeeded();
  await expect(pane.getByRole("heading", { level: 2 })).toHaveText(/\S/);
  const drawing = pane.getByRole("img").first();
  await drawing.focus();
  await page.keyboard.press("ArrowLeft");
  const tip = pane.locator("[data-drawing-tip]");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Lines still there");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(pane.getByRole("list").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the Activity plot keeps its height whether it shows lines, commits or people", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership?screen=activity");
  const plot = page.getByRole("img", { name: /Press a day to see its commits/ }).filter({
    visible: true,
  });
  const height = async () => Math.round((await plot.boundingBox())!.height);
  const first = await height();
  for (const word of ["Commits", "People"]) {
    const choice = page.getByLabel("What the days show").filter({ visible: true });
    if ((await choice.getByText(word, { exact: true }).count()) === 0) continue;
    await choice.getByText(word, { exact: true }).click();
    await expect(page).toHaveURL(/[?&]view=/);
    await expect(plot).toBeVisible();
    expect(await height()).toBe(first);
  }
});
