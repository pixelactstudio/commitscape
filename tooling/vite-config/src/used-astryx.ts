import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite-plus";

const LIBRARY = "@astryxdesign/core";
const SHEET = `${LIBRARY}/astryx.css`;

const NAMES = /\bx[0-9a-z]{4,8}\b/g;
const RULED = /\.(x[0-9a-z]{4,8})\b/g;
const COMPONENTS = new RegExp(
  `(?:import|export)(?!\\s+type\\b)[^;"]*"(${LIBRARY}(?:/[^"]+)?)"`,
  "g",
);
const PARTS = /(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g;

export interface UsedAstryxOptions {
  /** The app's own folder. */
  app: URL;
  /** The folders whose files draw Astryx's components. */
  sources: URL[];
}

const fileAt = (path: string) =>
  [path, `${path}.js`, join(path, "index.js")].find(
    (at) => existsSync(at) && statSync(at).isFile(),
  );

/** The names of the classes that the Astryx components drawn in some folders can wear, read from those components and all that they import. */
export function usedClasses({ app, sources }: UsedAstryxOptions): Set<string> {
  const require = createRequire(new URL("package.json", app));
  const waiting = sources.flatMap((source) =>
    readdirSync(source, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) => [
        ...readFileSync(join(fileURLToPath(source), name), "utf8").matchAll(COMPONENTS),
      ])
      .map((found) => require.resolve(found[1]!)),
  );
  const read = new Set<string>();
  const names = new Set<string>();
  for (let file = waiting.pop(); file; file = waiting.pop()) {
    if (read.has(file)) continue;
    read.add(file);
    const code = readFileSync(file, "utf8");
    for (const [name] of code.matchAll(NAMES)) names.add(name);
    for (const [, part] of code.matchAll(PARTS)) {
      const at = fileAt(resolve(dirname(file), part!));
      if (at) waiting.push(at);
    }
  }
  return names;
}

/** Astryx's stylesheet, which holds one rule on each line, without the rules no used class needs. */
export function keepUsed(css: string, used: ReadonlySet<string>): string {
  return css
    .split("\n")
    .filter((line) => {
      const ruled = [...line.matchAll(RULED)];
      return line.includes(":root") || !ruled.length || ruled.some(([, name]) => used.has(name!));
    })
    .join("\n");
}

/** Serves Astryx's stylesheet with only the rules for the components the app draws. */
export function usedAstryx(options: UsedAstryxOptions): Plugin {
  return {
    name: "commitscape-used-astryx",
    config() {
      const whole = createRequire(new URL("package.json", options.app)).resolve(SHEET);
      const folder = new URL("node_modules/.commitscape/", options.app);
      const kept = fileURLToPath(new URL("astryx.css", folder));
      mkdirSync(folder, { recursive: true });
      writeFileSync(kept, keepUsed(readFileSync(whole, "utf8"), usedClasses(options)));
      return { resolve: { alias: [{ find: SHEET, replacement: kept }] } };
    },
  };
}
