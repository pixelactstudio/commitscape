import { mkdirSync, writeFileSync } from "node:fs";
import type { Plugin } from "vite-plus";

/** While WEIGHT names a folder, writes there which modules every built chunk holds and how long each one is. */
export function weight(): Plugin {
  const dir = process.env.WEIGHT;
  return {
    name: "commitscape-weight",
    apply: "build",
    generateBundle(options, bundle) {
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      const name = `${this.environment?.name ?? "build"}-${String(options.dir ?? "")
        .replaceAll(/[^a-z0-9]+/gi, "-")
        .slice(-40)}`;
      const chunks = Object.values(bundle).flatMap((c) =>
        c.type === "chunk"
          ? [
              {
                file: c.fileName,
                entry: c.isEntry,
                facade: c.facadeModuleId,
                length: c.code.length,
                imports: c.imports,
                later: c.dynamicImports,
                modules: Object.fromEntries(
                  Object.entries(c.modules).map(([id, m]) => [id, m.renderedLength]),
                ),
              },
            ]
          : [],
      );
      writeFileSync(`${dir}/${name}.json`, JSON.stringify(chunks));
    },
  };
}
