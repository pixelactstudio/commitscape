import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { baseOf, DEFAULT_APP_URL, DEFAULT_LANDING_URL } from "../src/env";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const APP = baseOf(process.env.PUBLIC_APP_URL, DEFAULT_APP_URL);
const LANDING = baseOf(process.env.PUBLIC_LANDING_URL, DEFAULT_LANDING_URL);

let html = "";

beforeAll(() => {
  if (
    !existsSync(`${dist}index.html`) ||
    readFileSync(`${dist}index.html`, "utf8").includes("<!--body-->")
  ) {
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("../node_modules/vite-plus/bin/vp", import.meta.url)),
        "build",
        "--logLevel",
        "error",
      ],
      { cwd: root, stdio: "inherit" },
    );
    execFileSync(process.execPath, ["scripts/prerender.ts"], { cwd: root, stdio: "inherit" });
  }
  html = readFileSync(`${dist}index.html`, "utf8");
});

const local = (doc: string) =>
  [...doc.matchAll(/\s(?:href|src|srcset)="(\/[^"#?]*)/g)].map((m) => m[1] ?? "");

describe("the built landing page", () => {
  test("is the whole page as HTML, with its title, its description and no placeholder left", () => {
    expect(html).toContain("<title>commitscape: know any repository by its history</title>");
    expect(html).toMatch(/<meta name="description" content="[^"]{40,}">/);
    for (const heading of [
      "See what happened in any repository",
      "Three questions, answered for atlas",
      "And everybody who worked on it",
      "Each page answers one question",
      "Take it with you",
      "What it does not do",
      "Which one shall we read?",
    ])
      expect(html).toContain(heading);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/<main[\s>]/g)).toHaveLength(1);
    expect(html).not.toMatch(/<!--(head|body)-->/);
    expect(html).toContain('<html lang="en" data-astryx-theme="commitscape">');
  });

  test("shows its Cards as the Site draws them, and counts the kinds that can be chosen", () => {
    expect(html).toContain("Eighteen Cards");
    for (const name of ["release", "days", "years", "land", "year", "age", "languages"])
      for (const theme of ["light", "dark"])
        expect(readFileSync(`${dist}cards/${name}-${theme}.svg`, "utf8")).toMatch(/^<svg /);
    expect(html).toContain('src="/cards/release-light.svg"');
  });

  test("says the repository it shows is invented, and names nobody real", () => {
    expect(html).toContain("its people and numbers are invented");
    expect(html).not.toMatch(
      /gaearon|facebook\/react|avatars\.githubusercontent|href="https:\/\/github\.com\/northwind/,
    );
  });

  test("sends people to sign in and to the app at its address, with a field that works without script", () => {
    expect(html).toContain(`href="${APP}/sign-in"`);
    expect(html).toContain(`href="${APP}/you"`);
    expect(html).toContain(`href="${APP}/privacy"`);
    expect(html).toContain(`data-app="${APP}"`);
    expect(html).toMatch(/<input[^>]+name="repository"[^>]*>/);
    expect(html.match(/<input[^>]+type="radio"[^>]+name="question"/g)).toHaveLength(10);
  });

  test("names only files it ships: its stylesheet, its script, its fonts and its images", () => {
    const paths = local(html);
    expect(paths.length).toBeGreaterThan(3);
    expect(paths.filter((p) => p.startsWith("/assets/") && p.endsWith(".css"))).toHaveLength(1);
    expect(paths.filter((p) => p.startsWith("/assets/") && p.endsWith(".js"))).toHaveLength(1);
    for (const p of paths.filter((p) => p !== "/"))
      expect(existsSync(`${dist}${p.slice(1)}`), p).toBe(true);
    expect(html).not.toContain("/src/");
    const css = readFileSync(`${dist}${paths.find((p) => p.endsWith(".css"))?.slice(1)}`, "utf8");
    for (const [, url] of css.matchAll(/url\((?:"|')?(\/[^)"']+)/g))
      expect(existsSync(`${dist}${url?.slice(1)}`), url).toBe(true);
  });

  test("holds the picture that shows at first, and names the file of every other one", () => {
    const later = [...html.matchAll(/data-later="(\/assets\/[^"]+)"/g)].map(([, path]) => path!);
    expect(later).toHaveLength(9);
    for (const path of later) {
      const picture = readFileSync(`${dist}${path.slice(1)}`, "utf8");
      expect(picture).toMatch(/^<div/);
      expect(picture).not.toMatch(/<(?:main|h1|table class="sr-only")|href="https:\/\/github\.com/);
    }
    expect(html).toMatch(/data-view="branches"[^>]*><div role="img"[^>]*><div[^>]*><div/);
  });

  test("asks for its fonts before the page is drawn", () => {
    expect(
      html.match(/<link rel="preload" as="font" type="font\/woff2" href="\/assets\//g),
    ).toHaveLength(4);
  });

  test("defines the step that every padding and gap is a multiple of", () => {
    const sheet = local(html).find((p) => p.endsWith(".css"));
    expect(readFileSync(`${dist}${sheet?.slice(1)}`, "utf8")).toMatch(/--spacing-1:\s*0?\.25rem/);
  });

  test("tells crawlers and link previews where it lives", () => {
    expect(html).toContain(`<link rel="canonical" href="${LANDING}/">`);
    expect(html).toContain(`<meta property="og:image" content="${LANDING}/og.png">`);
    expect(existsSync(`${dist}og.png`)).toBe(true);
    expect(readFileSync(`${dist}robots.txt`, "utf8")).toContain(`Sitemap: ${LANDING}/sitemap.xml`);
    expect(readFileSync(`${dist}sitemap.xml`, "utf8")).toContain(`<loc>${LANDING}/</loc>`);
    expect(readFileSync(`${dist}_headers`, "utf8")).toContain(
      "/assets/*\n  Cache-Control: public, max-age=31536000, immutable",
    );
  });

  test("stays within Cloudflare Workers' free plan for static assets: few files, none over 25 MiB", () => {
    const files = execFileSync("find", [dist, "-type", "f", "-size", "+25M"], {
      encoding: "utf8",
    }).trim();
    expect(files).toBe("");
    const count = execFileSync("find", [dist, "-type", "f"], { encoding: "utf8" })
      .trim()
      .split("\n").length;
    expect(count).toBeLessThan(200);
  });
});
