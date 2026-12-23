import { describe, expect, test } from "vite-plus/test";
import {
  plainAddress,
  plainAttribute,
  plainEvent,
  plainReport,
  plainText,
  type Place,
} from "./redact";

const SITE: Place = {
  host: "app.site.test",
  routes: [
    "/",
    "/$",
    "/compare",
    "/dashboard",
    "/sign-in",
    "/gh/$owner/$repo",
    "/gh/$owner/$repo/copy/$id",
    "/s/$id",
    "/u/$login",
    "/u/$login/$owner/$repo",
    "/u/$login/work/$id",
    "/api/reports/$owner/$repo/answer",
  ],
  screens: ["overview", "people", "code"],
};
const LINK = "Zm9vYmFyYmF6cXV4MTIzNA";
const SECRETS = /acme|rocket|payroll|Zm9vYmFy|salaries/i;
const closed = (path: string) => /^\/s\/|\/copy\/|\/work\/[^/]+$/.test(path);

describe("an address that leaves the Site", () => {
  test("is its route's pattern, without a query or a fragment", () => {
    const at = (path: string) => plainAddress(`https://app.site.test${path}`, SITE);
    expect(at("/gh/acme/rocket?screen=code&file=payroll.ts#L3")).toBe(
      "https://app.site.test/gh/$owner/$repo",
    );
    expect(at(`/s/${LINK}`)).toBe("https://app.site.test/s/$id");
    expect(at("/sign-in?next=%2Fgh%2Facme%2Frocket")).toBe("https://app.site.test/sign-in");
    expect(at("/acme/rocket/no/such")).toBe("https://app.site.test/$");
    expect(plainAddress("/gh/acme/rocket", SITE)).toBe("/gh/$owner/$repo");
    expect(plainAddress("/u/$login_/work_/$id", SITE)).toBe("/u/$login_/work_/$id");
  });

  test("keeps the Site's own files, and of another site only its host", () => {
    expect(plainAddress("https://app.site.test/assets/index-a1.js", SITE)).toBe(
      "https://app.site.test/assets/index-a1.js",
    );
    expect(plainAddress("https://api.github.com/repos/acme/rocket/pulls?q=payroll", SITE)).toBe(
      "https://api.github.com/",
    );
    expect(plainAddress("data:text/plain,acme", SITE)).toBe("data:…");
    expect(plainAddress("https://", SITE)).toBe("…");
  });
});

describe("an event for PostHog", () => {
  const event = (event: string, properties: Record<string, unknown>, more = {}) => ({
    event,
    properties,
    ...more,
  });

  test("holds no name, id or word of a page, wherever PostHog puts its address", () => {
    const sent = plainEvent(
      event(
        "$pageview",
        {
          $current_url: "https://app.site.test/gh/acme/rocket?screen=people&q=payroll",
          $host: "app.site.test",
          $pathname: "/gh/acme/rocket",
          title: "acme/rocket: People",
          $referrer: `https://app.site.test/s/${LINK}`,
          $referring_domain: "app.site.test",
          $prev_pageview_pathname: "/u/ada/acme/rocket",
          $session_entry_url: "https://app.site.test/compare?repos=acme%2Frocket",
          ph_keyword: "acme payroll",
          utm_source: "newsletter",
          $elements: [{ tag_name: "a", attr__href: "/gh/acme/rocket", $el_text: "acme/rocket" }],
          $el_text: "acme/rocket",
          $selected_content: "acme payroll",
          next: "/gh/acme/rocket",
        },
        {
          $set_once: {
            $initial_current_url: "https://app.site.test/gh/acme/rocket",
            $initial_pathname: "/gh/acme/rocket",
            $initial_referrer: "https://github.com/acme/rocket",
          },
          $set: { login: "ada", avatar: "https://avatars.githubusercontent.com/u/1" },
        },
      ),
      SITE,
      closed,
    );
    expect(JSON.stringify(sent)).not.toMatch(SECRETS);
    expect(sent).toMatchObject({
      properties: {
        $current_url: "https://app.site.test/gh/$owner/$repo",
        $pathname: "/gh/$owner/$repo",
        screen: "people",
        $referrer: "https://app.site.test/s/$id",
        utm_source: "newsletter",
        next: "/gh/$owner/$repo",
        $elements: [{ tag_name: "a" }],
      },
      $set_once: { $initial_referrer: "https://github.com/" },
      $set: { login: "ada", avatar: "https://avatars.githubusercontent.com/u/1" },
    });
  });

  test("says which screen of a Report it was, the first when none is asked for and never a word somebody wrote", () => {
    const screen = (path: string) =>
      plainEvent(
        event("$pageview", { $current_url: `https://app.site.test${path}` }),
        SITE,
        closed,
      )?.properties.screen;
    expect(screen("/gh/acme/rocket")).toBe("overview");
    expect(screen("/gh/acme/rocket?screen=code")).toBe("code");
    expect(screen("/gh/acme/rocket?screen=payroll")).toBe("overview");
    expect(screen("/dashboard?screen=code")).toBeUndefined();
  });

  test("adds up a heatmap by route and leaves out what was gathered on a link's page", () => {
    const sent = plainEvent(
      event("$$heatmap", {
        $current_url: "https://app.site.test/dashboard",
        $heatmap_data: {
          "https://app.site.test/gh/acme/rocket": [{ x: 1 }],
          "https://app.site.test/gh/acme/payroll": [{ x: 2 }],
          [`https://app.site.test/s/${LINK}`]: [{ x: 3 }],
        },
      }),
      SITE,
      closed,
    );
    expect(sent?.properties.$heatmap_data).toEqual({
      "https://app.site.test/gh/$owner/$repo": [{ x: 1 }, { x: 2 }],
    });
  });

  test("is not sent when it happened on a link's page, nor how long that page was read", () => {
    expect(
      plainEvent(
        event("$pageview", { $current_url: `https://app.site.test/s/${LINK}` }),
        SITE,
        closed,
      ),
    ).toBeNull();
    expect(
      plainEvent(
        event("$web_vitals", {
          $current_url: "https://app.site.test/dashboard",
          $web_vitals_LCP_event: {
            $current_url: `https://app.site.test/gh/acme/rocket/copy/${LINK}`,
          },
        }),
        SITE,
        closed,
      ),
    ).toBeNull();
    const after = plainEvent(
      event("$pageview", {
        $current_url: "https://app.site.test/dashboard",
        $prev_pageview_pathname: `/s/${LINK}`,
        $prev_pageview_duration: 12,
      }),
      SITE,
      closed,
    );
    expect(after?.properties).toEqual({ $current_url: "https://app.site.test/dashboard" });
  });
});

describe("a recording's attributes", () => {
  test("keep what draws the page and drop what can name something", () => {
    const kept = (name: string, value: string) => plainAttribute(name, value, SITE);
    expect(kept("class", "flex gap-2")).toBe("flex gap-2");
    expect(kept("d", "M0 0L1 1")).toBe("M0 0L1 1");
    expect(kept("stroke-width", "2")).toBe("2");
    expect(kept("style", "width:4px")).toBe("width:4px");
    expect(kept("_cssText", "a{color:red}")).toBe("a{color:red}");
    expect(kept("rr_width", "20px")).toBe("20px");
    expect(kept("href", "https://app.site.test/assets/app.css")).toBe(
      "https://app.site.test/assets/app.css",
    );
    for (const name of [
      "href",
      "src",
      "srcset",
      "title",
      "alt",
      "id",
      "for",
      "aria-label",
      "aria-valuetext",
      "aria-controls",
      "content",
      "value",
      "placeholder",
      "data-path",
      "action",
      "rr_src",
    ])
      expect(kept(name, "https://app.site.test/gh/acme/rocket"), name).toBe("");
    expect(kept("style", "background:url(/api/cards/gh/acme/rocket/x.png)")).toBe("");
  });
});

describe("a report for Sentry", () => {
  test("has no address, repository or file named in its words", () => {
    expect(plainText("GET https://api.github.com/repos/acme/rocket failed: 404", SITE)).toBe(
      "GET https://api.github.com/ failed: 404",
    );
    expect(plainText("cannot clone git@github.com:acme/rocket.git", SITE)).toBe(
      "cannot clone git@github.com:…/…",
    );
    expect(plainText("GET /gh/acme/rocket?file=payroll.ts", SITE)).toBe("GET /gh/$owner/$repo");
    expect(plainText("GET /api/reports/$owner/$repo/answer", SITE)).toBe(
      "GET /api/reports/$owner/$repo/answer",
    );
    expect(plainText("POST /_serverFn/getViewer", SITE)).toBe("POST /_serverFn/getViewer");
    expect(plainText('a.row[title="acme"][aria-label="payroll"] > span', SITE)).toBe(
      "a.row > span",
    );
    expect(plainText("Cannot read properties of undefined (reading 'at')", SITE)).toBe(
      "Cannot read properties of undefined (reading 'at')",
    );
  });

  test("keeps its stack trace and its ids, and loses the parts of the address", () => {
    const report = plainReport(
      {
        message: "no pack packs/acme/rocket/12/head-lines.pack",
        request: {
          url: "https://app.site.test/gh/acme/rocket",
          query_string: "q=payroll",
          headers: { referer: "https://app.site.test/gh/acme/rocket" },
        },
        exception: {
          values: [
            {
              type: "Error",
              value: "acme/rocket is not ready",
              stacktrace: {
                frames: [
                  { filename: "/app/.output/server/_ssr/pulls.mjs", lineno: 3 },
                  { filename: "https://app.site.test/assets/index-a1.js", lineno: 1 },
                  { filename: "https://app.site.test/gh/acme/rocket", lineno: 1 },
                ],
              },
            },
          ],
        },
        breadcrumbs: [
          {
            category: "navigation",
            data: { from: "/dashboard", to: "/gh/acme/rocket?q=payroll" },
          },
        ],
        attributes: {
          "url.full": "https://app.site.test/gh/acme/rocket",
          "url.path": "/gh/acme/rocket",
          "url.path.parameter.owner": "acme",
          "params.repo": "rocket",
          "http.response.status_code": 200,
          "sentry.origin": "auto.http/x",
        },
        tags: { trace_id: "0123" },
      },
      SITE,
    );
    expect(JSON.stringify(report)).not.toMatch(SECRETS);
    expect(report.exception.values[0]?.stacktrace.frames.map((f) => f.filename)).toEqual([
      "/app/.output/server/_ssr/pulls.mjs",
      "https://app.site.test/assets/index-a1.js",
      "https://app.site.test/gh/$owner/$repo",
    ]);
    expect(report.attributes["url.path"]).toBe("/gh/$owner/$repo");
    expect(report.attributes["sentry.origin"]).toBe("auto.http/x");
  });
});
