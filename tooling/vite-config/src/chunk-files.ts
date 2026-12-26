import { fileURLToPath } from "node:url";
import type { Plugin } from "vite-plus";

export interface ChunkFilesOptions {
  /** The module the browser imports later than the page's own code, or several by name. */
  of: URL | Record<string, URL>;
  /** The module that tells the server which files hold it. */
  to: URL;
  /** What that module exports: the list, or a list by name where several modules are asked for. */
  name: string;
}

interface Chunk {
  type: "chunk";
  fileName: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  moduleIds: string[];
  imports: string[];
}

type Built = Record<string, Chunk | { type: "asset" }>;

/** The files a browser still has to fetch for a module once it has the app's entry: the one that holds it, then all that one imports. */
export function filesOf(built: Built, module: string): string[] {
  const chunks = Object.values(built).filter((file) => file.type === "chunk");
  const reached = (from: Chunk[]) => {
    const files = new Set(from.map((chunk) => chunk.fileName));
    for (const file of files) {
      const chunk = built[file];
      if (chunk?.type === "chunk") for (const next of chunk.imports) files.add(next);
    }
    return files;
  };
  const holds = (chunk: Chunk) =>
    chunk.facadeModuleId === module || chunk.moduleIds.includes(module);
  const had = reached(chunks.filter((chunk) => chunk.isEntry));
  return [...reached(chunks.filter(holds))].filter((file) => !had.has(file));
}

/** Tells the server which built files hold a module the browser imports later, so a page can name them in its head. */
export function chunkFiles({ of, to, name }: ChunkFilesOptions): Plugin {
  const asked = of instanceof URL ? { "": of } : of;
  const modules = Object.entries(asked).map(([key, url]) => [key, fileURLToPath(url)] as const);
  const list = fileURLToPath(to);
  let found: Record<string, string[]> = {};
  return {
    name: "commitscape-chunk-files",
    apply: "build",
    enforce: "pre",
    generateBundle(_options, built) {
      const { consumer, base } = this.environment.config;
      if (consumer !== "client") return;
      found = Object.fromEntries(
        modules.map(([key, module]) => [
          key,
          filesOf(built, module).map((file) => `${base}${file}`),
        ]),
      );
    },
    transform(_code, id) {
      if (id.split("?")[0] !== list || this.environment.config.consumer === "client") return;
      const none = modules.find(([key]) => !found[key]?.length);
      if (none) this.error(`No built file of the browser's holds ${none[1]}`);
      const value = of instanceof URL ? found[""] : found;
      return { code: `export const ${name} = ${JSON.stringify(value)};`, map: null };
    },
  };
}
