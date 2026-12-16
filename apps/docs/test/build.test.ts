import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, test } from "vite-plus/test";

const root = fileURLToPath(new URL("..", import.meta.url));
const content = fileURLToPath(new URL("../content/docs/", import.meta.url));
const output = fileURLToPath(new URL("../.output/public/", import.meta.url));

const pages = readdirSync(content, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => {
    const slug = file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "");
    return {
      html: slug ? `docs/${slug}/index.html` : "docs/index.html",
      title: /^title: "?(.+?)"?$/m.exec(readFileSync(content + file, "utf8"))?.[1],
    };
  });

beforeAll(() => {
  if (existsSync(`${output}docs/index.html`)) return;
  const vp = fileURLToPath(new URL("../node_modules/vite-plus/bin/vp", import.meta.url));
  execFileSync(process.execPath, [vp, "build", "--logLevel", "error"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });
});

test("every page in content/docs is prerendered to HTML", () => {
  expect(pages.length).toBeGreaterThan(0);
  for (const { html, title } of pages) {
    expect(existsSync(output + html), html).toBe(true);
    expect(readFileSync(output + html, "utf8")).toContain(`<title>${title} · commitscape docs`);
  }
});

test("the search index is a static file", () => {
  expect(() => JSON.parse(readFileSync(`${output}api/search`, "utf8"))).not.toThrow();
});
