import { mergeConfig, type TestUserConfig } from "vite-plus";
import { testConfig } from "./test.ts";

export interface NodeBundleOptions {
  entry: string;
  fileName: string;
  external?: string[];
  target?: string;
  test?: TestUserConfig;
}

/** The Vite config that bundles a Node program into one ES module in `dist`, with `require` available to bundled CommonJS, plus the shared test config. */
export function nodeBundleConfig(options: NodeBundleOptions) {
  return mergeConfig(testConfig(options.test), {
    ssr: { noExternal: true, external: options.external ?? [], target: "node" },
    build: {
      ssr: options.entry,
      target: options.target ?? "node26",
      outDir: "dist",
      emptyOutDir: true,
      minify: false,
      rolldownOptions: {
        output: {
          format: "esm",
          entryFileNames: options.fileName,
          inlineDynamicImports: true,
          banner:
            "import { createRequire as bannerRequire } from 'node:module'; const require = bannerRequire(import.meta.url);",
        },
      },
    },
  });
}
