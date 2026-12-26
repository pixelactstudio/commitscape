import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Markdown } from "@astryxdesign/core/Markdown";
import { Switch } from "@astryxdesign/core/Switch";
import { keepUsed, usedClasses } from "@commitscape/vite-config/used-astryx";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vite-plus/test";

const app = new URL("../../", import.meta.url);
const sources = [new URL("src/", app), new URL("../../packages/ui/src/", app)];
const whole = readFileSync(
  createRequire(new URL("package.json", app)).resolve("@astryxdesign/core/astryx.css"),
  "utf8",
);

const WRITTEN = [
  "# Heading",
  "A [link](https://example.com), `code`, **bold** and *slanted*.",
  "- one\n- two\n  1. deeper",
  "- [x] done\n- [ ] not done",
  "> quoted",
  "```ts\nconst a = 1;\n```",
  "| a | b |\n|---|---|\n| 1 | 2 |",
  "---",
].join("\n\n");

describe("keepUsed", () => {
  test("drops a rule when none of its classes is used", () => {
    const css = [
      ":root, .xaaaaa{--a:1}",
      ".xbbbbb{color:red}",
      "@media (hover){.xccccc:hover{color:red}}",
      ".xddddd .xeeeee{color:red}",
      "@property --x-b {}",
    ];
    expect(keepUsed(css.join("\n"), new Set(["xbbbbb", "xeeeee"])).split("\n")).toEqual([
      css[0],
      css[1],
      css[3],
      css[4],
    ]);
  });
});

describe("Astryx's stylesheet", () => {
  const kept = keepUsed(whole, usedClasses({ app, sources }));

  test("keeps every rule the components drawn here wear", () => {
    const drawn = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(Markdown, { autolink: "gfm", children: WRITTEN }),
        createElement(Switch, { label: "On", value: true, onChange: () => {} }),
      ),
    );
    const worn = [...drawn.matchAll(/class="([^"]*)"/g)]
      .flatMap(([, names]) => names!.split(" "))
      .filter((name) => whole.includes(`.${name}`));
    expect(worn.length).toBeGreaterThan(50);
    expect(worn.filter((name) => !kept.includes(`.${name}`))).toEqual([]);
  });

  test("is much smaller than the whole", () => {
    expect(kept.length).toBeLessThan(whole.length * 0.65);
  });
});
