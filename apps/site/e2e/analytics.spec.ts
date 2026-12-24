import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signInAs } from "./accounts";

const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const posthog = dirname(createRequire(import.meta.url).resolve("posthog-js"));
const LINK = "Zm9vYmFyYmF6cXV4MTIzNA";
const NAMES = /acme|private-thing|payroll|Zm9vYmFy/i;

const CONFIG = {
  token: "phc_test",
  hasFeatureFlags: false,
  supportedCompression: ["gzip-js"],
  autocapture_opt_out: false,
  heatmaps: true,
  capturePerformance: { network_timing: true, web_vitals: true },
  elementsChainAsString: true,
  surveys: false,
  sessionRecording: { endpoint: "/s/", consoleLogRecordingEnabled: true },
};

function opened(value: unknown): unknown {
  if (typeof value === "string")
    return value.startsWith("\u001f\u008b")
      ? opened(JSON.parse(gunzipSync(Buffer.from(value, "latin1")).toString("utf8")))
      : value;
  if (Array.isArray(value)) return value.map(opened);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, opened(v)]));
  return value;
}

function read(body: Buffer): unknown {
  const plain = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body;
  const text = plain.toString("utf8");
  return opened(
    JSON.parse(
      text.startsWith("data=")
        ? Buffer.from(decodeURIComponent(text.slice(5)), "base64").toString("utf8")
        : text,
    ),
  );
}

type Sent = { url: string; body: unknown };

async function counted(context: BrowserContext): Promise<{ page: Page; sent: Sent[] }> {
  await context.addCookies([{ name: "commitscape.analytics", value: "all", url: site }]);
  const page = await context.newPage();
  const sent: Sent[] = [];
  await page.exposeFunction("sawIngest", (url: string, body: string) => {
    sent.push({ url, body: body ? read(Buffer.from(body, "base64")) : null });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
    let settings = {};
    Object.defineProperty(window, "__COMMITSCAPE_PUBLIC__", {
      get: () => ({ ...settings, PUBLIC_POSTHOG_KEY: "phc_test" }),
      set: (v: object) => (settings = v),
    });
    const tell = async (url: string, body: BodyInit | null | undefined) => {
      if (!url.includes("/ingest/")) return;
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      let text = "";
      for (const b of bytes) text += String.fromCharCode(b);
      await (
        window as unknown as { sawIngest: (url: string, body: string) => Promise<void> }
      ).sawIngest(url, btoa(text));
    };
    const { fetch } = window;
    window.fetch = (input, init) => {
      void tell(input instanceof Request ? input.url : String(input), init?.body);
      return fetch(input, init);
    };
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, body) => {
      void tell(String(url), body);
      return beacon(url, body);
    };
  });
  await page.route("**/ingest/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/config")) return route.fulfill({ json: CONFIG });
    const script = join(posthog, basename(pathname));
    if (pathname.endsWith(".js") && existsSync(script)) return route.fulfill({ path: script });
    return route.fulfill({ json: { status: 1 } });
  });
  return { page, sent };
}

type Event = { event?: string; properties?: Record<string, unknown> };

const eventsIn = (sent: Sent[]): Event[] =>
  sent.flatMap(({ body }) => {
    const list = Array.isArray(body)
      ? body
      : ((body as { batch?: unknown[] } | null)?.batch ?? [body]);
    return list.filter((e): e is Event => !!e && typeof e === "object" && "event" in e);
  });

const missing = (sent: Sent[], wanted: string[]): string[] => {
  const names = new Set(eventsIn(sent).map((e) => e.event));
  const without = wanted.filter((n) => !names.has(n));
  return without.length > 0 ? [...without, "sent:", ...sent.map((s) => s.url)] : [];
};

test("PostHog is told which kind of page is open and recorded, never the name of a repository, what is searched for or a link's id", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  await signInAs(context, "alice");
  const { page, sent } = await counted(context);
  await page.goto("/dashboard");
  await expect(page.locator("body")).toContainText("private-thing");
  await page.goto("/gh/acme/private-thing?screen=people&q=payroll");
  await expect(page).toHaveTitle(/private-thing/);
  await expect.poll(() => missing(sent, ["$pageview"]), { timeout: 20_000 }).toEqual([]);
  await page.locator("body").press("Tab");
  await page.getByRole("button").first().click();
  await expect
    .poll(() => missing(sent, ["$pageview", "$autocapture", "$snapshot"]), { timeout: 30_000 })
    .toEqual([]);
  const pages = eventsIn(sent).filter((e) => e.event === "$pageview");
  expect(pages.map((e) => [e.properties?.$current_url, e.properties?.screen])).toContainEqual([
    `${site}/gh/$owner/$repo`,
    "people",
  ]);
  expect(sent.some((s) => s.url.includes("/flags"))).toBe(false);
  for (const s of sent) {
    expect(s.url).not.toMatch(NAMES);
    const text = JSON.stringify(s.body) ?? "";
    expect(
      NAMES.exec(text) && text.slice(Math.max(0, text.search(NAMES) - 200)).slice(0, 400),
    ).toBeNull();
  }
  await context.close();
});

test("a page a link opens sends PostHog nothing", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const { page, sent } = await counted(context);
  await page.goto(`/s/${LINK}`);
  await expect(page.locator("body")).toContainText("Shared Report");
  await page.locator("body").click();
  await page.waitForTimeout(4000);
  expect(sent).toEqual([]);
  await page.goto("/privacy");
  await expect.poll(() => missing(sent, ["$pageview"]), { timeout: 20_000 }).toEqual([]);
  expect(JSON.stringify(sent)).not.toContain(LINK);
  await context.close();
});
